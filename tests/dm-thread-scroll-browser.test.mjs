import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const chromiumPath = process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium';
const origin = 'http://127.0.0.1:18476';

const fixture = `<!doctype html><html lang="ja" data-nyaitter-ui="nui"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/css/variables.css">
<link rel="stylesheet" href="/css/core.css">
<link rel="stylesheet" href="/css/components.css">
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
for (let i = 0; i < 40; i += 1) {
    const own = i % 3 === 1;
    const message = {
        id: 'm' + i,
        type: 'user',
        userid: own ? 1 : 2,
        content: (own ? '自分: ' : '相手: ') + 'メッセージ ' + i + (i % 7 === 0 ? '\\n二行目のテキスト' : ''),
        created_at: new Date(base + i * 60000).toISOString(),
    };
    if (own && i === 37) message.read_count = 1;
    if (own && i === 34) { message.read_count = 1; message.edited_at = new Date(base + i * 60000 + 1000).toISOString(); }
    initial.push(message);
}
const users = {
    1: { id: 1, name: 'Me', scid: 'me', icon_data: null },
    2: { id: 2, name: 'Other', scid: 'other', icon_data: null },
};
const params = new URLSearchParams(location.search);
const mediaFixture = params.has('mediaAuto');
const mediaCalls = [];
const metaFor = id=>({kind:id.startsWith('v')?'video':id.startsWith('a')?'audio':'file',name:id+'.fixture',mime:id.startsWith('v')?'video/mp4':id.startsWith('a')?'audio/mpeg':'application/octet-stream'});
if (mediaFixture) {
    const attachment = id=>({id,type:'application/octet-stream',name:'encrypted.nye',e2e:{kv:1}});
    initial[0].attachments=[attachment('v-offscreen')];
    initial[39].attachments=[attachment('v-visible'),attachment('a-visible'),attachment('file-visible')];
}
globalThis.__mediaCalls=mediaCalls;
const initialGate = location.search === '?holdInitial'
    ? new Promise(resolve => { globalThis.__releaseInitial = resolve; }) : Promise.resolve();
const api = {
    getConversation: async () => { await initialGate; return ({ dm: [{ id: 'd1', member: [1, 2], is_accepted: true, is_pending: false, post: initial, has_more_messages: false }], members: [] }); },
    getCallState: async () => ({ active: false }),
    markRead: async () => ({}),
    decryptMessage: async () => null,
    getPreferences: async () => ({}),
    decryptAttachmentMeta: async (_dm, att) => metaFor(att.id),
    decryptAttachment: async (_dm, att) => {
        mediaCalls.push(att.id);
        if(att.id==='v-visible' && params.has('fail')) return null;
        if(att.id==='v-visible' && !params.has('saver')) await new Promise(resolve=>{globalThis.__releaseMedia=resolve;});
        const meta=metaFor(att.id);
        return {url:URL.createObjectURL(new Blob(['fixture'],{type:meta.mime})),meta,objectUrl:true};
    },
    setPreferences: async () => ({}),
};
const thread = mountThread(document.getElementById('host'), {
    dm: { id: 'd1', member: [1, 2], is_accepted: true, is_pending: false },
    dmId: 'd1',
    currentUser: { id: 1, name: 'Me', settings:{data_saver:params.has('saver')} },
    getUser: (id) => users[Number(id)] || null,
    api,
    handlers: { onToast() {}, onRead() {} },
    storage: null,
    renderMarkdown: (text) => '<p>' + String(text).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c])) + '</p>',
});
globalThis.__thread = thread;
globalThis.__initial = initial;
const waitReady = () => new Promise((resolve) => {
    let tries = 0;
    const tick = () => {
        const sc = document.querySelector('.mcs-msg-scroller');
        if (sc && document.querySelector('.mcs-msg-row') && sc.scrollTop > 0) resolve();
        else if (tries > 200) resolve();
        else { tries += 1; setTimeout(tick, 30); }
    };
    tick();
});
await waitReady();
globalThis.__harnessReady = true;
`;

async function routeThreadFixture(page) {
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fixture });
        if (url.pathname === '/fixture.mjs') return route.fulfill({ contentType: 'text/javascript', body: script });
        if (!/^\/(?:css\/[a-zA-Z0-9_.-]+\.css|js\/[a-zA-Z0-9_./-]+\.js|langs\/ja\.json)$/.test(url.pathname)) {
            return route.fulfill({ status: 404, body: '' });
        }
        const body = await readFile(new URL('..' + url.pathname, import.meta.url));
        const contentType = url.pathname.endsWith('.css') ? 'text/css' : url.pathname.endsWith('.json') ? 'application/json' : 'text/javascript';
        return route.fulfill({ contentType, body });
    });
}

test('DM会話: 新着・更新で勝手に最下部へ飛ばず、最下部にいるときだけ追従する', { skip: !deps, timeout: 120_000 }, async (t) => {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: chromiumPath,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => { errors.push(error.message); t.diagnostic('pageerror: ' + (error.stack || error.message)); });
    await routeThreadFixture(page);
    await page.goto(origin + '?holdInitial');
    const loading = page.locator('.mcs-msg-topstatus > .spinner');
    await loading.waitFor({ state: 'visible' });
    assert.deepEqual(await loading.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return [getComputedStyle(el).borderRadius, rect.width > 0 && Math.abs(rect.width - rect.height) < 1,
            el.getAttribute('aria-hidden'), el.nextElementSibling?.getBoundingClientRect().width <= 1,
            el.parentElement.getAttribute('role')];
    }), ['50%', true, 'true', true, 'status']);
    await page.evaluate(() => globalThis.__releaseInitial());
    await page.waitForFunction(() => globalThis.__harnessReady, null, { timeout: 30_000 });
    assert.equal(await loading.count(), 0);

    const state = () => page.evaluate(() => {
        const sc = document.querySelector('.mcs-msg-scroller');
        return {
            st: sc.scrollTop,
            gap: sc.scrollHeight - sc.scrollTop - sc.clientHeight,
            max: sc.scrollHeight - sc.clientHeight,
            rows: document.querySelectorAll('.mcs-msg-row').length,
            pillHidden: document.querySelector('.mcs-msg-newpill')?.hidden,
        };
    });
    const realtime = (event) => page.evaluate((payload) => globalThis.__thread.applyRealtime(payload), event);
    const setScroll = (delta) => page.evaluate((d) => { const sc = document.querySelector('.mcs-msg-scroller'); sc.scrollTop = d == null ? sc.scrollHeight : sc.scrollHeight - sc.clientHeight - d; }, delta);

    const atBottom = await state();
    assert.ok(Math.abs(atBottom.gap) <= 1, `initial position is bottom (gap=${atBottom.gap})`);

    // 1. 40px 上へスクロールした状態で新着が来ても最下部へ飛ばない。
    await setScroll(40);
    await page.waitForTimeout(350);
    const before40 = await state();
    assert.ok(before40.gap > 20, `gap≈40 after scrolling up (${before40.gap})`);
    let seq = 0;
    const pushNew = (content) => realtime({
        type: 'dm_message',
        dm_id: 'd1',
        sender: { id: 2, name: 'Other' },
        message: { id: 'new-' + (++seq), type: 'user', userid: 2, content, created_at: new Date().toISOString() },
    });
    await pushNew('新着1');
    await page.waitForTimeout(450);
    const after40 = await state();
    assert.ok(after40.gap > 50, `scrolled up 40px must not jump to bottom (st ${before40.st} -> ${after40.st}, gap ${after40.gap})`);
    assert.ok(after40.st - before40.st < 60, `view must not scroll far on new message (st ${before40.st} -> ${after40.st})`);
    assert.ok(after40.gap >= before40.gap, 'new message extends below without moving the view');

    // 2. 70px 上へスクロールした状態で新着が来ても飛ばない（計測の小さな揺れでも再び吸着しない）。
    await setScroll(70);
    await page.waitForTimeout(350);
    const before70 = await state();
    await pushNew('新着2');
    await page.waitForTimeout(450);
    const after70 = await state();
    assert.ok(after70.gap > 60, `scrolled up 70px must not jump to bottom (st ${before70.st} -> ${after70.st}, gap ${after70.gap})`);
    assert.ok(after70.st - before70.st < 60, `view must not scroll far on new message (st ${before70.st} -> ${after70.st})`);

    // 3. 200px 上へスクロールした状態で、編集・リアクション・既読の差分が来ても飛ばない。
    await setScroll(200);
    await page.waitForTimeout(350);
    const before200 = await state();
    const visibleKey = await page.evaluate(() => {
        const sc = document.querySelector('.mcs-msg-scroller');
        const scRect = sc.getBoundingClientRect();
        const rows = [...document.querySelectorAll('.mcs-msg-row')];
        const hit = rows.find((row) => { const r = row.getBoundingClientRect(); return r.top >= scRect.top && r.bottom <= scRect.bottom; });
        return hit?.dataset.key || null;
    });
    assert.ok(visibleKey, 'visible message exists at scrolled position');
    await realtime({ type: 'dm_message_edited', dm_id: 'd1', message: { ...(await page.evaluate((key) => globalThis.__initial.find((m) => m.id === key), visibleKey)), content: '編集された長いメッセージ '.repeat(6), edited_at: new Date().toISOString() } });
    await page.waitForTimeout(450);
    await realtime({ type: 'dm_message_reaction', dm_id: 'd1', message_id: visibleKey, reactions: [
        { emoji: '👍', users: [1, 2] }, { emoji: '👍', users: ['2', 3] },
    ] });
    const counts = page.locator('.mcs-msg-row[data-key="' + visibleKey + '"] .mcs-msg-reaction-count');
    await counts.first().waitFor({ state: 'attached' });
    assert.deepEqual(await counts.allTextContents(), ['3']);
    await page.waitForTimeout(450);
    await realtime({ type: 'dm_read', dm_id: 'd1', reader_id: 2 });
    await page.waitForTimeout(450);
    const afterUpdates = await state();
    assert.ok(afterUpdates.gap > 100, `updates while scrolled up must not pin to bottom (gap=${afterUpdates.gap})`);
    assert.ok(afterUpdates.st <= before200.st + 200, 'view stays near where the user scrolled');

    // 4. タッチドラッグで上へ動かした後に新着が来ても飛ばない。
    const cdp = await context.newCDPSession(page);
    const drag = async (x, y1, y2, steps = 10) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y1 }] });
        for (let i = 1; i <= steps; i += 1) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y1 + (y2 - y1) * i / steps }] });
            await new Promise((r) => setTimeout(r, 16));
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await setScroll(null);
    await page.waitForTimeout(400);
    await drag(195, 360, 500, 12);
    await page.waitForTimeout(700);
    const beforeTouch = await state();
    assert.ok(beforeTouch.gap > 20, `touch drag moved up from bottom (gap=${beforeTouch.gap})`);
    await pushNew('新着3');
    await page.waitForTimeout(450);
    const afterTouch = await state();
    assert.ok(afterTouch.gap > 20, `touch-scrolled view must not jump on new message (st ${beforeTouch.st} -> ${afterTouch.st}, gap ${afterTouch.gap})`);
    assert.ok(afterTouch.st - beforeTouch.st < 60, `view must not scroll far on new message (st ${beforeTouch.st} -> ${afterTouch.st})`);

    // 5. 高さ変化（入力欄リサイズ相当）でも最下部へ飛ばない。
    await page.evaluate(() => { document.getElementById('host').style.height = '640px'; });
    await page.waitForTimeout(500);
    const afterResize = await state();
    assert.ok(afterResize.gap > 100, `resize while scrolled up must not pin to bottom (gap=${afterResize.gap})`);
    await page.evaluate(() => { document.getElementById('host').style.height = ''; });
    await page.waitForTimeout(300);

    // 6. 最後まで戻れば、新着に追従する。
    await setScroll(null);
    await page.waitForTimeout(400);
    const beforeFollow = await state();
    assert.ok(beforeFollow.gap <= 1, 'manually returned to bottom');
    await pushNew('新着4');
    await page.waitForTimeout(450);
    const afterFollow = await state();
    assert.ok(afterFollow.gap <= 1, `new message follows when at bottom (gap=${afterFollow.gap})`);

    // 7. 最下部から少し上へ動かしただけの状態でも飛ばない。
    await drag(195, 360, 420, 8);
    await page.waitForTimeout(700);
    const beforeSmall = await state();
    await pushNew('新着5');
    await page.waitForTimeout(450);
    const afterSmall = await state();
    if (beforeSmall.gap > 4) {
        assert.ok(afterSmall.gap > 4, `small scroll-up must not jump to bottom (gap ${beforeSmall.gap} -> ${afterSmall.gap})`);
        assert.ok(afterSmall.st - beforeSmall.st < 60, `view must not scroll far on new message (st ${beforeSmall.st} -> ${afterSmall.st})`);
    }

    assert.deepEqual(errors, []);
});

test('メッセージ行の … ボタンは吹き出し本体の縦中央に揃う', { skip: !deps, timeout: 120_000 }, async (t) => {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: chromiumPath,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await routeThreadFixture(page);
    await page.goto(origin);
    await page.waitForFunction(() => globalThis.__harnessReady, null, { timeout: 30_000 });
    // 画面内のすべての行（自分・相手、既読あり/なし、1行/複数行）を順に確認する。
    const results = await page.evaluate(async () => {
        const sc = document.querySelector('.mcs-msg-scroller');
        const out = [];
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const keys = [...document.querySelectorAll('.mcs-msg-row')].map((row) => row.dataset.key);
        for (let pos = 0; pos <= sc.scrollHeight - sc.clientHeight; pos += 240) {
            sc.scrollTop = pos;
            sc.dispatchEvent(new Event('scroll'));
            await sleep(80);
            for (const row of document.querySelectorAll('.mcs-msg-row')) {
                const key = row.dataset.key;
                if (out.some((item) => item.key === key)) continue;
                const more = row.querySelector('.mcs-msg-more');
                const bubble = row.querySelector('.mcs-msg-bubble');
                if (!more || !bubble) continue;
                const mr = more.getBoundingClientRect();
                const br = bubble.getBoundingClientRect();
                const foot = row.querySelector('.mcs-msg-foot');
                out.push({
                    key,
                    own: row.classList.contains('is-own'),
                    hasFoot: Boolean(foot),
                    lines: br.height > 46 ? 'multi' : 'single',
                    diff: Math.abs((mr.top + mr.bottom) / 2 - (br.top + br.bottom) / 2),
                });
            }
        }
        return out;
    });
    assert.ok(results.length > 0, 'measured message rows');
    const bad = results.filter((item) => item.diff > 1);
    assert.deepEqual(bad, [], `… center must match bubble center within 1px: ${JSON.stringify(bad.slice(0, 5))}`);
    const ownWithFoot = results.filter((item) => item.own && item.hasFoot);
    assert.ok(ownWithFoot.length > 0, 'own message with 既読 label was measured');
    const received = results.filter((item) => !item.own);
    assert.ok(received.length > 0, 'received messages were measured');
});

for (const [engine, mobile] of [['webkit', true], ['webkit', false], ['chromium', true]]) {
    test(`DM editor focus uses readable WebKit touch input without changing desktop/Chromium: ${engine} mobile=${mobile}`, {
        skip: !deps || (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH),
        timeout: 60_000,
    }, async t => {
        const {[engine]: browserType} = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
        const browser = await browserType.launch(engine === 'webkit'
            ? {executablePath: process.env.NYAITTER_WEBKIT_PATH}
            : {executablePath: chromiumPath, args: ['--no-sandbox', '--disable-dev-shm-usage']});
        t.after(() => browser.close());
        const context = await browser.newContext({viewport: mobile ? {width:390,height:844} : {width:1100,height:800}, isMobile:mobile, hasTouch:mobile, deviceScaleFactor:2});
        const page = await context.newPage();
        await routeThreadFixture(page);
        await page.goto(origin);
        await page.waitForFunction(() => globalThis.__harnessReady);
        const input = page.locator('.mcs-msg-composer textarea[data-role="input"]');
        await input.waitFor();
        const before = await input.evaluate(el => ({
            font: parseFloat(getComputedStyle(el).fontSize),
            viewport: visualViewport.scale,
            width: el.getBoundingClientRect().width,
            send: document.querySelector('.mcs-msg-send').getBoundingClientRect().right,
            viewWidth: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
        }));
        console.log('DM input before focus', engine, mobile, before);
        if (!mobile) {
            // Negative control for the CSS media gate, independent of desktop focus handling.
            assert.ok(Math.abs(before.font - 12.16) < .1, 'desktop typography must stay unchanged');
            return;
        }
        await input.evaluate(el=>el.addEventListener('focus',()=> {
            window.__dmFocusFont = parseFloat(getComputedStyle(el).fontSize);
        }, {once:true}));
        await input.tap();
        await page.waitForFunction(()=>Number.isFinite(window.__dmFocusFont),null,{timeout:5000});
        // The first focus upgrades the plain textarea to the lazy Nyarkdown
        // editor; measure the actual new active input, not a detached textarea.
        await page.waitForFunction(()=>!document.querySelector('.mcs-msg-editor')?.classList.contains('is-plain-textarea'));
        const after = await page.locator('.mcs-msg-editor [data-role="input"]').evaluate(el => ({
            focusFont: window.__dmFocusFont,
            font: parseFloat(getComputedStyle(el).fontSize),
            viewport: visualViewport.scale,
            send: document.querySelector('.mcs-msg-send').getBoundingClientRect().right,
            viewWidth: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
            meta: document.querySelector('meta[name=viewport]').content,
        }));
        console.log('DM input after focus', engine, mobile, after);
        assert.equal(after.focusFont, before.font, 'minimum font size is active at the focus event');
        assert.equal(after.font, before.font, 'minimum applies before focus, no font jump');
        if (engine === 'webkit' && mobile) assert.ok(before.font >= 16, `focus auto-zoom risk: ${before.font}px`);
        else assert.ok(Math.abs(before.font - 12.16) < .1, 'non-WebKit typography must stay unchanged');
        assert.equal(after.viewport, before.viewport);
        assert.ok(after.send <= after.viewWidth + 1 && after.scrollWidth <= before.scrollWidth + 1, JSON.stringify(after));
        assert.ok(!/maximum-scale|user-scalable/i.test(after.meta), 'manual zoom remains available');
    });
}

for (const engine of ['chromium','webkit']) {
    for (const mode of ['normal','saver','fail']) {
        test(`${engine} encrypted DM media ${mode}: visible auto load, explicit saver/retry, no arbitrary files`, {
            skip: !deps || (engine==='webkit' && !process.env.NYAITTER_WEBKIT_PATH),timeout:60000,
        }, async t=>{
            const {[engine]:browserType}=await import(pathToFileURL(join(deps,'playwright-core/index.mjs')));
            const browser=await browserType.launch(engine==='webkit'?{executablePath:process.env.NYAITTER_WEBKIT_PATH}:{
                executablePath:chromiumPath,args:['--no-sandbox','--disable-dev-shm-usage']});
            t.after(()=>browser.close());
            const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
            await routeThreadFixture(page);
            await page.goto(origin+'?mediaAuto'+(mode==='normal'?'':'&'+mode));
            await page.waitForFunction(()=>window.__harnessReady);
            const video=page.locator('.mcs-msg-att[data-att-id="v-visible"][data-kind="video"]');
            const audio=page.locator('.mcs-msg-att[data-att-id="a-visible"][data-kind="audio"]');
            const calls=()=>page.evaluate(()=>window.__mediaCalls.slice());
            await video.waitFor({state:'visible'});
            if(mode==='saver'){
                await video.locator('[data-msg-action="load-media"]').waitFor();
                assert.deepEqual(await calls(),[]);
                await video.locator('[data-msg-action="load-media"]').click();
                await video.locator('video').waitFor();
                assert.deepEqual(await calls(),['v-visible']);
                assert.equal(await audio.locator('audio').count(),0);
            }else if(mode==='fail'){
                await video.locator('[data-msg-action="load-media"]').waitFor();
                await audio.locator('audio').waitFor();
                await page.waitForTimeout(350);
                assert.deepEqual(await calls(),['v-visible','a-visible']);
                await video.locator('[data-msg-action="load-media"]').click();
                await page.waitForFunction(()=>window.__mediaCalls.filter(id=>id==='v-visible').length===2);
                await page.waitForTimeout(200);
                assert.deepEqual(await calls(),['v-visible','a-visible','v-visible']);
            }else{
                await page.waitForFunction(()=>typeof window.__releaseMedia==='function',null,{timeout:5000});
                assert.deepEqual(await calls(),['v-visible'],'only one visible encrypted media download at a time');
                assert.equal(await video.locator('[data-msg-action="load-media"]').count(),0);
                await page.evaluate(()=>window.__releaseMedia());
                await video.locator('video').waitFor();
                await audio.locator('audio').waitFor();
                assert.deepEqual(await calls(),['v-visible','a-visible']);
                assert.equal(await video.locator('video').evaluate(v=>v.controls&&v.paused),true);
                assert.equal(await audio.locator('audio').evaluate(v=>v.controls&&v.paused),true);
            }
            assert.equal((await calls()).includes('file-visible'),false);
            assert.equal((await calls()).includes('v-offscreen'),false);
            assert.equal(await video.locator('[data-msg-action="download-attachment"]').count(),1);
            if(mode==='normal'){
                await page.locator('.mcs-msg-scroller').evaluate(sc=>{sc.scrollTop=0;sc.dispatchEvent(new Event('scroll'));});
                const earlier=page.locator('.mcs-msg-att[data-att-id="v-offscreen"] video');
                await earlier.waitFor({state:'visible'});
                assert.deepEqual(await calls(),['v-visible','a-visible','v-offscreen']);
            }
        });
    }
}
