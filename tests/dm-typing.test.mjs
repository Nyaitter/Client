import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
const source = await readFile(new URL('../js/modules/dmTyping.js', import.meta.url), 'utf8');
const { createDmTypingSender, normalizeDmRealtimeSend, subscribeDmTyping, dispatchDmTyping, clearDmTypingSender } =
    await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

function fixture() {
    let mode = 'content', ready = true, time = 0, id = 0;
    const tasks = new Map(), sent = [];
    const sender = createDmTypingSender({
        streamId: 'fixture',
        canSend: () => ready,
        mode: () => normalizeDmRealtimeSend(mode),
        encodePreview: async text => ({ e2e: { ciphertextFixture: text.length } }),
        publish: async payload => { sent.push(payload); },
        clock: { now: () => time, set: (fn, ms) => { tasks.set(++id, [fn, time + ms]); return id; }, clear: key => tasks.delete(key) },
    });
    return {
        sender, sent, setMode: v => { mode = v; }, setReady: v => { ready = v; },
        async tick(ms) {
            time += ms;
            for (const [key, [fn, at]] of [...tasks]) if (at <= time && tasks.delete(key)) fn();
            for (let i = 0; i < 8; i++) await Promise.resolve();
        },
    };
}

test('defaults to content, coalesces typing, enforces idle stop and never sends the plaintext in encrypted mode', async () => {
    const f = fixture();
    assert.equal(normalizeDmRealtimeSend(undefined), 'content');
    f.sender.input('a');
    f.sender.input('abc');
    await f.tick(0);
    f.sender.input('secret fixture');
    await f.tick(1399);
    assert.equal(f.sent.length, 1);
    await f.tick(1);
    assert.deepEqual(f.sent.map(e => e.e2e?.ciphertextFixture), [3, 14]);
    assert.equal(f.sent.some(e => 'preview' in e), false);
    await f.tick(1400);
    assert.deepEqual(f.sent.map(e => e.active), [true, true, false]);
});

test('typing mode sends dots only, none/protected/offline does not start', async () => {
    const f = fixture();
    f.setMode('typing');
    f.sender.input('not a preview');
    await f.tick(0);
    assert.deepEqual(f.sent, [{ stream_id: 'fixture', seq: 1, active: true }]);
    f.setMode('none');
    f.sender.input('private');
    await f.tick(1500);
    f.setMode('content');
    f.setReady(false);
    f.sender.input('protected draft');
    await f.tick(1500);
    assert.deepEqual(f.sent.map(e => e.active), [true, false]);
});

test('stop survives late decryption and input preview never crosses rooms', async t => {
    const seen = [];
    let complete;
    t.after(subscribeDmTyping('room-a', {
        allowPlainPreview: true,
        render: rows => seen.push(rows),
        decrypt: () => new Promise(resolve => { complete = resolve; }),
    }));
    const base = { type: 'dm_typing', dm_id: 'room-a', active: true, user_id: 4, stream_id: 'abc', expires_at: Date.now() + 3600 };
    dispatchDmTyping({ ...base, seq: 1, dm_id: 'room-b', preview: 'other' });
    assert.equal(seen.length, 0);
    dispatchDmTyping({ ...base, seq: 1, e2e: {} });
    await Promise.resolve();
    dispatchDmTyping({ ...base, seq: 2, active: false });
    dispatchDmTyping({ ...base, seq: 1, preview: 'outdated' });
    complete('stale content');
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(seen.at(-1), []);
    dispatchDmTyping({ ...base, seq: 3, preview: '<b>text</b>' });
    assert.deepEqual(seen.at(-1), [{ userId: 4, text: '<b>text</b>' }]);
    clearDmTypingSender('room-a', 4);
    assert.deepEqual(seen.at(-1), []);
});

test('an encrypted room never displays an unencrypted preview', (t) => {
    let rows;
    t.after(subscribeDmTyping('e2e', { render: value => { rows = value; } }));
    dispatchDmTyping({ dm_id: 'e2e', active: true, user_id: 4, stream_id: 'abc', seq: 1, expires_at: Date.now() + 4000, preview: 'fake plaintext' });
    assert.deepEqual(rows, [{ userId: 4, text: '' }]);
});

test('default clock calls browser-native timers with the global receiver on input and cleanup', () => {
    const originalSet = globalThis.setTimeout;
    const originalClear = globalThis.clearTimeout;
    const scheduled = [];
    const cleared = [];
    globalThis.setTimeout = function (fn, delay) {
        if (this !== globalThis) throw new TypeError('Illegal invocation');
        scheduled.push({ fn, delay });
        return scheduled.length;
    };
    globalThis.clearTimeout = function (id) {
        if (this !== globalThis) throw new TypeError('Illegal invocation');
        cleared.push(id);
    };
    try {
        const sender = createDmTypingSender({
            streamId: 'native-clock', mode: () => 'content', canSend: () => true,
            encodePreview: async text => ({ preview: text }), publish: async () => {},
        });
        sender.input('テ');
        sender.input('テスト');
        sender.stop();
        assert.equal(scheduled.length, 3);
        assert.deepEqual(cleared, [1, 2, 3]);
    } finally {
        globalThis.setTimeout = originalSet;
        globalThis.clearTimeout = originalClear;
    }
});
