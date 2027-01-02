import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMessageOutbox } from '../js/modules/mcs/message/outbox.js';
import { createDraftStore } from '../js/modules/mcs/message/drafts.js';
import { applyRealtimeToState, applyReactionUpdate, computeVirtualWindow, extendMessageOffsets } from '../js/modules/mcs/message/model.js';

const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
};

test('a retry reuses the prepared envelope and a realtime echo settles it once', async () => {
    const outbox = createMessageOutbox();
    const room = outbox(1, 'dm');
    const first = deferred();
    const retry = deferred();
    const calls = [];
    let preparations = 0;
    const states = [];
    let unsubscribe = room.subscribe(({ entry, message }) => states.push(message?.id || entry.status));
    const initial = room.enqueue({
        requestId: 'request',
        prepare() {
            preparations++;
            return { message: { content: '', e2e: { iv: 'once' }, attachments: [{ id: 'upload-once' }] } };
        },
        send(envelope) {
            calls.push(envelope);
            return calls.length === 1 ? first.promise : retry.promise;
        },
    });
    first.reject(new Error('Response lost'));
    await initial;
    unsubscribe();
    assert.equal(outbox(2, 'dm').getEntries().length, 0);
    assert.equal(outbox(1, 'dm').getEntries()[0].status, 'failed');
    unsubscribe = room.subscribe(({ entry, message }) => states.push(message?.id || entry.status));
    const attempt = room.retry('request');
    await new Promise(setImmediate);
    assert.equal(preparations, 1);
    assert.equal(calls.length, 2);
    assert.strictEqual(calls[0], calls[1]);
    assert.equal(room.confirm({ id: 'foreign', userid: 2, request_id: 'request' }), false);
    assert.equal(room.confirm({ id: 'sent', userid: 1, request_id: 'request' }), true);
    retry.reject(new Error('Response lost again'));
    await attempt;
    assert.deepEqual(states, ['pending', 'failed', 'pending', 'sent']);
    assert.deepEqual(room.getEntries(), []);
    unsubscribe();
});

test('concurrent preparations commit in the order the messages were submitted', async () => {
    const room = createMessageOutbox()(1, 'dm');
    const preparation = deferred();
    const sent = [];
    const first = room.enqueue({
        requestId: 'first',
        prepare: () => preparation.promise,
        async send() {
            sent.push('first');
            return { message: { id: 'one', userid: 1 } };
        },
    });
    const second = room.enqueue({
        requestId: 'second',
        prepare: async () => ({ message: { content: 'fast' } }),
        async send() {
            sent.push('second');
            return { message: { id: 'two', userid: 1 } };
        },
    });
    await new Promise(setImmediate);
    assert.deepEqual(sent, []);
    preparation.resolve({ message: { attachments: [{ id: 'slow' }] } });
    await Promise.all([first, second]);
    assert.deepEqual(sent, ['first', 'second']);
});

test('a saved reply draft belongs to one room and account', () => {
    const data = new Map();
    const storage = {
        getItem: (key) => data.get(key),
        setItem: (key, value) => data.set(key, value),
        removeItem: (key) => data.delete(key),
    };
    const initial = { text: 'keep this', replyTo: 'original' };
    const a = createDraftStore(storage, 1);
    const b = createDraftStore(storage, 2);
    a.set('dm', initial);
    b.set('dm', { text: 'other account', replyTo: null });
    assert.deepEqual(a.get('dm'), initial);
    assert.deepEqual(a.get('other'), { text: '', replyTo: null });
    a.remove('dm');
    assert.deepEqual(a.get('dm'), { text: '', replyTo: null });
    assert.deepEqual(b.get('dm'), { text: 'other account', replyTo: null });
});

test('a read cursor covers confirmed outgoing messages up to its position', () => {
    const state = { items: [
        { id: 'old', userid: 1 },
        { id: 'pending', userid: 1, _optimistic: true },
        { id: 'cursor', userid: 2 },
        { id: 'new', userid: 1 },
    ] };
    const result = applyRealtimeToState(state, { type: 'dm_read', reader_id: 2, message_id: 'cursor' }, { meId: 1 });
    assert.deepEqual(result.state.items.map(message => message.read_count), [1, undefined, undefined, undefined]);
});

test('a newer reaction version defeats a delayed HTTP response', () => {
    const state = { items: [{ id: 'message', reactions: [], reaction_version: 4 }] };
    const newer = applyReactionUpdate(state, 'message', [{ emoji: '👍', users: [2] }], 6);
    const stale = applyReactionUpdate(newer.state, 'message', [], 5);
    assert.equal(stale.action, 'ignored');
    assert.strictEqual(stale.state, newer.state);
});

test('virtual history reuses offsets until a measured row height changes', () => {
    const heights = [50, 80, 40, 110, 75];
    const offsets = [0];
    let heightReads = 0;
    const heightOf = (index) => {
        heightReads += 1;
        return heights[index];
    };

    extendMessageOffsets(offsets, heights.length, heightOf);
    assert.equal(heightReads, 5);
    assert.deepEqual(computeVirtualWindow(offsets, { scrollTop: 50, viewportHeight: 80, overscan: 0 }), {
        start: 1, end: 2, firstVisible: 1, topPad: 50, bottomPad: 225, totalHeight: 355,
    });
    extendMessageOffsets(offsets, heights.length, heightOf);
    assert.equal(heightReads, 5);

    heights[3] = 150;
    offsets.length = 4;
    extendMessageOffsets(offsets, heights.length, heightOf);
    assert.equal(heightReads, 7);
    assert.deepEqual(computeVirtualWindow(offsets, { scrollTop: 169, viewportHeight: 151, overscan: 1 }), {
        start: 1, end: 5, firstVisible: 2, topPad: 50, bottomPad: 0, totalHeight: 395,
    });
    assert.deepEqual(computeVirtualWindow(offsets, { scrollTop: 395, viewportHeight: 100, overscan: 1 }), {
        start: 4, end: 5, firstVisible: 5, topPad: 320, bottomPad: 0, totalHeight: 395,
    });
});

test('DM reactions merge duplicate users in order and allow updates at the emoji limit', async () => {
    const { normalizeReactions, reactionSignature } = await import('../js/modules/mcs/message/reactions.js');
    const entries = Array.from({ length: 20 }, (_, i) => ({ emoji: String(i), users: [i] }));
    const result = normalizeReactions([
        { emoji: 'empty', users: [-1, 1.5, 'bad'] },
        { emoji: '<', users: [2] },
        ...entries,
        { emoji: 'extra', users: [1] },
        { emoji: ' 0 ', users: ['0', 3, '2', 3] },
    ]);
    assert.equal(result.length, 20);
    assert.deepEqual(result[0], { emoji: '0', users: [0, 3, 2] });
    assert.deepEqual(result.slice(1), entries.slice(1));
    assert.match(reactionSignature(result), /^0:0,3,2\|1:1\|/);
});

test('DM display uses the common four digit ID without changing handle-only labels or raw routing IDs', async () => {
    const { formatNyaitterId } = await import('../js/utils/userIds.js');
    const { userDisplayId } = await import('../js/modules/mcs/message/util.js');
    const { threadIdentity } = await import('../js/modules/mcs/message/model.js');
    assert.equal(formatNyaitterId({id:534}),'#0534');
    assert.equal(userDisplayId({id:534}),'#0534');
    assert.equal(userDisplayId({id:534,handle_id:'friend'}),'@friend');
    assert.equal(userDisplayId({id:333,nyaitter_id:'#0534'}),'#0534');
    assert.equal(threadIdentity({member:[17,534]},{currentUserId:17}).title,'#0534');
    assert.equal(threadIdentity({member:[17,534,55]},{currentUserId:17}).title,'#0534, #0055');
    assert.deepEqual(threadIdentity({member:[17,534]},{currentUserId:17}).memberIds,[17,534]);
});

test('DM quick reactions prioritize related locally available text and custom frequency, then general defaults', async () => {
    const { rankReactionSuggestions, isCustomReaction } = await import('../js/modules/mcs/message/reactions.js');
    const mk = (content, emoji, n=1, created_at='2027-01-01T00:00:00Z') => ({
        content, created_at, reactions: [{ emoji, users: Array.from({length:n},(_,i)=>i+1) }],
    });
    const target = mk('今日はライブに行く！', '👍');
    const related = mk('ライブに行く予定だよ', '_smile_', 2);
    const related2 = { ...mk('', '_fixture-set:party_', 3), e2e:{data:'unrelated ciphertext'}, _plaintext:'今日はライブに行く' };
    const unreadable = { ...mk('今日はライブに行く', '_bad_', 100), e2e:{data:'secret'} };
    const unrelated = mk('関係無い話', '_good_', 50);
    const messages = [related, related2, unreadable, unrelated, target];
    assert.deepEqual(rankReactionSuggestions(target,messages).slice(0,2), ['_fixture-set:party_', '_smile_']);
    assert.ok(rankReactionSuggestions(target,messages).every(isCustomReaction));
    assert.deepEqual(rankReactionSuggestions({content:'x'}, []), ['_good_', '_like_', '_smile_', '_tmt_']);
    const older = mk('今日はライブに行く', '_danger_', 100);
    const bounded = [older, target, ...Array.from({length:100},()=>({content:'other',reactions:[]}))];
    // Nearby prior message remains eligible even if it is outside the most recent window.
    assert.equal(rankReactionSuggestions(target,bounded)[0], '_danger_');
    const deleted = {...mk('今日はライブに行く', '_danger_', 100),deleted:true};
    assert.ok(!rankReactionSuggestions(target,[target,deleted]).includes('_danger_'));
});
