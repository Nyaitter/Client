import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps';
const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json',
};

const me = {
    id: 1,
    name: 'みけねこ',
    handle_id: 'mikeneko',
    scid: 'mikeneko',
    icon_url: null,
    admin: false,
    star: [],
    like: [],
    follow: [6],
    settings: {
        language: 'ja',
        theme: 'light',
        ui_style: 'modern',
        home_tabs: ['foryou', 'following'],
        color_theme: 'nyaitter',
    },
};
const peer = { id: 6, name: '風見 あおい', handle_id: 'aoi', scid: 'aoi' };
const authors = { 1: me, 6: peer };
const posts = [{
    id: 101,
    userid: 6,
    content: '読みやすい幅のポストです。左右のメニューは画面の端に残します。',
    created_at: '2026-12-27T02:40:00.000Z',
    like_count: 1,
    reply_count: 0,
    repost_count: 0,
    star_count: 0,
    liked: false,
    starred: false,
    attachments: [],
    author: peer,
}];

function json(res, body, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
}

function handleApi(req, res, url) {
    const path = url.pathname.replace(/^\/server/, '') || '/';
    if (path === '/status') return json(res, { client_limits: { input: { post_content_length: { min: 0, max: 500 } } }, client_config: {} });
    if (path === '/auth/me') return json(res, { user: me });
    if (path === '/auth/providers') return json(res, { providers: [], guestBrowsingAllowed: true });
    if (path === '/auth/accounts') return json(res, { accounts: [{ user: me }] });
    if (path === '/posts/page' || path === '/posts/recommended' || path === '/posts/trending') {
        return json(res, { posts, has_more: false, next_cursor: null, context: { users: Object.values(authors) } });
    }
    if (path.startsWith('/posts/')) return json(res, posts[0]);
    if (path === '/users/recommended') return json(res, { users: [peer] });
    if (path === '/users') {
        const ids = (url.searchParams.get('ids') || '').split(',').map(Number).filter(Boolean);
        return json(res, { users: ids.map((id) => authors[id]).filter(Boolean) });
    }
    if (path.startsWith('/users/') && /^\d+$/.test(path.split('/')[2] || '')) {
        return json(res, { user: authors[Number(path.split('/')[2])] || peer });
    }
    if (path === '/notifications' || path.startsWith('/notifications')) return json(res, { notifications: [], unread_count: 0 });
    if (path === '/dm') return json(res, { dm: [], members: [] });
    if (path.includes('/groups')) return json(res, { groups: [], invites: [], home_tab_limit: 5 });
    if (path === '/bookmark-folders') return json(res, { folders: [], next_cursor: null });
    if (path === '/lists' || path === '/lists/subscriptions') return json(res, { lists: [], next_cursor: null });
    if (path === '/settings' || path.startsWith('/users/me')) return json(res, { user: me });
    return json(res, {});
}

async function startClient(t) {
    const server = createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname.startsWith('/server/') || url.pathname === '/server') return handleApi(req, res, url);
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        const full = join(root, file);
        if (!full.startsWith(root) || !existsSync(full)) {
            res.writeHead(404).end('not found');
            return;
        }
        res.writeHead(200, { 'Content-Type': mime[extname(full)] || 'application/octet-stream' });
        res.end(readFileSync(full));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve) => server.close(resolve)));
    return `http://127.0.0.1:${server.address().port}`;
}

async function openPage(t, origin, viewport) {
    const { chromium } = await import(pathToFileURL(join(deps, 'node_modules/playwright/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const context = await browser.newContext({
        viewport,
        locale: 'ja-JP',
        colorScheme: 'light',
    });
    t.after(() => context.close());
    await context.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
        return route.abort();
    });
    const page = await context.newPage();
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
        const overlay = document.getElementById('loading-overlay');
        return overlay?.classList.contains('hidden') && document.querySelector('#timeline .post, .post');
    }, null, { timeout: 30000 });
    return page;
}

async function measureLayout(page) {
    return page.evaluate(() => {
        const box = (el) => {
            const rect = el.getBoundingClientRect();
            return {
                x: rect.x,
                right: rect.right,
                width: rect.width,
            };
        };
        const left = document.querySelector('#left-nav');
        const right = document.querySelector('#right-sidebar');
        const post = document.querySelector('#timeline .post, .post');
        const stream = document.querySelector('#content-area');
        const main = document.querySelector('#main-content');
        const composer = document.querySelector('.post-form-sticky-container, .post-form-container');
        return {
            viewport: { width: window.innerWidth, height: window.innerHeight },
            left: box(left),
            right: box(right),
            post: box(post),
            stream: box(stream),
            main: box(main),
            composer: composer ? box(composer) : null,
            postWidth: document.documentElement.dataset.postWidth || '',
            stored: localStorage.getItem('nyaitter-post-width'),
        };
    });
}

test('desktop post stream stays 640px by default and expands from Display settings', {
    timeout: 90_000,
}, async (t) => {
    assert.ok(existsSync(join(deps, 'node_modules/playwright/index.mjs')), 'Playwright browser deps are required');
    const origin = await startClient(t);
    const page = await openPage(t, origin, { width: 1920, height: 1080 });

    const initial = await measureLayout(page);
    assert.ok(Math.abs(initial.left.x) <= 1, `left sidebar should sit at x≈0, got ${initial.left.x}`);
    assert.ok(Math.abs(initial.right.right - 1920) <= 1, `right sidebar should end at 1920, got ${initial.right.right}`);
    assert.ok(initial.main.width > 700, `center column should keep the remaining viewport, got ${initial.main.width}`);
    assert.ok(Math.abs(initial.post.width - 640) <= 4, `default post width should be ~640px, got ${initial.post.width}`);
    assert.ok(Math.abs(initial.stream.width - 640) <= 4, `default stream width should be ~640px, got ${initial.stream.width}`);
    const streamCenter = initial.stream.x + initial.stream.width / 2;
    const mainCenter = initial.main.x + initial.main.width / 2;
    assert.ok(Math.abs(streamCenter - mainCenter) <= 2, 'default post stream should be centered in the middle column');
    if (initial.composer) {
        assert.ok(Math.abs(initial.composer.width - 640) <= 8, `composer should follow the 640px stream, got ${initial.composer.width}`);
    }

    await page.goto(origin + '/#settings/ui', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#setting-post-width-full', { timeout: 15000 });
    const toggle = page.locator('#setting-post-width-full');
    assert.equal(await toggle.isChecked(), false);
    const settingsWidth = await page.evaluate(() => {
        const main = document.querySelector('#main-content').getBoundingClientRect().width;
        const detail = document.querySelector('.settings-detail, #settings-form').getBoundingClientRect().width;
        return { main, detail };
    });
    assert.ok(settingsWidth.detail > 700, `settings should stay full width, got ${settingsWidth.detail}`);
    await toggle.click({ force: true });
    await page.waitForFunction(() => document.documentElement.dataset.postWidth === 'full');

    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
        const overlay = document.getElementById('loading-overlay');
        return overlay?.classList.contains('hidden') && document.querySelector('#timeline .post, .post');
    }, null, { timeout: 30000 });

    const expanded = await measureLayout(page);
    assert.equal(expanded.postWidth, 'full');
    assert.equal(expanded.stored, 'full');
    assert.ok(Math.abs(expanded.left.x) <= 1, `left sidebar should stay at x≈0, got ${expanded.left.x}`);
    assert.ok(Math.abs(expanded.right.right - 1920) <= 1, `right sidebar should stay at 1920, got ${expanded.right.right}`);
    assert.ok(expanded.post.width > 700, `full-width posts should leave the 640px cap, got ${expanded.post.width}`);
    assert.ok(Math.abs(expanded.stream.width - expanded.main.width) <= 2, 'full-width stream should fill the center column');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
        const overlay = document.getElementById('loading-overlay');
        return overlay?.classList.contains('hidden') && document.querySelector('#timeline .post, .post');
    }, null, { timeout: 30000 });
    const persisted = await measureLayout(page);
    assert.equal(persisted.stored, 'full');
    assert.equal(persisted.postWidth, 'full');
    assert.ok(persisted.post.width > 700, `persisted full-width posts should stay expanded, got ${persisted.post.width}`);
});
