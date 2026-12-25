import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

let presence, setViewer, controls;
let fixtureCount = 0;
const originalInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => {
    const timer = originalInterval(...args);
    timer.unref();
    return timer;
};
const setup = async () => {
    const doc = new EventTarget();
    doc.hidden = false;
    globalThis.document = doc;
    globalThis.CustomEvent ??= Event;
    const { setCurrentUser } = await import('../js/state.js');
    setViewer = id => setCurrentUser(id == null ? null : { id });
    presence = await import('../js/modules/presence.js?fixture=' + fixtureCount++);
    const makeRequests = () => {
        const requests = [];
        const client = { users: { getPresence(ids) {
            return new Promise((resolve, reject) => requests.push({ ids, resolve, reject }));
        } } };
        return { requests, client };
    };
    controls = makeRequests();
    globalThis.NyaitterClientInstance = controls.client;
    setViewer(101);
    return { doc, makeRequests };
};
let fixture;
beforeEach(async () => { fixture = await setup(); });

const seen = () => {
    const values = [];
    return { values, callback: value => values.push(value) };
};
const queue = () => sleep(85);
const response = (id, text) => ({ presence: { [id]: { state: 'online', text } } });

test('保留中の同じユーザーを再描画しても取得を重ねず、新しいIDだけ取得する', async () => {
    const first = seen(), next = seen(), extra = seen();
    const leave = presence.subscribePresence(301, first.callback);
    await queue();
    leave();
    const offNext = presence.subscribePresence(301, next.callback);
    const offExtra = presence.subscribePresence(302, extra.callback);
    await queue();
    assert.deepEqual(controls.requests.map(r => r.ids), [[301],[302]]);
    controls.requests[0].resolve(response(301,'first'));
    controls.requests[1].resolve(response(302,'extra'));
    await queue();
    assert.equal(first.values.length, 0);
    assert.equal(next.values.at(-1)?.text, 'first');
    assert.equal(extra.values.at(-1)?.text, 'extra');
    offNext(); offExtra();
});

test('表示復帰は不足分だけ取得し、取得中なら待つ。画面を離れた予約分を送らない', async () => {
    const a = presence.subscribePresence(301, () => {});
    await queue();
    controls.requests.at(-1).resolve(response(301,'first'));
    await queue();
    const b = presence.subscribePresence(303, () => {});
    const off = presence.subscribePresence(304, () => {});
    off();
    const from = controls.requests.length;
    fixture.doc.dispatchEvent(new Event('visibilitychange'));
    fixture.doc.dispatchEvent(new Event('visibilitychange'));
    await queue();
    assert.deepEqual(controls.requests.slice(from).map(r => r.ids), [[303]]);
    controls.requests.at(-1).resolve(response(303,'new'));
    await queue();
    a(); b();
});

test('ログイン先に切り替わったら古い表示を消し、古い応答が遅れても反映しない', async () => {
    const cached = seen();
    const offCached = presence.subscribePresence(301, cached.callback);
    await queue();
    controls.requests.at(-1).resolve(response(301,'first'));
    await queue();
    const before = controls.requests.length;
    const next = seen();
    const offNext = presence.subscribePresence(319, next.callback);
    await queue();
    assert.deepEqual(controls.requests.at(-1).ids,[319]);
    assert.equal(cached.values.at(-1)?.text,'first');
    setViewer(102);
    assert.equal(presence.getPresenceSnapshot(301), null);
    assert.equal(cached.values.at(-1),null);
    await queue();
    assert.deepEqual(controls.requests.slice(before).map(r=>r.ids),[[319],[301,319]]);
    controls.requests.at(-1).resolve(response(319,'new account')); await queue();
    controls.requests[before].resolve(response(319,'old account')); await queue();
    assert.equal(next.values.at(-1)?.text,'new account');
    assert.equal(presence.getPresenceSnapshot(319)?.text,'new account');
    offNext();offCached();
});

test('取得に失敗しても次の購読で再試行できる', async () => {
    const from = controls.requests.length;
    const off = presence.subscribePresence(333, () => {});
    await queue();
    controls.requests.at(-1).reject(new Error('offline'));
    await queue();
    const next = seen();
    const offNext = presence.subscribePresence(333,next.callback);
    await queue();
    assert.deepEqual(controls.requests.slice(from).map(r=>r.ids),[[333],[333]]);
    controls.requests.at(-1).resolve(response(333,'recovered'));
    await queue();
    assert.equal(next.values.at(-1)?.text,'recovered');
    off();offNext();
});
