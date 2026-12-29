import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    openClient,
    makePosts,
    postRoutes,
    topVisiblePostId,
    postTop,
    dispatchPostClick,
} from './support/client-harness.mjs';

const posts = makePosts(12, { startId: 100, urlEvery: 2 });
const postById = new Map(posts.map((post) => [String(post.id), post]));
const extraRoutes = postRoutes(postById);

const heightsByPost = (page, selector) => page.evaluate((targetSelector) => {
    const result = {};
    for (const post of document.querySelectorAll('#timeline > .post[data-post-id]')) {
        const element = post.querySelector(targetSelector);
        if (element) result[post.dataset.postId] = Math.round(element.getBoundingClientRect().height * 10) / 10;
    }
    return result;
}, selector);

for (const [label, mobile] of [['mobile', true], ['pc', false]]) {
    test(`URL card placeholders reserve card height and keep load CLS small (${label})`, { timeout: 90000 }, async (t) => {
        const client = await openClient({
            mobile,
            posts,
            urlCardDelay: 800,
            onApi: extraRoutes,
        });
        t.after(client.close);
        const { page, errors } = client;

        await page.locator('#timeline > .post').first().waitFor();
        await page.waitForFunction(() => document.querySelectorAll('#timeline .url-card-skeleton').length === 6);
        const skeletonHeights = await heightsByPost(page, '.url-card-skeleton');
        assert.equal(Object.keys(skeletonHeights).length, 6);

        for (const id of Object.keys(skeletonHeights)) {
            const post = page.locator(`#timeline > .post[data-post-id="${id}"]`);
            await post.scrollIntoViewIfNeeded();
            await post.locator('.url-card').waitFor({ state: 'attached' });
        }
        await page.waitForFunction(() => document.querySelectorAll('#timeline .url-card').length === 6
            && document.querySelectorAll('#timeline .url-card-skeleton').length === 0);
        await page.waitForTimeout(300);
        const cardHeights = await heightsByPost(page, '.url-card');
        for (const [id, height] of Object.entries(skeletonHeights)) {
            // 幅によって説明文の行数が変わるため、行一つ分の差までを許容する。
            assert.ok(Math.abs(cardHeights[id] - height) <= 20,
                `post ${id}: skeleton ${height}px vs card ${cardHeights[id]}px`);
        }

        const shifts = await page.evaluate(() => window.__shifts);
        const cardShifts = shifts.filter((shift) => shift.sources.some((source) => !source.className.includes('load-more-trigger')));
        const total = cardShifts.reduce((sum, shift) => sum + shift.value, 0);
        assert.ok(total < 0.02, `layout shift outside pagination trigger: ${total}`);
        assert.deepEqual(errors, []);
    });
}

for (const [label, mobile] of [['mobile', true], ['pc', false]]) {
    test(`returning from post detail keeps the viewed post anchored while URL cards arrive late (${label})`, { timeout: 90000 }, async (t) => {
        const client = await openClient({
            mobile,
            posts,
            urlCardDelay: 900,
            onApi: extraRoutes,
        });
        t.after(client.close);
        const { page, errors } = client;

        await page.locator('#timeline > .post[data-post-id="105"]').waitFor();
        assert.ok(await page.locator('#timeline .url-card-skeleton').count() > 0);
        await page.evaluate(() => {
            const target = document.querySelector('#timeline > .post[data-post-id="105"]');
            window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY + 40);
        });
        await page.waitForTimeout(100);
        const anchorId = await topVisiblePostId(page);
        const topBefore = await postTop(page, anchorId);

        await dispatchPostClick(page, '106');
        await page.locator('#post-detail-screen:not(.hidden) .post-detail-main').waitFor();
        await page.goBack();
        await page.locator('#main-screen:not(.hidden)').waitFor();
        await page.locator('#timeline > .post[data-post-id="105"] .url-card').waitFor({ state: 'attached' });
        await page.waitForTimeout(500);
        const loadedIds = Object.keys(await heightsByPost(page, '.url-card'));
        assert.ok(loadedIds.includes('105'));

        const topAfter = await postTop(page, anchorId);
        assert.ok(Math.abs(topAfter - topBefore) <= 3,
            `anchor ${anchorId} moved from ${topBefore}px to ${topAfter}px`);
        assert.equal(await topVisiblePostId(page), anchorId);

        // 2回目は取得済みのカードを待たずに同じ位置で描画できる。
        await dispatchPostClick(page, '106');
        await page.locator('#post-detail-screen:not(.hidden) .post-detail-main').waitFor();
        await page.goBack();
        await page.locator('#main-screen:not(.hidden)').waitFor();
        await page.waitForFunction(() => document.querySelectorAll('#timeline > .post[data-post-id]').length === 12);
        for (const id of loadedIds) {
            const cached = page.locator(`#timeline > .post[data-post-id="${id}"]`);
            await cached.locator('.url-card').waitFor({ state: 'attached' });
            assert.equal(await cached.locator('.url-card-skeleton').count(), 0);
        }
        await page.waitForTimeout(400);
        const topCached = await postTop(page, anchorId);
        assert.ok(Math.abs(topCached - topBefore) <= 2,
            `cached round trip: anchor ${anchorId} moved from ${topBefore}px to ${topCached}px`);
        assert.equal(await topVisiblePostId(page), anchorId);
        assert.deepEqual(errors, []);
    });
}

test('dark theme keeps URL card skeletons and cards without errors (mobile)', { timeout: 90000 }, async (t) => {
    const client = await openClient({
        mobile: true,
        theme: 'dark',
        posts,
        urlCardDelay: 600,
        onApi: extraRoutes,
    });
    t.after(client.close);
    const { page, errors } = client;
    await page.locator('#timeline > .post').first().waitFor();
    await page.waitForFunction(() => document.querySelectorAll('#timeline .url-card-skeleton').length === 6);
    const ids = Object.keys(await heightsByPost(page,'.url-card-skeleton'));
    for (const id of ids) {
        const post = page.locator(`#timeline > .post[data-post-id="${id}"]`);
        await post.scrollIntoViewIfNeeded();
        await post.locator('.url-card').waitFor({ state: 'attached' });
    }
    await page.waitForFunction(() => document.querySelectorAll('#timeline .url-card').length === 6
        && document.querySelectorAll('#timeline .url-card-skeleton').length === 0);
    assert.deepEqual(errors, []);
});
