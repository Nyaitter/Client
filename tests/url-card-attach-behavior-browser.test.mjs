import { openNewPostComposer } from './support/client-harness.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { serializeUrlAttachments, urlAttachmentSource } from '../js/utils/urlAttachment.js';

const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps/node_modules';
const origin = 'http://127.0.0.1:18527';
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
const u1 = 'https://example.com/one';
const u2 = 'https://example.com/two';

async function openClient(t, { mobile = true, display = 'shrink', posts = [] } = {}) {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: { width: mobile ? 390 : 1280, height: mobile ? 844 : 900 },
        isMobile: mobile, hasTouch: mobile, locale: 'ja', serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(10_000);
    const account = { id: 17, name: 'Viewer', handle_id: 'viewer', settings: { theme: 'light', large_post_display: display } };
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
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
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
                return route.fulfill({ status: 404, body: '' });
            }
        }
        const api = path.slice('/fixture-api'.length);
        let json = {};
        if (api === '/status') json = { client_limits: {}, client_config: {} };
        if (api === '/auth/me') json = { user: account };
        if (api === '/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
        if (api === '/posts/page') json = { posts, context: { users: [account] }, has_more: false };
        if (api === '/url-cards') {
            await new Promise(resolve => setTimeout(resolve, 700));
            const target = new URL(url.searchParams.get('url'));
            json = { card: {
                type: 'link',
                title: 'Preview ' + target.pathname + ' 長いタイトルでカードの高さを確保するための文章です',
                description: '説明文です。カードが縦に伸びて、大きいポストの高さ制限を超えるようにしています。さらに一行ぶん足します。',
                url: target.href,
                hostname: target.hostname,
            } };
        }
        return route.fulfill({ json });
    });
    await page.goto(origin + '/#home');
    return { page, errors };
}

function multiUrlPost() {
    const content = serializeUrlAttachments(
        '個人開発者あるある\n' + u1 + '\n' + urlAttachmentSource(u1) + '\n' + u2 + '\n' + urlAttachmentSource(u2),
    );
    return { id: 1, userid: 17, content, author: { id: 17, name: 'Viewer', handle_id: 'viewer' }, created_at: '2026-12-28T00:00:00Z' };
}

test('late URL cards shrink instead of being clipped', async t => {
    const { page, errors } = await openClient(t, { display: 'shrink', posts: [multiUrlPost()] });
    await page.locator('.post .url-card').nth(1).waitFor();
    await page.waitForTimeout(400);
    const metrics = await page.locator('.post').first().evaluate(post => {
        const body = post.querySelector('.post-body');
        const inner = post.querySelector('.post-scale-inner');
        const cards = [...post.querySelectorAll('.url-card')].map(card => {
            const rect = card.getBoundingClientRect();
            const clip = body.getBoundingClientRect();
            return { top: rect.top, bottom: rect.bottom, clipBottom: clip.bottom, visible: rect.bottom <= clip.bottom + 1 && rect.top >= clip.top - 1 };
        });
        return {
            shrink: post.dataset.shrinkContent || '',
            transform: inner?.style.transform || '',
            bodyHeight: body.getBoundingClientRect().height,
            cards,
        };
    });
    assert.equal(metrics.shrink, '1');
    assert.match(metrics.transform, /scale\(/);
    assert.equal(metrics.cards.length, 2);
    assert.ok(metrics.cards.every(card => card.visible), JSON.stringify(metrics));
    assert.deepEqual(errors, []);
});

test('late URL cards reveal the clamp toggle instead of staying clipped silently', async t => {
    const { page, errors } = await openClient(t, { display: 'clamp', posts: [multiUrlPost()] });
    await page.locator('.post .url-card').nth(1).waitFor();
    await page.locator('.post .post-clamp-toggle.is-visible').waitFor();
    assert.deepEqual(errors, []);
});

async function openComposerWithCards(page) {
    const editor = (await openNewPostComposer(page)).locator('#post-content');
    await editor.waitFor();
    await editor.click();
    await editor.and(page.locator('[contenteditable="true"]')).waitFor();
    await editor.evaluate((element, text) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    }, u1);
    await editor.locator('.markdown-url-attachment').first().waitFor();
    await page.waitForTimeout(300);
    return editor;
}

async function pointerSequence(page, points, { holdMs = 0 } = {}) {
    await page.evaluate(async ({ points, holdMs }) => {
        const start = points[0];
        const target = document.elementFromPoint(start.x, start.y);
        const fire = (type, point, node) => node.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch',
            clientX: point.x, clientY: point.y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
        }));
        fire('pointerdown', start, target);
        if (holdMs) await new Promise(resolve => setTimeout(resolve, holdMs));
        for (const point of points.slice(1)) {
            document.dispatchEvent(new PointerEvent('pointermove', {
                bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch',
                clientX: point.x, clientY: point.y, button: 0, buttons: 1,
            }));
        }
        const end = points[points.length - 1];
        document.dispatchEvent(new PointerEvent('pointerup', {
            bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch',
            clientX: end.x, clientY: end.y, button: 0,
        }));
    }, { points, holdMs });
}

test('swiping across an editor URL card does not open attach settings, tapping does', async t => {
    const { page, errors } = await openClient(t, { posts: [] });
    const editor = await openComposerWithCards(page);
    const card = editor.locator('.markdown-url-attachment').first();
    assert.equal(await card.evaluate(el => getComputedStyle(el).touchAction), 'none');
    await page.evaluate(() => {
        window.__urlCardActions = 0;
        document.querySelector('#post-modal #post-content').addEventListener('nyaitter-attach-action', () => { window.__urlCardActions += 1; });
    });
    const box = await card.boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await pointerSequence(page, [
        { x: cx, y: cy },
        { x: cx, y: cy - 18 },
        { x: cx, y: cy - 36 },
        { x: cx, y: cy - 60 },
    ]);
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.__urlCardActions), 0);
    assert.equal(await page.locator('.attach-settings-popover').count(), 0);

    await pointerSequence(page, [{ x: cx, y: cy }]);
    await page.locator('.attach-settings-popover').waitFor();
    assert.equal(await page.evaluate(() => window.__urlCardActions), 1);
    assert.deepEqual(errors, []);
});

test('long-pressing an editor URL card holds it and can move it', async t => {
    const { page, errors } = await openClient(t, { mobile: false, posts: [] });
    const editor = await openComposerWithCards(page);
    await editor.evaluate(element => {
        const selection = getSelection();
        const range = document.createRange();
        range.selectNodeContents(element);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
    });
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('TAIL-ONE');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('TAIL-TWO');
    await page.waitForTimeout(200);

    const before = await editor.evaluate(el => el.innerText);
    const cardIndexBefore = before.indexOf('Preview');
    const tailIndexBefore = before.indexOf('TAIL-TWO');
    assert.ok(cardIndexBefore >= 0 && tailIndexBefore > cardIndexBefore);

    const points = await editor.evaluate(el => {
        const card = el.querySelector('.markdown-url-attachment');
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let tail = null;
        while (walker.nextNode()) if (walker.currentNode.nodeValue.includes('TAIL-TWO')) tail = walker.currentNode;
        const cr = card.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(tail);
        const tr = range.getBoundingClientRect();
        return { cx: cr.x + cr.width / 2, cy: cr.y + cr.height / 2, tx: tr.x + tr.width - 2, ty: tr.y + tr.height / 2 };
    });

    await page.evaluate(() => {
        window.__urlCardDrag = 0;
        document.querySelector('#post-modal #post-content').addEventListener('nyaitter-attach-dragstart', () => { window.__urlCardDrag += 1; });
    });
    await page.mouse.move(points.cx, points.cy);
    await page.mouse.down();
    await page.waitForTimeout(520);
    assert.equal(await editor.locator('.markdown-url-attachment.is-drag-source').count(), 1);
    assert.equal(await page.evaluate(() => window.__urlCardDrag), 1);
    await page.mouse.move(points.tx, points.ty, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const after = await editor.evaluate(el => el.innerText);
    assert.ok(after.indexOf('TAIL-TWO') < after.indexOf('Preview'), after);
    assert.equal(await page.locator('.attach-settings-popover').count(), 0);
    assert.deepEqual(errors, []);
});
