import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { postTextWithoutUrlAttachments, getUrlAttachments, serializeUrlAttachments, splitUrlAttachmentMode, urlAttachmentSource } from '../js/utils/urlAttachment.js';

const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps/node_modules';
const origin = 'http://127.0.0.1:18494';
const viewer = { id: 17, name: 'Viewer', handle_id: 'viewer', settings: {} };
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const base = 'https://example.com';

async function openClient(t, mobile) {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: { width: mobile ? 390 : 1280, height: 844 }, isMobile: mobile, hasTouch: mobile, locale: 'en',
        serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(8_000);
    const account = { ...viewer, settings: { theme: mobile ? 'dark' : 'light' } };
    const posts = [{
        id: 1, userid: viewer.id, content: base + '/legacy', author: viewer, created_at: '2026-12-27T00:00:00Z',
    }, {
        id: 2, userid: viewer.id, content: serializeUrlAttachments(base + '/original\n' + urlAttachmentSource(base + '/saved', false)),
        author: viewer, created_at: '2026-12-27T00:00:00Z',
    }];
    const errors = [];
    const requests = [];
    const pending = new Map();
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
        const method = request.method();
        const data = request.postDataJSON();
        requests.push({ api, method, data, query: Object.fromEntries(url.searchParams) });
        let json = {};
        if (api === '/status') json = { client_limits: {}, client_config: {} };
        if (api === '/auth/me') json = { user: account };
        if (api === '/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
        if (api === '/posts/page') json = { posts, context: { users: [viewer] }, has_more: false };
        if (/^\/posts\/\d+$/.test(api)) {
            const post = posts.find(item => item.id === Number(api.split('/').at(-1)));
            if (method === 'PUT') Object.assign(post, { content: data.content, attachments: data.attachments });
            json = { post, success: true, queued: false };
        }
        if (api === '/posts' && method === 'POST') {
            const post = { id: 6, userid: viewer.id, content: data.content, author: viewer, attachments: [], created_at: posts[0].created_at };
            posts.unshift(post);
            json = { post, success: true, queued: false };
        }
        if (api === '/url-cards') {
            const target = new URL(url.searchParams.get('url'));
            if (pending.has(target.pathname)) await pending.get(target.pathname);
            if (target.pathname === '/missing' || target.hostname === 'youtu.be') return route.fulfill({ status: 404, json: {} });
            json = { card: { type: 'link', title: `Preview ${target.pathname}`, url: target.href, hostname: target.hostname } };
        }
        return route.fulfill({ json });
    });
    await page.goto(origin + '/#home');
    return { page, requests, errors, pending };
}

test('URL attachments round-trip as bounded NyarkDown attach IDs', () => {
    const url = base + '/long?query=' + 'a'.repeat(300) + '#%E6%97%A5';
    const token = urlAttachmentSource(url, false);
    assert.ok([...token.matchAll(/\[attach=([^ ]+) \/\]/g)].every(match => match[1].length <= 32));
    assert.deepEqual(getUrlAttachments('before\n' + token + '\nafter'), [{
        url, linked: false, source: token, start: 7, end: 7 + token.length,
    }]);
    assert.deepEqual(splitUrlAttachmentMode(serializeUrlAttachments(token)), { explicit: true, content: token });
    assert.deepEqual(getUrlAttachments('[attach=@url+ /][attach=@!! /]'), []);
    assert.deepEqual(getUrlAttachments('```\n' + token + '\n```'), []);
});

async function pasteUrl(editor, url) {
    await editor.evaluate((element, text) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    }, url);
}

test('plain post previews omit URL attachment metadata and preserve visible source', () => {
    const token = urlAttachmentSource(base + '/saved');
    const fenced = '```\n' + token + '\n```';
    assert.equal(postTextWithoutUrlAttachments(serializeUrlAttachments('before\n' + token + '\nafter\n' + token + '\n' + token)), 'before\nafter');
    assert.equal(postTextWithoutUrlAttachments(serializeUrlAttachments(token)), '');
    assert.equal(postTextWithoutUrlAttachments(fenced), fenced);
});

async function selectUrl(editor) {
    await editor.evaluate(element => {
        const node = [...element.querySelectorAll('a')].find(link => link.href.startsWith('https://example.com/'));
        const range = document.createRange();
        range.selectNodeContents(node);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
    });
}

for (const mobile of [false, true]) {
    test(`URL attachments through the production composer (${mobile ? 'mobile' : 'desktop'})`, async t => {
        const { page, requests, errors, pending } = await openClient(t, mobile);
        const editor = page.locator('#main-screen #post-content');
        const card = editor.locator('.markdown-url-attachment');
        await page.getByText('Preview /legacy', { exact: true }).first().waitFor();
        await page.getByText('Preview /saved', { exact: true }).first().waitFor();
        assert.equal(requests.some(({ query }) => query.url === base + '/original'), false);
        await editor.focus();
        await editor.and(page.locator('[contenteditable="true"]')).waitFor();
        const typed = Promise.withResolvers();
        pending.set('/typed', typed.promise);
        t.after(typed.resolve);
        const requested = page.waitForRequest(request => new URL(request.url()).searchParams.get('url') === base + '/typed');
        await page.keyboard.insertText(base + '/typed');
        assert.equal(await card.count(), 0);
        await page.waitForTimeout(275);
        assert.equal(requests.some(({ query }) => query.url === base + '/typed'), false);
        await requested;
        await editor.evaluate(element => {
            element.focus();
            getSelection().collapse(element.querySelector('a').firstChild, 12);
        });
        typed.resolve();
        await card.getByText('Preview /typed').waitFor();
        const position = await editor.evaluate(element => {
            const block = element.querySelector('.markdown-url-attachment');
            const selection = getSelection();
            const inside = element.contains(selection.anchorNode);
            const range = document.createRange();
            range.selectNodeContents(element);
            if (inside) range.setEnd(selection.anchorNode, selection.anchorOffset);
            return {
                source: block?.dataset.attachSource,
                caret: inside ? range.toString().replaceAll('\u200B', '') : null,
                collapsed: selection.isCollapsed,
                inside,
            };
        });
        assert.equal(position.inside, true);
        assert.equal(position.collapsed, true);
        assert.equal(position.caret, (base + '/typed').slice(0, 12));
        assert.equal(getUrlAttachments(position.source)[0].url, base + '/typed');

        await selectUrl(editor);
        await pasteUrl(editor, base + '/edited');
        await card.getByText('Preview /edited').waitFor();
        assert.equal(await card.count(), 1);
        await selectUrl(editor);
        await page.keyboard.press('Backspace');
        assert.equal(await card.count(), 1);
        assert.equal(getUrlAttachments(await card.getAttribute('data-attach-source'))[0].linked, false);

        await editor.evaluate(element => {
            const block = element.querySelector('.markdown-url-attachment');
            const range = document.createRange();
            range.setStartAfter(block);
            range.collapse(true);
            const selection = getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
        });
        await page.keyboard.press('Backspace');
        await card.waitFor({ state: 'detached' });
        await page.keyboard.press('Control+z');
        await card.waitFor();
        await page.keyboard.press('Control+Shift+z');
        await card.waitFor({ state: 'detached' });

        await editor.focus();
        await pasteUrl(editor, base + '/paste');
        assert.equal(await card.count(), 0);
        await card.getByText('Preview /paste').waitFor();
        const screenshotDir = process.env.NYAITTER_ATTACH_SCREENSHOTS;
        const name = mobile ? 'mobile' : 'desktop';
        if (screenshotDir) {
            await mkdir(screenshotDir, { recursive: true });
            await page.screenshot({ path: join(screenshotDir, name + '-attach.png') });
        }
        await card.click({ button: 'right' });
        const remove = page.locator('.attach-settings-popover').getByRole('button', { name: 'Delete' });
        await remove.waitFor();
        if (screenshotDir) await page.screenshot({ path: join(screenshotDir, name + '-context-menu.png') });
        await remove.click();
        await card.waitFor({ state: 'detached' });
        await page.keyboard.press('Control+z');
        await card.waitFor();
        await page.keyboard.press('Control+Shift+z');
        await card.waitFor({ state: 'detached' });
        await page.keyboard.press('End');
        await page.keyboard.insertText(' note');
        await page.waitForTimeout(700);
        assert.equal(await card.count(), 0);
        await selectUrl(editor);
        await page.keyboard.insertText(base + '/missing');
        await page.waitForResponse(response => response.url().includes('/url-cards?') && response.status() === 404);
        assert.equal(await card.count(), 0);
        await selectUrl(editor);
        await page.keyboard.insertText(base + '/paste');
        await card.getByText('Preview /paste').waitFor();
        await selectUrl(editor);
        await page.keyboard.insertText(base + '/submit');
        await card.getByText('Preview /submit').waitFor();
        await Promise.all([
            page.waitForResponse(response => response.request().method() === 'POST'
                && new URL(response.url()).pathname === '/fixture-api/posts'),
            page.locator('#main-screen #post-submit-button').click(),
        ]);
        const submitted = requests.find(({ api, method }) => api === '/posts' && method === 'POST');
        assert.ok(submitted);
        const content = splitUrlAttachmentMode(submitted.data.content);
        assert.equal(content.explicit, true);
        assert.equal(getUrlAttachments(content.content)[0].url, base + '/submit');
        await page.reload();
        await page.getByText('Preview /submit', { exact: true }).first().waitFor();
        assert.deepEqual(errors, []);
    });
}

test('a stale lookup cannot overwrite a newer URL, and an existing post can save its edited card', async t => {
    const { page, requests, errors, pending } = await openClient(t, false);
    const slow = Promise.withResolvers();
    pending.set('/slow', slow.promise);
    t.after(slow.resolve);
    const editor = page.locator('#main-screen #post-content');
    await editor.focus();
    await editor.and(page.locator('[contenteditable="true"]')).waitFor();
    await Promise.all([
        page.waitForRequest(request => new URL(request.url()).searchParams.get('url') === base + '/slow'),
        page.keyboard.insertText(base + '/slow'),
    ]);
    await selectUrl(editor);
    await page.keyboard.insertText(base + '/fast');
    await editor.locator('.markdown-url-attachment').getByText('Preview /fast').waitFor();
    await Promise.all([
        page.waitForResponse(response => new URL(response.url()).searchParams.get('url') === base + '/slow'),
        slow.resolve(),
    ]);
    assert.equal(await editor.locator('.markdown-url-attachment').count(), 1);
    assert.equal(await editor.getByText('Preview /slow').count(), 0);

    const post = page.locator('#timeline .post').filter({ hasText: 'Preview /saved' }).first();
    await post.locator('.post-menu-btn').click();
    await page.locator('.edit-btn:visible').click();
    const edit = page.locator('#edit-post-textarea');
    await edit.locator('.markdown-url-attachment').getByText('Preview /saved').waitFor();
    await edit.focus();
    await selectUrl(edit);
    await page.keyboard.insertText(base + '/update');
    await edit.locator('.markdown-url-attachment').getByText('Preview /update').waitFor();
    assert.equal(await edit.locator('.markdown-url-attachment').count(), 2);
    await Promise.all([
        page.waitForResponse(response => response.request().method() === 'PUT'
            && new URL(response.url()).pathname === '/fixture-api/posts/2'),
        page.locator('#update-post-button').click(),
    ]);
    const saved = requests.find(({ api, method }) => api === '/posts/2' && method === 'PUT');
    assert.deepEqual(getUrlAttachments(saved.data.content).map(card => [card.url, card.linked]), [
        [base + '/update', true],
        [base + '/saved', false],
    ]);
    assert.deepEqual(errors, []);
});

test('detaching a deleted URL preserves pending media analysis when metadata is unavailable', async t => {
    const { page, pending } = await openClient(t, false);
    const editor = page.locator('#main-screen #post-content');
    const cards = editor.locator('.markdown-url-attachment');
    await editor.focus();
    await editor.and(page.locator('[contenteditable="true"]')).waitFor();
    await pasteUrl(editor, base + '/first');
    await cards.getByText('Preview /first').waitFor();

    const video = 'https://youtu.be/abcdefghijk';
    const slow = Promise.withResolvers();
    pending.set('/abcdefghijk', slow.promise);
    t.after(slow.resolve);
    await selectUrl(editor);
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await Promise.all([
        page.waitForRequest(request => new URL(request.url()).searchParams.get('url') === video),
        pasteUrl(editor, video),
    ]);
    await selectUrl(editor);
    await page.keyboard.press('Backspace');
    slow.resolve();
    await cards.getByText('YouTube', { exact: true }).waitFor();
    const savedCards = await cards.evaluateAll(blocks => blocks.map(block => block.dataset.attachSource));
    assert.equal(savedCards.length, 2);
    assert.equal(savedCards.flatMap(getUrlAttachments).find(card => card.url === base + '/first').linked, false);
});
