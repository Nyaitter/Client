import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

test('Post search resolves mentions of result authors without another request', { timeout: 60000 }, async t => {
    const [first, second] = makePosts(2);
    const author = { id: 505, name: 'Result author', handle_id: 'resultauthor' };
    const otherUser = { id: 506, name: 'Mentioned user', handle_id: 'mentioneduser' };
    first.content = 'Visible @505 @resultauthor @mentioneduser';
    second.author = author;
    second.userid = author.id;

    let searchRequests = 0;
    const userRequests = [];
    const client = await openClient({
        initialHash: '#search/synthetic',
        onApi: async ({ api, json, url }) => {
            if (api === '/posts/page' && url.searchParams.get('mode') === 'search') {
                searchRequests++;
                await json({ posts: [first, second], context: { users: [] }, has_more: false });
                return true;
            }
            if (api === '/users' && url.searchParams.has('ids')) {
                userRequests.push(url.searchParams.get('ids'));
                await json({ users: [author] });
                return true;
            }
            const decodedApi = decodeURIComponent(api);
            if (decodedApi === '/users/@resultauthor' || decodedApi === '/users/@mentioneduser') {
                userRequests.push(decodedApi);
                await json({ user: decodedApi.endsWith('resultauthor') ? author : otherUser });
                return true;
            }
            return false;
        },
    });
    t.after(client.close);
    const content = client.page.locator('#search-results-content .post-content').first();
    await content.waitFor();
    assert.equal(await content.locator('a[href="#profile/505"]').count(), 2);
    assert.equal(await content.locator('a[href="#profile/506"]').count(), 1);
    assert.equal(searchRequests, 1);
    assert.deepEqual(userRequests, ['/users/@mentioneduser']);
    assert.deepEqual(client.errors, []);
});
