import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps';
const cdnServer = resolve(root, process.env.NAP_CDN_SERVER || '../Nyaitter_NAP/cdn/server.js');
const assetOrigins = new Set([
    'https://cdn.jsdelivr.net',
    'https://fonts.googleapis.com',
    'https://fonts.gstatic.com',
]);
const regressionLine = /^ *void import\(memberUrl\([^\r\n]+\r?\n/m;

const exec = promisify(execFile);

async function git(cwd, ...args) {
    const { stdout } = await exec('git', args, { cwd });
    return stdout.trim();
}

async function snapshot(dir, broken) {
    const work = join(dir, 'client');
    mkdirSync(work);
    for (const file of (await git(root, 'ls-files', '-z')).split('\0').filter(Boolean)) {
        mkdirSync(dirname(join(work, file)), { recursive: true });
        copyFileSync(join(root, file), join(work, file));
    }
    const bootstrap = join(work, 'bootstrap.js');
    const source = readFileSync(bootstrap, 'utf8');
    const clean = source.replace(regressionLine, '');
    let code = broken ? source : clean;
    if (broken && source === clean) {
        const anchor = /^(    async function startApp\(\) \{\r?\n)/m;
        assert.match(source, anchor, 'startApp fixture anchor is missing');
        const fault = "        void import(memberUrl('nyaitter/nyarkdown', 'dist/index.js')).catch(() => {});\n";
        code = source.replace(anchor, '$1' + fault);
    }
    writeFileSync(bootstrap, code);

    await git(work, 'init', '-q', '-b', 'main');
    await git(work, 'add', '--all');
    const tree = await git(work, 'write-tree');
    const commit = await git(work, '-c', 'user.name=Startup Smoke', '-c', 'user.email=smoke@example.invalid',
        'commit-tree', tree, '-m', 'Startup smoke fixture');
    await git(work, 'update-ref', 'refs/heads/main', commit);

    const { client_nap: repo } = JSON.parse(readFileSync(join(work, 'manifest.json'), 'utf8'));
    const upstream = join(dir, 'upstream');
    const bare = join(upstream, repo + '.git');
    mkdirSync(dirname(bare), { recursive: true });
    await git(work, 'clone', '-q', '--bare', work, bare);
    return { upstream, repo };
}

async function listen(server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server.address().port;
}

function close(server) {
    return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

async function startCdn(t, dir, { upstream, repo }) {
    const reservation = createServer();
    const port = await listen(reservation);
    await close(reservation);
    const child = spawn(process.execPath, [cdnServer], {
        env: {
            ...process.env,
            PORT: String(port),
            NAP_CDN_DATA: join(dir, 'mirror'),
            NAP_CDN_UPSTREAM: pathToFileURL(upstream).href,
            NAP_PAGES: JSON.stringify({ '127.0.0.1': repo }),
            CDN_ALLOWED_REPOS: repo,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const exited = once(child, 'close');
    t.after(async () => {
        child.kill();
        await exited;
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    const url = `http://127.0.0.1:${port}`;
    for (let attempt = 0; attempt < 100 && child.exitCode === null; attempt++) {
        if (output.includes('nap-cdn listening on')) {
            const response = await fetch(url + '/healthz');
            assert.equal(await response.text(), 'ok\n');
            return url;
        }
        await delay(50);
    }
    throw new Error(`CDN failed to start:\n${output}`);
}

async function startApi(t) {
    const requests = [];
    const server = createServer((req, res) => {
        const path = new URL(req.url, 'http://localhost').pathname;
        requests.push(path);
        const payloads = {
            '/server/status': { client_limits: {}, client_config: {} },
            '/server/auth/me': { user: null },
            '/server/auth/providers': { providers: [], guestBrowsingAllowed: false },
        };
        const payload = payloads[path];
        res.writeHead(payload ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload ?? { error: 'Unknown fixture endpoint' }));
    });
    const port = await listen(server);
    t.after(() => close(server));
    return { apiBase: `http://127.0.0.1:${port}`, requests };
}

export async function runStartupSmoke({ url, apiBase, timeoutMs = 30_000 }) {
    const { chromium } = await import(pathToFileURL(join(deps, 'node_modules/playwright/index.mjs')));
    const deadline = Date.now() + timeoutMs;
    const remaining = () => Math.max(1, deadline - Date.now());
    const browser = await chromium.launch({
        timeout: remaining(),
        executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    try {
        const context = await browser.newContext();
        const page = await context.newPage();
        const consoleErrors = [];
        page.on('console', message => {
            if (message.type() === 'error') {
                consoleErrors.push(`${message.location().url}: ${message.text()}`);
            }
        });
        const origin = new URL(url).origin;
        // The page host is mapped by NAP_PAGES. The other host reaches the CDN API.
        const napApi = new URL(url);
        napApi.hostname = 'localhost';
        const manifest = await fetch(new URL('/manifest.json', url), { signal: AbortSignal.timeout(remaining()) });
        assert.ok(manifest.ok, `CDN manifest returned HTTP ${manifest.status}`);
        const repo = (await manifest.json()).client_nap.toLowerCase();
        await context.route('**/*', route => {
            const requested = new URL(route.request().url());
            const path = requested.pathname + requested.search;
            if (requested.origin === origin) {
                if (requested.pathname.startsWith('/server/')) {
                    return route.fetch({ url: new URL(path, apiBase).href })
                        .then(response => route.fulfill({ response }));
                }
                return route.continue();
            }
            const pathname = requested.pathname.toLowerCase();
            if (pathname.startsWith(`/api/repos/${repo}/`) || pathname.startsWith(`/${repo}/`)) {
                return route.fetch({ url: new URL(path, napApi).href })
                    .then(response => route.fulfill({ response }));
            }
            if (assetOrigins.has(requested.origin)) return route.continue();
            return route.abort();
        });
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
        if (state.error) throw new Error(state.error);
        await Promise.race([pageError, page.waitForLoadState('load', { timeout: remaining() })]);
        assert.deepEqual(consoleErrors, [], 'startup console errors');
        return state;
    } finally {
        await browser.close();
    }
}

for (const broken of [true, false]) {
    test(broken ? 'CDN startup detects the memberUrl regression' : 'CDN startup reaches the app',
        { timeout: 60_000 }, async t => {
        const dir = mkdtempSync(join(tmpdir(), 'nyaitter-startup-'));
        let url;
        try {
            url = await startCdn(t, dir, await snapshot(dir, broken));
        } finally {
            t.after(() => rmSync(dir, { recursive: true, force: true }));
        }
        const { apiBase, requests } = await startApi(t);
        const startup = runStartupSmoke({ url, apiBase });
        if (broken) {
            await assert.rejects(startup, /memberUrl is not defined/);
        } else {
            assert.deepEqual(await startup, { ready: true });
            assert.ok(requests.includes('/server/status'), 'startup must fetch server status');
        }
    });
}
