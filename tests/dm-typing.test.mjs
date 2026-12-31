import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
const source = await readFile(new URL('../js/modules/dmTyping.js', import.meta.url), 'utf8');
const { bindDmTypingInput, createDmTypingSender, normalizeDmRealtimeSend, subscribeDmTyping, dispatchDmTyping, clearDmTypingSender } =
    await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

function fixture(encodePreview = async text => ({ e2e: { ciphertextFixture: text.length } })) {
    let mode = 'content', ready = true, time = 0, id = 0;
    const tasks = new Map(), sent = [];
    const sender = createDmTypingSender({
        streamId: 'fixture',
        canSend: () => ready,
        mode: () => normalizeDmRealtimeSend(mode),
        encodePreview,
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
    await f.tick(2999);
    assert.deepEqual(f.sent.map(e => e.active), [true, true]);
    await f.tick(1);
    assert.deepEqual(f.sent.map(e => e.e2e?.ciphertextFixture), [3, 14, 14]);
    await f.tick(600);
    assert.deepEqual(f.sent.map(e => e.active), [true, true, true, false]);
});

test('preview stops at 240 code points across newlines and emoji, and dots skip encoding', async () => {
    const previews = [];
    const f = fixture(async text => { previews.push(text); });
    const prefix = 'あ'.repeat(238) + '\n🐈';
    f.sender.input(prefix + 'x'.repeat(5000));
    await f.tick(0);
    f.sender.input('🐈'.repeat(240));
    await f.tick(1400);
    f.setMode('typing');
    f.sender.input(prefix);
    await f.tick(1400);
    assert.deepEqual(previews, [prefix, '🐈'.repeat(240)]);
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
        assert.equal(scheduled.length, 4);
        assert.deepEqual(cleared, [1, 2, 4, 3]);
    } finally {
        globalThis.setTimeout = originalSet;
        globalThis.clearTimeout = originalClear;
    }
});

test('Japanese composition publishes candidates before commit, preserves the rest of the draft, and stops on blur', async () => {
    const editor = new EventTarget();
    const seen = [];
    const controller = new AbortController();
    let source = '前old後';
    bindDmTypingInput(editor, {
        sender: { input: (text, options) => seen.push([text, Boolean(options?.composing)]), stop: () => seen.push('stop') },
        read: () => source,
        selection: () => ({ start: 1, end: 4 }),
        signal: controller.signal,
    });
    const dispatch = (type, data) => editor.dispatchEvent(Object.assign(new Event(type), { data }));
    dispatch('compositionstart');
    dispatch('compositionupdate', 'にほん');
    dispatch('input'); // Native value may still be stale or contain a different rendering.
    dispatch('compositionupdate', '日本');
    source = '前日本後';
    dispatch('compositionend');
    dispatch('blur');
    controller.abort();
    dispatch('input');
    assert.deepEqual(seen, [
        ['前old後', true], ['前にほん後', true], ['前日本後', true], ['前日本後', false], 'stop',
    ]);
});

test('IME can show dots with no confirmed text and sends nothing in none mode', async () => {
    const f = fixture();
    f.sender.input('', { composing: true });
    await f.tick(0);
    assert.deepEqual(f.sent, [{ stream_id: 'fixture', seq: 1, active: true }]);
    f.sender.input('かな', { composing: true });
    await f.tick(1400);
    assert.deepEqual(f.sent.at(-1).e2e, { ciphertextFixture: 2 });
    f.setMode('none');
    f.sender.input('漢字', { composing: true });
    await f.tick(2000);
    assert.deepEqual(f.sent.map(e => e.active), [true, true, false]);
});

test('encrypted refresh keeps the same preview until decrypt completes, dots-only clears it immediately', async t => {
    const seen = [];
    const pending = [];
    t.after(subscribeDmTyping('encrypted-refresh', {
        render: rows => seen.push(rows),
        decrypt: () => new Promise(resolve => pending.push(resolve)),
    }));
    const base = { dm_id: 'encrypted-refresh', active: true, user_id: 7, stream_id: 'test', expires_at: Date.now() + 4000 };
    const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
    dispatchDmTyping({ ...base, seq: 1, e2e: {} });
    await settle();
    pending.shift()('かな');
    await settle();
    dispatchDmTyping({ ...base, seq: 2, e2e: {} });
    assert.deepEqual(seen.at(-1), [{ userId: 7, text: 'かな' }]);
    await settle();
    pending.shift()('漢字');
    await settle();
    assert.deepEqual(seen.at(-1), [{ userId: 7, text: '漢字' }]);
    dispatchDmTyping({ ...base, seq: 3 });
    assert.deepEqual(seen.at(-1), [{ userId: 7, text: '' }]);
});

test('incoming typing lifetime is not cut short by a fast receiver clock', t => {
    let show;
    const receiverNow = Date.now() + 15000;
    t.after(subscribeDmTyping('clock-skew', {
        allowPlainPreview: true, now: () => receiverNow, render: rows => { show = rows; },
    }));
    dispatchDmTyping({
        dm_id: 'clock-skew', active: true, user_id: 3, seq: 1, stream_id: 'test',
        expires_at: Date.now() + 4000, preview: '現時点の入力',
    });
    assert.deepEqual(show, [{ userId: 3, text: '現時点の入力' }]);
});

test('local receivers maintain independent same-room sequence/visibility lifetimes', async t => {
    const { createDmTypingReceiver } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    let rowsA, rowsB, plain = true;
    const a = createDmTypingReceiver('local', {allowPlainPreview:()=>plain,render:rows=>rowsA=rows});
    const b = createDmTypingReceiver('local', {render:rows=>rowsB=rows});
    t.after(()=>{a.dispose();b.dispose();});
    const event = {dm_id:'local',user_id:4,stream_id:'fixture',seq:1,active:true,expires_at:Date.now()+4000,preview:'draft'};
    a.receive(event); b.receive(event);
    assert.deepEqual(rowsA,[{userId:4,text:'draft'}]);
    assert.deepEqual(rowsB,[{userId:4,text:''}]);
    a.clearAll(); a.receive(event);
    assert.deepEqual(rowsA,[]); assert.deepEqual(rowsB,[{userId:4,text:''}]);
    plain=false; a.receive({...event,seq:2});
    assert.deepEqual(rowsA,[{userId:4,text:''}]);
});
