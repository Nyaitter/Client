import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

// スワイプ操作の実ブラウザ検証（実 threadView + 実 CSS）。
// - 相手のメッセージ（受信）への右スワイプは translate3d もラバーバンドも出さず完全に無視
// - 自分の編集可能メッセージへの右スワイプは従来どおり編集
// - 相手・自分の左スワイプは従来どおり返信
const deps = process.env.NYAITTER_BROWSER_DEPS;
const chromiumPath = process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium';
const origin = 'http://127.0.0.1:18476';

const fixture = `<!doctype html><html lang="ja" data-nyaitter-ui="nui"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/css/variables.css">
<link rel="stylesheet" href="/css/core.css">
<link rel="stylesheet" href="/css/mcs-base.css">
<link rel="stylesheet" href="/css/mcs-message.css">
<style>html,body{margin:0;padding:0;height:100%;}#host{display:flex;flex-direction:column;height:100dvh;min-height:0;}</style>
</head><body><div id="host"></div><script type="module" src="/fixture.mjs"></script></body></html>`;

const script = `
Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
const dict = await fetch('/langs/ja.json').then((r) => r.json()).catch(() => ({}));
globalThis.NyaitterI18n = {
    ready: Promise.resolve(),
    t(key, params) {
        let value = typeof dict[key] === 'string' ? dict[key] : key;
        if (params && typeof params === 'object') value = value.replace(/\\{(\\w+)\\}/g, (m, n) => params[n] != null ? String(params[n]) : m);
        return value;
    },
    getLanguage: () => 'ja', getDefaultLanguage: () => 'ja', getAvailableLanguages: () => ['ja'],
    languageName: () => '日本語', setLanguage: async () => true,
};
const { mountThread } = await import('/js/modules/mcs/message/threadView.js');
const base = Date.now() - 40 * 60000;
const initial = [];
for (let i = 0; i < 24; i += 1) {
    const own = i % 3 === 1;
    const message = {
        id: 'm' + i,
        type: 'user',
        userid: own ? 1 : 2,
        content: (own ? '自分: ' : '相手: ') + 'メッセージ ' + i,
        created_at: new Date(base + i * 60000).toISOString(),
    };
    initial.push(message);
}
const users = {
    1: { id: 1, name: 'Me', scid: 'me', icon_data: null },
    2: { id: 2, name: 'Other', scid: 'other', icon_data: null },
};
const api = {
    getConversation: async () => ({ dm: [{ id: 'd1', member: [1, 2], is_accepted: true, is_pending: false, post: initial, has_more_messages: false }], members: [] }),
    getCallState: async () => ({ active: false }),
    markRead: async () => ({}),
    decryptMessage: async () => null,
    getPreferences: async () => ({}),
    setPreferences: async () => ({}),
};
const thread = mountThread(document.getElementById('host'), {
    dm: { id: 'd1', member: [1, 2], is_accepted: true, is_pending: false },
    dmId: 'd1',
    currentUser: { id: 1, name: 'Me' },
    getUser: (id) => users[Number(id)] || null,
    api,
    handlers: { onToast() {}, onRead() {} },
    storage: null,
    renderMarkdown: (text) => '<p>' + String(text).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c])) + '</p>',
});
globalThis.__thread = thread;
const waitReady = () => new Promise((resolve) => {
    let tries = 0;
    const tick = () => {
        const sc = document.querySelector('.mcs-msg-scroller');
        if (sc && document.querySelectorAll('.mcs-msg-row').length >= 24 && sc.scrollTop > 0) resolve();
        else if (tries > 200) resolve();
        else { tries += 1; setTimeout(tick, 30); }
    };
    tick();
});
await waitReady();
globalThis.__harnessReady = true;
`;

async function dragTouch(cdp, page, fromX, fromY, toX, toY, steps = 10) {
    const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
    });
    await touch('touchStart', fromX, fromY);
    for (let i = 1; i <= steps; i += 1) {
        const x = fromX + ((toX - fromX) * i) / steps;
        const y = fromY + ((toY - fromY) * i) / steps;
        await touch('touchMove', x, y);
        await page.waitForTimeout(12);
    }
    const mid = await page.evaluate(() => {
        const swiping = document.querySelector('.mcs-msg-row.is-swiping');
        const inner = swiping?.querySelector('.mcs-msg-row-inner');
        const layer = swiping?.querySelector(':scope > .mcs-msg-swipe-layer');
        return {
            swiping: Boolean(swiping),
            transform: inner?.style.transform || '',
            layerVisible: Boolean(layer?.classList.contains('is-visible')),
            layerSide: layer?.dataset.side || '',
        };
    });
    await touch('touchEnd', toX, toY);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({
        replyStripHidden: document.querySelector('[data-role="reply-strip"]')?.hidden !== false,
        editing: Boolean(document.querySelector('.mcs-msg-editbox')),
        settling: [...document.querySelectorAll('.mcs-msg-row-inner')].some((el) => el.style.transform && el.style.transform !== 'none'),
    }));
    return { mid, after };
}

test('相手の右スワイプは完全に無視し、左は返信・自分の右は編集が動く', { skip: !deps, timeout: 120_000 }, async (t) => {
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
        const body = await readFile(new URL('..' + url.pathname, import.meta.url));
        const contentType = url.pathname.endsWith('.css') ? 'text/css' : url.pathname.endsWith('.json') ? 'application/json' : 'text/javascript';
        return route.fulfill({ contentType, body });
    });
    await page.goto(origin);
    await page.waitForFunction(() => globalThis.__harnessReady, null, { timeout: 30_000 });
    const cdp = await context.newCDPSession(page);
    // keep the last rows (m20..m23) in view, all visible
    await page.evaluate(() => { const sc = document.querySelector('.mcs-msg-scroller'); sc.scrollTop = sc.scrollHeight; });
    await page.waitForTimeout(400);
    const boxes = await page.evaluate(() => {
        const out = {};
        for (const row of document.querySelectorAll('.mcs-msg-row')) {
            const key = row.dataset.key;
            if (!['m21', 'm22', 'm23'].includes(key)) continue;
            const b = row.getBoundingClientRect();
            out[key] = { own: row.classList.contains('is-own'), x: b.left + b.width / 2, y: b.top + b.height / 2 };
        }
        return out;
    });
    // m21/m23 are received (user 2); m22 is own (user 1)
    assert.equal(boxes.m21.own, false);
    assert.equal(boxes.m23.own, false);
    assert.equal(boxes.m22.own, true);

    // 1) 相手メッセージの右スワイプ → 何も動かない・返信も編集も出ない
    const rightReceived = await dragTouch(cdp, page, boxes.m21.x - 60, boxes.m21.y, boxes.m21.x + 70, boxes.m21.y, 12);
    assert.equal(rightReceived.mid.swiping, false, 'received right swipe must not enter swipe mode');
    assert.equal(rightReceived.mid.transform, '', 'received right swipe must not translate3d');
    assert.equal(rightReceived.mid.layerVisible, false, 'received right swipe must not show swipe layer');
    assert.equal(rightReceived.after.replyStripHidden, true);
    assert.equal(rightReceived.after.editing, false);

    // 2) 相手メッセージの左スワイプ → 返信
    const leftReceived = await dragTouch(cdp, page, boxes.m23.x + 60, boxes.m23.y, boxes.m23.x - 90, boxes.m23.y, 12);
    assert.equal(leftReceived.mid.swiping, true, 'left swipe should track');
    assert.match(leftReceived.mid.transform, /^translate3d\(-/, 'left swipe translates left');
    assert.equal(leftReceived.mid.layerVisible, true);
    assert.equal(leftReceived.after.replyStripHidden, false, 'left swipe on received opens reply strip');
    assert.equal(leftReceived.after.editing, false);

    // 3) 自分のメッセージの右スワイプ → 編集
    await page.waitForTimeout(200);
    const ownBox = await page.evaluate(() => { const row = [...document.querySelectorAll('.mcs-msg-row')].find((r) => r.dataset.key === 'm22'); const b = row.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    const rightOwn = await dragTouch(cdp, page, ownBox.x - 60, ownBox.y, ownBox.x + 90, ownBox.y, 12);
    assert.equal(rightOwn.mid.swiping, true, 'own right swipe should track');
    assert.match(rightOwn.mid.transform, /^translate3d\([0-9]/, 'own right swipe translates right');
    assert.equal(rightOwn.mid.layerSide, 'right');
    assert.equal(rightOwn.after.editing, true, 'own right swipe starts edit');
    assert.deepEqual(errors, []);
});
