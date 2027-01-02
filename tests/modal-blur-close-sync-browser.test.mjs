import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://127.0.0.1:18597';
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };

async function openClient(t, { reducedMotion = 'no-preference' } = {}) {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: { width: 1280, height: 860 }, locale: 'ja', serviceWorkers: 'block', reducedMotion,
    });
    page.setDefaultTimeout(8_000);
    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        const path = url.pathname;
        if (path.startsWith('/fixture-api/')) {
            let json = {};
            if (path === '/fixture-api/status') json = { client_limits: {}, client_config: {} };
            if (path === '/fixture-api/auth/me') json = { user: { id: 17, name: 'テストユーザー', handle_id: 'fixture', settings: {} } };
            if (path === '/fixture-api/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
            return route.fulfill({ json });
        }
        const file = path === '/' ? 'index.html' : path.slice(1);
        try {
            let body = await readFile(new URL('../' + file, import.meta.url));
            if (file === 'manifest.json') {
                body = JSON.stringify({ ...JSON.parse(body), api_url: '/fixture-api', client_nap: 'fixture/client' });
            }
            return route.fulfill({ contentType: mime[extname(file)] || 'application/octet-stream', body });
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            return route.fulfill({ status: 404, body: '' });
        }
    });
    await page.goto(origin + '/#home');
    await page.locator('#post-modal').waitFor({ state: 'attached' });
    await page.waitForTimeout(1500);
    return page;
}

const blurPx = (value) => {
    const match = /blur\(([\d.]+)px\)/.exec(value || '');
    return match ? Number(match[1]) : 0;
};
const alphaOf = (value) => {
    const slash = /\/\s*([\d.]+)\s*\)/.exec(value || '');
    if (slash) return Number(slash[1]);
    const rgba = /rgba?\(([^)]+)\)/.exec(value || '');
    if (!rgba) return 1;
    const parts = rgba[1].split(',').map((part) => Number(part.trim()));
    return parts.length === 4 ? parts[3] : 1;
};

test('Closing a modal releases its backdrop blur together with the close animation and stops hit-testing at once', { skip: !deps }, async t => {
    const page = await openClient(t);
    const result = await page.evaluate(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const { openPostModal, closePostModal } = await import('/js/modules/postModal.js');
        const overlay = document.getElementById('post-modal');
        const content = overlay.querySelector('.modal-content');
        const sample = () => {
            const style = getComputedStyle(overlay);
            const hit = document.elementFromPoint(6, 6);
            return {
                cls: overlay.className,
                display: style.display,
                blur: style.backdropFilter,
                bg: style.backgroundColor,
                pe: style.pointerEvents,
                peContent: getComputedStyle(content).pointerEvents,
                bodyOverflow: getComputedStyle(document.body).overflow,
                htmlOverflow: getComputedStyle(document.documentElement).overflow,
                hitInModal: overlay.contains(hit),
            };
        };
        openPostModal();
        await wait(700);
        const opened = sample();
        closePostModal();
        // 閉じる動きを途中の時刻で止めて測る。負荷で描画が遅れても同じ瞬間を見られる。
        const deadline = performance.now() + 2000;
        while (!overlay.classList.contains('modal-animate-leave') && performance.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const animations = overlay.getAnimations({ subtree: true });
        const seek = (ms) => {
            for (const animation of animations) {
                animation.pause();
                animation.currentTime = ms;
            }
        };
        const frames = [];
        for (const at of [0, 60, 120, 180, 240, 290]) {
            seek(at);
            frames.push({ at, ...sample() });
        }
        for (const animation of animations) animation.play();
        const start = performance.now();
        while (overlay.classList.contains('modal-animate-leave') && performance.now() - start < 3000) {
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        await wait(50);
        return { opened, frames, animationCount: animations.length, finished: sample() };
    });

    assert.equal(result.opened.hitInModal, true, 'open modal receives hits');
    assert.equal(result.opened.htmlOverflow, 'hidden', 'root locks document scroll');
    assert.equal(result.opened.bodyOverflow, 'clip', 'body does not become a sticky scroll container');
    assert.ok(blurPx(result.opened.blur) > 6, 'open modal blurs the background');

    const closing = result.frames.filter((frame) => frame.cls.includes('modal-animate-leave') && frame.display !== 'none');
    assert.ok(result.animationCount >= 1, 'backdrop close animation exists');
    assert.equal(closing.length, result.frames.length, 'close animation keeps the overlay visible while closing');
    for (const frame of closing) {
        assert.equal(frame.pe, 'none', 'backdrop ignores hits while closing: ' + frame.at);
        assert.equal(frame.peContent, 'none', 'modal content ignores hits while closing: ' + frame.at);
        assert.equal(frame.hitInModal, false, 'hits pass through to the page while closing: ' + frame.at);
        assert.ok(!['hidden', 'clip'].includes(frame.bodyOverflow), 'body clipping is released when closing starts: ' + frame.at);
        assert.notEqual(frame.htmlOverflow, 'hidden', 'root scroll lock is released when closing starts: ' + frame.at);
    }

    const mid = closing.filter((frame) => {
        const blur = blurPx(frame.blur);
        return blur > 0.3 && blur < 6.1;
    });
    assert.ok(mid.length >= 2, 'backdrop blur eases out instead of snapping: ' + JSON.stringify(closing.map((f) => f.blur)));
    const midDim = closing.filter((frame) => {
        const alpha = alphaOf(frame.bg);
        return alpha > 0.01 && alpha < 0.31;
    });
    assert.ok(midDim.length >= 2, 'backdrop dim eases out with the blur');

    // Blur and dim move together: when blur is partly released, dim is partly released too.
    for (const frame of mid) {
        const blurRatio = blurPx(frame.blur) / blurPx(result.opened.blur);
        const dimRatio = alphaOf(frame.bg) / alphaOf(result.opened.bg);
        assert.ok(Math.abs(blurRatio - dimRatio) < 0.2, 'blur and dim stay in sync: ' + JSON.stringify(frame));
    }

    const lastClosing = closing.at(-1);
    assert.ok(blurPx(lastClosing.blur) < 1, 'blur is nearly gone by the end of the close animation: ' + lastClosing.blur);
    assert.ok(alphaOf(lastClosing.bg) < 0.05, 'dim is nearly gone by the end of the close animation: ' + lastClosing.bg);

    const finished = result.finished;
    assert.equal(finished.display, 'none', 'overlay is hidden after the close animation');
    assert.ok(finished.cls.includes('hidden'));
    assert.ok(!finished.cls.includes('modal-animate-leave'));
});

test('Reopening a modal while it is closing keeps it open', { skip: !deps }, async t => {
    const page = await openClient(t);
    const result = await page.evaluate(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const { openPostModal, closePostModal } = await import('/js/modules/postModal.js');
        const overlay = document.getElementById('post-modal');
        openPostModal();
        await wait(700);
        closePostModal();
        await wait(120);
        const during = overlay.className;
        openPostModal();
        await wait(50);
        const reopened = { cls: overlay.className, display: getComputedStyle(overlay).display, pe: getComputedStyle(overlay).pointerEvents };
        await wait(800);
        const later = { cls: overlay.className, display: getComputedStyle(overlay).display, pe: getComputedStyle(overlay).pointerEvents,
            blur: getComputedStyle(overlay).backdropFilter };
        return { during, reopened, later };
    });
    assert.ok(result.during.includes('modal-animate-leave'), 'modal was closing when reopened');
    assert.equal(result.reopened.display, 'flex');
    assert.ok(!result.reopened.cls.includes('modal-animate-leave'));
    assert.equal(result.later.display, 'flex', 'reopened modal is not hidden by the cancelled close');
    assert.ok(!result.later.cls.includes('hidden'));
    assert.equal(result.later.pe, 'auto');
    assert.ok(blurPx(result.later.blur) > 6);
});

test('A removed dynamic modal still finishes its close animation without blocking hits', { skip: !deps }, async t => {
    const page = await openClient(t);
    const result = await page.evaluate(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const poll = await import('/js/modules/pollModal.js');
        try { poll.openCreatePollModal(document.body); } catch (_) {}
        await wait(700);
        const overlay = document.getElementById('create-poll-modal');
        if (!overlay) return { missing: true };
        overlay.remove();
        await wait(80);
        const mid = {
            connected: overlay.isConnected,
            cls: overlay.className,
            pe: getComputedStyle(overlay).pointerEvents,
            blur: getComputedStyle(overlay).backdropFilter,
            hitInModal: overlay.contains(document.elementFromPoint(6, 6)),
        };
        await wait(900);
        return { mid, connectedAfter: overlay.isConnected };
    });
    assert.ok(!result.missing, 'poll modal opened');
    assert.equal(result.mid.connected, true, 'removed modal stays for its close animation');
    assert.ok(result.mid.cls.includes('modal-animate-leave'));
    assert.equal(result.mid.pe, 'none');
    assert.equal(result.mid.hitInModal, false);
    assert.equal(result.connectedAfter, false, 'removed modal leaves the DOM after the close animation');
});

test('Closing a stacked dialog keeps the modal underneath locked and blurred', { skip: !deps }, async t => {
    const page = await openClient(t);
    const result = await page.evaluate(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const { openPostModal } = await import('/js/modules/postModal.js');
        const feedback = await import('/js/utils/appFeedback.js');
        openPostModal();
        await wait(700);
        feedback.openAppDialog('confirm', '続けますか？');
        await wait(800);
        const dialog = document.getElementById('app-dialog-modal');
        dialog.querySelector('#app-dialog-close-btn').click();
        await wait(120);
        const mid = {
            dialogCls: dialog.className,
            dialogPe: getComputedStyle(dialog).pointerEvents,
            bodyOverflow: getComputedStyle(document.body).overflow,
            rootOverflow: getComputedStyle(document.documentElement).overflow,
            postCls: document.getElementById('post-modal').className,
        };
        await wait(800);
        return { mid, bodyAfter: getComputedStyle(document.body).overflow, rootAfter: getComputedStyle(document.documentElement).overflow, postAfter: document.getElementById('post-modal').className };
    });
    assert.ok(result.mid.dialogCls.includes('modal-animate-leave'));
    assert.equal(result.mid.dialogPe, 'none');
    assert.equal(result.mid.rootOverflow, 'hidden', 'underlying open modal keeps the scroll lock');
    assert.equal(result.mid.bodyOverflow, 'clip');
    assert.equal(result.rootAfter, 'hidden');
    assert.equal(result.bodyAfter, 'clip');
    assert.ok(!result.postAfter.includes('hidden'));
});

test('Image preview stops hit-testing on the picture as soon as it starts closing', { skip: !deps }, async t => {
    const page = await openClient(t);
    const result = await page.evaluate(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const images = await import('/js/modules/imageModal.js');
        images.openImageModal([location.origin + '/logo.png'], { index: 0 });
        await wait(800);
        const overlay = document.getElementById('image-preview-modal');
        const picture = document.getElementById('image-preview-modal-content');
        images.closeImageModal();
        await wait(60);
        const rect = picture.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        const mid = {
            cls: overlay.className,
            display: getComputedStyle(overlay).display,
            pePicture: getComputedStyle(picture).pointerEvents,
            hitInModal: overlay.contains(hit),
            bodyOverflow: getComputedStyle(document.body).overflow,
            scrim: getComputedStyle(overlay.querySelector('.image-preview-scrim')).opacity,
        };
        images.openImageModal([location.origin + '/logo.png'], { index: 0 });
        await wait(500);
        const reopened = { cls: overlay.className, display: getComputedStyle(overlay).display, pe: getComputedStyle(overlay).pointerEvents };
        await wait(600);
        const reopenedLater = { cls: overlay.className, display: getComputedStyle(overlay).display };
        return { mid, reopened, reopenedLater };
    });
    assert.ok(result.mid.cls.includes('modal-closing'));
    assert.equal(result.mid.display, 'flex');
    assert.equal(result.mid.pePicture, 'none');
    assert.equal(result.mid.hitInModal, false);
    assert.notEqual(result.mid.bodyOverflow, 'clip', 'image preview scroll lock is released when closing starts');
    assert.ok(!result.reopened.cls.includes('modal-closing'), 'reopening mid-close clears the closing state');
    assert.equal(result.reopenedLater.display, 'flex', 'image preview reopened mid-close stays open');
});

test('Reduced motion closes modals immediately', { skip: !deps }, async t => {
    const page = await openClient(t, { reducedMotion: 'reduce' });
    const result = await page.evaluate(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const { openPostModal, closePostModal } = await import('/js/modules/postModal.js');
        const overlay = document.getElementById('post-modal');
        openPostModal();
        await wait(500);
        closePostModal();
        await wait(20);
        return { cls: overlay.className, display: getComputedStyle(overlay).display };
    });
    assert.equal(result.display, 'none');
    assert.ok(result.cls.includes('hidden'));
    assert.ok(!result.cls.includes('modal-animate-leave'));
});
