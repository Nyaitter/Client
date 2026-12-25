import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    beginReactionSearchMutation,
    clearReactionSearchPageCache,
    getReactionSearchPageCache,
    retireReactionSearchPageCache,
    waitForReactionSearchMutation,
} from '../js/modules/reactionSearchCache.js';

test('only the same search history entry and viewer can reuse pages', () => {
    const first = getReactionSearchPageCache(0, 'first');
    first.pages.set(0, { posts: [{ id: 7 }] });
    retireReactionSearchPageCache(0, 'first');
    assert.equal(getReactionSearchPageCache(0, 'first'), first);
    assert.notEqual(getReactionSearchPageCache(0, 'second'), first);
    const otherViewer = getReactionSearchPageCache(44, 'second');
    assert.equal(otherViewer.pages.size, 0);
    const finish = beginReactionSearchMutation(0);
    finish();
    assert.equal(getReactionSearchPageCache(44, 'second'), otherViewer);
    clearReactionSearchPageCache(44, 'second');
    assert.equal(getReactionSearchPageCache(44, 'second').pages.size, 0);
});

test('leaving search opens a bounded return window', t => {
    const now = t.mock.method(Date, 'now', () => 100);
    const first = getReactionSearchPageCache(2, 'ttl');
    now.mock.mockImplementation(() => 500_000);
    assert.equal(getReactionSearchPageCache(2, 'ttl'), first);
    retireReactionSearchPageCache(2, 'ttl');
    now.mock.mockImplementation(() => 620_001);
    assert.notEqual(getReactionSearchPageCache(2, 'ttl'), first);
});

test('concurrent changes invalidate the old results and do not retain pending results', () => {
    const original = getReactionSearchPageCache(3, 'reactions');
    const finishFirst = beginReactionSearchMutation(3);
    const finishSecond = beginReactionSearchMutation(3);
    const pending = getReactionSearchPageCache(3, 'reactions');
    assert.notEqual(pending, original);
    finishFirst();
    assert.notEqual(getReactionSearchPageCache(3, 'reactions'), pending);
    finishSecond();
    const fresh = getReactionSearchPageCache(3, 'reactions');
    assert.notEqual(fresh, pending);
    assert.equal(getReactionSearchPageCache(3, 'reactions'), fresh);
});


test('only the writer waits for completion, and navigation can stop waiting', async () => {
    const finish = beginReactionSearchMutation(7);
    const finishSecond = beginReactionSearchMutation(7);
    const controller = new AbortController();
    const cancelled = waitForReactionSearchMutation(7, controller.signal);
    let settled = false;
    const waiting = waitForReactionSearchMutation(7).then(() => { settled = true; });
    assert.equal(waitForReactionSearchMutation(8), undefined);
    controller.abort();
    await cancelled;
    finish();
    await Promise.resolve();
    assert.equal(settled, false);
    finishSecond();
    await waiting;
    assert.equal(settled, true);
});
