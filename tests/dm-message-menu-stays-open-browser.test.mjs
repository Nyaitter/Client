import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

// 自分の画像メッセージの「…」メニューは、最下部にスクロールした状態で
// 仮想リストの高さ計算が揺れても開いたまま維持される必要がある。
const deps = process.env.NYAITTER_BROWSER_DEPS;
const chromiumPath = process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium';
const origin = 'http://127.0.0.1:18497';

const fixture = '<!doctype html><html lang="ja" data-nyaitter-ui="nui"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<link rel="stylesheet" href="/css/variables.css">'
    + '<link rel="stylesheet" href="/css/core.css">'
    + '<link rel="stylesheet" href="/css/components.css">'
    + '<link rel="stylesheet" href="/css/timeline.css">'
    + '<link rel="stylesheet" href="/css/modernStyle.css">'
    + '<link rel="stylesheet" href="/css/mcs-base.css">'
    + '<link rel="stylesheet" href="/css/mcs-message.css">'
    + '<style>html,body{margin:0;padding:0;height:100%}#host{display:flex;flex-direction:column;height:100dvh;min-height:0;padding-top:56px;box-sizing:border-box}</style>'
    + '</head><body><div id="host"></div><script type="module" src="/fixture.mjs"><\/script></body></html>';

const script = `
Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
const dict = await fetch('/langs/ja.json').then((r) => r.json()).catch(() => ({}));
globalThis.NyaitterI18n = {
    ready: Promise.resolve(),
    t(key, params) {
        let value = typeof dict[key] === 'string' ? dict[key] : key;
        if (params && typeof params === 'object') value = value.replace(/\\\\{(\\\\w+)\\\\}/g, (m, n) => params[n] != null ? String(params[n]) : m);
        return value;
    },
    getLanguage: () => 'ja', getDefaultLanguage: () => 'ja', getAvailableLanguages: () => ['ja'],
    languageName: () => '日本語', setLanguage: async () => true,
};
const { mountThread } = await import('/js/modules/mcs/message/threadView.js');
const canvas = document.createElement('canvas');
canvas.width = 345;
canvas.height = 500;
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#888';
ctx.fillRect(0, 0, canvas.width, canvas.height);
const imageUrl = canvas.toDataURL('image/png');
const now = Date.UTC(2026, 11, 29, 12, 0, 0);
const initial = [];
for (let i = 0; i < 21; i += 1) {
    const system = i % 4 === 0;
    initial.push({
        id: 'old' + i,
        type: system ? 'system' : 'user',
        userid: i % 2 ? 1 : 2,
        content: system ? '不在着信がありました。' : (i % 2 ? '自分: 過去のメッセージ ' : '相手: 過去のメッセージ ') + i,
        created_at: new Date(now - (900 - i) * 1000).toISOString(),
    });
}
const sys = (i, content, t) => ({ id: 's' + i, type: 'system', content, created_at: new Date(t).toISOString() });
initial.push(
    sys(1, '通話を開始しました。メッセージ右上の通話ボタンから参加できます。', now - 600000),
    sys(2, '不在着信がありました。', now - 540000),
    sys(3, '通話を開始しました。メッセージ右上の通話ボタンから参加できます。', now - 480000),
    sys(4, '不在着信がありました。', now - 420000),
    { id: 'own_text', type: 'user', userid: 1, content: 'てすと', created_at: new Date(now - 180000).toISOString() },
    { id: 'own_image', type: 'user', userid: 1, content: '', created_at: new Date(now - 120000).toISOString(),
      attachments: [{ id: 'att1', type: 'image/png', name: 'Screenshot_test.png', size: 12345, url: imageUrl }] },
    sys(7, '通話を開始しました。メッセージ右上の通話ボタンから参加できます。', now - 60000),
    sys(8, '不在着信がありました。', now - 30000),
);
const users = { 1: { id: 1, name: 'Me', scid: 'me', icon_data: null }, 2: { id: 2, name: 'Other', scid: 'other', icon_data: null } };
const api = {
    getConversation: async () => ({ dm: [{ id: 'd1', member: [1, 2], is_accepted: true, is_pending: false, post: initial, has_more_messages: false }], members: [] }),
    getCallState: async () => ({ active: false }),
    markRead: async () => ({}),
    decryptMessage: async () => null,
    getPreferences: async () => ({}),
    setPreferences: async () => ({}),
    getAttachmentUrl: (att) => (att && att.url) || '',
};
mountThread(document.getElementById('host'), {
    dm: { id: 'd1', member: [1, 2], is_accepted: true, is_pending: false },
    dmId: 'd1', currentUser: { id: 1, name: 'Me' }, getUser: (id) => users[Number(id)] || null,
    api, handlers: { onToast() {}, onRead() {} }, storage: null,
    renderMarkdown: (text) => '<p>' + String(text).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c])) + '</p>',
});
const sc = document.querySelector('.mcs-msg-scroller');
window.__scrollCount = 0;
sc.addEventListener('scroll', () => { window.__scrollCount += 1; });
const waitReady = () => new Promise((resolve) => {
    let tries = 0;
    const tick = () => {
        if (document.querySelector('.mcs-msg-row[data-key="own_image"]') && document.querySelectorAll('.mcs-msg-row').length >= 29) resolve();
        else if (tries > 200) resolve();
        else { tries += 1; setTimeout(tick, 30); }
    };
    tick();
});
await waitReady();
await new Promise((r) => setTimeout(r, 300));
sc.scrollTop = sc.scrollHeight;
await new Promise((r) => setTimeout(r, 500));
globalThis.__harnessReady = true;
`;

test('own image message menu stays open at the bottom of a scrolled thread',
    { skip: !deps, timeout: 45_000 }, async (t) => {
        const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
        const browser = await chromium.launch({ executablePath: chromiumPath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
        t.after(() => browser.close());
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.route('**/*', async (route) => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) return route.abort();
            if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fixture });
            if (url.pathname === '/fixture.mjs') return route.fulfill({ contentType: 'text/javascript', body: script });
            if (!/^\/(?:css\/[a-zA-Z0-9_.-]+\.css|js\/[a-zA-Z0-9_./-]+\.js|langs\/ja\.json)$/.test(url.pathname)) return route.fulfill({ status: 404, body: '' });
            try {
                const body = await readFile(join(repoRoot(), url.pathname));
                const contentType = url.pathname.endsWith('.css') ? 'text/css' : url.pathname.endsWith('.json') ? 'application/json' : 'text/javascript';
                return route.fulfill({ contentType, body });
            } catch {
                return route.fulfill({ status: 404, body: '' });
            }
        });
        await page.goto(origin);
        await page.waitForFunction(() => globalThis.__harnessReady, null, { timeout: 30_000 });

        const idleScrolls = await page.evaluate(() => new Promise((resolve) => {
            const start = window.__scrollCount;
            setTimeout(() => resolve(window.__scrollCount - start), 400);
        }));
        assert.equal(idleScrolls, 0, 'scrolled thread stays still while idle');

        const button = await page.evaluate(() => {
            const row = document.querySelector('.mcs-msg-row[data-key="own_image"]');
            const rect = row.querySelector('.mcs-msg-more').getBoundingClientRect();
            return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        });
        await page.touchscreen.tap(button.x, button.y);
        await page.waitForTimeout(200);
        const opened = await page.evaluate(() => ({
            hidden: document.querySelector('.mcs-msg-menu').hidden,
            top: document.querySelector('.mcs-msg-scroller').scrollTop,
        }));
        assert.equal(opened.hidden, false, 'menu opens after tapping the image message button');
        await page.waitForTimeout(1900);
        const held = await page.evaluate(() => ({
            hidden: document.querySelector('.mcs-msg-menu').hidden,
            top: document.querySelector('.mcs-msg-scroller').scrollTop,
        }));
        assert.equal(held.hidden, false, 'menu stays open for 2 seconds');
        assert.equal(held.top, opened.top, 'scroll position stays still while the menu is open');

        await page.touchscreen.tap(385, 400);
        await page.locator('.mcs-msg-menu').waitFor({ state: 'hidden' });
        assert.equal(await page.evaluate(() => document.querySelector('.mcs-msg-menu').hidden), true, 'menu closes on an outside tap');
        assert.deepEqual(errors, []);
    });

function repoRoot() {
    return new URL('..', import.meta.url).pathname;
}
