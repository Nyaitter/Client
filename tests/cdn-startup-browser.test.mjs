import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import net from 'node:net';

const ROOT = resolve(import.meta.dirname, '..');
const NAP_CDN_SERVER = process.env.NYAITTER_NAP_CDN_SERVER
    || resolve(ROOT, '..', 'NAP', 'cdn', 'server.js');
const BROWSER_DEPS = process.env.NYAITTER_BROWSER_DEPS || '';

function getFreePort() {
    return new Promise((resolvePort, reject) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
            const { port } = srv.address();
            srv.close(() => resolvePort(port));
        });
        srv.on('error', reject);
    });
}

async function loadPlaywright() {
    if (BROWSER_DEPS) {
        for (const candidate of [
            join(BROWSER_DEPS, 'playwright', 'index.mjs'),
            join(BROWSER_DEPS, 'playwright-core', 'index.mjs'),
            join(BROWSER_DEPS, 'node_modules', 'playwright', 'index.mjs'),
            join(BROWSER_DEPS, 'node_modules', 'playwright-core', 'index.mjs'),
        ]) {
            if (existsSync(candidate)) return import(pathToFileURL(candidate).href);
        }
    }
    return import('playwright');
}

function findChromeExecutable() {
    const configured = process.env.NYAITTER_CHROMIUM_PATH || process.env.CHROME_PATH;
    if (configured) return configured;
    for (const p of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
        if (existsSync(p)) return p;
    }
    return undefined;
}

test('ローカルNAP CDN経由のブラウザ起動でエラー画面にならずUIまで到達する', { timeout: 60000 }, async (t) => {
    if (!existsSync(NAP_CDN_SERVER)) {
        t.skip(`NAP CDN server not found at ${NAP_CDN_SERVER}`);
        return;
    }
    let pw;
    try {
        pw = await loadPlaywright();
    } catch {
        t.skip('Playwright is not available');
        return;
    }

    const base = mkdtempSync(join(tmpdir(), 'nyaitter-client-e2e-'));
    const workRepo = join(base, 'work');
    const upstream = join(base, 'upstream');
    const dataDir = join(base, 'data');
    mkdirSync(workRepo, { recursive: true });
    mkdirSync(join(upstream, 'nyantorusabu'), { recursive: true });
    mkdirSync(dataDir, { recursive: true });

    let cdn = null;
    let browser = null;
    try {
        // 現在の作業ツリーをフォーク相当の manifest.json 付きで git リポジトリ化
        cpSync(ROOT, workRepo, {
            recursive: true,
            filter: (src) => !src.endsWith('/.git') && !src.includes('/.git/') && !src.endsWith('/node_modules'),
        });
        const manifestPath = join(workRepo, 'manifest.json');
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
        manifest.api_url = 'https://api.nyaitter.jp/';
        manifest.client_nap = 'nyantorusabu/Client';
        writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

        const gitEnv = {
            ...process.env,
            GIT_AUTHOR_NAME: 'Test',
            GIT_AUTHOR_EMAIL: 'test@example.com',
            GIT_COMMITTER_NAME: 'Test',
            GIT_COMMITTER_EMAIL: 'test@example.com',
        };
        execFileSync('git', ['init', '-b', 'main'], { cwd: workRepo, env: gitEnv, stdio: 'pipe' });
        execFileSync('git', ['add', '-A'], { cwd: workRepo, env: gitEnv, stdio: 'pipe' });
        execFileSync('git', ['commit', '-m', 'e2e test snapshot'], { cwd: workRepo, env: gitEnv, stdio: 'pipe' });
        execFileSync('git', ['clone', '--bare', workRepo, join(upstream, 'nyantorusabu', 'Client.git')], { stdio: 'pipe' });

        const port = await getFreePort();
        cdn = spawn(process.execPath, [NAP_CDN_SERVER], {
            env: {
                ...process.env,
                PORT: String(port),
                NAP_CDN_DATA: dataDir,
                NAP_CDN_UPSTREAM: 'file://' + upstream,
                NAP_PAGES: JSON.stringify({ localhost: 'nyantorusabu/Client' }),
                NAP_CDN_FETCH_INTERVAL_MS: '600000',
            },
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        let healthy = false;
        for (let i = 0; i < 60; i++) {
            try {
                const r = await fetch(`http://127.0.0.1:${port}/healthz`);
                if (r.ok) { healthy = true; break; }
            } catch {}
            await new Promise((r) => setTimeout(r, 100));
        }
        assert.equal(healthy, true, 'ローカル NAP CDN が起動しませんでした');

        const executablePath = findChromeExecutable();
        browser = await pw.chromium.launch({
            ...(executablePath ? { executablePath } : {}),
            args: ['--no-sandbox'],
        });
        const context = await browser.newContext({ locale: 'ja-JP', serviceWorkers: 'allow' });
        const page = await context.newPage();

        const pageErrors = [];
        const bootErrors = [];
        const interceptedCdn = [];

        await context.route('https://cdn.nyaitter.jp/**', async (route) => {
            const url = new URL(route.request().url());
            interceptedCdn.push(url.pathname);
            const localUrl = `http://127.0.0.1:${port}${url.pathname}${url.search}`;
            const resp = await fetch(localUrl, { method: route.request().method() });
            const buf = Buffer.from(await resp.arrayBuffer());
            const headers = { 'access-control-allow-origin': '*' };
            for (const [k, v] of resp.headers.entries()) {
                if (k.toLowerCase() !== 'transfer-encoding') headers[k] = v;
            }
            await route.fulfill({ status: resp.status, headers, body: buf });
        });

        await context.route('https://api.nyaitter.jp/**', async (route) => {
            const url = new URL(route.request().url());
            const cors = {
                'access-control-allow-origin': `http://localhost:${port}`,
                'access-control-allow-credentials': 'true',
                'access-control-allow-headers': '*',
                'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
            };
            if (route.request().method() === 'OPTIONS') {
                await route.fulfill({ status: 204, headers: cors });
                return;
            }
            if (url.pathname === '/auth/me') {
                await route.fulfill({
                    status: 401,
                    headers: { ...cors, 'content-type': 'application/json' },
                    body: JSON.stringify({ error: 'unauthorized' }),
                });
                return;
            }
            if (url.pathname === '/auth/providers') {
                await route.fulfill({
                    status: 200,
                    headers: { ...cors, 'content-type': 'application/json' },
                    body: JSON.stringify({ providers: [] }),
                });
                return;
            }
            if (url.pathname === '/status') {
                await route.fulfill({
                    status: 200,
                    headers: { ...cors, 'content-type': 'application/json' },
                    body: JSON.stringify({ status: 'ok', version: 'test', client_limits: {} }),
                });
                return;
            }
            await route.fulfill({
                status: 200,
                headers: { ...cors, 'content-type': 'application/json' },
                body: JSON.stringify({ items: [], posts: [], ok: true }),
            });
        });

        await page.addInitScript(() => {
            window.__bootErrors = [];
            window.addEventListener('nyaitter-bootstrap-error', (e) => {
                window.__bootErrors.push(String(e.detail?.stack || e.detail?.message || e.detail));
            });
        });
        page.on('pageerror', (e) => pageErrors.push(String(e)));

        await page.goto(`http://localhost:${port}/`, { waitUntil: 'domcontentloaded' });

        // 版の取得・SW有効化・リロード後のアプリ起動完了を待つ
        await page.waitForFunction(() => {
            if ((window.__bootErrors || []).length > 0) return true;
            const retry = document.getElementById('boot-retry-btn');
            if (retry && !retry.hidden) return true;
            const splash = document.getElementById('boot-splash') || document.getElementById('boot-screen');
            const splashGone = !splash || splash.hidden || getComputedStyle(splash).display === 'none' || splash.classList.contains('hidden');
            const hasUi = (document.body?.innerText || '').trim().length > 0;
            return Boolean(navigator.serviceWorker?.controller) && Boolean(window.NyaitterClientInstance) && splashGone && hasUi;
        }, { timeout: 25000 });

        const state = await page.evaluate(() => ({
            bootStatus: document.getElementById('boot-status')?.textContent || '',
            retryVisible: document.getElementById('boot-retry-btn') ? !document.getElementById('boot-retry-btn').hidden : false,
            bootErrors: window.__bootErrors || [],
            swControlled: Boolean(navigator.serviceWorker?.controller),
            hasClientInstance: Boolean(window.NyaitterClientInstance),
            bodyText: (document.body?.innerText || '').slice(0, 400),
        }));

        assert.deepEqual(state.bootErrors, [], `bootstrap エラーが発生: ${state.bootErrors.join('; ')}`);
        assert.deepEqual(pageErrors, [], `pageerror が発生: ${pageErrors.join('; ')}`);
        assert.equal(state.swControlled, true, 'Service Worker がページを制御していません');
        assert.equal(state.hasClientInstance, true, 'NyaitterClientInstance が初期化されていません');
        assert.equal(state.retryVisible, false, '起動失敗の再試行ボタンが表示されています');
        assert.ok(
            !state.bodyText.includes('ネットワーク接続を確認して、もう一度お試しください'),
            `ネットワークエラー画面が表示されました: ${state.bodyText}`,
        );
        assert.ok(
            state.bodyText.trim().length > 0,
            'アプリ起動後に画面コンテンツが描画されていません',
        );
        assert.ok(
            !interceptedCdn.some((p) => p.includes('/archive.zip')),
            'Wave 1 では archive.zip を取得しない: ' + interceptedCdn.filter((p) => p.includes('/archive.zip')).join(', '),
        );
    } finally {
        if (browser) await browser.close().catch(() => {});
        if (cdn) cdn.kill();
        rmSync(base, { recursive: true, force: true });
    }
});
