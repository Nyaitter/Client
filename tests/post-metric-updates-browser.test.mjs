import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

test('identical metrics leave original, repost and quote controls unchanged', { timeout: 90000 }, async (t) => {
    const [original] = makePosts(1);
    original.like_count = 4;
    const repost = { ...original, id: 200, content: null, repost_to: original.id, reposted_post: { ...original } };
    const quote = { ...original, id: 201, like_count: 1, content: 'Quote', repost_to: original.id, reposted_post: { ...original } };
    const client = await openClient({ posts: [original, repost, quote] });
    t.after(client.close);
    await client.page.locator('#timeline > [data-post-id="201"] .nested-repost-container .post').waitFor({ state: 'attached' });

    await client.page.locator('#timeline > [data-post-id="100"] .like-button')
        .dispatchEvent('pointerdown');
    const moduleUrl = await client.page.waitForFunction(() => performance.getEntriesByType('resource')
        .find(entry => /\/postActions\.[^/]+\.js$/.test(entry.name))?.name);
    const result = await client.page.evaluate(async url => {
        const { applyRealtimePostMetrics } = await import(url);
        const spans = [100, 200, 201].map(id => document.querySelector(
            `#timeline > [data-post-id="${id}"] > .post-main > .post-actions > .post-action:has(.like-button) .post-action-count`,
        ));
        let layoutReads = 0;
        for (const span of spans) {
            Object.defineProperty(span, 'offsetWidth', { get() { layoutReads += 1; return 18; } });
        }
        const observer = new MutationObserver(() => {});
        for (const span of spans) observer.observe(span, { attributes: true, childList: true });

        applyRealtimePostMetrics({ post_id: 100, like_count: 10001 });
        const firstReads = layoutReads;
        const firstCounts = spans.map(span => span.dataset.count ?? span.textContent);
        observer.takeRecords();

        applyRealtimePostMetrics({ post_id: 100, like_count: 10001 });
        const repeatedMutations = observer.takeRecords().length;
        const repeatedReads = layoutReads - firstReads;

        applyRealtimePostMetrics({ post_id: 100, like_count: 10002 });
        const changedCounts = spans.map(span => span.dataset.count ?? span.textContent);
        const changedTextWrites = observer.takeRecords().filter(record => record.type === 'childList').length;
        const restartReads = layoutReads - firstReads - repeatedReads;
        observer.disconnect();
        return { firstCounts, firstReads, repeatedMutations, repeatedReads, changedCounts, changedTextWrites, restartReads };
    }, await moduleUrl.jsonValue());
    assert.deepEqual(result, {
        firstCounts: ['10001', '10001', '1'],
        firstReads: 0,
        repeatedMutations: 0,
        repeatedReads: 0,
        changedCounts: ['10002', '10002', '1'],
        changedTextWrites: 0,
        restartReads: 2,
    });
});
