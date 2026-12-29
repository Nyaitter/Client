import assert from 'node:assert/strict';
import { routeSoundPack } from './support/sound-pack.mjs';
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

const me = { id: 1, name: 'みけねこ', handle_id: 'mikeneko', scid: 'mikeneko', icon_url: null, admin: false, star: [], like: [], follow: [], settings: { language: 'ja', theme: 'light' } };
const aoi = { id: 6, name: 'あおい', handle_id: 'aoi', scid: 'aoi' };
const botan = { id: 7, name: 'ぼたん', handle_id: 'botan', scid: 'botan' };
const members = [me, aoi, botan];
const memberIds = members.map((member) => member.id);

function json(res, body, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
}

async function startClient(t, { active = false } = {}) {
    const server = createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname.startsWith('/server/') || url.pathname === '/server') {
            const path = url.pathname.replace(/^\/server/, '') || '/';
            if (path === '/status') return json(res, { client_limits: { input: { post_content_length: { min: 0, max: 500 } } }, client_config: {} });
            if (path === '/auth/me') return json(res, { user: me });
            if (path === '/auth/providers') return json(res, { providers: [], guestBrowsingAllowed: true });
            if (path === '/auth/accounts') return json(res, { accounts: [{ user: me }] });
            if (path.startsWith('/posts/')) return json(res, { posts: [], has_more: false, next_cursor: null, context: { users: [] } });
            if (path === '/users') {
                const ids = (url.searchParams.get('ids') || '').split(',').map(Number).filter(Boolean);
                return json(res, { users: ids.map((id) => members.find((member) => member.id === id)).filter(Boolean) });
            }
            if (path === '/notifications' || path.startsWith('/notifications')) return json(res, { notifications: [], unread_count: 0 });
            if (path === '/dm' || path === '/dm/g1') {
                return json(res, {
                    dm: [{ id: 'g1', title: 'グループ', member: memberIds, is_accepted: true, post: [] }],
                    members,
                });
            }
            if (path === '/dm/keys/material') return json(res, {}, 410);
            if (path === '/calls/dm/g1') {
                return json(res, {
                    active,
                    title: 'グループ',
                    role: 'member',
                    participants: active ? [{ id: 6, user_id: 6, name: aoi.name }] : [],
                    members,
                    ice_servers: [],
                });
            }
            if (path.includes('/groups')) return json(res, { groups: [], invites: [], home_tab_limit: 5 });
            return json(res, {});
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
    return 'http://127.0.0.1:' + server.address().port;
}

const selfRoster = [{ user_id: 1, name: me.name, role: 'member', muted: false, camera: false }];
const withOther = [...selfRoster, { user_id: 6, name: aoi.name, role: 'member', muted: false, camera: false }];

async function openGroup(t, { ringing = false, roster = selfRoster, active = false, joinExisting = false } = {}) {
    const origin = await startClient(t, { active });
    const { chromium } = await import(pathToFileURL(join(deps, 'node_modules/playwright/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    });
    t.after(() => browser.close());
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
    t.after(() => context.close());
    await routeSoundPack(context);
    await context.grantPermissions(['microphone', 'camera'], { origin });
    await context.addInitScript(() => {
        window.__audio = [];
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
            window.__audio.push({ kind: 'start', loop: this.loop });
            return start.apply(this, args);
        };
        const stop = AudioBufferSourceNode.prototype.stop;
        AudioBufferSourceNode.prototype.stop = function (...args) {
            window.__audio.push({ kind: 'stop' });
            return stop.apply(this, args);
        };
    });
    let socket = null;
    let rejectNextJoin = false;
    let acceptedJoins = 0;
    await context.routeWebSocket(/\/realtime/, (ws) => {
        socket = ws;
        ws.onMessage((raw) => {
            let msg;
            try { msg = JSON.parse(String(raw)); } catch { return; }
            if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
            else if (msg.type === 'call:join') {
                if (rejectNextJoin) {
                    rejectNextJoin = false;
                    ws.send(JSON.stringify({ type: 'call:error', room: 'dm:g1', request_id: msg.request_id, message: 'Join rejected' }));
                    return;
                }
                acceptedJoins++;
                ws.send(JSON.stringify({
                    type: 'call:joined',
                    room: 'dm:g1',
                    request_id: msg.request_id,
                    role: 'member',
                    owner_id: 1,
                    ringing,
                    roster,
                }));
            }
        });
    });
    const page = await context.newPage();
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 30000 });
    await page.evaluate(() => { location.hash = '#dm/g1'; });
    if (joinExisting) {
        const join = page.locator('[data-msg-action="call-join-mic"]');
        await join.waitFor({ state: 'visible', timeout: 15000 });
        await join.click();
    } else {
        const button = page.locator('[data-msg-action="call-mic"]');
        await button.waitFor({ state: 'visible', timeout: 15000 });
        await button.click();
    }
    await page.waitForSelector('[data-joined="true"]', { timeout: 15000 });
    return {
        page,
        acceptedJoins: () => acceptedJoins,
        disconnectAndRejectNextJoin() {
            rejectNextJoin = true;
            socket.close({ code: 1012, reason: 'Restart' });
        },
        send(event) { socket.send(JSON.stringify({ room: 'dm:g1', ...event })); },
        audio: () => page.evaluate(() => window.__audio.map((item) => item.kind)),
    };
}

test('グループ通話を始めると、自分だけの間はコール音が鳴り続ける', { timeout: 90000 }, async (t) => {
    const call = await openGroup(t, { ringing: false });
    await call.page.waitForFunction(() => window.__audio.some((item) => item.kind === 'start'), null, { timeout: 10000 });
    await call.page.waitForTimeout(1500);
    assert.deepEqual(await call.audio(), ['start']);
    assert.equal(await call.page.locator('[data-call-status]').textContent(), '呼び出し中…');
});

test('グループ通話のコール音は、他の参加者が1人入ると止まる', { timeout: 90000 }, async (t) => {
    const call = await openGroup(t, { ringing: true });
    await call.page.waitForFunction(() => window.__audio.some((item) => item.kind === 'start'), null, { timeout: 10000 });
    call.send({ type: 'call:roster', roster: withOther });
    await call.page.waitForFunction(() => window.__audio.some((item) => item.kind === 'stop'), null, { timeout: 10000 });
    assert.deepEqual(await call.audio(), ['start', 'stop']);
});

test('グループ通話のコール音は、退出すると止まる', { timeout: 90000 }, async (t) => {
    const call = await openGroup(t, { ringing: false });
    await call.page.waitForFunction(() => window.__audio.some((item) => item.kind === 'start'), null, { timeout: 10000 });
    await call.page.locator('[data-call-action="leave"]').click();
    await call.page.waitForFunction(() => window.__audio.some((item) => item.kind === 'stop'), null, { timeout: 10000 });
    assert.deepEqual(await call.audio(), ['start', 'stop']);
});

test('グループ通話のコール音は、タイムアウトで止まる', { timeout: 120000 }, async (t) => {
    const call = await openGroup(t, { ringing: false });
    await call.page.waitForFunction(() => window.__audio.some((item) => item.kind === 'start'), null, { timeout: 10000 });
    await call.page.waitForFunction(() => window.__audio.some((item) => item.kind === 'stop'), null, { timeout: 40000 });
    assert.deepEqual(await call.audio(), ['start', 'stop']);
});

test('すでに他の参加者がいるグループ通話へ参加してもコール音は鳴らない', { timeout: 90000 }, async (t) => {
    const call = await openGroup(t, { ringing: false, roster: withOther, active: true, joinExisting: true });
    await call.page.waitForTimeout(1500);
    assert.deepEqual(await call.audio(), []);
});

test('再参加に失敗した通話はヘッダーと縮小バーで切断を示し、再試行で復帰する', { timeout: 90000 }, async (t) => {
    const call = await openGroup(t, { active: true, joinExisting: true, roster: withOther });
    const { page } = call;
    call.disconnectAndRejectNextJoin();
    const retry = page.locator('[data-call-action="join-retry"]');
    await retry.waitFor({ state: 'visible' });
    const failedLabel = await page.locator('[data-call-status]').textContent();
    assert.equal(failedLabel, '接続が切れました。再接続してください。');
    assert.equal(await page.locator('[data-call-connection]').textContent(), failedLabel);
    await page.evaluate(() => { location.hash = '#dm/g1'; });
    const bar = page.locator('[data-call-bar-status]');
    await bar.waitFor({ state: 'visible' });
    assert.equal(await bar.textContent(), failedLabel);
    await page.locator('[data-call-bar-action="return"]').click();
    await retry.click();
    await retry.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => {
        const panel = document.querySelector('[data-call-connection]')?.closest('[data-connection]');
        return panel?.dataset.joined === 'true' && !['disconnected', 'reconnecting'].includes(panel.dataset.connection);
    });
    assert.equal(call.acceptedJoins(), 2);
    assert.notEqual(await page.locator('[data-call-connection]').textContent(), failedLabel);
});
