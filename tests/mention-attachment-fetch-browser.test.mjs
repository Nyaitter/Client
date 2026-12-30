import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';
import { serializeUrlAttachments, urlAttachmentSource } from '../js/utils/urlAttachment.js';

test('Internal URL attachment ids do not trigger user lookups; actual mentions still resolve', { timeout: 60000 }, async t => {
    const requests = [], posts = makePosts(10);
    posts.forEach((post, i) => {
        post.content = serializeUrlAttachments('Visible @existing @4321\n'
            + urlAttachmentSource('https://example.test/synthetic-attachment/' + i + '/longer-url-test-0123456789abcdef'));
    });
    const client = await openClient({ initialHash: '#', posts, onApi: async ({ api, json, route, url }) => {
        if (/^\/users\/(?:@|%40)/.test(api)) {
            const handle = decodeURIComponent(api.slice('/users/'.length));
            requests.push({ handle });
            if (handle === '@existing') await json({ user: { id: 507, name: 'Existing mention', handle_id: 'existing' } });
            else await route.fulfill({ status: 404, json: { error: 'not found' } });
            return true;
        }
        if (api === '/users' && url.searchParams.has('ids')) {
            requests.push({ ids: url.searchParams.get('ids') });
            await json({ users: [{ id: 4321, name: 'Number mention' }] });
            return true;
        }
        return false;
    } });
    t.after(client.close);
    const { page, errors } = client;
    await page.locator('#timeline > .post').first().waitFor();
    assert.deepEqual(requests.filter(req => req.handle), [{ handle: '@existing' }]);
    assert.deepEqual(requests.filter(req => req.ids), [{ ids: '4321' }]);
    for (const id of [507, 4321]) {
        assert.equal(await page.locator(`#timeline .post-content a[href="#profile/${id}"]`).count(), posts.length);
    }
    await page.locator('#timeline .post .url-card').first().waitFor();
    assert.deepEqual(errors, []);
});
