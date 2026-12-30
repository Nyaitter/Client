import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

test('saving a timeline scroll position measures its anchor once', { timeout: 90000 }, async (t) => {
    const client = await openClient({ posts: makePosts(20) });
    t.after(client.close);
    const { page } = client;
    await page.locator('#timeline > .post[data-post-id="110"]').waitFor({ state: 'attached' });
    await page.evaluate(() => {
        const timeline = document.getElementById('timeline');
        const scan = timeline.querySelectorAll;
        window.anchorScans = 0;
        timeline.querySelectorAll = function (selector) {
            if (selector.startsWith('.post[data-post-id]')) window.anchorScans += 1;
            return scan.call(this, selector);
        };
        sessionStorage.removeItem('nyaitter_scroll_anchors');
        const target = timeline.querySelector('[data-post-id="110"]');
        window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY + 10, behavior: 'instant' });
    });
    await page.waitForFunction(() => Object.values(JSON.parse(sessionStorage.getItem('nyaitter_scroll_anchors') || '{}'))
        .some(({ id }) => id === '110'));
    assert.equal(await page.evaluate(() => window.anchorScans), 1);
});

test('restoring an anchor ignores quoted copies of the saved post', { timeout: 90000 }, async (t) => {
    const client = await openClient();
    t.after(client.close);
    const result = await client.page.evaluate(async () => {
        const { findPostAnchorElement } = await import('/js/modules/scrollAnchor.js');
        const root = document.createElement('section');
        root.innerHTML = '<article class="post" data-post-id="1"><div>'
            + '<article class="post" data-post-id="2"></article></div></article>'
            + '<article class="post" data-post-id="2"></article>';
        const primary = root.lastElementChild;
        const foundPrimary = findPostAnchorElement(2, root) === primary;
        primary.remove();
        const ignoresQuote = findPostAnchorElement(2, root) === null;
        const id = 'with "quotes" and \\slashes';
        const card = document.createElement('article');
        card.className = 'post';
        card.dataset.postId = id;
        root.append(card);
        return { foundPrimary, ignoresQuote, escapedId: findPostAnchorElement(id, root) === card };
    });
    assert.deepEqual(result, { foundPrimary: true, ignoresQuote: true, escapedId: true });
});
