import { createDraftFixture } from './support/client-harness.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://127.0.0.1:18496';
const viewer = { id: 17, name: 'Viewer', handle_id: 'viewer', settings: {} };
const author = { id: 18, name: 'Author', handle_id: 'author' };
const posts = [1, 2, 3, 4].map(id => ({ id, content: 'Post ' + id, author, created_at: '2026-12-27T00:00:00Z' }));
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };

async function openClient(t, theme) {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
        locale: 'ja', serviceWorkers: 'block', colorScheme: theme,
    });
    page.setDefaultTimeout(10_000);
    const errors = [];
    const draftFixture=createDraftFixture();
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        const path = url.pathname;
        if (!path.startsWith('/fixture-api/')) {
            const file = path === '/' ? 'index.html' : path.slice(1);
            if (file === 'manifest.json') {
                const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
                return route.fulfill({ json: { ...manifest, api_url: '/fixture-api', client_nap: 'fixture/client' } });
            }
            try {
                const body = await readFile(new URL('../' + file, import.meta.url));
                return route.fulfill({ contentType: mime[extname(file)] || 'application/octet-stream', body });
            } catch {
                return route.fulfill({ status: 404, body: '' });
            }
        }
        const api = path.slice('/fixture-api'.length);
        if(await draftFixture.handle({api,url,route}))return;
        let json = {};
        if(api==='/uploads/prepare')json={key:'attachments/17/note.txt',id:'attachments/17/note.txt'};
        if(api.startsWith('/uploads/')&&route.request().method()==='PUT')json={key:'attachments/17/note.txt',id:'attachments/17/note.txt'};
        if (api === '/status') json = { client_limits: {}, client_config: {} };
        if (api === '/auth/me') json = { user: viewer };
        if (api === '/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
        if (api === '/posts/page') json = { posts, context: { users: [author] }, has_more: false };
        return route.fulfill({ json });
    });
    await page.goto(origin + '/');
    await page.waitForSelector('#left-nav');
    await page.waitForTimeout(2000);
    return { page, errors };
}

async function swipeUp(page, stableDock = null) {
    const nav = stableDock || await page.locator('#left-nav').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const x = nav.x + nav.width / 2;
    const y = nav.y + nav.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 15 }] });
        await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
}

function startSampler(page) {
    return page.evaluate(() => {
        window.__samples = [];
        window.__sampling = true;
        const nav = document.getElementById('left-nav');
        const tick = () => {
            if (!window.__sampling) return;
            const rect = nav.getBoundingClientRect();
            const style = getComputedStyle(nav);
            const host = nav.querySelector(':scope > .modern-dock-composer');
            const items = nav.querySelector('#nav-menu-top');
            const itemStyle = items ? getComputedStyle(items) : null;
            window.__samples.push({
                t: performance.now(),
                cls: document.documentElement.className,
                top: rect.top, bottom: rect.bottom, height: rect.height,
                radius: parseFloat(style.borderTopLeftRadius),
                composer: host && getComputedStyle(host).display !== 'none' ? Number(getComputedStyle(host).opacity) : null,
                items: itemStyle && itemStyle.display !== 'none' ? Number(itemStyle.opacity) : 0,
            });
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });
}

function stopSampler(page) {
    return page.evaluate(() => { window.__sampling = false; return window.__samples; });
}

// 連続するフレームの間で、形が飛んだり逆走したりしないことを確かめる。
function assertContinuous(samples, label) {
    const frames = samples.filter(s => s.cls.includes('modern-dock-composer'));
    assert.ok(frames.length > 8, `${label}: sampled ${frames.length} animation frames`);
    let worstTop = 0;
    let worstHeight = 0;
    for (let i = 1; i < samples.length; i++) {
        const a = samples[i - 1];
        const b = samples[i];
        // 混み合って描画が飛んだフレームは、その分だけ大きく動いて見える。
        // 1フレーム（約16.7ms）あたりの移動量に直して比べる。
        const frames = Math.max(1, (b.t - a.t) / 16.7);
        worstTop = Math.max(worstTop, Math.abs(b.top - a.top) / frames);
        worstHeight = Math.max(worstHeight, Math.abs(b.height - a.height) / frames);
    }
    assert.ok(worstTop < 32, `${label}: top jumped ${worstTop.toFixed(2)}px per frame`);
    assert.ok(worstHeight < 32, `${label}: height jumped ${worstHeight.toFixed(2)}px per frame`);
    return frames;
}

for (const theme of ['light', 'dark']) {
    test(`Quick Post morphs continuously to and from the mobile dock (${theme})`, async t => {
        const { page, errors } = await openClient(t, theme);
        const dock = await page.locator('#left-nav').boundingBox();

        await startSampler(page);
        await swipeUp(page);
        await page.waitForFunction(() => document.documentElement.classList.contains('modern-dock-composer-open')
            && !document.documentElement.classList.contains('modern-dock-composer-animating'));
        await page.waitForTimeout(150);
        const openSamples = await stopSampler(page);
        const openFrames = assertContinuous(openSamples, `${theme} open`);
        // 開く途中で、持ち上げた位置から下へ落ちてから広がることはない。
        const liftTop = Math.min(...openSamples.map(s => s.top));
        assert.ok(openFrames.every(s => s.top <= dock.y + 0.6), `${theme} open: panel dropped below the dock`);
        assert.ok(liftTop < dock.y, `${theme} open: swipe lift missing`);
        const composerShown = openFrames.filter(s => s.composer !== null).map(s => s.composer);
        assert.ok(composerShown.some(v => v > 0.05 && v < 0.95), `${theme} open: composer content did not fade in`);
        const opened = await page.locator('#left-nav').boundingBox();
        assert.ok(opened.height > dock.height + 40, 'composer expanded');

        // 入力できる。
        const editor = page.locator('.modern-dock-composer [contenteditable="true"]').first();
        await editor.click();
        await page.keyboard.insertText('テスト');
        assert.match(await editor.innerText(), /テスト/);

        const tap = await page.locator('.modern-dock-composer .modal-close-btn')
            .evaluate(el => getComputedStyle(el).webkitTapHighlightColor);
        assert.match(tap, /rgba\(0, 0, 0, 0\)|transparent/, `tap highlight ${tap}`);

        await startSampler(page);
        await page.evaluate(() => document.querySelector('.modern-dock-composer .modal-close-btn').click());
        await page.waitForFunction(() => !document.querySelector('.modern-dock-composer')
            && !document.documentElement.className.includes('modern-dock-composer'));
        await page.waitForTimeout(150);
        const closeSamples = await stopSampler(page);
        const closeFrames = assertContinuous(closeSamples, `${theme} close`);
        const fading = closeFrames.filter(s => s.composer !== null).map(s => s.composer);
        assert.ok(fading.some(v => v > 0.05 && v < 0.95), `${theme} close: composer content cut out instead of fading`);
        const appearing = closeFrames.filter(s => s.cls.includes('modern-dock-composer-animating')).map(s => s.items);
        assert.ok(appearing.some(v => v > 0.05 && v < 0.95), `${theme} close: dock items did not fade in during the morph`);
        const radii = closeFrames.filter(s => s.cls.includes('modern-dock-composer-animating')).map(s => Math.min(s.radius, s.height / 2));
        assert.ok(Math.max(...radii) - Math.min(...radii) > 3, `${theme} close: corner radius did not morph`);
        // 縮みきった形と、閉じ終わったドックの形が一致する。
        const lastMorph = [...closeFrames].reverse().find(s => s.cls.includes('modern-dock-composer-animating'));
        const closed = await page.locator('#left-nav').boundingBox();
        assert.ok(Math.abs(lastMorph.height - closed.height) < 0.2, `${theme} close: height snapped by ${(lastMorph.height - closed.height).toFixed(2)}px`);
        assert.ok(Math.abs(lastMorph.top - closed.y) < 0.2, `${theme} close: top snapped`);
        assert.ok(Math.abs(closed.height - dock.height) < 0.2 && Math.abs(closed.y - dock.y) < 0.2, 'dock restored');

        // 閉じている途中で開き直しても、エディタが開いた状態で止まる。
        await swipeUp(page);
        await page.waitForFunction(() => document.documentElement.classList.contains('modern-dock-composer-open')
            && !document.documentElement.classList.contains('modern-dock-composer-animating'));
        // Hold the actual animation at its middle pose until a trusted touch
        // arrives. A wall-clock delay can accidentally start after close
        // completed on a busy runner, never exercising reversal at all.
        await page.evaluate(() => {
            const nav = document.getElementById('left-nav');
            document.querySelector('.modern-dock-composer .modal-close-btn').click();
            const animations = nav.getAnimations({ subtree: true });
            for (const animation of animations) {
                animation.pause();
                animation.currentTime = 110;
            }
            document.addEventListener('touchstart', event => {
                window.__dockReversalStart = {
                    closing: document.documentElement.classList.contains('modern-dock-composer-closing'),
                    inside: nav.contains(event.target), trusted: event.isTrusted,
                    height: nav.getBoundingClientRect().height, t: performance.now(),
                };
                for (const animation of animations) animation.play();
            }, { capture: true, once: true });
        });
        await swipeUp(page, dock);
        const reversalStart = await page.evaluate(() => window.__dockReversalStart);
        assert.ok(reversalStart?.closing && reversalStart.inside && reversalStart.trusted,
            `${theme}: expected trusted press during close, got ${JSON.stringify(reversalStart)}`);
        await page.waitForTimeout(900);
        const reopened = await page.evaluate(() => ({
            open: document.documentElement.classList.contains('modern-dock-composer-open'),
            animating: document.documentElement.classList.contains('modern-dock-composer-animating'),
            host: Boolean(document.querySelector('.modern-dock-composer .post-form')),
            height: document.getElementById('left-nav').getBoundingClientRect().height,
            inline: document.getElementById('left-nav').getAttribute('style') || '',
            inlineHeight: document.getElementById('left-nav').style.height,
        }));
        assert.ok(reopened.open && reopened.host, `${theme}: reopen mid-close failed ${JSON.stringify(reopened)}`);
        assert.ok(!reopened.animating, `${theme}: reopen left the morph unfinished`);
        assert.ok(reopened.height > dock.height + 40, `${theme}: reopen did not expand`);
        assert.equal(reopened.inlineHeight, '', `${theme}: inline height left behind ${reopened.inline}`);

        await page.evaluate(() => document.querySelector('.modern-dock-composer .modal-close-btn').click());
        await page.waitForFunction(() => !document.querySelector('.modern-dock-composer'));
        await swipeUp(page);
        await page.waitForFunction(() => document.documentElement.classList.contains('modern-dock-composer-open')
            && !document.documentElement.classList.contains('modern-dock-composer-animating'));
        assert.ok(await page.locator('.modern-dock-composer .post-form').count(), `${theme}: reopen after close failed`);
        assert.deepEqual(errors, []);
    });
}

test('quick editor promotes the live composer by swiping its editor body', { skip: !deps }, async t => {
    const { page, errors } = await openClient(t, 'light');
    assert.equal(await page.locator('#main-screen .post-form').count(), 0);
    await swipeUp(page);
    await page.waitForFunction(() => document.documentElement.classList.contains('modern-dock-composer-open')
        && !document.documentElement.classList.contains('modern-dock-composer-animating'));
    const quick = page.locator('.modern-dock-composer');
    const editor = quick.locator('#post-content');
    await editor.click();
    await page.keyboard.insertText('引き継ぐ内容');
    const chosen = quick.locator('#file-input');
    await chosen.setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('attachment') });
    await quick.locator('.file-preview-container').getByText('note.txt', { exact: false }).first().waitFor();
    await quick.locator('.post-lock-button').click();
    await editor.evaluate(el => { el.dataset.testIdentity = 'same-node'; });
    await page.evaluate(() => {
        window.__composerFrames = [];
        window.__recordComposer = true;
        const tick = () => {
            if (!window.__recordComposer) return;
            const overlay = document.getElementById('post-modal');
            const content = overlay.querySelector('.modal-content');
            if (!overlay.classList.contains('hidden')) {
                const r = content.getBoundingClientRect();
                window.__composerFrames.push({ time: performance.now(), x: r.x, y: r.y, height: r.height, width: r.width, opacity: Number(getComputedStyle(content).opacity) });
            }
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });
    const grab = await quick.locator('.modern-dock-composer-grab').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const x = grab.x + grab.width / 2, y = grab.y + grab.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 90 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#post-modal:not(.hidden)').count(), 0);
    assert.equal(await editor.getAttribute('data-test-identity'), 'same-node');
    const bounds = await editor.boundingBox();
    const bodyX=bounds.x+bounds.width*.8, bodyY=bounds.y+bounds.height*.7;
    assert.ok(bodyY>grab.y+grab.height+30, JSON.stringify({bounds,grab}));
    const swipe = async (x, y, dx, dy, cancel = false) => {
        await cdp.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x,y}]});
        for(let i=1;i<=5;i++){
            await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/5,y:y+dy*i/5}]});
            await page.waitForTimeout(16);
        }
        await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
    };
    for(const [dx,dy,cancel] of [[-80,-10,false],[0,-30,false],[0,-90,true]]){
        await swipe(bodyX,bodyY,dx,dy,cancel);
        await page.waitForTimeout(300);
        assert.equal(await page.locator('#post-modal:not(.hidden)').count(),0);
        assert.ok(await quick.isVisible());
    }
    // Selection and attachment controls are not sheet handles.
    await editor.evaluate(el=>{ el.focus(); if(el instanceof HTMLTextAreaElement) el.setSelectionRange(0,2);
        else { const r=document.createRange();r.selectNodeContents(el);const s=getSelection();s.removeAllRanges();s.addRange(r); } });
    await swipe(bodyX,bodyY,0,-90);
    assert.equal(await page.locator('#post-modal:not(.hidden)').count(),0);
    await editor.evaluate(el=>{ if(el instanceof HTMLTextAreaElement) el.setSelectionRange(el.value.length,el.value.length);
        else getSelection().collapse(el,el.childNodes.length); });
    // Clear measurement of the rejected gestures before measuring accepted promotion.
    await page.evaluate(()=>{window.__composerFrames=[];});
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x:bodyX, y:bodyY }] });
    for (let i = 1; i <= 6; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x:bodyX, y: bodyY - i * 15 }] });
        await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    const modal = page.locator('#post-modal:not(.hidden)');
    await modal.waitFor();
    await quick.waitFor({ state: 'detached' });
    assert.match(await modal.locator('#post-content').innerText(), /引き継ぐ内容/);
    assert.equal(await modal.locator('#post-content').getAttribute('data-test-identity'), 'same-node');
    assert.equal(await modal.locator('#file-input').evaluate(input => input.files[0].name), 'note.txt');
    assert.equal(await modal.locator('.post-lock-button').evaluate(el => el.classList.contains('active')), true);
    await page.waitForFunction(() => !document.documentElement.classList.contains('modern-dock-composer-open'));
    await page.waitForFunction(() => !document.getElementById('post-modal').classList.contains('modal-animate-enter'));
    await page.waitForTimeout(50);
    const frames = await page.evaluate(() => { window.__recordComposer = false; return window.__composerFrames; });
    assert.ok(frames.length >= 5, JSON.stringify(frames));
    assert.ok(frames[0].height < 650, JSON.stringify(frames.slice(0, 3)));
    assert.ok(frames[0].height > 120, JSON.stringify(frames.slice(0, 3)));
    for (let i = 1; i < frames.length; i++) {
        assert.ok(frames[i].height >= frames[i-1].height - 1, JSON.stringify(frames));
        assert.ok(frames[i].opacity >= 0.99, JSON.stringify(frames[i]));
    }
    assert.ok(Math.abs(frames.at(-1).height - 844) < 1, JSON.stringify(frames.at(-1)));
    if (process.env.NYAITTER_CAPTURE_EDITOR) await page.screenshot({ path: process.env.NYAITTER_CAPTURE_EDITOR });
    const modalBounds = await modal.boundingBox();
    assert.equal(Math.round(modalBounds.width), 390);
    assert.equal(Math.round(modalBounds.height), 844);
    const submit = await modal.locator('#post-submit-button').boundingBox();
    const tools = await modal.locator('.post-form-tools-row').boundingBox();
    assert.ok(tools.y > 740 && submit.y >= tools.y && submit.y+submit.height <= tools.y+tools.height && submit.x >= tools.x+tools.width, JSON.stringify({ submit, tools }));
    const row = await modal.locator('.post-composer-header > .post-composer-options').evaluate(el=>{
        const buttons=[...el.querySelectorAll('button')].filter(b=>b.getClientRects().length);
        const r=el.getBoundingClientRect(), header=el.parentElement;
        const close=header.querySelector('.modal-close-btn').getBoundingClientRect(), submit=header.closest('.post-form').querySelector('#post-submit-button').getBoundingClientRect();
        return {position:getComputedStyle(el).position,inlinePosition:el.style.position,layout:buttons.map(b=>b.getBoundingClientRect().top-r.top),scroll:el.scrollWidth,client:el.clientWidth,top:r.top,left:r.left,right:r.right,closeRight:close.right,submitLeft:submit.left};
    });
    assert.equal(row.position,'static',JSON.stringify(row));
    assert.equal(row.inlinePosition,'');
    assert.ok(row.layout.length>=5 && row.layout.every(y=>Math.abs(y-row.layout[0])<1 && y>=0),JSON.stringify(row));
    assert.ok(row.scroll>=row.client && row.top<60 && row.left>=row.closeRight && row.right<=390,JSON.stringify(row));
    const writing=await modal.locator('.post-form-tools-row button:visible').evaluateAll(nodes=>nodes.map(b=>['attachment-button','emoji-pic-button','markdown-preview-button','nyaitter-ime-button','markdown-decoration-button'].find(role=>b.classList.contains(role))));
    assert.deepEqual(writing,['attachment-button','emoji-pic-button','markdown-preview-button','nyaitter-ime-button','markdown-decoration-button']);
    await modal.locator('.modal-close-btn').click();
    await modal.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#main-screen .post-form').count(), 0);
    assert.deepEqual(errors, []);
});
