import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('notification rows preserve aggregate actors and explicit messages', { timeout: 90000 }, async (t) => {
    const notifications = [
        {
            id: 71, type: 'like', actor_count: 4,
            actors: [null, { id: 31, name: 'First' }, { id: 32, name: 'Second' }],
            target_post: { id: 35, content: 'Referenced\n  post' },
        },
        { id: 72, type: 'admin_notice', message: '   Explicit message   ' },
    ];
    const client = await openClient({
        initialHash: '#notifications',
        onApi: async ({ api, json }) => {
            if (api !== '/notifications') return false;
            await json({ notifications, has_more: false });
            return true;
        },
    });
    t.after(client.close);
    const aggregate = client.page.locator('.notification-item[data-notification-id="71"]');
    await aggregate.waitFor();
    assert.deepEqual(await aggregate.locator('.notification-actor-link').evaluateAll(links =>
        links.map(link => [link.getAttribute('href'), link.textContent])), [
        ['#profile/31', '@First'], ['#profile/32', '@Second'],
    ]);
    assert.match(await aggregate.locator('.notification-message').textContent(), /2/);
    assert.equal(await aggregate.locator('.notification-target-post').textContent(), 'Referenced post');
    assert.equal(await client.page.locator('.notification-item[data-notification-id="72"] .notification-message').textContent(), 'Explicit message');
});
