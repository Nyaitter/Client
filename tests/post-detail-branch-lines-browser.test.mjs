import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient, postRoutes } from './support/client-harness.mjs';

test('reply branch lines follow live and expanded replies without querying inside reply wrappers', { timeout: 90000 }, async (t) => {
    const [root, direct, ...descendants] = makePosts(15);
    const live = descendants.pop();
    const replies = [direct, ...descendants, live];
    for (const [index, reply] of replies.entries()) {
        reply.userid = 18;
        reply.author = { id: 18, name: 'Reply author', handle_id: 'reply-author' };
        reply.reply_id = index > 0 ? replies[index - 1].id : root.id;
    }

    const common = postRoutes(new Map([root, live].map(post => [String(post.id), post])));
    const client = await openClient({
        posts: [root],
        onApi: async args => {
            if (args.api !== `/posts/${root.id}/thread`) return common(args);
            await args.json({
                post: root,
                ancestors: [],
                replies: [direct, ...descendants],
                list_page: { order: 'related', posts: [direct], has_more: false },
            });
            return true;
        },
    });
    t.after(client.close);
    const { page } = client;
    await page.locator('#timeline .post').first().waitFor();
    await page.evaluate(id => {
        window.fixtureBranchLookups = 0;
        const querySelector = Element.prototype.querySelector;
        Element.prototype.querySelector = function (selector) {
            if (this.classList.contains('thread-nested-reply')) window.fixtureBranchLookups += 1;
            return querySelector.call(this, selector);
        };
        location.hash = `#post/${id}`;
    }, root.id);

    const detail = page.locator('#post-detail-screen');
    const fold = detail.locator('.thread-show-more-btn');
    await fold.waitFor();
    await detail.locator(`.post[data-post-id="${direct.id}"].thread-line-down`).waitFor();
    await fold.locator('xpath=self::*[contains(@class, "thread-line-through")]').waitFor();

    const moduleUrl = await page.waitForFunction(() => performance.getEntriesByType('resource')
        .find(entry => /\/postDetailScreen\.[^/]+\.js$/.test(entry.name))?.name);
    await page.evaluate(async ({ url, reply }) => {
        const { handleRealtimePostReply } = await import(url);
        handleRealtimePostReply({ post_id: reply.reply_id, reply_id: reply.id, author_id: reply.author.id });
    }, { url: await moduleUrl.jsonValue(), reply: live });

    const livePost = detail.locator(`.post[data-post-id="${live.id}"]`);
    await livePost.and(detail.locator('.thread-line-up.thread-line-down')).waitFor({ state: 'attached' });
    assert.equal(await livePost.locator(':scope > .post-main > .replying-to').count(), 0);
    await fold.click();

    const lines = await detail.locator('.thread-nested-reply > .post').evaluateAll(nodes => nodes.map(node => ({
        id: Number(node.dataset.postId),
        up: node.classList.contains('thread-line-up'),
        down: node.classList.contains('thread-line-down'),
    })));
    assert.deepEqual(lines, [...descendants, live].map(reply => ({
        id: reply.id,
        up: true,
        down: reply !== live,
    })));
    assert.equal(await fold.count(), 0);
    assert.equal(await page.evaluate(() => window.fixtureBranchLookups), 0, 'nested reply selector calls');
    assert.deepEqual(client.errors, []);
});
