import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectLeadingNewPosts } from '../js/utils/timelineMerge.js';

test('returns only the unseen posts above the first displayed post', () => {
    const posts = [{ id: 3 }, { id: 2 }, { id: 1 }, { id: 10 }, { id: 9 }];
    const result = selectLeadingNewPosts(posts, new Set([10, 9]));
    assert.deepEqual(result.posts.map(({ id }) => id), [3, 2, 1]);
    assert.equal(result.connected, true);
});

test('deduplicates repeated ids within the fetched page', () => {
    const posts = [{ id: 3 }, { id: 3 }, { id: 2 }, { id: 1 }];
    const result = selectLeadingNewPosts(posts, new Set([10]));
    assert.deepEqual(result.posts.map(({ id }) => id), [3, 2, 1]);
    assert.equal(result.connected, false);
});

test('reports no connection when a full new page contains only unseen posts', () => {
    const posts = [{ id: 5 }, { id: 4 }, { id: 3 }];
    const result = selectLeadingNewPosts(posts, new Set([10]));
    assert.deepEqual(result.posts.map(({ id }) => id), [5, 4, 3]);
    assert.equal(result.connected, false);
});

test('returns nothing when the head is already displayed or the page is empty', () => {
    assert.deepEqual(selectLeadingNewPosts([{ id: 10 }, { id: 2 }], new Set([10])), { posts: [], connected: true });
    assert.deepEqual(selectLeadingNewPosts([], new Set([10])), { posts: [], connected: false });
    assert.deepEqual(selectLeadingNewPosts(null, new Set([10])), { posts: [], connected: false });
});
