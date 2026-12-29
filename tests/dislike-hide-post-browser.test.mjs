import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, postRoutes } from './support/client-harness.mjs';

const author = { id: 18, name: 'Author', handle_id: 'author' };
const viewer = { id: 17, name: 'Viewer', handle_id: 'viewer' };

function makePost(id, userid = author.id) {
    return {
        id,
        userid,
        content: `ポスト ${id} の本文です。`,
        author: userid === viewer.id ? viewer : author,
        created_at: '2026-12-28T00:00:00Z',
    };
}

const post100 = makePost(100);
const repost200 = {
    id: 200,
    userid: viewer.id,
    content: '',
    repost_to: 100,
    reposted_post: post100,
    author: viewer,
    created_at: '2026-12-28T00:05:00Z',
};
const post101 = makePost(101);
const post102 = makePost(102, viewer.id);
const initialPosts = [post100, repost200, post101, post102];

const postIds = (page) => page.evaluate(() => [...document.querySelectorAll('#timeline > .post[data-post-id], #timeline .post-detail-main[data-post-id]')]
    .map((element) => element.dataset.postId));

async function openDislikeClient({ mobile = true, posts = initialPosts, head = posts, initialHash = '', onThreadPost = null } = {}) {
    let dislikeStatus = 200;
    const dislikeCalls = [];
    let currentHead = head;
    const byId = new Map(posts.map((post) => [String(post.id), post]));
    if (onThreadPost) byId.set(String(onThreadPost.id), onThreadPost);
    let client;
    const onApi = async ({ api, json, route }) => {
        const dislikeMatch = api.match(/^\/posts\/(\d+)\/dislike$/);
        if (dislikeMatch) {
            dislikeCalls.push(dislikeMatch[1]);
            if (dislikeStatus !== 200) return route.fulfill({ status: dislikeStatus, json: { error: 'failed' } }), true;
            return json({ success: true }), true;
        }
        if (api === '/posts/page') {
            return json({ posts: currentHead, context: { users: [viewer, author] }, has_more: false }), true;
        }
        if (await postRoutes(byId)({ api, json })) return true;
        return false;
    };
    client = await openClient({ mobile, posts, initialHash, onApi });
    return {
        ...client,
        dislikeCalls,
        setDislikeStatus: (status) => { dislikeStatus = status; },
        setHead: (next) => { currentHead = next; },
    };
}

for (const [label, mobile] of [['mobile', true], ['pc', false]]) {
    test(`disliking a post hides every matching card and keeps it hidden across refresh (${label})`, { timeout: 90000 }, async (t) => {
        const client = await openDislikeClient({ mobile });
        t.after(client.close);
        const { page, errors, dislikeCalls, setDislikeStatus, setHead } = client;
        await page.locator('#timeline > .post[data-post-id]').first().waitFor();
        await page.waitForTimeout(250);
        assert.deepEqual(await postIds(page), ['100', '200', '101', '102']);

        await page.evaluate(() => {
            window.__kept = [...document.querySelectorAll('#timeline > .post[data-post-id="101"], #timeline > .post[data-post-id="102"]')];
        });

        await page.locator('#timeline > .post[data-post-id="100"] .post-menu-btn').click();
        await page.locator('.post-menu.is-visible .dislike-btn').click();
        await page.waitForFunction(() => document.querySelectorAll('#timeline > .post[data-post-id]').length === 2);
        assert.deepEqual(dislikeCalls, ['100']);
        assert.deepEqual(await postIds(page), ['101', '102']);
        assert.equal(await page.evaluate(() => window.__kept.every((node) => node.isConnected)), true);

        // Even if the server still returns the disliked post and its repost,
        // a refresh must not bring them back.
        setHead([makePost(300), post100, repost200, post101, post102]);
        await page.locator('.timeline-tab-button.active').click();
        await page.waitForFunction(() => Boolean(document.querySelector('#timeline > .post[data-post-id="300"]')));
        await page.waitForTimeout(150);
        const ids = await postIds(page);
        assert.deepEqual(ids, ['300', '101', '102']);
        assert.equal(new Set(ids).size, ids.length);
        assert.equal(await page.evaluate(() => window.__kept.every((node) => node.isConnected)), true);

        // A failed dislike keeps the post visible.
        setDislikeStatus(500);
        await page.locator('#timeline > .post[data-post-id="101"] .post-menu-btn').click();
        await page.locator('.post-menu.is-visible .dislike-btn').click();
        await page.waitForTimeout(350);
        assert.deepEqual(await postIds(page), ['300', '101', '102']);
        assert.deepEqual(dislikeCalls, ['100', '101']);

        // Own posts have no dislike action.
        await page.locator('#timeline > .post[data-post-id="102"] .post-menu-btn').click();
        await page.waitForSelector('.post-menu.is-visible');
        assert.equal(await page.locator('.post-menu.is-visible .dislike-btn').count(), 0);
        assert.deepEqual(errors, []);
    });
}

test('disliking the main post on the detail screen returns to the timeline', { timeout: 90000 }, async (t) => {
    const client = await openDislikeClient({ mobile: true, posts: [post100, post101], head: [post100, post101] });
    t.after(client.close);
    const { page, errors, dislikeCalls } = client;
    await page.locator('#timeline > .post[data-post-id]').first().waitFor();
    await page.waitForTimeout(200);

    await page.evaluate(() => { window.location.hash = '#post/100'; });
    await page.locator('.post-detail-main[data-post-id="100"]').waitFor();
    await page.locator('.post-detail-main[data-post-id="100"] .post-menu-btn').click();
    await page.locator('.post-menu.is-visible .dislike-btn').click();
    await page.waitForFunction(() => document.body.dataset.activeScreen === 'main-screen'
        && !window.location.hash.startsWith('#post/100'));
    await page.waitForTimeout(250);

    assert.deepEqual(dislikeCalls, ['100']);
    assert.equal(await page.locator('.post-detail-main').count(), 0);
    assert.equal(await page.locator('#main-screen').isVisible(), true);
    const ids = await postIds(page);
    assert.ok(!ids.includes('100'));
    assert.ok(ids.includes('101'));
    assert.deepEqual(errors, []);
});

test('disliking a directly linked main post does not leave an empty detail screen', { timeout: 90000 }, async (t) => {
    const client = await openDislikeClient({
        mobile: true,
        posts: [post100, post101],
        head: [post100, post101],
        initialHash: '#post/101',
        onThreadPost: post101,
    });
    t.after(client.close);
    const { page, errors, dislikeCalls } = client;
    await page.locator('.post-detail-main[data-post-id="101"]').waitFor();
    await page.locator('.post-detail-main[data-post-id="101"] .post-menu-btn').click();
    await page.locator('.post-menu.is-visible .dislike-btn').click();
    await page.waitForFunction(() => document.body.dataset.activeScreen === 'main-screen');
    await page.waitForTimeout(250);

    assert.deepEqual(dislikeCalls, ['101']);
    assert.equal(await page.locator('#main-screen').isVisible(), true);
    assert.equal(await page.locator('.post-detail-main').count(), 0);
    assert.ok(!(await postIds(page)).includes('101'));
    assert.deepEqual(errors, []);
});
