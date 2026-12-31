import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmReactionId, restoreReactionId } from '../js/modules/postReactionIds.js';

test('confirming another post never removes already confirmed or pending reactions', () => {
    const both = [7, 10, 11];
    const newer = confirmReactionId(both, [7, 10], 11, true);
    assert.equal(newer, both);
    assert.equal(confirmReactionId(newer, [7], 10, true), both);
    assert.deepEqual(confirmReactionId(newer, [7], 10, false), [7, 11]);
});

test('server corrections and failure rollback preserve neighboring edits', () => {
    const before = [7, 10, 11];
    const pending = [7, 11, 12];
    assert.deepEqual(confirmReactionId(pending, before, 10, true), [7, 10, 11, 12]);
    assert.deepEqual(confirmReactionId([7, 11], [7], '10', true), [7, 11, 10]);
    assert.deepEqual(restoreReactionId([7, 11, 12, 13], [7, 11], 12), [7, 11, 13]);
    const mixed = ['7', '10', 11];
    assert.equal(confirmReactionId(mixed, [7], 10, true), mixed);
    assert.deepEqual(confirmReactionId(mixed, [7], 10, false), ['7', 11]);
});

test('追加時の走査は一度だけで、末尾のIDの確定時は先頭から探さない', () => {
    let reads = 0;
    const ids = [1, 2, '3'];
    Object.defineProperty(ids, 0, { get() { reads++; return 1; } });
    const pending = confirmReactionId(ids, ids, 4, true);
    assert.equal(reads, 2); // 検索と配列のコピー
    assert.deepEqual(pending, [1, 2, '3', 4]);
    reads = 0;
    assert.equal(confirmReactionId(ids, [1, 2], 3, true), ids);
    assert.equal(reads, 0);
    assert.deepEqual(confirmReactionId([], [], 1, true), [1]);
});
