import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://127.0.0.1:18491';
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const runningDist = (await readFile(new URL('../index.html', import.meta.url), 'utf8'))
    .match(/id="boot-module" src="\.\/(dist\/[0-9a-f]{16})\/startup\.js"/)?.[1];
const commit = char => char.repeat(40);
const dist = char => 'dist/' + char.repeat(16);
const mainCurrent = { commit: commit('a'), dist: runningDist, branch: 'main', date: '2026-12-30T10:00:00Z', message: 'main の現在版' };
const mainOlder = { commit: commit('b'), dist: dist('b'), branch: 'main', branches: ['main', 'beta'], date: '2026-12-27T10:00:00Z', message: 'main の前の版' };
const betaLatest = { commit: commit('c'), dist: dist('c'), branch: 'beta', date: '2026-12-29T10:00:00Z', message: 'beta の最新版' };
const betaOlder = { commit: commit('d'), dist: dist('d'), branch: 'beta', date: '2026-12-28T10:00:00Z', message: 'beta の前の版' };
const devLatest = { commit: commit('e'), dist: dist('e'), branch: 'dev', date: '2026-12-29T09:00:00Z', message: 'dev の最新版' };

async function openClient(t, versions) {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'ja',
        serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(8_000);
    const viewer = { id: 17, name: 'テストユーザー', handle_id: 'fixture', settings: {} };
    const saves = [];
    const requests = [];
    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === 'https://api.github.com') {
            const branch=url.searchParams.get('sha');
            requests.push(branch);
            return route.fulfill({json:versions.filter(v=>(v.branches||[v.branch]).includes(branch)).map(v=>({sha:v.commit,commit:{committer:{date:v.date},message:v.message}})),headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}});
        }
        if(url.origin==='https://cdn.nyaitter.jp'){
            const version=versions.find(v=>url.pathname.includes(v.commit));
            const headers={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'};
            if(!version)return route.fulfill({status:404,headers});
            if(url.pathname.endsWith('/manifest.json'))return route.fulfill({json:{client_nap:'fixture/client',api_url:'/fixture-api'},headers});
            return route.fulfill({body:'<script id="boot-module" src="./'+version.dist+'/startup.js"></script>',contentType:'text/html',headers});
        }
        if (url.origin !== origin) return route.abort();
        const path = url.pathname;
        if (path === '/client-versions.json') throw new Error('Unexpected static catalogue request');
        if (path.startsWith('/fixture-api/')) {
            let json = {};
            if (path === '/fixture-api/status') json = { client_limits: {}, client_config: {} };
            if (path === '/fixture-api/auth/me') json = { user: viewer };
            if (path === '/fixture-api/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
            if (path === '/fixture-api/users/me' && request.method() === 'PUT') {
                saves.push(request.postDataJSON());
                viewer.settings = saves.at(-1).settings;
                json = { user: viewer };
            }
            return route.fulfill({ json });
        }
        const file = path === '/' ? 'index.html' : path.slice(1);
        try {
            const body = await readFile(new URL('../' + file, import.meta.url));
            if (file === 'manifest.json') {
                return route.fulfill({ json: { ...JSON.parse(body), api_url: '/fixture-api', client_nap: 'fixture/client' } });
            }
            return route.fulfill({ contentType: mime[extname(file)] || 'application/octet-stream', body });
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            return route.fulfill({ status: 404, body: '' });
        }
    });
    await page.goto(origin + '/#settings/client');
    await page.locator('#settings-client-versions .settings-client-version-row').first().waitFor();
    return { page, saves, requests };
}

const rowMessages = async page => page.locator('#settings-client-versions .settings-client-version-description')
    .evaluateAll(nodes => nodes.map(node => node.textContent));
const latestMessages = async page => page.locator('#settings-client-versions .settings-client-version-label--latest')
    .evaluateAll(nodes => nodes.map(node => node.parentElement.parentElement.querySelector('.settings-client-version-description')?.textContent));

test('Client settings shows main, beta and dev tabs and filters versions by branch', { skip: !deps }, async t => {
    const versions = [mainCurrent, betaLatest, betaOlder, devLatest, mainOlder];
    const { page, requests } = await openClient(t, versions);
    const tabs = page.locator('.settings-client-tabs [data-client-version-tab]');
    assert.deepEqual(await tabs.evaluateAll(nodes => nodes.map(node => node.dataset.clientVersionTab)), ['main', 'beta', 'dev']);
    assert.deepEqual(await tabs.evaluateAll(nodes => nodes.map(node => node.textContent)), ['main', 'beta', 'dev']);
    assert.equal(await page.locator('.settings-client-tabs [data-client-version-tab="all"]').count(), 0);
    assert.equal(await page.locator('[data-client-version-tab="main"]').getAttribute('aria-selected'), 'true');
    assert.deepEqual(await rowMessages(page), ['main の現在版', 'main の前の版']);
    assert.deepEqual([...new Set(requests)],['main']);
    assert.deepEqual(await latestMessages(page), ['main の現在版']);

    await page.locator('[data-client-version-tab="beta"]').click();
    assert.equal(await page.locator('[data-client-version-tab="beta"]').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('[data-client-version-tab="main"]').getAttribute('aria-selected'), 'false');
    await page.getByText('beta の最新版',{exact:true}).waitFor();
    assert.deepEqual(await rowMessages(page), ['beta の最新版', 'beta の前の版', 'main の前の版']);
    assert.deepEqual(await latestMessages(page), ['beta の最新版']);

    await page.locator('[data-client-version-tab="dev"]').click();
    await page.getByText('dev の最新版',{exact:true}).waitFor();
    assert.deepEqual(await rowMessages(page), ['dev の最新版']);
    assert.deepEqual([...new Set(requests)],['main','beta','dev']);
    assert.deepEqual(await latestMessages(page), ['dev の最新版']);
});

test('Always-latest toggle follows the branch of the active tab', { skip: !deps }, async t => {
    const versions = [mainCurrent, betaLatest, betaOlder, devLatest, mainOlder];
    const { page } = await openClient(t, versions);
    const toggle = page.locator('#settings-client-always-latest');
    await page.evaluate(()=>{const draft=document.createElement('textarea');draft.value='Unsent fixture draft';draft.hidden=true;document.body.append(draft);});
    const state = () => page.evaluate(() => ({
        enabled: localStorage.getItem('nyaitter-always-latest'),
        branch: localStorage.getItem('nyaitter-always-latest-branch'),
    }));
    assert.ok(await toggle.isChecked());
    assert.deepEqual(await state(), { enabled: null, branch: null });

    await page.locator('[data-client-version-tab="beta"]').click();
    assert.equal(await toggle.isChecked(), false);
    await toggle.check();
    await page.waitForTimeout(300);
    assert.equal(await toggle.isChecked(), true);
    assert.deepEqual(await state(), { enabled: '1', branch: 'beta' });

    await page.locator('[data-client-version-tab="main"]').click();
    assert.equal(await toggle.isChecked(), false);
    await page.locator('[data-client-version-tab="beta"]').click();
    assert.equal(await toggle.isChecked(), true);
    await toggle.uncheck();
    await page.waitForTimeout(300);
    assert.equal(await toggle.isChecked(), false);
    assert.equal((await state()).enabled, '0');
});

test('Branches without versions show the branch empty state and legacy main entries still list', { skip: !deps }, async t => {
    const legacy = [{ ...mainCurrent }, { ...mainOlder, branches: undefined }];
    delete legacy[1].branches;
    const { page } = await openClient(t, legacy);
    assert.deepEqual(await rowMessages(page), ['main の現在版', 'main の前の版']);
    await page.locator('[data-client-version-tab="beta"]').click();
    await page.getByText('このブランチには表示できるバージョンがありません。',{exact:true}).waitFor();
    assert.equal(await page.locator('#settings-client-versions').innerText(), 'このブランチには表示できるバージョンがありません。');
    await page.locator('[data-client-version-tab="dev"]').click();
    await page.getByText('このブランチには表示できるバージョンがありません。',{exact:true}).waitFor();
    assert.equal(await page.locator('#settings-client-versions').innerText(), 'このブランチには表示できるバージョンがありません。');
    await page.locator('[data-client-version-tab="main"]').click();
    await page.getByText('main の現在版',{exact:true}).waitFor();
    assert.deepEqual(await rowMessages(page), ['main の現在版', 'main の前の版']);
});
