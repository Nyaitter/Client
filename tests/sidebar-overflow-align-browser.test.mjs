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
        
        home_tabs: ['foryou', 'following'],
        color_theme: 'nyaitter',
    },
};
const peer = { id: 6, name: '風見 あおい', handle_id: 'aoi', scid: 'aoi' };
const authors = { 1: me, 6: peer };
const posts = [{
    id: 101,
    userid: 6,
    content: 'サイドバーのその他メニュー',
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

async function openPage(t, origin, viewport, theme = 'light') {
    me.settings.theme = theme;
    const { chromium } = await import(pathToFileURL(join(deps, 'node_modules/playwright/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const context = await browser.newContext({
        viewport,
        locale: 'ja-JP',
        colorScheme: theme,
        isMobile: viewport.width <= 430,
        hasTouch: viewport.width <= 430,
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
        return overlay?.classList.contains('hidden') && document.querySelector('#timeline, .post');
    }, null, { timeout: 30000 });
    return page;
}

async function measureOverflow(page, { mobile }) {
    if (mobile) {
        await page.click('#account-button');
        await page.waitForSelector('#mobile-sidebar-overlay');
        await page.locator('#mobile-sidebar-overlay .nav-overflow-toggle').click();
        await page.waitForSelector('#mobile-nav-overflow-panel:not(.hidden)');
    } else {
        await page.locator('#left-nav .nav-overflow-toggle').click();
        await page.waitForSelector('#nav-overflow-panel:not(.hidden)');
    }
    await page.waitForFunction(isMobile => {
        const panel=document.querySelector(isMobile?'#mobile-nav-overflow-panel':'#nav-overflow-panel');
        const drawer=isMobile?document.querySelector('#mobile-sidebar-overlay .mobile-sidebar-panel'):null;
        const settled=el=>!el||el.getAnimations().every(a=>a.playState==='idle'||a.playState==='finished');
        return panel&&settled(panel)&&settled(drawer)&&getComputedStyle(panel).opacity==='1';
    },mobile,{timeout:2500});
    return page.evaluate((isMobile) => {
        const column = [...document.querySelectorAll(isMobile
            ? '.mobile-sidebar-menu > a.nav-item, .mobile-sidebar-menu .nav-overflow-toggle'
            : '#nav-menu-top > a.nav-item, #nav-menu-top .nav-overflow-toggle')]
            .filter((el) => el.querySelector('svg') && el.getClientRects().length);
        const popover = [...document.querySelectorAll(isMobile
            ? '#mobile-nav-overflow-panel a.nav-item'
            : '#nav-overflow-panel a.nav-item')]
            .filter((el) => el.querySelector('svg') && el.getClientRects().length);
        const axis = (el) => {
            const svg = el.querySelector('svg').getBoundingClientRect();
            const text = el.querySelector('.nav-item-text')?.getBoundingClientRect();
            return {
                label: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 16),
                svgCenterX: svg.left + svg.width / 2,
                svgLeft: svg.left,
                textLeft: text && text.width ? text.left : null,
            };
        };
        const panel = document.querySelector(isMobile ? '#mobile-nav-overflow-panel' : '#nav-overflow-panel');
        const panelRect = panel.getBoundingClientRect();
        return {
            column: column.map(axis),
            popover: popover.map(axis),
            panel: {
                left: panelRect.left,
                right: panelRect.right,
                top: panelRect.top,
                bottom: panelRect.bottom,
            },
            viewport: { width: window.innerWidth, height: window.innerHeight },
        };
    }, mobile);
}

function assertAligned(sample, { labels }) {
    assert.ok(sample.column.length >= 3, 'sidebar column icons should render');
    assert.ok(sample.popover.length >= 2, 'popover should include Lists and Analytics');
    const axis = sample.column[0].svgCenterX;
    for (const row of sample.column) {
        assert.ok(Math.abs(row.svgCenterX - axis) < 0.6, `${row.label} left the sidebar axis`);
    }
    for (const row of sample.popover) {
        assert.ok(Math.abs(row.svgCenterX - axis) < 0.6, `${row.label} icon is off the sidebar axis`);
        if (labels && sample.column[0].textLeft != null && row.textLeft != null) {
            assert.ok(Math.abs(row.textLeft - sample.column[0].textLeft) < 0.8, `${row.label} label is off the sidebar axis`);
        }
    }
    assert.ok(sample.panel.left >= 0, 'popover clipped on the left');
    assert.ok(sample.panel.right <= sample.viewport.width, 'popover clipped on the right');
    assert.ok(sample.panel.top >= 0, 'popover clipped on the top');
    assert.ok(sample.panel.bottom <= sample.viewport.height, 'popover clipped on the bottom');
}

test('mobile and desktop More popovers keep Lists and Analytics on the sidebar axis', {
    timeout: 90_000,
}, async (t) => {
    assert.ok(existsSync(join(deps, 'node_modules/playwright/index.mjs')), 'Playwright browser deps are required');
    const origin = await startClient(t);

    const mobileLight = await openPage(t, origin, { width: 390, height: 844 }, 'light');
    assertAligned(await measureOverflow(mobileLight, { mobile: true }), { labels: true });

    const mobileDark = await openPage(t, origin, { width: 390, height: 844 }, 'dark');
    assertAligned(await measureOverflow(mobileDark, { mobile: true }), { labels: true });

    const desktop = await openPage(t, origin, { width: 1280, height: 800 }, 'light');
    assertAligned(await measureOverflow(desktop, { mobile: false }), { labels: true });
});
