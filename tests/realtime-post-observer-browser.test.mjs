import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('realtime tracks leaf and nested post cards without searching leaf descendants', { timeout: 30000 }, async (t) => {
    const messages = [];
    let onSubscription;
    const { page, close, errors } = await openClient({
        transformAsset: (file, body) => file === 'index.html' ? '<!doctype html><body></body>' : body,
        onRealtime: socket => socket.onMessage(data => {
            const message = JSON.parse(data);
            if (message.type === 'posts:subscribe') {
                messages.push(message.post_ids);
                onSubscription?.();
            }
        }),
    });
    t.after(close);

    const nextSubscription = async (update, expected) => {
        const sent = new Promise(resolve => { onSubscription = resolve; });
        await page.evaluate(update);
        await sent;
        assert.deepEqual(messages.at(-1), expected);
    };

    await nextSubscription(async () => {
        window.NyaitterClientConfig = { apiWebSocketUrl: () => `ws://${location.host}/realtime` };
        window.NyaitterClientInstance = { ui: { getSummary: async () => null } };
        const { setCurrentUser } = await import('/js/state.js');
        const { subscribeToChanges } = await import('/js/modules/realtime.js');
        setCurrentUser({ id: 17 });
        subscribeToChanges();
    }, []);

    await nextSubscription(() => {
        const queries = { leaf: 0, branch: 0 };
        const select = Element.prototype.querySelectorAll;
        Element.prototype.querySelectorAll = function (selector) {
            if (selector === '.post[data-post-id]' && this.hasAttribute('data-observer-fixture')) {
                queries[this.firstElementChild ? 'branch' : 'leaf']++;
            }
            return select.call(this, selector);
        };
        window.observerFixtureQueries = queries;
        const fragment = document.createDocumentFragment();
        for (let i = 0; i < 300; i++) {
            const leaf = document.createElement('span');
            leaf.dataset.observerFixture = '';
            fragment.append(leaf);
        }
        const makeCard = (id, target = id) => {
            const card = document.createElement('article');
            card.className = 'post';
            card.dataset.postId = String(id);
            card.dataset.actionTargetId = String(target);
            card.style.height = '20px';
            return card;
        };
        const leafCard = makeCard(20);
        leafCard.dataset.observerFixture = '';
        const wrapper = document.createElement('section');
        wrapper.dataset.observerFixture = '';
        wrapper.append(makeCard(21, 20));
        document.body.append(fragment, leafCard, wrapper);
    }, [20, 21]);

    await nextSubscription(() => document.body.replaceChildren(), []);
    assert.deepEqual(messages, [[], [20, 21], []]);
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.observerFixtureQueries), { leaf: 0, branch: 2 });
});
