import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGzip } from 'node:zlib';
import { test } from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const napServer = process.env.NYAITTER_NAP_CDN_SERVER || join(root, '../Nyaitter_NAP/cdn/server.js');
const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps';

async function startFixture(t, guestBrowsingAllowed) {
    const temp = mkdtempSync(join(tmpdir(), 'nyaitter-budget-'));
    t.after(() => rmSync(temp, { recursive: true, force: true }));
    const site = join(temp, 'upstream/fixture/client.git');
    mkdirSync(site, { recursive: true });
    const git = (...args) => execFileSync('git', ['-C', site, ...args], { stdio: 'pipe' });
    for (const file of [
        'index.html', 'css', 'dist', 'langs', 'vendor', 'icons', 'sw.js', 'client-version-entry.js', 'client-version-policy.js',
        'favicon.png', 'logo.png', 'logo.webp', 'manifest.webmanifest',
        'config.js', 'dm-key-code-store.js',
    ]) cpSync(join(root, file), join(site, file), { recursive: true });
    const index = readFileSync(join(root, 'index.html'), 'utf8');
    const globals = index.match(/id="boot-globals" src="\.\/([^"]+)"/)[1];
    cpSync(join(root, globals), join(site, globals));
    const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
    writeFileSync(join(site, 'manifest.json'), JSON.stringify({ ...manifest, api_url: '/fixture-api' }));
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'Fixture');

    const cdn = spawn(process.execPath, [napServer], {
        env: {
            ...process.env, PORT: '0', NAP_CDN_DATA: join(temp, 'data'),
            NAP_CDN_UPSTREAM: pathToFileURL(dirname(dirname(site))).href,
            NAP_PAGES: JSON.stringify({ '127.0.0.1': 'fixture/client' }),
            CDN_ALLOWED_OWNERS: 'fixture',
        },
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    t.after(async () => {
        if (cdn.exitCode === null && cdn.signalCode === null) {
            const exited = once(cdn, 'exit');
            cdn.kill();
            await exited;
        }
    });
    const lines = createInterface({ input: cdn.stdout });
    const [line] = await Promise.race([
        once(lines, 'line'), once(cdn, 'exit').then(() => { throw new Error('NAP CDN exited'); }),
    ]);
    const port = Number(line.match(/listening on (\d+)/)[1]);
    const providers = [{ name: 'email', displayName: 'Email' }];
    const payloads = {
        '/fixture-api/status': {
            client_limits: {}, client_config: { turnstile_site_key: 'fixture-site-key' },
            turnstile: { enabled: true },
        },
        '/fixture-api/auth/me': { user: null },
        '/fixture-api/auth/providers': { providers, guestBrowsingAllowed },
        '/fixture-api/users/recommended': { users: [] },
        '/fixture-api/posts/page': {
            posts: [{
                id: 1, content: 'Public timeline fixture', created_at: '2026-01-01T00:00:00Z',
                author: { id: 2, name: 'Fixture', handle: 'fixture' },
            }],
            has_more: false,
        },
    };
    let releasePosts;
    const postsReady = new Promise(resolve => { releasePosts = resolve; });
    const server = createServer(async (req, res) => {
        const path = new URL(req.url, 'http://localhost').pathname;
        if (path.startsWith('/fixture-api/')) {
            const payload = payloads[path];
            if (!payload) return res.writeHead(404).end();
            if (path === '/fixture-api/posts/page') await postsReady;
            return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(payload));
        }
        const upstream = request({ hostname: '127.0.0.1', port, path: req.url, headers: req.headers }, response => {
            const headers = { ...response.headers };
            if (response.statusCode === 200 && !headers['content-encoding']
                && /\bgzip\b/.test(req.headers['accept-encoding'] || '')
                && /^(?:text\/|application\/(?:json|javascript))/.test(headers['content-type'] || '')) {
                delete headers['content-length'];
                headers['content-encoding'] = 'gzip';
                headers.vary = 'Accept-Encoding';
                res.writeHead(response.statusCode, headers);
                response.pipe(createGzip()).pipe(res);
                return;
            }
            res.writeHead(response.statusCode, headers);
            response.pipe(res);
        });
        upstream.on('error', () => res.writeHead(502).end());
        upstream.end();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => {
        releasePosts();
        server.closeAllConnections();
        return new Promise(resolve => server.close(resolve));
    });
    // CDN のスナップショット生成を先に済ませ、ブラウザは新規コンテキストから計測する。
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
    return { url: `http://127.0.0.1:${server.address().port}/`, releasePosts };
}

const budgets = {
    transferBytes: 700_000, jsBytes: 450_000, jsRequests: 5, cssBytes: 950_000,
    cssRequests: 3, requests: 40, externalDomains: 3, fontTransferBytes: 80_000,
    externalBlocking: 2, readyMs: 4_000,
};

for (const guestBrowsingAllowed of [false, true]) {
    const scenario = guestBrowsingAllowed ? '公開タイムライン' : 'ログイン・登録';
    test(`初回性能予算 — ${scenario}`, { timeout: 60_000 }, async t => {
        const { url, releasePosts } = await startFixture(t, guestBrowsingAllowed);
        const { chromium, devices } = await import(pathToFileURL(join(deps, 'node_modules/playwright/index.mjs')));
        const browser = await chromium.launch({
            executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
            args: ['--no-sandbox', '--disable-dev-shm-usage'],
        });
        t.after(() => browser.close());
        const context = await browser.newContext({ ...devices['Pixel 7'] });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(({ guestBrowsingAllowed }) => {
            const selector = guestBrowsingAllowed ? '.timeline-skeleton' : '#login-provider-buttons button';
            function checkFrame() {
                if (document.querySelector(selector)?.checkVisibility({ visibilityProperty: true })
                    && document.getElementById('loading-overlay')?.classList.contains('hidden')) {
                    window.initialScreenTime = performance.now();
                } else requestAnimationFrame(checkFrame);
            }
            requestAnimationFrame(checkFrame);
        }, { guestBrowsingAllowed });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await cdp.send('Network.emulateNetworkConditions', {
            offline: false, latency: 150, downloadThroughput: 1_600_000 / 8,
            uploadThroughput: 1_600_000 / 8, connectionType: 'cellular4g',
        });
        const requests = new Map();
        cdp.on('Network.requestWillBeSent', event => {
            if (/^https?:/.test(event.request.url)) {
                requests.set(event.requestId, { url: event.request.url, type: event.type });
            }
        });
        cdp.on('Network.responseReceived', ({ requestId, type, response }) => {
            const item = requests.get(requestId);
            if (item) Object.assign(item, { type, status: response.status });
        });
        cdp.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
            const item = requests.get(requestId);
            if (item) item.transferred = encodedDataLength;
        });
        await page.goto(url, { waitUntil: 'commit' });
        await page.waitForFunction(() => window.initialScreenTime > 0, null, { timeout: 12_000 });
        const initial = [...requests.values()];
        await page.waitForLoadState('load');
        const timing = await page.evaluate(() => ({
            readyMs: Math.round(window.initialScreenTime),
            resources: performance.getEntriesByType('resource').map(entry => entry.toJSON()),
        }));
        const origin = new URL(url).origin;
        const resourceBytes = type => initial.filter(item => item.type === type)
            .reduce((size, item) => size + (timing.resources.find(entry => entry.name === item.url)?.decodedBodySize || 0), 0);
        const total = (rows, field) => rows.reduce((sum, row) => sum + (row[field] || 0), 0);
        const external = initial.filter(item => new URL(item.url).origin !== origin);
        const metrics = {
            loads: initial.filter(item => item.type === 'Document').length,
            transferBytes: total(initial, 'transferred'),
            jsBytes: resourceBytes('Script'),
            jsRequests: initial.filter(item => item.type === 'Script').length,
            cssBytes: resourceBytes('Stylesheet'),
            cssRequests: initial.filter(item => item.type === 'Stylesheet').length,
            requests: initial.length,
            externalDomains: new Set(external.map(item => new URL(item.url).hostname)).size,
            fontTransferBytes: total(initial.filter(item => item.type === 'Font'), 'transferred'),
            externalBlocking: timing.resources.filter(entry => entry.renderBlockingStatus === 'blocking'
                && new URL(entry.name).origin !== origin).length,
            readyMs: timing.readyMs,
        };
        console.log(JSON.stringify({ scenario, ...metrics }));
        console.table(metrics);
        if (process.env.NYAITTER_PERF_DEBUG) console.table(initial);
        assert.deepEqual(errors, []);
        assert.equal(metrics.loads, 1);
        assert.ok(metrics.jsBytes > 0 && metrics.cssBytes > 0);
        assert.ok(initial.every(item => !item.status || item.status < 400), JSON.stringify(initial));
        assert.ok(!initial.some(item => item.url.includes('/turnstile/')));
        assert.ok(!initial.some(item => new URL(item.url).pathname.endsWith('/client-version-policy.js')),
            'fresh/default startup must not load the raw version policy');
        for (const [metric, limit] of Object.entries(budgets)) {
            assert.ok(metrics[metric] <= limit, `${metric}: ${metrics[metric]} > ${limit}`);
        }

        if (guestBrowsingAllowed) {
            releasePosts();
            await page.locator('.timeline-skeleton').waitFor({ state: 'detached' });
            await page.locator('#timeline .post').getByText('Public timeline fixture').waitFor();
            assert.deepEqual(errors, []);
        } else {
            await context.route('https://challenges.cloudflare.com/turnstile/**', route => route.fulfill({
                contentType: 'text/javascript',
                body: 'window.turnstile = { render(_element, options) { setTimeout(() => options.callback("fixture-token")); return 1; } };',
            }));
            const challenge = page.waitForRequest('https://challenges.cloudflare.com/turnstile/**');
            await page.locator('#login-provider-buttons button').first().click();
            await challenge;
            await page.locator('#auth-email-panel').waitFor({ state: 'visible' });
        }
    });
}
