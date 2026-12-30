import assert from 'node:assert/strict';
import { test } from 'node:test';

test('reopening a preview after the prior asynchronous history.back has started survives its popstate', async () => {
    const stack = [{}];
    let index = 0, backRequests = 0;
    const window = new EventTarget();
    const fakeHistory = {
        get state() { return stack[index]; },
        pushState(state) { stack.splice(index + 1, Infinity, state); index++; },
        back() { backRequests++; },
    };
    const prior = { window: globalThis.window, history: globalThis.history, location: globalThis.location };
    Object.assign(globalThis, { window, history: fakeHistory, location: { href: 'http://example.test/#' } });
    try {
        const { trackModalOpen, trackModalClose } = await import('../js/modules/modalHistory.js');
        let closed = 0;
        trackModalOpen('image-preview', () => closed++, { reuse: true });
        const first = fakeHistory.state.nyaitterModalToken;
        trackModalClose('image-preview');
        await new Promise(resolve => setTimeout(resolve, 140));
        assert.equal(backRequests, 1);
        // The browser has been told to go back but has not yet delivered its event.
        trackModalOpen('image-preview', () => closed++, { reuse: true });
        index--;
        window.dispatchEvent(new Event('popstate'));
        assert.equal(closed, 0);
        assert.equal(fakeHistory.state.nyaitterModal, 'image-preview');
        assert.notEqual(fakeHistory.state.nyaitterModalToken, first);
        // A subsequent genuine user Back closes precisely that preview.
        index--;
        window.dispatchEvent(new Event('popstate'));
        assert.equal(closed, 1);
    } finally {
        Object.assign(globalThis, prior);
    }
});
