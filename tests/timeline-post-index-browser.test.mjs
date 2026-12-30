import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('timeline ID lookups follow direct cards through insertion, removal and reordering', { timeout: 90000 }, async (t) => {
    const client = await openClient();
    t.after(client.close);
    const result = await client.page.evaluate(async () => {
        const { getTimelinePostIndex } = await import('/js/modules/timelinePostIndex.js');
        const container = document.createElement('div');
        const makeCard = (id, source) => {
            const card = document.createElement('article');
            card.className = 'post';
            card.dataset.postId = id;
            if (source) card.dataset.foryouSourceId = source;
            return card;
        };
        const read = () => {
            const { postIds, sourceIds } = getTimelinePostIndex(container);
            return { ids: [...postIds.keys()].sort(), sources: [...sourceIds.keys()].sort() };
        };
        const first = makeCard(1, 20);
        first.append(makeCard(9, 29));
        container.append(first, makeCard(2, 20));
        const initial = read();
        first.replaceWith(makeCard(1, 21));
        const replaced = read();
        const second = container.lastElementChild;
        second.remove();
        container.prepend(second, makeCard(3));
        await Promise.resolve();
        const moved = read();
        second.remove();
        const removed = read();
        container.replaceChildren();
        const cleared = read();
        return { initial, replaced, moved, removed, cleared };
    });
    assert.deepEqual(result, {
        initial: { ids: [1, 2], sources: [20] },
        replaced: { ids: [1, 2], sources: [20, 21] },
        moved: { ids: [1, 2, 3], sources: [20, 21] },
        removed: { ids: [1, 3], sources: [21] },
        cleared: { ids: [], sources: [] },
    });
});
