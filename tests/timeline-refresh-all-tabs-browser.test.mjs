import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts, postTop, topVisiblePostId } from './support/client-harness.mjs';

const existing = makePosts(10, { startId: 100 });
const author = { id: 18, name: 'Author', handle_id: 'author' };
const viewer = {
    id: 17,
    name: 'Viewer',
    handle_id: 'viewer',
    settings: {
        theme: 'light',
        large_post_display: 'clamp',
        home_tabs: ['foryou', 'following', 'all', 'announce', 'groups'],
        home_group_tabs: { order: ['grp1'], hidden: [] },
        home_list_tabs: { order: ['news'], visible: ['news'] },
    },
};

const tabDefs = [
    { key: 'foryou' },
    { key: 'following' },
    { key: 'announce' },
    { key: 'group:grp1' },
    { key: 'list:news' },
];

function newPost(id) {
    return {
        id,
        userid: author.id,
        content: `新着ポスト ${id}`,
        author,
        created_at: '2026-12-29T00:00:00Z',
    };
}

function createApi() {
    const states = new Map(tabDefs.map(({ key }) => [key, {
        posts: [...existing],
        requests: [],
    }]));
    const stateFor = ({ api, url }) => {
        if (api === '/groups/grp1/posts') return states.get('group:grp1');
        if (api === '/lists/news/timeline') return states.get('list:news');
        if (api === '/posts/recommended/head') return states.get('foryou');
        if (api === '/posts/page') {
            const mode = url.searchParams.get('mode');
            const tab = url.searchParams.get('tab');
            if (mode === 'recommended') return states.get('foryou');
            if (tab === 'following') return states.get('following');
            if (tab === 'announce') return states.get('announce');
        }
        return null;
    };
    const onApi = async ({ api, url, json }) => {
        if (api === '/auth/me') return json({ user: viewer }), true;
        if (api === '/groups/mine') {
            return json({ groups: [{ id: 'grp1', name: 'グループ' }], home_tab_limit: 0 }), true;
        }
        if (api === '/lists') {
            return json({ lists: [{ id: 'news', name: 'リスト', owner_id: author.id }] }), true;
        }
        if (api === '/lists/subscriptions') return json({ lists: [] }), true;
        const state = stateFor({ api, url });
        if (!state) return false;
        state.requests.push({
            api,
            mode: url.searchParams.get('mode'),
            tab: url.searchParams.get('tab'),
        });
        return json({
            posts: state.posts,
            context: { users: [viewer, author] },
            has_more: false,
        }), true;
    };
    return { states, onApi };
}

const postIds = (page) => page.evaluate(() => [...document.querySelectorAll('#timeline > .post[data-post-id]')]
    .map((element) => element.dataset.postId));

async function tapActiveTab(page, mobile) {
    const tab = page.locator('.timeline-tab-button.active').first();
    if (mobile) await tab.tap();
    else await tab.click();
}

async function clickActiveHome(page, mobile) {
    const link = page.locator('a.nav-item.active[href="#"]:visible').first();
    if (mobile) await link.tap();
    else await link.click();
}

async function scrollToPost(page, id) {
    await page.evaluate((postId) => {
        const target = document.querySelector(`#timeline > .post[data-post-id="${postId}"]`);
        window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY - 30);
    }, String(id));
    await page.waitForTimeout(120);
}

async function markNodes(page) {
    await page.evaluate(() => {
        window.__keptPosts = [...document.querySelectorAll('#timeline > .post[data-post-id]')];
    });
}

const keptNodesConnected = (page) => page.evaluate(() =>
    window.__keptPosts.every((node) => node.isConnected && document.getElementById('timeline')?.contains(node)));

async function swipePullToRefresh(page, cdp) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(60);
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: 195, y: 300, id: 1, force: 1 }],
    });
    for (let y = 330; y <= 500; y += 34) {
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: 195, y, id: 1, force: 1 }],
        });
        await page.waitForTimeout(12);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function triggerPullToRefresh(page, mobile, cdp) {
    if (mobile) await swipePullToRefresh(page, cdp);
    else await page.keyboard.press('Alt+KeyR');
}

async function waitForPost(page, id) {
    await page.waitForFunction((postId) => Boolean(
        document.querySelector(`#timeline > .post[data-post-id="${postId}"]`),
    ), String(id), { timeout: 6000 });
}

function assertTabRequest(request, key) {
    if (key === 'foryou') assert.equal(request.api, '/posts/recommended/head');
    else if (key === 'group:grp1') assert.equal(request.api, '/groups/grp1/posts');
    else if (key === 'list:news') assert.equal(request.api, '/lists/news/timeline');
    else assert.equal(request.tab, key);
}

for (const [label, mobile] of [['mobile', true], ['pc', false]]) {
    test(`manual reload replaces ForYou and prepends other timelines (${label})`, { timeout: 180000 }, async (t) => {
        const { states, onApi } = createApi();
        const client = await openClient({ mobile, posts: existing, onApi });
        t.after(client.close);
        const { page, errors } = client;
        const cdp = await client.context.newCDPSession(page);
        await page.locator('#timeline > .post').first().waitFor();
        await page.waitForTimeout(250);

        for (const [tabIndex, tab] of tabDefs.entries()) {
            const state = states.get(tab.key);
            if (tab.key !== 'foryou') {
                state.requests.length = 0;
                await page.locator(`.timeline-tab-button[data-tab="${tab.key}"]`).click();
                await page.waitForFunction((key) =>
                    document.querySelector('.timeline-tab-button.active')?.dataset.tab === key, tab.key);
                await page.waitForFunction(() =>
                    document.querySelectorAll('#timeline > .post[data-post-id]').length === 10);
                await page.waitForTimeout(150);
                assert.ok(state.requests.length >= 1, `${tab.key} should load`);
            }
            assert.deepEqual(await postIds(page), existing.map((post) => String(post.id)));
            await page.evaluate(() => window.scrollTo(0, 0));

            // 1. At the top: active timeline tab re-tap.
            const firstId = 1000 + tabIndex * 10 + 1;
            state.posts = [newPost(firstId), ...state.posts];
            state.requests.length = 0;
            await markNodes(page);
            await tapActiveTab(page, mobile);
            await waitForPost(page, firstId);
            let ids = await postIds(page);
            assert.equal(state.requests.length, 1, `${tab.key} active tab should request once`);
            assertTabRequest(state.requests[0], tab.key);
            assert.deepEqual(ids, [String(firstId), ...existing.map((post) => String(post.id))]);
            assert.equal(new Set(ids).size, ids.length);
            assert.equal(await keptNodesConnected(page), tab.key !== 'foryou', `${tab.key} active tab DOM identity`);
            assert.equal(await page.evaluate(() => window.scrollY), 0);

            // 2. While scrolled: active bottom navigation / sidebar Home re-tap.
            await scrollToPost(page, '106');
            const anchorId = await topVisiblePostId(page);
            const topBefore = await postTop(page, anchorId);
            const yBefore = await page.evaluate(() => window.scrollY);
            const secondId = firstId + 1;
            state.posts = [newPost(secondId), ...state.posts];
            state.requests.length = 0;
            await markNodes(page);
            await clickActiveHome(page, mobile);
            await waitForPost(page, secondId);
            await page.waitForTimeout(200);
            ids = await postIds(page);
            assert.equal(state.requests.length, 1, `${tab.key} active Home should request once`);
            assert.deepEqual(ids, [String(secondId), String(firstId), ...existing.map((post) => String(post.id))]);
            assert.equal(new Set(ids).size, ids.length);
            assert.equal(await keptNodesConnected(page), tab.key !== 'foryou', `${tab.key} active Home DOM identity`);
            if (tab.key === 'foryou') {
                assert.equal(await page.evaluate(() => window.scrollY), 0);
            } else {
                assert.ok(Math.abs((await postTop(page, anchorId)) - topBefore) <= 3,
                    `${tab.key} active Home moved anchor ${anchorId}`);
                assert.equal(await topVisiblePostId(page), anchorId);
                assert.ok(await page.evaluate(() => window.scrollY) > yBefore);
            }

            // 3. Pull-to-refresh.
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.waitForTimeout(80);
            const thirdId = firstId + 2;
            state.posts = [newPost(thirdId), ...state.posts];
            state.requests.length = 0;
            await markNodes(page);
            await triggerPullToRefresh(page, mobile, cdp);
            await waitForPost(page, thirdId);
            await page.waitForTimeout(200);
            ids = await postIds(page);
            assert.equal(state.requests.length, 1, `${tab.key} PTR should request once`);
            assert.deepEqual(ids, [
                String(thirdId), String(secondId), String(firstId),
                ...existing.map((post) => String(post.id)),
            ]);
            assert.equal(new Set(ids).size, ids.length);
            assert.equal(await keptNodesConnected(page), tab.key !== 'foryou', `${tab.key} PTR DOM identity`);
            assert.equal(await page.evaluate(() => window.scrollY), 0);

            if (tab.key === 'group:grp1') {
                for (const [modeIndex, mode] of ['recommended', 'announcements'].entries()) {
                    await page.evaluate((value) => {
                        localStorage.setItem('nyaitter_group_timeline_mode_17_grp1', value);
                    }, mode);
                    const modeId = firstId + 3 + modeIndex;
                    state.posts = [newPost(modeId), ...state.posts];
                    state.requests.length = 0;
                    await markNodes(page);
                    await tapActiveTab(page, mobile);
                    await waitForPost(page, modeId);
                    assert.equal(state.requests.length, 1);
                    assert.equal(state.requests[0].mode, mode);
                    assert.equal(await keptNodesConnected(page), true);
                }
            }
            assert.deepEqual(errors, []);
            await page.waitForTimeout(150);
        }
    });
}

test('mobile sidebar active Home re-tap replaces ForYou', { timeout: 60000 }, async (t) => {
    const { states, onApi } = createApi();
    const client = await openClient({ mobile: true, posts: existing, onApi });
    t.after(client.close);
    const { page, errors } = client;
    const state = states.get('foryou');
    await page.locator('#timeline > .post').first().waitFor();
    await page.waitForTimeout(250);
    await markNodes(page);

    await page.locator('#page-header > #account-button').evaluate((button) => button.click());
    const drawerLink = page.locator('#mobile-sidebar-overlay .mobile-sidebar-menu a.nav-item[href="#"]').first();
    await drawerLink.waitFor();
    state.posts = [newPost(777), ...state.posts];
    state.requests.length = 0;
    await drawerLink.tap();
    await waitForPost(page, 777);
    await page.waitForTimeout(150);

    const ids = await postIds(page);
    assert.equal(state.requests.length, 1);
    assert.deepEqual(ids, ['777', ...existing.map((post) => String(post.id))]);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(await keptNodesConnected(page), false);
    assert.deepEqual(errors, []);
});

test('consecutive taps on following queue an Add and a failed Add recovers', { timeout: 60000 }, async (t) => {
    const existingIds = existing.map((post) => String(post.id));
    let phase = 'initial';
    let refreshCalls = 0;
    const onApi = async ({ api, json, route }) => {
        if (api !== '/posts/page' && api !== '/posts/recommended/head') return false;
        if (phase === 'initial') return json({ posts: existing, context: { users: [viewer] }, has_more: false }), true;
        if (phase === 'error') {
            return route.fulfill({ status: 500, json: { error: 'failed' } }), true;
        }
        refreshCalls += 1;
        if (phase === 'consecutive' && refreshCalls === 1) {
            await new Promise((resolve) => setTimeout(resolve, 220));
            return json({ posts: [newPost(910), ...existing], context: { users: [viewer] }, has_more: false }), true;
        }
        if (phase === 'consecutive') {
            return json({ posts: [newPost(909), newPost(910), ...existing], context: { users: [viewer] }, has_more: false }), true;
        }
        return json({ posts: [newPost(908), newPost(909), newPost(910), ...existing], context: { users: [viewer] }, has_more: false }), true;
    };
    const client = await openClient({ mobile: true, posts: existing, onApi });
    t.after(client.close);
    const { page, errors } = client;
    await page.locator('#timeline > .post').first().waitFor();
    await page.locator('.timeline-tab-button[data-tab="following"]').click();
    await page.locator('#timeline > .post').first().waitFor();
    await page.waitForTimeout(200);
    await markNodes(page);

    phase = 'consecutive';
    await tapActiveTab(page, true);
    await page.waitForTimeout(40);
    await tapActiveTab(page, true);
    await waitForPost(page, 909);
    await page.waitForTimeout(250);
    assert.equal(refreshCalls, 2);
    assert.deepEqual(await postIds(page), ['909', '910', ...existingIds]);
    assert.equal(await keptNodesConnected(page), true);

    phase = 'error';
    await tapActiveTab(page, true);
    await page.waitForTimeout(350);
    assert.deepEqual(await postIds(page), ['909', '910', ...existingIds]);
    assert.equal(await keptNodesConnected(page), true);

    phase = 'recover';
    await tapActiveTab(page, true);
    await waitForPost(page, 908);
    assert.deepEqual(await postIds(page), ['908', '909', '910', ...existingIds]);
    assert.equal(new Set(await postIds(page)).size, 13);
    assert.deepEqual(errors, []);
});


test('recommended pagination preserves ranking order with offset and no inferred chronological cursor', { timeout: 60000 }, async t => {
    const requests = [];
    const ranked = makePosts(120).reverse();
    const client = await openClient({ mobile: true, posts: [], onApi: async ({ api, url, json }) => {
        if (api !== '/posts/page' || url.searchParams.get('mode') !== 'recommended') return false;
        const limit = Number(url.searchParams.get('limit'));
        const offset = Number(url.searchParams.get('offset') || 0);
        requests.push({ offset, limit, cursor: url.searchParams.get('cursor'), before: url.searchParams.get('before_id') });
        await json({ posts: ranked.slice(offset, offset + limit), has_more: offset + limit < ranked.length, next_cursor: null });
        return true;
    }});
    t.after(client.close);
    await client.page.locator('#timeline > .post').first().waitFor();
    await client.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await client.page.waitForFunction(() => document.querySelectorAll('#timeline > .post').length > 25, { timeout: 15000 }).catch(() => {});
    // The next page may be prefetched before the sentinel renders it.
    for (let i = 0; i < 20 && requests.length < 2; i++) await client.page.waitForTimeout(150);
    assert.ok(requests.length >= 2, JSON.stringify(requests));
    assert.equal(requests[0].offset, 0);
    assert.ok(requests.some(r => r.offset === requests[0].limit), JSON.stringify(requests));
    assert.ok(requests.every(r => r.cursor === null && r.before === null), JSON.stringify(requests));
});

for (const tab of ['foryou', 'following']) {
    test(`${tab}: request the next page only near the bottom`, { timeout: 60000 }, async t => {
        const ranked = makePosts(120), requests = [];
        const client = await openClient({
            mobile: true,
            initialHash: '#',
            accountSettings: { home_tabs: ['foryou', 'following'] },
            onApi: async ({ api, url, json }) => {
                if (api !== '/posts/page' && api !== '/posts/recommended/head') return false;
                const key = url.searchParams.get('mode') === 'recommended' ? 'foryou' : url.searchParams.get('tab');
                const offset = Number(url.searchParams.get('offset') || 0);
                const cursor = url.searchParams.get('cursor');
                const limit = Number(url.searchParams.get('limit'));
                const start = cursor ? ranked.findIndex(post => post.id === Number(cursor)) + 1 : offset;
                requests.push({ key, start });
                await json({
                    posts: ranked.slice(start, start + limit),
                    has_more: start + limit < ranked.length,
                    next_cursor: String(ranked[start + limit - 1]?.id),
                });
                return true;
            },
        });
        t.after(client.close);
        const { page, errors } = client;
        await page.locator('#timeline > .post').first().waitFor();
        if (tab !== 'foryou') {
            await page.locator(`.timeline-tab-button[data-tab="${tab}"]`).click();
            await page.locator('#timeline > .post').first().waitFor();
        }
        const trigger = page.locator('#timeline .load-more-trigger');
        await trigger.waitFor({ state: 'attached' });
        const farAway = await trigger.evaluate(el => el.getBoundingClientRect().top > window.innerHeight + 240);
        assert.equal(farAway, true);
        await page.waitForTimeout(400);
        assert.deepEqual(requests.filter(r => r.key === tab).map(r => r.start), [0]);
        const firstCount = await page.locator('#timeline > .post').count();
        await trigger.evaluate(el => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - window.innerHeight - 100));
        await page.waitForFunction(count => document.querySelectorAll('#timeline > .post').length > count, firstCount);
        await page.waitForTimeout(300);
        assert.deepEqual(requests.filter(r => r.key === tab).map(r => r.start), [0, firstCount]);
        assert.deepEqual(errors, []);
    });
}

test('Changing Home tabs cancels an unfinished old page and never paints its response', { timeout: 60000 }, async t => {
    const started = Promise.withResolvers(), release = Promise.withResolvers(), aborted = Promise.withResolvers();
    const posts = makePosts(10);
    const client = await openClient({
        initialHash: '#',
        accountSettings: { home_tabs: ['foryou', 'following'] },
        onApi: async ({ api, url, json }) => {
            if (api !== '/posts/page' && api !== '/posts/recommended/head') return false;
            if (url.searchParams.get('mode') === 'recommended') {
                started.resolve();
                await release.promise;
                await json({ posts: makePosts(1, { startId: 777 }), has_more: false }).catch(() => {});
            } else {
                await json({ posts, has_more: false });
            }
            return true;
        },
    });
    t.after(async () => { release.resolve(); await client.close(); });
    const { page, errors } = client;
    page.on('requestfailed', request => {
        if (new URL(request.url()).searchParams.get('mode') === 'recommended') aborted.resolve();
    });
    await started.promise;
    await page.locator('.timeline-tab-button[data-tab="following"]').click();
    await page.locator('#timeline > .post[data-post-id="100"]').waitFor();
    await Promise.race([
        aborted.promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Superseded request not aborted')), 2000)),
    ]);
    release.resolve();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#timeline > .post[data-post-id="777"]').count(), 0);
    assert.deepEqual(errors, []);
});
