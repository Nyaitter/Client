import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const root = new URL('..', import.meta.url).pathname;
const calling = await import(pathToFileURL(join(root, 'js/modules/mcs/call/calling.js')).href);

const members = [{ id: 1, name: 'Me' }, { id: 2, name: 'A' }, { id: 3, name: 'B' }];

test('発信開始で参加していない相手だけが呼び出し対象になり、30秒で期限切れ', () => {
    assert.equal(calling.CALLING_TIMEOUT_MS, 30000);
    const state = calling.createCallingState({ members, selfId: 1, joinedIds: [1], now: 1000 });
    assert.deepEqual(state.targets, ['2', '3']);
    assert.equal(state.until, 31000);
    assert.equal(calling.isCallingExpired(state, 30999), false);
    assert.equal(calling.isCallingExpired(state, 31000), true);
    assert.equal(calling.createCallingState({ members, selfId: 1, joinedIds: [1, 2, 3], now: 1000 }), null);
});

test('誰か1人が参加したら呼び出し状態は終わる', () => {
    const state = calling.createCallingState({ members, selfId: 1, joinedIds: [1], now: 0 });
    assert.equal(calling.applyJoinedToCalling(state, [1]), state);
    assert.equal(calling.applyJoinedToCalling(state, [1, 3]), null);
    assert.equal(calling.applyJoinedToCalling(null, [1, 2]), null);
});

test('拒否された相手を外し、全員に拒否されたら終わる', () => {
    const state = calling.createCallingState({ members, selfId: 1, joinedIds: [1], now: 0 });
    const afterOne = calling.applyDeclineToCalling(state, 2);
    assert.deepEqual(afterOne.targets, ['3']);
    assert.deepEqual(afterOne.declined, ['2']);
    const afterBoth = calling.applyDeclineToCalling(afterOne, 3);
    assert.equal(afterBoth, null);
    // 対象外・不正な値では状態が変わらない。
    assert.equal(calling.applyDeclineToCalling(state, 99), state);
    assert.equal(calling.applyDeclineToCalling(null, 2), null);
});

test('既に拒否した相手は最初から呼び出し対象に入らない', () => {
    const state = calling.createCallingState({ members, selfId: 1, joinedIds: [1], declinedIds: [2], now: 0 });
    assert.deepEqual(state.targets, ['3']);
    assert.equal(calling.createCallingState({ members, selfId: 1, joinedIds: [1], declinedIds: [2, 3], now: 0 }), null);
});

test('DM通話で未応答のまま終了したとき、他に誰も参加していなければメディアを解放する', () => {
    assert.equal(calling.shouldReleaseUnansweredMedia({ kind: 'dm', selfId: 1, roster: [{ user_id: 1 }] }), true);
    assert.equal(calling.shouldReleaseUnansweredMedia({ kind: 'dm', selfId: 1, roster: [] }), true);
    assert.equal(calling.shouldReleaseUnansweredMedia({ kind: 'dm', selfId: 1, roster: [{ user_id: 1 }, { user_id: 2 }] }), false);
    assert.equal(calling.shouldReleaseUnansweredMedia({ kind: 'stage', selfId: 1, roster: [{ user_id: 1 }] }), false);
});
