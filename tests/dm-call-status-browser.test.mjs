import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const napModules = process.env.NYAITTER_NAP_MODULES;
const webkitPath = process.env.NYAITTER_WEBKIT_PATH;
const origin = 'http://127.0.0.1:18472';
const fixture = `<!doctype html><html lang="ja"><meta charset="utf-8">
<link rel="stylesheet" href="/css/core.css"><link rel="stylesheet" href="/css/interaction.css"><link rel="stylesheet" href="/css/components.css"><link rel="stylesheet" href="/css/adaptive.css">
<style>
#dm-conversation-container{height:290px; max-height:290px}
.dm-message-container{min-height:25px;flex-shrink:0}
</style><body>
<div id="loading-overlay" aria-hidden="true" class="hidden"></div><div id="app-root"></div>
<script type="module" src="/fixture.mjs"></script>`;
const script = `
globalThis.NyaitterServerStatus = {};
const pending = globalThis.fixturePending = {};
const requests = globalThis.fixtureRequests = [];
function lookup(id, signal) {
    const key = 'call:' + id;
    if (pending[key]) throw Error('duplicate call status ' + id);
    requests.push(signal ? key : 'open-call:' + id);
    return new Promise((resolve, reject) => {
        pending[key] = {
            resolve(value) { delete pending[key]; resolve(value); },
            reject() { delete pending[key]; reject(Error('synthetic network error')); },
            signal,
        };
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
}
const user = { id: 1, name: 'Fixture user', unreadDmTotal: 0, settings: {}, block: [] };
globalThis.NyaitterClientInstance = {
    dm: {
        async get(id, options) {
            requests.push('dm:' + id);
            if (id === 'forbidden') throw Object.assign(Error('forbidden'), { status: 403 });
            const post = Array.from({ length: 30 }, (_, index) => ({
                id: id + '-message-' + index, type: 'user', userid: 1,
                content: 'Fixture message ' + id + ' ' + index,
                created_at: new Date(1680000000000 + index * 120000).toISOString(),
            }));
            return { dm: [{ id, title: 'Fixture room ' + id, member: [1],
                is_accepted: id !== 'request', unread_count: 0, post }], members: [user] };
        },
        async getUnreadCount() { return { unread_count: 0 }; },
        async getKeyMaterial() { throw Object.assign(Error('unavailable'), { status: 410 }); },
    },
    calls: { getDmCall: lookup },
    request(method, path, { signal }) {
        if (method !== 'GET' || !path.startsWith('/calls/dm/')) throw Error('unexpected fixture request');
        return lookup(decodeURIComponent(path.slice('/calls/dm/'.length)), signal);
    },
    users: { getBatch: async () => ({ users: [] }) },
};
const { setCurrentUser } = await import('/js/state.js');
const { showDmScreen } = await import('/js/screens/dmScreen.js');
document.documentElement.dataset.guestAccess = 'ready';
const { setupGlobalEventListeners } = await import('/js/events.js');
setupGlobalEventListeners();
await (await import('/js/modules/nyarkdown.js')).ensureNyarkDownReady();
setCurrentUser(user);
globalThis.fixtureChangeOwner = () => setCurrentUser({ ...user, id: 2 });
globalThis.fixtureOpen = id => {
    history.replaceState(null, '', '#dm/' + id);
    void showDmScreen(id);
};
`;

for (const engine of ['Chromium', 'WPE WebKit']) test(engine + ' does not wait for call status to show a DM',
    { skip: !deps || (engine === 'WPE WebKit' && !webkitPath), timeout: 120_000 }, async t => {
    const { chromium, webkit } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = engine === 'Chromium'
        ? await chromium.launch({ executablePath: process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium',
            args: ['--no-sandbox', '--disable-dev-shm-usage'] })
        : await webkit.launch({ executablePath: webkitPath });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 780 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(15000);
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fixture });
        if (url.pathname === '/fixture.mjs') return route.fulfill({ contentType: 'text/javascript', body: script });
        if (url.pathname === '/emoji/list.json') return route.fulfill({ json: [] });
        if (url.pathname === '/emoji/neko.svg') return route.fulfill({
            contentType: 'image/svg+xml', body: await readFile(new URL('../emoji/neko.svg', import.meta.url)),
        });
        if (/^\/nap_modules\/nyaitter\/[a-zA-Z0-9_./-]+\.js$/.test(url.pathname)) {
            const path = napModules ? join(napModules, url.pathname.slice('/nap_modules/'.length))
                : new URL('..' + url.pathname, import.meta.url);
            return route.fulfill({ contentType: 'text/javascript', body: await readFile(path) });
        }
        if (!/^\/(?:dm-key-code-store\.js|js\/[a-zA-Z0-9_./-]+\.js|css\/(?:core|components|interaction|adaptive)\.css)$/.test(url.pathname)) {
            return route.fulfill({ status: 404, body: '' });
        }
        const body = await readFile(new URL('..' + url.pathname, import.meta.url));
        return route.fulfill({ contentType: url.pathname.startsWith('/css/') ? 'text/css' : 'text/javascript', body });
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.waitForFunction(() => typeof window.fixtureOpen === 'function', null, { polling: 40 });
    const open = id => page.evaluate(id => window.fixtureOpen(id), id);
    const pending = id => page.waitForFunction(id => window.fixturePending['call:' + id], id, { polling: 40 });
    const finish = (id, status) => page.evaluate(([id, status]) => {
        const entry = window.fixturePending['call:' + id];
        if (status === 'error') entry.reject();
        else entry.resolve({ active: status === 'active' });
    }, [id, status]);
    const rendered = id => page.locator('[data-message-id="' + id + '-message-29"]').waitFor();
    const frames = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const header = page.locator('.dm-header-container');
    const phone = header.locator('button').first();
    const bar = page.locator('.dm-call-active-bar');
    const timeline = page.locator('.dm-conversation-view');

    await open('a');
    await pending('a');
    const waitingSince = performance.now();
    await rendered('a');
    t.diagnostic(`Visible message while status remains unresolved after ${Math.round(performance.now() - waitingSince)} ms`);
    assert.equal(await page.evaluate(() => Boolean(window.fixturePending['call:a'])), true);
    assert.equal(await page.locator('#loading-overlay').getAttribute('aria-hidden'), 'true');
    assert.equal(await phone.getAttribute('aria-busy'), 'true');
    assert.equal(await phone.isEnabled(), false);
    await phone.evaluate(button => button.click());
    assert.equal(new URL(page.url()).hash, '#dm/a');
    assert.equal(await bar.count(), 0);
    assert.equal(await page.locator('#dm-message-input').isEditable(), true);
    const scroll = await timeline.evaluate(view => { view.scrollTop = -160; return view.scrollTop; });
    assert.equal(scroll, -160);
    await finish('a', 'active');
    await bar.waitFor();
    assert.equal(await phone.getAttribute('aria-label'), 'dm.join_call');
    assert.equal(await phone.isEnabled(), true);
    assert.equal(await bar.locator('button').getAttribute('data-dm-id'), 'a');
    await frames();
    assert.equal(await timeline.evaluate(view => view.scrollTop), scroll);
    await bar.locator('button').click();
    await page.waitForURL(origin + '/#call/dm/a');
    await pending('a');

    await open('b');
    await pending('b');
    await rendered('b');
    await finish('a', 'active');
    await open('request');
    await pending('request');
    await rendered('request');
    assert.equal(await page.locator('.dm-request-approval-banner').isVisible(), true);
    await finish('b', 'active');
    await frames();
    assert.equal(await bar.count(), 0);
    assert.equal(await phone.getAttribute('aria-busy'), 'true');
    await finish('request', 'inactive');
    await page.waitForFunction(() => !document.querySelector('.dm-header-container button').disabled);
    assert.equal(await phone.getAttribute('aria-label'), 'dm.start_call');

    await open('broken');
    await pending('broken');
    await rendered('broken');
    await finish('broken', 'error');
    await page.waitForFunction(() => !document.querySelector('.dm-header-container button').disabled);
    assert.equal(await phone.getAttribute('aria-label'), 'call.title_fallback');
    assert.equal(await bar.count(), 0);
    await phone.click();
    await page.waitForURL(origin + '/#call/dm/broken');
    await pending('broken');

    await open('timeout');
    await pending('timeout');
    await rendered('timeout');
    await finish('broken', 'inactive');
    await page.waitForFunction(() => window.fixturePending['call:timeout'].signal?.aborted);
    await page.waitForFunction(() => !document.querySelector('.dm-header-container button').disabled);
    assert.equal(await phone.getAttribute('aria-label'), 'call.title_fallback');
    await finish('timeout', 'active');
    await frames();
    assert.equal(await bar.count(), 0);
    await phone.click();
    await page.waitForURL(origin + '/#call/dm/timeout');
    await pending('timeout');

    await open('late-error');
    await pending('late-error');
    await rendered('late-error');
    await finish('timeout', 'active');
    await open('forbidden');
    await page.locator('.dm-load-error').waitFor();
    await finish('late-error', 'error');
    await frames();
    assert.equal(await page.locator('.dm-load-error').isVisible(), true);
    assert.equal(await phone.count(), 0);

    await open('account');
    await pending('account');
    await rendered('account');
    await page.evaluate(() => window.fixtureChangeOwner());
    await finish('account', 'active');
    await frames();
    assert.equal(await bar.count(), 0);
    assert.equal(await phone.getAttribute('aria-busy'), 'true');

    assert.deepEqual(await page.evaluate(() => window.fixtureRequests), [
        'dm:a', 'call:a', 'open-call:a', 'dm:b', 'call:b', 'dm:request', 'call:request', 'dm:broken',
        'call:broken', 'open-call:broken', 'dm:timeout', 'call:timeout', 'open-call:timeout', 'dm:late-error', 'call:late-error', 'dm:forbidden', 'dm:account', 'call:account',
    ]);
    assert.deepEqual(errors, []);
});
