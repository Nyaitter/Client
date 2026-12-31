import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('新着表示は重複投稿をまとめ、先頭の有効な投稿者3人を表示する', async t => {
    const client = await openClient();
    t.after(client.close);
    const result = await client.page.evaluate(async () => {
        const { markRealtimeForyouInserted, clearRealtimeTimelineUpdate } = await import('/js/modules/cache.js');
        const indicator = document.getElementById('new-posts-indicator');
        const button = indicator.querySelector('button');
        const read = () => ({
            authors: JSON.parse(button.dataset.indicatorAuthors)[2],
            count: button.lastElementChild?.textContent,
            avatars: button.querySelectorAll('img').length,
        });
        markRealtimeForyouInserted([
            { id: 1 }, { id: 2, userid: 8 }, { id: 3, user_id: 8 },
            { id: 4, author: { id: 7 } }, { id: 5, userid: 6 }, { id: 6, userid: 5 },
        ]);
        const initial = read();
        markRealtimeForyouInserted([{ id: 5, userid: 9 }, { id: 7, userid: 9 }]);
        const updated = read();
        clearRealtimeTimelineUpdate('foryou');
        return { initial, updated, hidden: indicator.classList.contains('hidden'), cleared: !button.querySelector('img') };
    });
    assert.deepEqual(result, {
        initial: { authors: [8, 7, 6], count: '6', avatars: 3 },
        updated: { authors: [9, 8, 7], count: '7', avatars: 3 },
        hidden: true, cleared: true,
    });
});
