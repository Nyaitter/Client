import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const bootAsset = readFileSync(join(root, 'index.html'), 'utf8')
    .match(/id="boot-module" src="\.\/([^"]+)"/)[1];
const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps';
const mime = {
    '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
    '.webmanifest': 'application/manifest+json', '.css': 'text/css',
    '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};

async function startStaticClient(t, broken) {
    const requests = [];
    let offline = false;
    const payloads = {
        'fixture-api/status': { client_limits: {}, client_config: {} },
        'fixture-api/auth/me': { user: null },
        'fixture-api/auth/providers': { providers: [], guestBrowsingAllowed: false },
    };
    const server = createServer((req, res) => {
        if (offline) return res.writeHead(503).end();
        const path = new URL(req.url, 'http://localhost').pathname;
        requests.push(path);
        if (!path.startsWith('/client/')) return res.writeHead(404).end();
        const file = path.slice('/client/'.length) || 'index.html';
        try {
            let content = readFileSync(join(root, file));
            if (file === 'manifest.json') {
                const manifest = JSON.parse(content);
                content = JSON.stringify({ ...manifest, api_url: '/fixture-api', client_nap: 'nyantorusabu/Client' });
            }
            if (file === bootAsset && broken) {
                content = "void import(memberUrl('fixture/library', 'index.js')).catch(() => {});\n" + content;
            }
            res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' }).end(content);
        } catch (error) {
            if (payloads[file]) return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(payloads[file]));
            if (error.code === 'ENOENT') return res.writeHead(404).end();
            res.writeHead(500).end(String(error));
        }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    return { url: `http://127.0.0.1:${server.address().port}/client/`, requests, disconnect: () => { offline = true; } };
}

async function runStartupSmoke({ url, disconnect, timeoutMs = 30_000 }) {
    const { chromium } = await import(pathToFileURL(join(deps, 'node_modules/playwright/index.mjs')));
    const deadline = Date.now() + timeoutMs;
    const remaining = () => Math.max(1, deadline - Date.now());
    const browser = await chromium.launch({
        timeout: remaining(),
        executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    try {
        const context = await browser.newContext({ ignoreHTTPSErrors: true });
        const page = await context.newPage();
        // The static startup fixture checks asset loading, not provider
        // availability. Stub only the font stylesheet and its declared
        // Git version-list endpoint; keep all console/error assertions.
        await page.route(url => url.origin === 'https://fonts.googleapis.com'
            && url.pathname === '/css2'
            && url.searchParams.getAll('family').includes('Noto Color Emoji'), route =>
            route.fulfill({ contentType: 'text/css', body: '/* fixture fonts */' }));
        await page.route(url => url.origin === 'https://api.github.com'
            && url.pathname.toLowerCase() === '/repos/nyantorusabu/client/commits', route =>
            route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '[]' }));
        const consoleErrors = [];
        page.on('console', message => {
            if (message.type() === 'error') {
                consoleErrors.push(`${message.location().url}: ${message.text()}`);
            }
        });
        const startupRequests = [];
        page.on('request', request => startupRequests.push(request));
        await page.addInitScript(() => {
            window.addEventListener('nyaitter-bootstrap-error', event => {
                window.startupSmokeError = String(event.detail);
            });
        });
        let rejectPageError;
        const pageError = new Promise((_, reject) => { rejectPageError = reject; });
        page.on('pageerror', rejectPageError);
        await Promise.race([pageError, page.goto(url, { waitUntil: 'commit', timeout: remaining() })]);
        const result = await Promise.race([pageError, page.waitForFunction(() => {
            const visible = element => element?.checkVisibility({ visibilityProperty: true }) &&
                element.getClientRects().length > 0;
            if (window.startupSmokeError) return { error: window.startupSmokeError };
            if (['#boot-retry-btn', '#retry-connection-btn', '#connection-error-overlay']
                .some(selector => visible(document.querySelector(selector))) ||
                /ネットワーク接続を確認|Check your network/i.test(document.body?.innerText || '')) {
                return { error: 'Startup failure displayed' };
            }
            const overlay = document.getElementById('loading-overlay');
            if ((overlay?.classList.contains('hidden') && !visible(overlay)) &&
                ['#login-modal', '#nyaitter-auth-screen', '#timeline']
                    .some(selector => visible(document.querySelector(selector)))) {
                return { ready: true };
            }
            return false;
        }, null, { timeout: remaining() })]);
        const state = await result.jsonValue();
        if (state.error) throw new Error(state.error + '\n' + consoleErrors.join('\n'));
        await Promise.race([pageError, page.waitForLoadState('load', { timeout: remaining() })]);
        assert.deepEqual(consoleErrors, [], 'startup console errors');
        const paths = startupRequests.map(request => new URL(request.url()).pathname);
        assert.equal(startupRequests.filter(request => request.isNavigationRequest()).length, 1);
        assert.equal(paths.filter(path => /\/langs\/.+\.json$/.test(path)).length, 1);
        assert.ok(!paths.some(path => /archive\.zip|\/emoji\//.test(path)));
        assert.ok(paths.filter(path => path.endsWith('.css')).length <= 2);
        while (remaining() > 0) {
            const ready = await page.evaluate(async asset => {
                const cache = await caches.open('nyaitter-client-static-v1');
                return Boolean(navigator.serviceWorker.controller && await cache.match(new URL(asset, location.href))
                    && await cache.match(new URL('index.html', location.href)));
            }, bootAsset);
            if (ready) break;
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        assert.ok(remaining() > 0, 'service worker did not cache startup assets in time');
        disconnect();
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: remaining() });
        assert.ok(await page.locator('#app-root').count(), 'the static shell is available offline');
        return state;
    } finally {
        await browser.close();
    }
}

for (const broken of [true, false]) {
    test(broken ? 'static startup detects the memberUrl regression' : 'static startup uses one navigation and caches the shell',
        { timeout: 60_000 }, async t => {
        const { url, requests, disconnect } = await startStaticClient(t, broken);
        const startup = runStartupSmoke({ url, disconnect });
        if (broken) {
            await assert.rejects(startup, /memberUrl is not defined/);
        } else {
            assert.deepEqual(await startup, { ready: true });
            assert.ok(requests.includes('/client/fixture-api/status'), 'startup uses the fork API path');
        }
    });
}
