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

function handleApi(req, res, url, fixture) {
    const current = fixture.me;
    const other = fixture.peer;
    const known = { [current.id]: current, [other.id]: other };
    const feed = fixture.posts;
    const path = url.pathname.replace(/^\/server/, '') || '/';
    if (path === '/status') return json(res, { client_limits: { input: { post_content_length: { min: 0, max: 500 } } }, client_config: {} });
    if (path === '/auth/me') return json(res, { user: current });
    if (path === '/auth/providers') return json(res, { providers: [], guestBrowsingAllowed: true });
    if (path === '/auth/accounts') return json(res, { accounts: [{ user: current }] });
    if (path === '/posts/page' || path === '/posts/recommended' || path === '/posts/trending') {
        return json(res, { posts: feed, has_more: false, next_cursor: null, context: { users: Object.values(known) } });
    }
    if (path.startsWith('/posts/')) return json(res, feed[0]);
    if (path === '/users/recommended') return json(res, { users: [other] });
    if (path === '/users') {
        const ids = (url.searchParams.get('ids') || '').split(',').map(Number).filter(Boolean);
        return json(res, { users: ids.map((id) => known[id]).filter(Boolean) });
    }
    if (path.startsWith('/users/') && /^\d+$/.test(path.split('/')[2] || '')) {
        const id = Number(path.split('/')[2]);
        return json(res, { user: known[id] || other });
    }
    if (path === '/notifications' || path.startsWith('/notifications')) return json(res, { notifications: [], unread_count: 0 });
    if (path === '/dm') return json(res, { dm: [], members: [] });
    if (path.includes('/groups')) return json(res, { groups: [], invites: [], home_tab_limit: 5 });
    if (path === '/bookmark-folders') return json(res, { folders: [], next_cursor: null });
    if (path === '/lists' || path === '/lists/subscriptions') return json(res, { lists: [], next_cursor: null });
    if (path === '/settings' || path.startsWith('/users/me')) return json(res, { user: current });
    return json(res, {});
}

async function startClient(t, fixture = { me, peer, posts }) {
    const server = createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname.startsWith('/server/') || url.pathname === '/server') return handleApi(req, res, url, fixture);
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

async function openProfile(t, origin, options = {}) {
    const viewport = options.viewport || { width: 390, height: 844 };
    const profileId = options.profileId || 6;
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
    await page.goto(origin + '/#profile/' + profileId, { waitUntil: 'domcontentloaded' });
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
            titleInHeader: Boolean(document.getElementById('page-title') && header?.contains(document.getElementById('page-title'))),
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
    assert.match(morphSource, /setClipWidth\(/, 'updateProfileScrollProgress should clip with cached widths');
    assert.doesNotMatch(morphSource, /getBoundingClientRect\(/, 'updateProfileScrollProgress should not measure layout while scrolling');
    assert.doesNotMatch(morphSource, /offsetWidth|offsetHeight|getComputedStyle\(/, 'updateProfileScrollProgress should not read layout while scrolling');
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
    assert.equal(initial.titleInHeader, true, '#page-title should stay inside #page-header');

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
        assert.equal(sample.titleInHeader, true, '#page-title should stay inside #page-header while scrolling');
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

const longMe = {
    ...me,
    name: 'とても長い表示名のユーザーです',
    handle_id: 'very_long_handle_name',
    scid: 'very_long_handle_name',
};
const longPeer = {
    ...peer,
    id: 7,
    name: 'Scratch大好き長い名前ユーザー',
    handle_id: 'scratch_lover_handle',
    scid: 'scratch_lover_handle',
};

async function readLongMorph(page) {
    return page.evaluate(() => {
        const header = document.getElementById('page-header');
        const title = document.getElementById('page-title');
        const identity = document.querySelector('.profile-morph-identity');
        const name = identity?.querySelector('h2');
        const handle = identity?.querySelector('.user-id');
        const nameEllipsis = identity?.querySelector('.profile-morph-name-ellipsis');
        const idEllipsis = identity?.querySelector('.profile-morph-id-ellipsis');
        const box = (el) => {
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            return { x: rect.x, y: rect.y, w: rect.width, h: rect.height, right: rect.right };
        };
        const clipRight = (el) => {
            if (!el) return 0;
            const style = getComputedStyle(el);
            const match = /inset\(\s*[\d.]+px\s+([\d.]+)px/.exec(style.clipPath || '');
            const hidden = match ? Number(match[1]) : 0;
            const rect = el.getBoundingClientRect();
            const scale = el.offsetWidth ? rect.width / el.offsetWidth : 1;
            return rect.right - hidden * scale;
        };
        return {
            titleInHeader: Boolean(title && header?.contains(title)),
            headerReveal: header?.style.getPropertyValue('--profile-header-reveal') || '',
            header: box(header),
            name: box(name),
            handle: box(handle),
            nameVisibleRight: clipRight(name),
            handleVisibleRight: clipRight(handle),
            identityVisibleRight: clipRight(identity),
            nameClip: name ? getComputedStyle(name).clipPath : '',
            handleClip: handle ? getComputedStyle(handle).clipPath : '',
            nameEllipsisOpacity: nameEllipsis ? Number(getComputedStyle(nameEllipsis).opacity) : 0,
            idEllipsisOpacity: idEllipsis ? Number(getComputedStyle(idEllipsis).opacity) : 0,
            nameEllipsis: box(nameEllipsis),
            idEllipsis: box(idEllipsis),
            identityWidth: identity?.style.width || '',
            nameText: name?.textContent?.trim() || '',
            handleText: handle?.textContent?.trim() || '',
        };
    });
}

test('long profile names and handles stay clipped inside the mobile header', {
    timeout: 120_000,
}, async (t) => {
    assert.ok(existsSync(join(deps, 'node_modules/playwright/index.mjs')), 'Playwright browser deps are required');
    const longPosts = Array.from({ length: 24 }, (_, index) => ({
        ...posts[index],
        userid: longPeer.id,
        author: longPeer,
    }));
    const origin = await startClient(t, { me: longMe, peer: longPeer, posts: longPosts });
    for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
        for (const profile of [
            { id: 1, name: longMe.name, handle: '@very_long_handle_name' },
            { id: 7, name: longPeer.name, handle: '@scratch_lover_handle' },
        ]) {
            const page = await openProfile(t, origin, { viewport, profileId: profile.id });
            const initialName = await page.evaluate(() => {
                const name = document.querySelector('#profile-header .profile-identity h2');
                if (!name) return 0;
                const range = document.createRange();
                range.selectNodeContents(name);
                return range.getBoundingClientRect().width;
            });
            await scrollTo(page, 8);
            const start = await readLongMorph(page);
            assert.equal(start.titleInHeader, true);
            assert.ok(Math.abs((start.nameVisibleRight - start.name.x) - initialName) < 28, `morph start should not jump the long username at ${viewport.width}px`);

            await scrollTo(page, 320);
            const collapsed = await readLongMorph(page);
            assert.equal(collapsed.titleInHeader, true, '#page-title should remain inside #page-header');
            assert.match(collapsed.nameText, new RegExp(profile.name));
            assert.match(collapsed.handleText, new RegExp(profile.handle));
            assert.ok(collapsed.nameVisibleRight <= collapsed.header.right + 1, `long username should stay inside the header at ${viewport.width}px`);
            assert.ok(collapsed.handleVisibleRight <= collapsed.header.right + 1, `long handle should stay inside the header at ${viewport.width}px`);
            assert.ok(collapsed.identityVisibleRight <= collapsed.header.right + 1, `morph identity should stay inside the header at ${viewport.width}px`);
            assert.ok(collapsed.handle.x >= collapsed.nameVisibleRight - 2, `collapsed handle should not overlap the clipped username at ${viewport.width}px`);
            assert.ok(collapsed.nameVisibleRight < collapsed.name.right - 4 || collapsed.nameEllipsisOpacity > 0.9, `long username should clip or ellipsize at ${viewport.width}px`);
            if (collapsed.handle.right > collapsed.header.right - 1 || collapsed.idEllipsisOpacity > 0.9 || collapsed.handleVisibleRight < collapsed.handle.right - 4) {
                assert.ok(collapsed.handleVisibleRight <= collapsed.header.right + 1, `long handle should stay inside the header at ${viewport.width}px`);
            }
            if (collapsed.handle.right > collapsed.identityVisibleRight + 1) {
                assert.ok(collapsed.handleVisibleRight < collapsed.handle.right - 4 || collapsed.idEllipsisOpacity > 0.9, `overflowing handle should clip or ellipsize at ${viewport.width}px`);
            }
            if (collapsed.nameEllipsisOpacity > 0.9) {
                assert.ok(collapsed.nameEllipsis.right <= collapsed.header.right + 1, 'username ellipsis should stay inside the header');
            }
            if (collapsed.idEllipsisOpacity > 0.9) {
                assert.ok(collapsed.idEllipsis.right <= collapsed.header.right + 1, 'handle ellipsis should stay inside the header');
            }
        }
    }
});
