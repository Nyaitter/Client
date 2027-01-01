import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps/node_modules';
const origin = 'http://127.0.0.1:18525';
const viewer = { id: 17, name: 'Viewer', handle_id: 'viewer', settings: {} };
const mime = {
    '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png',
};


async function builtPostsModule() {
    const dist = new URL('../dist/', import.meta.url);
    const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
    const dir = index.match(/dist\/([a-f0-9]+)\/startup\.js/)?.[1];
    assert.ok(dir, 'active startup bundle');
    const files = await readdir(new URL(dir + '/', dist));
    const hit = files.find((file) => /^posts\.[A-Z0-9]+\.js$/.test(file));
    assert.ok(hit, 'active build posts module');
    return '/dist/' + dir + '/' + hit;
}

async function openClient(t, { mobile, theme, postOverrides }) {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: { width: mobile ? 390 : 1440, height: mobile ? 844 : 900 },
        isMobile: mobile,
        hasTouch: mobile,
        locale: 'ja',
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(12_000);
    const account = { ...viewer, settings: { theme, language: 'ja' } };
    const posts = [{
        id: 2, userid: viewer.id, content: '編集前の本文', author: viewer,
        created_at: '2026-12-27T00:00:00Z', lock: false, mask: false, reply_control: 'everyone', attachments: [],
        ...postOverrides,
    }];
    const requests = [];
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', async (route) => {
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
        requests.push({ api, method, data });
        let json = {};
        if (api === '/status') json = { client_limits: { input: { post_content_length: { max: 1000 } } }, client_config: {} };
        if (api === '/auth/me') json = { user: account };
        if (api === '/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
        if (api === '/posts/page') json = { posts, context: { users: [viewer] }, has_more: false };
        if (/^\/posts\/\d+$/.test(api)) {
            const post = posts.find((item) => item.id === Number(api.split('/').at(-1)));
            if (method === 'PUT' && post) Object.assign(post, { content: data?.content ?? post.content });
            json = { post, success: true, queued: false };
        }
        return route.fulfill({ json });
    });
    await page.goto(origin + '/#home');
    await page.locator('.post').first().waitFor();
    return { page, requests, errors };
}

async function composerSnapshot(page, root) {
    return page.locator(root).evaluate((modal) => {
        const form = modal.querySelector('.post-form');
        const actions = form.querySelector('.post-form-actions');
        const close = form.querySelector('.modal-close-btn');
        const submit = form.querySelector('#post-submit-button, #update-post-button');
        const closeStyle = getComputedStyle(close);
        const submitStyle = getComputedStyle(submit);
        const formStyle = getComputedStyle(form);
        const contentStyle = getComputedStyle(modal.querySelector('.modal-content'));
        return {
            actionsClass: actions.className,
            stacked: actions.classList.contains('post-form-stacked'),
            tools: [...form.querySelectorAll('.post-edit-tools .post-tool-subgroup > button')].map((button) => {
                if (button.classList.contains('attachment-button')) return 'attachment';
                if (button.classList.contains('emoji-pic-button')) return 'emoji';
                if (button.classList.contains('post-options-button')) return 'options';
                return button.className;
            }),
            inlineTools: [...form.querySelectorAll('.post-edit-tools .markdown-preview-button')].length,
            close: {
                background: closeStyle.backgroundColor,
                radius: closeStyle.borderRadius,
                width: closeStyle.width,
                height: closeStyle.height,
            },
            submit: {
                height: submitStyle.height,
                radius: submitStyle.borderRadius,
                background: submitStyle.backgroundColor,
            },
            formPadding: formStyle.padding,
            formMargin: formStyle.margin,
            contentBackground: contentStyle.backgroundColor,
            contentBorder: contentStyle.borderTopWidth,
        };
    });
}

async function openEditFromMenu(page, postsModule) {
    await page.evaluate(async (src) => {
        const mod = await import(src);
        await mod.openEditPostModal(2);
    }, postsModule);
    await page.locator('#edit-post-modal:not(.hidden) #edit-post-textarea').waitFor();
}

for (const scenario of [
    { name: 'mobile light', mobile: true, theme: 'light' },
    { name: 'desktop light', mobile: false, theme: 'light' },
    { name: 'mobile dark', mobile: true, theme: 'dark' },
    { name: 'desktop dark', mobile: false, theme: 'dark' },
]) {
    test('edit modal matches the composer and saves on ' + scenario.name, async (t) => {
        const postsModule = await builtPostsModule();
        const { page, requests, errors } = await openClient(t, scenario);
        await page.evaluate(async (src) => {
            const mod = await import(src);
            mod.openPostModal();
        }, postsModule);
        await page.locator('#post-modal:not(.hidden) .post-form').waitFor();
        await page.locator('#post-modal #post-content').focus();
        await page.locator('#post-modal .post-edit-tools .markdown-preview-button').waitFor();
        const composer = await composerSnapshot(page, '#post-modal');
        await page.evaluate(() => {
            document.querySelector('#post-modal .modal-close-btn')?.click();
        });
        await page.locator('#post-modal').waitFor({ state: 'hidden' });

        await openEditFromMenu(page, postsModule);
        const editModal = page.locator('#edit-post-modal:not(.hidden)');
        await editModal.locator('.post-edit-tools .markdown-preview-button').waitFor();
        const edit = await composerSnapshot(page, '#edit-post-modal');

        assert.equal(edit.actionsClass.includes('post-composer-actions'), true);
        assert.equal(edit.stacked, false);
        assert.deepEqual(edit.tools.slice(0,2), ['attachment', 'emoji']);
        assert.equal(edit.inlineTools, 1);
        assert.deepEqual(edit.tools, composer.tools);
        if (!scenario.mobile) assert.deepEqual(edit.close, composer.close);
        assert.equal(edit.submit.height, composer.submit.height);
        assert.equal(edit.submit.radius, composer.submit.radius);
        assert.equal(edit.submit.background, composer.submit.background);
        if (!scenario.mobile) assert.equal(edit.formPadding, composer.formPadding);
        assert.equal(edit.formMargin, composer.formMargin);
        assert.equal(edit.contentBackground, composer.contentBackground);
        assert.equal(edit.contentBorder, composer.contentBorder);

        const boxBefore = await editModal.locator('.modal-content').boundingBox();
        const panel = editModal.locator('.post-composer-options:not(.hidden)');
        await panel.waitFor();
        const boxAfter = await editModal.locator('.modal-content').boundingBox();
        assert.equal(Math.round(boxAfter.width), Math.round(boxBefore.width));
        assert.equal(Math.round(boxAfter.height), Math.round(boxBefore.height));
        assert.equal(Math.round(boxAfter.y), Math.round(boxBefore.y));
        assert.equal(await panel.locator('.post-lock-button').count(), 1);
        assert.equal(await panel.locator('.post-mask-button').count(), 1);
        assert.equal(await panel.locator('.markdown-preview-button').count(), 0);
        assert.equal(await editModal.locator('.post-edit-tools .markdown-preview-button').count(),1);
        assert.equal(await panel.isVisible(),true);

        const editor = editModal.locator('#edit-post-textarea');
        await editor.click();
        await page.keyboard.press('End');
        await page.keyboard.insertText(' 追記');
        await Promise.all([
            page.waitForResponse((response) => response.request().method() === 'PUT'
                && new URL(response.url()).pathname === '/fixture-api/posts/2'),
            editModal.locator('#update-post-button').click(),
        ]);
        const saved = requests.find((item) => item.api === '/posts/2' && item.method === 'PUT');
        assert.ok(saved);
        assert.match(String(saved.data.content), /追記/);
        await page.locator('#edit-post-modal').waitFor({ state: 'hidden' });

        await openEditFromMenu(page, postsModule);
        await page.locator('#edit-post-modal:not(.hidden) .modal-close-btn').click();
        await page.locator('#edit-post-modal').waitFor({ state: 'hidden' });
        assert.deepEqual(errors, []);
    });
}

test('opening the edit modal preserves the first attachment tray render', async (t) => {
    const postsModule = await builtPostsModule();
    const { page, errors } = await openClient(t, {
        mobile: false,
        theme: 'light',
        postOverrides: {
            content: '編集前の本文\n\n[attach=shown-in-body /]',
            attachments: [
                { id: 'shown-in-body', key: 'inline.txt', name: 'inline.txt', type: 'file' },
                { id: 'shown-in-tray', key: 'tray.txt', name: 'tray.txt', type: 'file' },
            ],
        },
    });
    const rewrites = await page.evaluate(async (src) => {
        let rewrites = 0;
        const observer = new MutationObserver((records) => {
            rewrites += records.filter(({ target }) => target.matches('#edit-post-modal .file-preview-container')).length;
        });
        observer.observe(document.querySelector('#edit-post-modal'), { childList: true, subtree: true });
        try {
            const { openEditPostModal } = await import(src);
            await openEditPostModal(2);
            return rewrites;
        } finally {
            observer.disconnect();
        }
    }, postsModule);

    const modal = page.locator('#edit-post-modal:not(.hidden)');
    const tray = modal.locator('.file-preview-container.attach-drag-tray');
    const embedded = tray.locator('[data-attach-id="shown-in-body"].hidden');
    const existing = tray.locator('[data-attach-id="shown-in-tray"]');
    await existing.waitFor();
    assert.equal(await embedded.count(), 1);
    assert.equal(rewrites, 0, 'initial attachment tray children should not be replaced');

    await modal.locator('#edit-file-input').setInputFiles({
        name: 'added.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('new attachment'),
    });
    await tray.locator('.file-preview-item').getByText('added.txt').waitFor();
    assert.equal(await embedded.count(), 1);
    assert.equal(await existing.isVisible(), true);
    assert.deepEqual(errors, []);
});
