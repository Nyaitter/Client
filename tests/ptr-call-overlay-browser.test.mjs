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
        color_theme: 'custom',
        custom_colors: { primary_color: '#80e0d0', primary_hover_color: '#60cbb9' },
    },
};

const peer = { id: 6, name: '風見 あおい', handle_id: 'aoi', scid: 'aoi', icon_data: '/avatars/blue.svg' };
const third = { id: 7, name: 'みずき', icon_data: '/avatars/pink.svg' };
const authors = { 1: me, 6: peer, 7: third };
const group = { id: 'group', title: '', member: [1, 6, 7], icon_member_ids: [7, 6], host_id: 1, icon_data: null, is_accepted: true };
const timelinePosts = [
    {
        id: 101,
        userid: 6,
        content: '通話バーを動かしてもタイムラインは引っ張られない。',
        created_at: '2026-12-27T02:40:00.000Z',
        like_count: 4,
        reply_count: 1,
        repost_count: 0,
        star_count: 1,
        liked: false,
        starred: false,
        attachments: [],
        author: peer,
    },
];

function json(res, body, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
}

function handleApi(req, res, url) {
    const path = url.pathname.replace(/^\/server/, '') || '/';
    if (path === '/status') {
        return json(res, { client_limits: { input: { post_content_length: { min: 0, max: 500 } } }, client_config: {} });
    }
    if (path === '/auth/me') return json(res, { user: me });
    if (path === '/auth/providers') return json(res, { providers: [], guestBrowsingAllowed: true });
    if (path === '/auth/accounts') return json(res, { accounts: [{ user: me }] });
    if (path === '/posts/page' || path === '/posts/recommended' || path === '/posts/trending') {
        return json(res, { posts: timelinePosts, has_more: false, next_cursor: null, context: { users: Object.values(authors) } });
    }
    if (path.startsWith('/posts/') && /^\d+$/.test(path.split('/')[2] || '')) {
        return json(res, timelinePosts[0]);
    }
    if (path === '/users/recommended') return json(res, { users: [peer] });
    if (path === '/users') {
        const ids = (url.searchParams.get('ids') || '').split(',').map(Number).filter(Boolean);
        return json(res, { users: ids.map((id) => authors[id]).filter(Boolean) });
    }
    if (path.startsWith('/users/') && /^\d+$/.test(path.split('/')[2] || '')) {
        return json(res, { user: authors[Number(path.split('/')[2])] || peer });
    }
    if (path === '/notifications' || path.startsWith('/notifications')) {
        return json(res, { notifications: [], unread_count: 0 });
    }
    if (path === '/dm') {
        return json(res, {
            dm: [{
                id: 'demo',
                title: '週末の散歩',
                member: [1, 6],
                is_accepted: true,
                latest_message: { id: '1', content: '着きました。', created_at: '2026-12-27T11:24:00.000Z' },
            }, group],
            members: [me, peer, third],
        });
    }
    if (path === '/dm/group') {
        if (req.method === 'PUT') {
            let body = '';
            req.on('data', chunk => body += chunk);
            req.on('end', () => {
                const update = JSON.parse(body);
                if (Object.hasOwn(update, 'icon_data')) group.icon_data = update.icon_data || null;
                return json(res, { dm: group });
            });
            return;
        }
        return json(res, { dm: [{ ...group, post: [] }], members: [me, peer, third] });
    }
    if (path === '/dm/demo') {
        return json(res, {
            dm: [{
                id: 'demo',
                title: '週末の散歩',
                member: [1, 6],
                is_accepted: true,
                post: [
                    { id: '1', type: 'user', userid: 6, content: '着きました。', created_at: '2026-12-27T11:24:00.000Z' },
                ],
            }],
            members: [me, peer],
        });
    }
    if (path === '/dm/keys/material') return json(res, {}, 410);
    if (path === '/calls/dm/demo') {
        return json(res, {
            active: true,
            title: '週末の散歩',
            role: 'member',
            participants: [{ id: 6 }],
            members: [me, peer],
            ice_servers: [],
        });
    }
    if (path.includes('/groups')) return json(res, { groups: [], invites: [], home_tab_limit: 5 });
    if (path === '/bookmark-folders') return json(res, { folders: [], next_cursor: null });
    if (path === '/lists' || path === '/lists/subscriptions') return json(res, { lists: [], next_cursor: null });
    return json(res, {});
}

async function startClient(t) {
    const server = createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname.startsWith('/server/') || url.pathname === '/server') {
            return handleApi(req, res, url);
        }
        if (/^\/avatars\/(blue|pink)\.svg$/.test(url.pathname)) {
            res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
            res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${url.pathname.includes('pink') ? '#d65b89' : '#5696dc'}"/><circle cx="16" cy="16" r="9" fill="white"/></svg>`);
            return;
        }
        if (url.pathname === '/manifest.json') {
            return json(res, { ...JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8')), api_url: '/server' });
        }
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

async function touchDrag(page, start, delta, steps = 10) {
    const cdp = await page.context().newCDPSession(page);
    const point = (x, y) => [{ x, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(start.x, start.y) });
    for (let i = 1; i <= steps; i += 1) {
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: point(start.x + (delta.x * i) / steps, start.y + (delta.y * i) / steps),
        });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
}

test('dragging the minimized call overlay does not trigger PTR', {
    timeout: 90_000,
}, async (t) => {
    assert.ok(existsSync(join(deps, 'node_modules/playwright/index.mjs')), 'Playwright browser deps are required');
    const origin = await startClient(t);
    const { chromium } = await import(pathToFileURL(join(deps, 'node_modules/playwright/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: [
            '--no-sandbox',
            '--disable-dev-shm-usage',
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            '--autoplay-policy=no-user-gesture-required',
        ],
    });
    t.after(() => browser.close());

    const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        locale: 'ja-JP',
    });
    t.after(() => context.close());
    await context.grantPermissions(['microphone', 'camera'], { origin });
    await context.addInitScript(() => {
        localStorage.setItem('nyaitter_call_appearance', 'system');
        window.__wakeLocks = { requests: 0, releases: 0 };
        Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: {
            async request(type) {
                if (type !== 'screen') throw new Error('Unexpected wake-lock type');
                window.__wakeLocks.requests++;
                const lock = new EventTarget();
                lock.released = false;
                lock.release = async () => {
                    if (lock.released) return;
                    lock.released = true;
                    window.__wakeLocks.releases++;
                    lock.dispatchEvent(new Event('release'));
                };
                return lock;
            },
        } });
        const Native = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Native {
            get connectionState() {
                const state = super.connectionState;
                if (state !== 'closed' && this.currentLocalDescription && this.currentRemoteDescription) return 'connected';
                return state;
            }
            get iceConnectionState() {
                const state = super.iceConnectionState;
                if (state !== 'closed' && this.currentLocalDescription && this.currentRemoteDescription) return 'connected';
                return state;
            }
        };
    });
    await context.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
        return route.abort();
    });
    await context.routeWebSocket(/\/realtime/, (ws) => {
        ws.onMessage((raw) => {
            let msg;
            try { msg = JSON.parse(String(raw)); } catch { return; }
            if (msg.type === 'ping') {
                ws.send(JSON.stringify({ type: 'pong' }));
            } else if (msg.type === 'call:join') {
                ws.send(JSON.stringify({
                    type: 'call:joined',
                    room: 'dm:demo',
                    request_id: msg.request_id,
                    role: 'member',
                    owner_id: 1,
                    ringing: false,
                    roster: [
                        { user_id: 1, name: me.name, handle_id: me.handle_id, role: 'member', muted: false, camera: false },
                    ],
                }));
            }
        });
    });

    const page = await context.newPage();
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
        const overlay = document.getElementById('loading-overlay');
        return overlay?.classList.contains('hidden') && document.querySelector('#timeline, .post');
    }, null, { timeout: 30000 });
    await page.waitForSelector('.post', { timeout: 15000 });

    // A real group DM uses the same ranked members in all three contexts.
    await page.evaluate(() => { location.hash = '#dm'; });
    const listAvatar = page.locator('[data-dm-id="group"].mcs-thread-item .dm-room-avatar');
    const getSources = locator => locator.locator('img').evaluateAll(images => images.map(img => img.getAttribute('src')));
    await listAvatar.waitFor({ state: 'visible', timeout: 15000 });
    const ranked = ['/avatars/pink.svg', '/avatars/blue.svg'];
    assert.deepEqual(await getSources(listAvatar), ranked);
    await page.locator('[data-dm-id="group"].mcs-thread-item').click();
    const headerAvatar = page.locator('.mcs-msg-topbar-avatar .dm-room-avatar');
    await headerAvatar.waitFor({ state: 'visible' });
    assert.deepEqual(await getSources(headerAvatar), ranked);
    await page.locator('.mcs-msg-topbar [data-action="open-dm-manage"]').click();
    const modal = page.locator('#dm-manage-modal');
    const manageAvatar = modal.locator('#dm-manage-icon-pick-btn .dm-room-avatar');
    await manageAvatar.waitFor({ state: 'visible', timeout: 15000 });
    assert.deepEqual(await getSources(manageAvatar), ranked);
    for (const avatar of [headerAvatar, manageAvatar]) {
        const geometry = await avatar.evaluate(el => {
            const outer = el.getBoundingClientRect();
            const host = el.parentElement.getBoundingClientRect();
            if (outer.width < host.width * .9 || outer.height < host.height * .9) throw new Error('avatar must fill its host');
            return [...el.querySelectorAll('img')].map(img => {
                const r = img.getBoundingClientRect();
                return { width: r.width / outer.width, inside: r.left >= outer.left - 1 && r.right <= outer.right + 1 && r.top >= outer.top - 1 && r.bottom <= outer.bottom + 1 };
            });
        });
        assert.equal(geometry.length, 2);
        assert.ok(geometry.every(g => g.inside), 'all group icon components are within their container');
        assert.ok(geometry[0].width >= .95 && geometry[1].width > .4 && geometry[1].width < .55);
    }
    // Upload and remove a custom room icon, without reloading or changing conversation.
    await modal.locator('#dm-manage-icon-input').setInputFiles({
        name: 'icon.png', mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR6sAAAAASUVORK5CYII=', 'base64'),
    });
    await modal.locator('#dm-manage-icon-remove-btn').waitFor({ state: 'visible', timeout: 15000 });
    const customIcon = (await getSources(manageAvatar))[0];
    assert.match(customIcon, /^data:image\/png/);
    assert.deepEqual(await getSources(headerAvatar), [customIcon]);
    await modal.locator('#dm-manage-icon-remove-btn').click();
    await modal.locator('#dm-manage-icon-remove-btn').waitFor({ state: 'hidden' });
    assert.deepEqual(await getSources(manageAvatar), ranked);
    assert.deepEqual(await getSources(headerAvatar), ranked);
    await modal.locator('.modal-close-btn').click();
    await modal.waitFor({ state: 'hidden' });
    await page.evaluate(() => { location.hash = '#dm'; });
    await listAvatar.waitFor({ state: 'visible' });
    assert.deepEqual(await getSources(listAvatar), ranked);

    await page.evaluate(() => { location.hash = '#call/dm/demo'; });
    const joinButton = page.locator('[data-call-action="join-mic"]');
    await joinButton.waitFor({ state: 'visible', timeout: 15000 });
    // Same real call controls that showed dark foreground on a custom accent.
    await page.locator('.mcs-prejoin [data-call-action="settings"]').click();
    const voice = page.locator('[data-call-settings]:visible [data-audio-mode="voice"]');
    await voice.waitFor({ state: 'visible' });
    assert.equal(await voice.evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    assert.equal(await voice.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(128, 224, 208)');
    const appearance = page.locator('[data-call-appearance]:visible');
    await appearance.selectOption('night');
    assert.equal(await voice.evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    await appearance.selectOption('system');
    await page.locator('[data-call-settings]:visible [data-call-action="close-settings"]').click();
    assert.deepEqual(await page.evaluate(() => window.__wakeLocks), { requests: 0, releases: 0 }, 'prejoin has no lock');
    await joinButton.click();
    await page.waitForSelector('[data-joined="true"]', { timeout: 15000 });
    await page.waitForFunction(() => window.__wakeLocks.requests === 1);
    assert.equal(await page.evaluate(() => window.__wakeLocks.releases), 0);
    await page.locator('[data-window-action="minimize"]').click();
    const bar = page.locator('.call-floating-bar');
    await bar.waitFor({ state: 'visible', timeout: 10000 });
    const callIcon = bar.locator('.call-floating-bar-icon');
    assert.equal(await callIcon.evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    assert.equal(await callIcon.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(128, 224, 208)');
    assert.equal(await callIcon.locator('svg').evaluate(el => getComputedStyle(el).stroke), 'rgb(255, 255, 255)');

    await page.evaluate(() => { location.hash = '#'; });
    await page.waitForSelector('.post', { timeout: 10000 });
    await bar.waitFor({ state: 'visible', timeout: 10000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(await page.evaluate(() => window.scrollY), 0);

    const before = await bar.boundingBox();
    assert.ok(before, 'minimized call overlay is visible');
    const start = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
    await touchDrag(page, start, { x: 0, y: 92 });
    await page.waitForTimeout(250);

    const after = await bar.boundingBox();
    assert.ok(after, 'minimized call overlay remains visible after drag');
    assert.ok(after.y - before.y > 40, `overlay should move downward, before=${before.y} after=${after.y}`);
    const ptrDuringDrag = await page.evaluate(() => {
        const indicator = document.getElementById('pull-to-refresh-indicator');
        return {
            pulling: indicator?.classList.contains('is-pulling') || false,
            ready: indicator?.classList.contains('is-ready') || false,
            refreshing: indicator?.classList.contains('is-refreshing') || false,
            scrollY: window.scrollY,
        };
    });
    assert.equal(ptrDuringDrag.pulling, false, 'dragging the call overlay must not start PTR');
    assert.equal(ptrDuringDrag.ready, false, 'dragging the call overlay must not ready PTR');
    assert.equal(ptrDuringDrag.refreshing, false, 'dragging the call overlay must not refresh');
    assert.equal(ptrDuringDrag.scrollY, 0);

    await page.waitForTimeout(550);
    const mute = page.locator('.call-floating-bar [data-call-bar-action="mute"]');
    const mutedBefore = await mute.getAttribute('aria-pressed');
    await mute.tap();
    await page.waitForTimeout(300);
    const mutedAfter = await mute.getAttribute('aria-pressed');
    assert.notEqual(mutedAfter, mutedBefore, 'mute control on the overlay still toggles');

    await page.locator('.call-floating-bar [data-call-bar-action="return"]').tap();
    await page.waitForSelector('[data-joined="true"]', { timeout: 10000 });
    assert.match(page.url(), /#call\/dm\/demo/);

    await page.locator('[data-window-action="minimize"]').click();
    await bar.waitFor({ state: 'visible', timeout: 10000 });
    await page.evaluate(() => { location.hash = '#'; window.scrollTo(0, 0); });
    await page.waitForSelector('.post', { timeout: 10000 });
    await page.waitForFunction(() => document.body.classList.contains('pull-to-refresh-enabled'), null, { timeout: 10000 });

    const timelineStart = await page.evaluate(() => {
        const post = document.querySelector('.post');
        const rect = post.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: Math.max(120, rect.top + 24) };
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: timelineStart.x, y: timelineStart.y, id: 1 }],
    });
    for (let i = 1; i <= 12; i += 1) {
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: timelineStart.x, y: timelineStart.y + i * 16, id: 1 }],
        });
    }
    const ptrDuringPull = await page.evaluate(() => {
        const indicator = document.getElementById('pull-to-refresh-indicator');
        return {
            pulling: indicator?.classList.contains('is-pulling') || false,
            ready: indicator?.classList.contains('is-ready') || false,
            distance: indicator?.style.getPropertyValue('--pull-distance') || '',
        };
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    assert.equal(ptrDuringPull.pulling, true, 'timeline pull-to-refresh still starts');
    assert.ok(
        ptrDuringPull.ready || Number.parseFloat(ptrDuringPull.distance) >= 34,
        `timeline PTR should travel far enough, distance=${ptrDuringPull.distance}`,
    );
    assert.deepEqual(await page.evaluate(() => window.__wakeLocks), { requests: 1, releases: 0 }, 'minimized call retains screen lock');
    await bar.locator('[data-call-bar-action="leave"]').tap();
    await bar.waitFor({ state: 'hidden', timeout: 10000 });
    await page.waitForFunction(() => window.__wakeLocks.releases === 1);
    assert.deepEqual(await page.evaluate(() => window.__wakeLocks), { requests: 1, releases: 1 });
});
