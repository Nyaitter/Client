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
const peer = {
    id: 6,
    name: '風見 あおい',
    handle_id: 'aoi',
    scid: 'aoi',
    icon_url: null,
    following_count: 12,
    follower_count: 34,
    post_count: 854,
    media_count: 2,
    groups_total: 0,
    created_at: '2026-08-22T00:00:00.000Z',
    me: 'プロフィールの自己紹介です。',
    visibility: {
        posts: 'public',
        following: 'public',
        followers: 'public',
        friends: 'public',
        likes: 'public',
        stars: 'public',
    },
};
const authors = { 1: me, 6: peer };
const posts = Array.from({ length: 24 }, (_, index) => ({
    id: 300 + index,
    userid: 6,
    content: `プロフィール投稿 ${index + 1} の本文です。スクロールできる長さにします。`,
    created_at: '2026-12-27T02:40:00.000Z',
    like_count: 1,
    reply_count: 0,
    repost_count: 0,
    star_count: 0,
    liked: false,
    starred: false,
    attachments: [],
    author: peer,
}));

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
        const id = Number(path.split('/')[2]);
        return json(res, { user: id === 6 ? peer : (authors[id] || peer) });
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

async function openProfile(t, origin) {
    const { chromium } = await import(pathToFileURL(join(deps, 'node_modules/playwright/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        locale: 'ja-JP',
        colorScheme: 'light',
        isMobile: true,
        hasTouch: true,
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
        return overlay?.classList.contains('hidden');
    }, null, { timeout: 30000 });
    await page.goto(origin + '/#profile/6', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#profile-header .profile-identity h2', { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll('#profile-content .post').length > 0, null, { timeout: 20000 });
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForFunction(() => {
        const name = document.querySelector('#profile-header .profile-identity h2');
        if (!name) return false;
        const top = name.getBoundingClientRect().top;
        const previous = window.__profileNameTop;
        window.__profileNameTop = top;
        window.__profileNameStable = previous != null && Math.abs(previous - top) < 0.5 ? (window.__profileNameStable || 0) + 1 : 0;
        return top > 80 && window.__profileNameStable >= 3;
    }, null, { timeout: 20000, polling: 50 });
    return page;
}

function readMorphSource() {
    const source = readFileSync(join(root, 'js/screens/profileScreen.js'), 'utf8');
    const start = source.indexOf('function updateProfileScrollProgress()');
    const end = source.indexOf('function teardownProfileScrollTracking()');
    assert.ok(start >= 0 && end > start, 'updateProfileScrollProgress should exist in profileScreen.js');
    return source.slice(start, end);
}

async function snapshot(page) {
    return page.evaluate(() => {
        const identity = document.querySelector('.profile-morph-identity');
        const id = identity?.querySelector('.user-id');
        const name = identity?.querySelector('h2') || document.querySelector('#profile-header .profile-identity h2');
        const handle = id || document.querySelector('#profile-header .profile-identity .user-id');
        const count = document.querySelector('.profile-morph-count');
        const header = document.getElementById('page-header');
        const root = document.documentElement;
        const rect = (el) => {
            if (!el) return null;
            const box = el.getBoundingClientRect();
            return { x: box.x, y: box.y, w: box.width, h: box.height };
        };
        return {
            scrollY: window.scrollY,
            morph: document.body.classList.contains('profile-morph-active'),
            rootCollapse: root.style.getPropertyValue('--profile-collapse'),
            rootReveal: root.style.getPropertyValue('--profile-header-reveal'),
            rootStyle: root.getAttribute('style') || '',
            headerReveal: header?.style.getPropertyValue('--profile-header-reveal') || '',
            cardCollapse: document.getElementById('profile-header')?.style.getPropertyValue('--profile-collapse') || '',
            identityTransform: identity?.style.transform || '',
            identityWidth: identity?.style.width || '',
            identityHeight: identity?.style.height || '',
            identityLeft: identity?.style.left || '',
            identityTop: identity?.style.top || '',
            idTransform: id?.style.transform || '',
            idLeft: id?.style.left || '',
            idTop: id?.style.top || '',
            idWidth: id?.style.width || '',
            idHeight: id?.style.height || '',
            countOpacity: count ? Number(getComputedStyle(count).opacity) : null,
            countText: count?.textContent || '',
            countTransform: count?.style.transform || '',
            nameText: name?.textContent?.trim() || '',
            handleText: handle?.textContent?.trim() || '',
            name: rect(name),
            handle: rect(handle),
            count: rect(count),
            header: rect(header),
            identityInHeader: Boolean(identity && header?.contains(identity)),
            expandedIdentity: Boolean(document.querySelector('#profile-header .profile-identity')),
        };
    });
}

async function scrollTo(page, top) {
    await page.evaluate((value) => window.scrollTo(0, value), top);
    await page.waitForFunction((value) => Math.abs(window.scrollY - value) < 1, top);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test('mobile profile scroll morph stays GPU-composited and restores the expanded header', {
    timeout: 90_000,
}, async (t) => {
    assert.ok(existsSync(join(deps, 'node_modules/playwright/index.mjs')), 'Playwright browser deps are required');

    const morphSource = readMorphSource();
    assert.match(morphSource, /translate3d\(/, 'updateProfileScrollProgress should animate with translate3d');
    assert.doesNotMatch(morphSource, /getBoundingClientRect\(/, 'updateProfileScrollProgress should not measure layout while scrolling');
    assert.doesNotMatch(morphSource, /document\.documentElement/, 'updateProfileScrollProgress should not mutate :root');
    assert.doesNotMatch(morphSource, /\.style\.(left|top|width|height|maxWidth)\s*=/, 'updateProfileScrollProgress should not write layout properties each frame');

    const origin = await startClient(t);
    const page = await openProfile(t, origin);

    const initial = await snapshot(page);
    assert.equal(initial.scrollY, 0);
    assert.equal(initial.morph, false);
    assert.equal(initial.expandedIdentity, true);
    assert.equal(initial.count, null);
    assert.match(initial.nameText, /風見 あおい/);
    assert.match(initial.handleText, /@aoi/);
    assert.equal(initial.rootCollapse, '');
    assert.equal(initial.rootReveal, '');

    const samples = [];
    for (const y of [48, 96, 160, 240, 320]) {
        await scrollTo(page, y);
        samples.push(await snapshot(page));
    }

    const mid = samples[1];
    const collapsed = samples.at(-1);
    assert.equal(mid.morph, true, 'scrolling down should start the username morph');
    assert.equal(mid.identityInHeader, true, 'the username should move into the sticky header');
    assert.match(mid.identityTransform, /translate3d\(/);
    assert.match(mid.idTransform, /translate3d\(/);
    assert.ok(collapsed.header && collapsed.name.y < collapsed.header.y + collapsed.header.h, 'collapsed username should sit in the sticky header');
    assert.ok(collapsed.handle.x > collapsed.name.x + 8, 'collapsed handle should sit beside the username');
    assert.ok(collapsed.count, 'post count should appear while the header is collapsed');
    assert.match(collapsed.countText, /854 件のポスト/);
    assert.ok(collapsed.countOpacity > 0.9, `collapsed post count should be visible, got ${collapsed.countOpacity}`);
    assert.ok(collapsed.count.y >= collapsed.name.y, 'post count should sit under the collapsed username');

    for (const sample of samples) {
        assert.equal(sample.rootCollapse, '', ':root should not receive --profile-collapse during scroll');
        assert.equal(sample.rootReveal, '', ':root should not receive --profile-header-reveal during scroll');
        assert.doesNotMatch(sample.rootStyle, /--profile-collapse|--profile-header-reveal/);
        assert.equal(sample.identityWidth, samples[0].identityWidth, 'identity width should stay fixed while scrolling');
        assert.equal(sample.identityHeight, samples[0].identityHeight, 'identity height should stay fixed while scrolling');
        assert.equal(sample.identityLeft, samples[0].identityLeft, 'identity left should stay fixed while scrolling');
        assert.equal(sample.identityTop, samples[0].identityTop, 'identity top should stay fixed while scrolling');
        assert.equal(sample.idLeft, samples[0].idLeft, 'handle left should stay fixed while scrolling');
        assert.equal(sample.idTop, samples[0].idTop, 'handle top should stay fixed while scrolling');
        assert.equal(sample.idWidth, samples[0].idWidth, 'handle width should stay fixed while scrolling');
        assert.equal(sample.idHeight, samples[0].idHeight, 'handle height should stay fixed while scrolling');
        assert.match(sample.identityTransform, /translate3d\(/);
        assert.match(sample.idTransform, /translate3d\(/);
    }
    assert.notEqual(samples[0].identityTransform, collapsed.identityTransform, 'identity transform should change while scrolling');
    assert.notEqual(samples[0].idTransform, collapsed.idTransform, 'handle transform should change while scrolling');

    await scrollTo(page, 0);
    await page.waitForFunction(() => window.scrollY === 0 && !document.querySelector('.profile-morph-count') && document.querySelector('#profile-header .profile-identity h2'));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const restored = await snapshot(page);
    assert.equal(restored.scrollY, 0);
    assert.equal(restored.morph, false);
    assert.equal(restored.expandedIdentity, true);
    assert.equal(restored.count, null, 'returning to the top should remove the morph post count');
    assert.equal(documentHasNoMorphCount(restored), true);
    assert.match(restored.nameText, /風見 あおい/);
    assert.match(restored.handleText, /@aoi/);
    assert.ok(Math.abs(restored.name.y - initial.name.y) <= 2, `expanded username should return to its initial position, got ${restored.name.y} vs ${initial.name.y}`);
    assert.ok(Math.abs(restored.handle.y - initial.handle.y) <= 2, `expanded handle should return to its initial position, got ${restored.handle.y} vs ${initial.handle.y}`);
    assert.ok(restored.handle.y > restored.name.y, 'expanded handle should sit under the username');
    assert.equal(restored.rootCollapse, '');
    assert.equal(restored.rootReveal, '');
});

function documentHasNoMorphCount(snapshot) {
    return snapshot.count == null && snapshot.countText === '';
}
