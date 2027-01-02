import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];
const members = [17, 18, 34].map(id => ({ id, name: 'Fixture ' + id, handle_id: 'fixture' + id, icon_available: false }));
const accounts = members.slice(0, 2).map(user => ({
    ...user, settings: { theme: 'light', auto_translate: false }, notification_unread_count: 0, dm_unread_count: 0,
    badges: [], available_badges: [], default_badges: [],
}));
const posts = makePosts(3).map(post => ({ ...post, userid: 34, author: members[2], community_notes: [] }));
const room = { id: 'room1', member: [17, 34], is_accepted: true, unread_count: 0,
    latest_message: { id: 'message1', type: 'user', userid: 34, content: 'Hello', created_at: '2027-01-01T00:00:00Z' } };

function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}

async function waitUntil(predicate, timeout = 20000) {
    const stop = Date.now() + timeout;
    while (!predicate()) {
        assert.ok(Date.now() < stop, 'fixture condition timed out');
        await new Promise(resolve => setTimeout(resolve, 20));
    }
}

async function setup(t, engine, { mobile = true, holdFirstSummary = false } = {}) {
    const requests = [], sockets = [], gates = [];
    let me = accounts[0], rejectConnections = false;
    let summaryCounts = { notification_unread_count: 2, dm_unread_count: 3 };
    const holdSummary = () => {
        const gate = deferred();
        gate.claimed = false;
        gates.push(gate);
        t.after(gate.resolve);
        return gate;
    };
    const first = holdFirstSummary ? holdSummary() : null;
    const c = await openClient({ engine, mobile, posts,
        async onApi({ api, json, route, url }) {
            requests.push({ api, method: route.request().method(), owner: me.id, query: url.search, at: Date.now() });
            if (api === '/auth/me') return json({ user: me }), true;
            if (api === '/auth/accounts') return json({ accounts }), true;
            if (api === '/auth/accounts/switch') {
                me = accounts[1];
                summaryCounts = { notification_unread_count: 8, dm_unread_count: 9 };
                return json({ success: true }), true;
            }
            if (api === '/ui/summary') {
                const snapshot = { ...summaryCounts };
                const gate = gates.find(gate => !gate.claimed);
                if (gate) {
                    gate.claimed = true;
                    await gate.promise;
                }
                try { await json(snapshot); }
                catch (error) { if (!gate) throw error; }
                return true;
            }
            if (api === '/groups/mine') return json({ groups: [], home_tab_limit: 0 }), true;
            if (api === '/users/recommended') return json({ users: [members[2]] }), true;
            if (api === '/users/presence') return json({ presence: {} }), true;
            if (api === '/posts/trending-hashtags') return json({ hashtags: [], tags: [] }), true;
            if (api === '/posts/page') return json({ posts, context: { users: members }, has_more: false }), true;
            if (api === '/notifications') return json({ notifications: [], notification_unread_count: 0, has_more: false }), true;
            if (api === '/notifications/read-all') return json({ notification_unread_count: 0 }), true;
            if (api === '/dm/keys/material') return route.fulfill({ status: 410, json: {} }), true;
            if (api === '/dm') return json({ dm: [room], members }), true;
            if (api === '/dm/unread-counts') return json({ unread_by_dm: {} }), true;
            return false;
        },
        onRealtime(ws) {
            const record = { ws, at: Date.now() };
            sockets.push(record);
            ws.onMessage(raw => {
                if (JSON.parse(String(raw)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
            });
            if (rejectConnections) ws.close({ code: 1011, reason: 'fixture interrupted' });
        },
    });
    t.after(c.close);
    await c.page.locator('#timeline > .post').first().waitFor();
    await waitUntil(() => sockets.length === 1 && requests.some(r => r.api === '/ui/summary'));
    const count = api => requests.filter(r => r.api === api).length;
    const nav = async (hash, screen) => {
        await c.page.locator('#nav-menu-top > a[href="' + hash + '"]').click();
        try {
            await c.page.waitForFunction(s => document.body.dataset.activeScreen === s, screen);
        } catch (error) {
            throw new Error(JSON.stringify(await c.page.evaluate(() => ({
                hash: location.hash, current: document.body.dataset.activeScreen,
            }))) + ' expected ' + hash + ' (' + screen + '): ' + error.message);
        }
        if (hash === '#dm') await c.page.locator('.mcs-thread-item[data-dm-id="room1"]').waitFor();
        if (hash === '#') await c.page.locator('#timeline > .post').first().waitFor();
        await c.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await c.page.waitForTimeout(900);
    };
    const badge = (href, n) => c.page.waitForFunction(({ href, text }) => {
        const item = document.querySelector('#nav-menu-top a[href="' + href + '"], #nav-overflow-panel a[href="' + href + '"]');
        return (item?.querySelector('.notification-badge')?.textContent || '') === text;
    }, { href, text: n === 0 ? '' : String(n) });
    const push = (type, count) => sockets.at(-1).ws.send(JSON.stringify({ type, unread_count: count }));
    return { ...c, requests, sockets, count, nav, badge, push, holdSummary, first,
        reject(value) { rejectConnections = value; },
        setSummary(notification, dm) { summaryCounts = { notification_unread_count: notification, dm_unread_count: dm }; },
        disconnect() { sockets.at(-1).ws.close({ code: 1011, reason: 'fixture interrupted' }); },
    };
}

for (const engine of engines) {
    test(engine + ': menu navigation does not restart shared requests; required screen requests remain', { timeout: 90000 }, async t => {
        const c = await setup(t, engine);
        await c.badge('#notifications', 2);
        await c.badge('#dm', 3);
        const start = c.requests.length;
        for (let repeat = 0; repeat < 2; repeat++) {
            await c.nav('#explore', 'explore-screen');
            await c.nav('#notifications', 'notifications-screen');
            await c.nav('#settings', 'settings-screen');
            await c.nav('#dm', 'dm-screen');
            await c.nav('#', 'main-screen');
        }
        // A visible page with a healthy socket also has no reason to reread shared data.
        await c.page.evaluate(() => {
            document.dispatchEvent(new Event('visibilitychange'));
            window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
            window.dispatchEvent(new Event('online'));
        });
        await c.page.waitForTimeout(250);
        const calls = c.requests.slice(start);
        const shared = ['/status', '/auth/me', '/auth/accounts', '/ui/summary', '/users/recommended', '/groups/mine', '/dm/unread-counts'];
        assert.deepEqual(calls.filter(r => shared.includes(r.api)), []);
        assert.equal(c.sockets.length, 1);
        assert.equal(calls.filter(r => r.api === '/dm/keys/material').length, 2);
        assert.equal(calls.filter(r => r.api === '/dm').length, 2);
        assert.equal(calls.filter(r => r.api === '/notifications' && r.method === 'GET').length, 2);
        assert.ok(calls.some(r => r.api === '/posts/trending-hashtags'));
        c.push('notification_unread_count', 5);
        c.push('dm_unread_count', 7);
        await c.badge('#notifications', 5);
        await c.badge('#dm', 7);
        t.diagnostic(JSON.stringify({ menuRequests: calls.map(r => r.method + ' ' + r.api), commonRequests: 0, sockets: c.sockets.length }));
        assert.deepEqual(c.errors, []);
    });

    test(engine + ': interrupted socket retries on its own schedule, not on menu taps', { timeout: 90000 }, async t => {
        const c = await setup(t, engine);
        await c.badge('#notifications', 2);
        c.reject(true);
        c.disconnect();
        // The fourth connection is the third retry (1, 2, 4 seconds). The next
        // retry must be 8 seconds away even when several screens are opened.
        await waitUntil(() => c.sockets.length >= 4);
        const lastAttempt = c.sockets[3].at;
        await c.page.waitForTimeout(100);
        c.reject(false);
        c.setSummary(6, 10);
        const start = c.requests.length;
        await c.nav('#explore', 'explore-screen');
        await c.nav('#settings', 'settings-screen');
        await c.nav('#', 'main-screen');
        await c.nav('#explore', 'explore-screen');
        await c.page.evaluate(() => {
            document.dispatchEvent(new Event('visibilitychange'));
            window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
        });
        await waitUntil(() => c.sockets.length >= 5);
        assert.ok(c.sockets[4].at - lastAttempt >= 7700, 'route or foreground event bypassed exponential retry');
        const beforeRecovery = c.requests.slice(start).filter(r => r.api === '/ui/summary' && r.at < c.sockets[4].at);
        assert.deepEqual(beforeRecovery, []);
        await c.badge('#notifications', 6);
        await c.badge('#dm', 10);
        const intervals = c.sockets.slice(1, 5).map((socket, i) => socket.at - c.sockets[i].at);
        assert.ok(intervals[0] >= 900 && intervals[1] >= 1900 && intervals[2] >= 3900);
        t.diagnostic(JSON.stringify({ retryIntervalsMs: intervals, menuSummaryRequests: beforeRecovery.length, summaryTotal: c.count('/ui/summary') }));
        c.push('dm_unread_count', 0);
        await c.badge('#dm', 0);
        assert.deepEqual(c.errors, []);
    });

    test(engine + ': offline does not poll and online restores the socket', { timeout: 90000 }, async t => {
        const c = await setup(t, engine);
        await c.badge('#notifications', 2);
        const start = c.count('/ui/summary');
        await c.context.setOffline(true);
        await c.page.waitForFunction(() => navigator.onLine === false);
        c.disconnect();
        await c.page.waitForTimeout(1600);
        assert.equal(c.count('/ui/summary'), start);
        assert.equal(c.sockets.length, 1);
        c.setSummary(4, 6);
        await c.context.setOffline(false);
        await c.page.waitForFunction(() => navigator.onLine === true);
        await waitUntil(() => c.sockets.length === 2);
        await c.badge('#notifications', 4);
        await c.badge('#dm', 6);
        assert.equal(c.count('/ui/summary'), start + 1);
        assert.deepEqual(c.errors, []);
    });

    test(engine + ': stale summary cannot overwrite push counts; recovery coalesces pending reads', { timeout: 90000 }, async t => {
        const c = await setup(t, engine, { holdFirstSummary: true });
        assert.ok(c.first.claimed);
        c.push('notification_unread_count', 7);
        c.push('dm_unread_count', 9);
        await c.badge('#notifications', 7);
        await c.badge('#dm', 9);
        c.first.resolve();
        await c.page.waitForTimeout(250);
        await c.badge('#notifications', 7);
        await c.badge('#dm', 9);
        const recovery = c.holdSummary();
        c.setSummary(12, 13);
        c.disconnect();
        await waitUntil(() => recovery.claimed);
        const requestsWhileHeld = c.count('/ui/summary');
        const socketCount = c.sockets.length;
        c.setSummary(14, 15);
        c.disconnect();
        await waitUntil(() => c.sockets.length > socketCount);
        await c.page.waitForTimeout(150);
        assert.equal(c.count('/ui/summary'), requestsWhileHeld, 'reconnect duplicated in-flight summary');
        recovery.resolve();
        await c.badge('#notifications', 14);
        await c.badge('#dm', 15);
        assert.equal(c.count('/ui/summary'), requestsWhileHeld + 1, 'recovery needs one post-open reconciliation');
        assert.deepEqual(c.errors, []);
    });

    test(engine + ': a hung summary is cancelled before the queued recovery read', { timeout: 90000 }, async t => {
        const c = await setup(t, engine, { holdFirstSummary: true });
        const failures = [];
        c.page.on('requestfailed', request => {
            if (new URL(request.url()).pathname.endsWith('/ui/summary')) failures.push(request.failure());
        });
        c.setSummary(4, 8);
        c.disconnect();
        await waitUntil(() => c.sockets.length === 2);
        assert.equal(c.count('/ui/summary'), 1);
        // Do not release the old request: the SDK transport must cancel it and
        // the already-requested reconciliation must run on the recovered socket.
        await c.badge('#notifications', 4);
        await c.badge('#dm', 8);
        const summaries = c.requests.filter(r => r.api === '/ui/summary');
        assert.equal(summaries.length, 2);
        assert.ok(summaries[1].at - summaries[0].at >= 9500);
        await waitUntil(() => failures.length === 1);
        c.first.resolve();
        assert.deepEqual(c.errors, []);
    });

    test(engine + ': notification list read updates are independent of an in-flight DM summary', { timeout: 90000 }, async t => {
        const c = await setup(t, engine, { holdFirstSummary: true });
        await c.nav('#notifications', 'notifications-screen');
        await waitUntil(() => c.count('/notifications/read-all') === 1);
        c.first.resolve();
        await c.badge('#dm', 3);
        await c.badge('#notifications', 0);
        assert.equal(c.count('/ui/summary'), 1);
        assert.deepEqual(c.errors, []);
    });

    test(engine + ': replacing the current account metadata does not create a second in-flight summary', { timeout: 90000 }, async t => {
        const c = await setup(t, engine, { mobile: false, holdFirstSummary: true });
        // The desktop settings profile reloads its badge inventory and replaces
        // the current-user metadata, but the authenticated account is the same.
        await c.nav('#settings', 'settings-screen');
        await waitUntil(() => c.count('/auth/me') === 2);
        c.setSummary(6, 7);
        c.disconnect();
        await waitUntil(() => c.sockets.length === 2);
        await c.page.waitForTimeout(200);
        assert.equal(c.count('/ui/summary'), 1);
        c.first.resolve();
        await c.badge('#notifications', 6);
        await c.badge('#dm', 7);
        assert.equal(c.count('/ui/summary'), 2);
        assert.deepEqual(c.errors, []);
    });

    test(engine + ': old-account summary never overwrites switched-account badges', { timeout: 90000 }, async t => {
        const c = await setup(t, engine, { mobile: false, holdFirstSummary: true });
        assert.ok(c.first.claimed);
        // Exercise the actual account switcher, including server auth and the new socket.
        await c.page.waitForFunction(() => JSON.parse(localStorage.getItem('nyaitter_accounts') || '[]').some(a => a.id === 18));
        await c.page.locator('#account-button').click();
        await c.page.locator('.account-switcher-item[data-id="18"]').click();
        await c.page.waitForFunction(() => document.querySelector('#account-button .name')?.textContent === 'Fixture 18');
        await c.badge('#notifications', 8);
        await c.badge('#dm', 9);
        c.first.resolve();
        await c.page.waitForTimeout(250);
        await c.badge('#notifications', 8);
        await c.badge('#dm', 9);
        assert.deepEqual(c.requests.filter(r => r.api === '/ui/summary').map(r => r.owner), [17, 18]);
        assert.equal(c.sockets.length, 2);
        assert.deepEqual(c.errors, []);
    });
}
