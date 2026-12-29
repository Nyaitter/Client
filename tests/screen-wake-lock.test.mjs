import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScreenWakeLockManager } from '../js/modules/mcs/call/screenWakeLock.js';

const settle = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
class Lock extends EventTarget {
    released = false;
    releases = 0;
    async release() {
        if (this.released) return;
        this.releases++;
        this.released = true;
        this.dispatchEvent(new Event('release'));
    }
}
function setup(request) {
    const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const window = new EventTarget();
    const locks = [];
    let requests = 0;
    const navigator = { wakeLock: { request(type) {
        assert.equal(type, 'screen');
        requests++;
        if (request) return request();
        const lock = new Lock();
        locks.push(lock);
        return Promise.resolve(lock);
    } } };
    const manager = createScreenWakeLockManager({ document, window, navigator });
    return {
        ...manager, locks, get requests() { return requests; },
        visible(value) { document.visibilityState = value ? 'visible' : 'hidden'; document.dispatchEvent(new Event('visibilitychange')); },
        page(active) { window.dispatchEvent(new Event(active ? 'pageshow' : 'pagehide')); },
    };
}

test('only active joined owners hold one shared lock; last departure releases it', async () => {
    const m = setup(), call = {}, stage = {};
    m.setActive(call, false);
    await settle();
    assert.equal(m.requests, 0);
    m.setActive(call, true);
    m.setActive(call, true);
    m.setActive(stage, true);
    await settle();
    assert.equal(m.requests, 1);
    m.setActive(call, false);
    await settle();
    assert.equal(m.locks[0].released, false);
    m.setActive(stage, false);
    await settle();
    assert.equal(m.locks[0].releases, 1);
    assert.equal(m.requests, 1);
});
test('hidden and pagehide release; foreground reacquires only while joined', async () => {
    const m = setup(), owner = {};
    m.setActive(owner, true);
    await settle();
    m.visible(false);
    await settle();
    assert.equal(m.locks[0].released, true);
    m.visible(true);
    await settle();
    assert.equal(m.requests, 2);
    m.page(false);
    await settle();
    assert.equal(m.locks[1].released, true);
    m.page(true);
    await settle();
    assert.equal(m.requests, 3);
    m.setActive(owner, false);
    m.visible(false);
    m.visible(true);
    await settle();
    assert.equal(m.requests, 3);
    assert.equal(m.locks[2].released, true);
});
test('late acquisition after last departure immediately releases', async () => {
    const d = deferred(), m = setup(() => d.promise), owner = {};
    m.setActive(owner, true);
    await settle();
    m.setActive(owner, false);
    const lock = new Lock();
    d.resolve(lock);
    await settle();
    assert.equal(lock.releases, 1);
    assert.equal(m.requests, 1);
});
test('visibility changes during pending request recover once after rejection', async () => {
    const d = deferred(), next = new Lock();
    let count = 0;
    const m = setup(() => ++count === 1 ? d.promise : Promise.resolve(next));
    m.setActive({}, true);
    await settle();
    m.visible(false);
    m.visible(true);
    d.reject(new Error('hidden'));
    await settle();
    assert.equal(m.requests, 2);
    assert.equal(next.released, false);
});
test('late acquisition while hidden is released, later foreground reacquires', async () => {
    const d = deferred(), next = new Lock();
    let count = 0;
    const m = setup(() => ++count === 1 ? d.promise : Promise.resolve(next));
    m.setActive({}, true);
    await settle();
    m.visible(false);
    const first = new Lock();
    d.resolve(first);
    await settle();
    assert.equal(first.releases, 1);
    m.visible(true);
    await settle();
    assert.equal(m.requests, 2);
    assert.equal(next.released, false);
});
test('automatic OS release does not spin; visible transition retries', async () => {
    const m = setup();
    m.setActive({}, true);
    await settle();
    await m.locks[0].release();
    await settle();
    assert.equal(m.requests, 1);
    m.visible(false);
    m.visible(true);
    await settle();
    assert.equal(m.requests, 2);
});
test('policy denial, synchronous error, and unsupported browser are nonfatal', async () => {
    for (const request of [() => Promise.reject(new Error('denied')), () => { throw new Error('unsupported'); }]) {
        const m = setup(request), owner = {};
        m.setActive(owner, true);
        await settle();
        assert.equal(m.requests, 1);
        m.setActive(owner, true);
        await settle();
        assert.equal(m.requests, 1);
        m.setActive(owner, false);
    }
    const m = createScreenWakeLockManager({ document: Object.assign(new EventTarget(), { visibilityState: 'visible' }), window: new EventTarget(), navigator: {} });
    assert.doesNotThrow(() => m.setActive({}, true));
});
