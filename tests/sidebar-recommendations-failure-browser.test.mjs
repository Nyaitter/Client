import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];
async function waitUntil(predicate) {
    const deadline = Date.now() + 15000;
    while (!predicate()) {
        assert.ok(Date.now() < deadline, 'fixture condition timed out');
        await new Promise(resolve => setTimeout(resolve, 20));
    }
}

function account(id) {
    return { id, name: 'Viewer ' + id, handle_id: 'viewer' + id, icon_available: false,
        settings: { theme: 'light', auto_translate: false }, badges: [], available_badges: [], default_badges: [] };
}

function peer(id) {
    return { id, name: 'Recommended ' + id, handle_id: 'recommend' + id, icon_available: false };
}

async function fixture(t, engine, { holdInitial = false } = {}) {
    let active = 17, failing = !holdInitial;
    let releaseInitial;
    const initial = holdInitial && new Promise(resolve => { releaseInitial = resolve; });
    const requests = [];
    if (releaseInitial) t.after(releaseInitial);
    const c = await openClient({ engine, mobile: false, width: 1280, height: 800, posts: makePosts(2),
        onRealtime(ws) {
            ws.onMessage(raw => {
                if (JSON.parse(String(raw)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
            });
        },
        async onApi({ api, json, route }) {
            if (api === '/auth/me') return json({ user: account(active) }), true;
            if (api === '/auth/accounts') return json({ accounts: [account(17), account(18)] }), true;
            if (api === '/auth/accounts/switch') {
                active = 18;
                return json({ success: true }), true;
            }
            if (api === '/users/recommended') {
                const owner = active;
                requests.push(owner);
                if (owner === 17 && holdInitial && requests.length === 1) await initial;
                if (failing) await route.fulfill({ status: 503, json: { error: 'fixture temporary failure' } });
                else await json({ users: [peer(owner === 17 ? 34 : 35)] });
                return true;
            }
            if (api === '/ui/summary') return json({ notification_unread_count: 0, dm_unread_count: 0 }), true;
            if (api === '/groups/mine') return json({ groups: [] }), true;
            if (api === '/posts/trending-hashtags') return json({ tags: [], hashtags: [] }), true;
            return false;
        },
    });
    t.after(c.close);
    await c.page.locator('#timeline > .post').first().waitFor();
    await waitUntil(() => requests.length === 1);
    if (!holdInitial) await c.page.waitForTimeout(500);
    const nav = async (hash, screen) => {
        await c.page.locator('#nav-menu-top > a[href="' + hash + '"]').click();
        await c.page.waitForFunction(s => document.body.dataset.activeScreen === s, screen);
        await c.page.waitForTimeout(900);
    };
    return { ...c, requests, nav, releaseInitial,
        success() { failing = false; },
        recommendation(id) { return c.page.locator('#right-sidebar .recommend-user a[href="#profile/' + id + '"]'); },
    };
}

for (const engine of engines) {
    test(engine + ': sidebar failure is not retried by menu navigation, network recovery is', { timeout: 90000 }, async t => {
        const c = await fixture(t, engine);
        for (const [hash, screen] of [['#explore', 'explore-screen'], ['#settings', 'settings-screen'],
            ['#', 'main-screen'], ['#explore', 'explore-screen'], ['#', 'main-screen']]) {
            await c.nav(hash, screen);
            assert.deepEqual(c.requests, [17]);
        }
        c.success();
        await c.page.evaluate(() => window.dispatchEvent(new Event('online')));
        await c.recommendation(34).waitFor();
        assert.deepEqual(c.requests, [17, 17]);
        await c.nav('#settings', 'settings-screen');
        await c.nav('#', 'main-screen');
        assert.deepEqual(c.requests, [17, 17]);
        t.diagnostic(JSON.stringify({ startup: 1, menuAfterFailure: 0, onlineRecovery: 1, menuAfterSuccess: 0 }));
        assert.deepEqual(c.errors, []);
    });

    test(engine + ': viewport re-entry and explicit People panel allow a genuine retry', { timeout: 90000 }, async t => {
        const c = await fixture(t, engine);
        await c.page.setViewportSize({ width: 800, height: 800 });
        await c.page.waitForFunction(() => matchMedia('(max-width: 880px)').matches);
        await c.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await c.page.setViewportSize({ width: 1280, height: 800 });
        await c.page.waitForFunction(() => !matchMedia('(max-width: 880px)').matches);
        await waitUntil(() => c.requests.length >= 2);
        await c.page.waitForTimeout(450);
        assert.deepEqual(c.requests, [17, 17]);
        await c.nav('#explore', 'explore-screen');
        assert.deepEqual(c.requests, [17, 17]);
        c.success();
        await c.page.locator('#explore-tabs [data-explore-tab="people"]').click();
        await waitUntil(() => c.requests.length === 3);
        await c.page.locator('#explore-screen a[href="#profile/34"]').first().waitFor();
        await c.nav('#', 'main-screen');
        await c.recommendation(34).waitFor();
        assert.deepEqual(c.requests, [17, 17, 17]);
        assert.deepEqual(c.errors, []);
    });

    test(engine + ': stale recommendations cannot cross an account switch', { timeout: 90000 }, async t => {
        const c = await fixture(t, engine, { holdInitial: true });
        await c.page.waitForFunction(() => JSON.parse(localStorage.getItem('nyaitter_accounts') || '[]').some(a => a.id === 18));
        await c.page.locator('#account-button').click();
        await c.page.locator('.account-switcher-item[data-id="18"]').click();
        await c.recommendation(35).waitFor();
        c.releaseInitial();
        await c.page.waitForTimeout(400);
        assert.equal(await c.recommendation(34).count(), 0);
        assert.equal(await c.recommendation(35).count(), 1);
        assert.deepEqual(c.requests, [17, 18]);
        assert.deepEqual(c.errors, []);
    });
}
