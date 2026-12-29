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
        let json = {};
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

async function swipeUp(page, { interruptClose = false } = {}) {
    const nav = await page.locator('#left-nav').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const x = nav.x + nav.width / 2;
    const y = nav.y + (interruptClose ? nav.height - 12 : nav.height / 2);
    try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (const distance of interruptClose ? [48] : [15, 30, 45, 60, 75, 90]) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - distance }] });
            if (!interruptClose) await page.waitForTimeout(16);
        }
        if (interruptClose) {
            assert.ok(await page.evaluate(() => {
                const classes = document.documentElement.classList;
                return classes.contains('modern-dock-composer-closing')
                    && classes.contains('modern-dock-composer-animating');
            }),
                'the closing morph was still running when the finger was lifted');
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
        await cdp.detach();
    }
}

function sampleGlass(nav) {
    return nav.evaluate(element => ({
        id: element.dataset.modernGlass,
        filter: getComputedStyle(element).backdropFilter,
        size: element.dataset.modernGlassSize,
        height: Math.round(element.getBoundingClientRect().height),
    }));
}

function startSampler(page) {
    return page.evaluate(() => {
        window.__samples = [];
        window.__sampling = true;
        const nav = document.getElementById('left-nav');
        const tick = (t) => {
            if (!window.__sampling) return;
            const rect = nav.getBoundingClientRect();
            const style = getComputedStyle(nav);
            const host = nav.querySelector(':scope > .modern-dock-composer');
            const items = nav.querySelector('#nav-menu-top');
            const itemStyle = items ? getComputedStyle(items) : null;
            window.__samples.push({
                t,
                cls: document.documentElement.className,
                top: rect.top, bottom: rect.bottom, height: rect.height,
                radius: parseFloat(style.borderTopLeftRadius),
                glass: nav.dataset.modernGlass,
                backdrop: style.backdropFilter,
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

function assertGlassSettles(samples, before, after, label) {
    if (!before.id) return; // SVG の背面フィルターに非対応な Chromium では CSS のみ。
    const withoutGlass = samples.filter(s => s.backdrop === 'none');
    assert.ok(withoutGlass.length > 1, `${label}: sampled the morph without glass`);
    assert.ok(withoutGlass.every(s => s.glass === before.id), `${label}: rebuilt invisible glass`);
    assert.notEqual(after.id, before.id, `${label}: kept the map for the old shape`);
    assert.ok(after.filter.includes(`#${after.id}`), `${label}: glass did not resume`);
    const height = Number(after.size.split('x')[1]);
    assert.ok(Math.abs(height - after.height) <= 4, `${label}: map does not fit the settled shape`);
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
        // コールバックを処理した時刻ではなく、描画のタイムラインで約16.7msあたりに換算する。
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
        const nav = page.locator('#left-nav');
        const dock = await nav.boundingBox();
        const closedGlass = await sampleGlass(nav);

        await startSampler(page);
        await swipeUp(page);
        await page.waitForFunction(() => document.documentElement.classList.contains('modern-dock-composer-open')
            && !document.documentElement.classList.contains('modern-dock-composer-animating'));
        await page.waitForTimeout(150);
        const openSamples = await stopSampler(page);
        const openGlass = await sampleGlass(nav);
        assertGlassSettles(openSamples, closedGlass, openGlass, `${theme} open`);
        const openFrames = assertContinuous(openSamples, `${theme} open`);
        // 開く途中で、持ち上げた位置から下へ落ちてから広がることはない。
        const liftTop = Math.min(...openSamples.map(s => s.top));
        assert.ok(openFrames.every(s => s.top <= dock.y + 0.6), `${theme} open: panel dropped below the dock`);
        assert.ok(liftTop < dock.y, `${theme} open: swipe lift missing`);
        const composerShown = openFrames.filter(s => s.composer !== null).map(s => s.composer);
        assert.ok(composerShown.some(v => v > 0.05 && v < 0.95), `${theme} open: composer content did not fade in`);
        const opened = await nav.boundingBox();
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
        assertGlassSettles(closeSamples, openGlass, await sampleGlass(nav), `${theme} close`);
        const closeFrames = assertContinuous(closeSamples, `${theme} close`);
        const fading = closeFrames.filter(s => s.composer !== null).map(s => s.composer);
        assert.ok(fading.some(v => v > 0.05 && v < 0.95), `${theme} close: composer content cut out instead of fading`);
        const appearing = closeFrames.filter(s => s.cls.includes('modern-dock-composer-animating')).map(s => s.items);
        assert.ok(appearing.some(v => v > 0.05 && v < 0.95), `${theme} close: dock items did not fade in during the morph`);
        const radii = closeFrames.filter(s => s.cls.includes('modern-dock-composer-animating')).map(s => Math.min(s.radius, s.height / 2));
        assert.ok(Math.max(...radii) - Math.min(...radii) > 3, `${theme} close: corner radius did not morph`);
        // 縮みきった形と、閉じ終わったドックの形が一致する。
        const lastMorph = [...closeFrames].reverse().find(s => s.cls.includes('modern-dock-composer-animating'));
        const closed = await nav.boundingBox();
        assert.ok(Math.abs(lastMorph.height - closed.height) < 0.2, `${theme} close: height snapped by ${(lastMorph.height - closed.height).toFixed(2)}px`);
        assert.ok(Math.abs(lastMorph.top - closed.y) < 0.2, `${theme} close: top snapped`);
        assert.ok(Math.abs(closed.height - dock.height) < 0.2 && Math.abs(closed.y - dock.y) < 0.2, 'dock restored');

        // 閉じている途中で開き直しても、エディタが開いた状態で止まる。
        await swipeUp(page);
        await page.waitForFunction(() => document.documentElement.classList.contains('modern-dock-composer-open')
            && !document.documentElement.classList.contains('modern-dock-composer-animating'));
        const previousComposer = await nav.locator(':scope > .modern-dock-composer').elementHandle();
        await editor.click();
        await page.keyboard.insertText('途中の下書き');
        await page.evaluate(() => document.querySelector('.modern-dock-composer .modal-close-btn').click());
        await swipeUp(page, { interruptClose: true });
        await page.waitForFunction(() => document.documentElement.classList.contains('modern-dock-composer-open')
            && !document.documentElement.classList.contains('modern-dock-composer-animating')
            && !document.documentElement.classList.contains('modern-dock-composer-closing'));
        const reopened = await page.evaluate(() => ({
            open: document.documentElement.classList.contains('modern-dock-composer-open'),
            animating: document.documentElement.classList.contains('modern-dock-composer-animating'),
            host: Boolean(document.querySelector('.modern-dock-composer .post-form')),
            height: document.getElementById('left-nav').getBoundingClientRect().height,
            inline: document.getElementById('left-nav').getAttribute('style') || '',
        }));
        assert.ok(reopened.open && reopened.host, `${theme}: reopen mid-close failed ${JSON.stringify(reopened)}`);
        assert.ok(!reopened.animating, `${theme}: reopen left the morph unfinished`);
        assert.ok(reopened.height > dock.height + 40, `${theme}: reopen did not expand`);
        assert.equal(reopened.inline.includes('height'), false, `${theme}: inline height left behind`);
        assert.ok(await previousComposer.evaluate(el => el === document.querySelector('#left-nav > .modern-dock-composer')),
            `${theme}: reopened a new composer instead of interrupting the close`);
        assert.match(await editor.innerText(), /途中の下書き/);
        await editor.click();
        await page.keyboard.insertText('続けて入力');
        assert.match(await editor.innerText(), /続けて入力/);

        await page.evaluate(() => document.querySelector('.modern-dock-composer .modal-close-btn').click());
        await page.waitForFunction(() => !document.querySelector('.modern-dock-composer'));
        await swipeUp(page);
        await page.waitForFunction(() => document.documentElement.classList.contains('modern-dock-composer-open')
            && !document.documentElement.classList.contains('modern-dock-composer-animating'));
        assert.ok(await page.locator('.modern-dock-composer .post-form').count(), `${theme}: reopen after close failed`);
        assert.deepEqual(errors, []);
    });
}
