import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('history author links open the system profile by negative numeric ID', async t => {
    const system = { id: -1, name: 'Unknown_User', nyaitter_id: '#-1', handle_id: 'Unknown_User',
        follower_count: 0, following_count: 0, post_count: 1, media_count: 0, display_ranks: null,
        visibility: { posts: 'public' }, settings: {} };
    const post = { id: 123, userid: -1, content: 'System history @-1', author: system,
        created_at: '2026-12-28T00:00:00Z' };
    const calls = [];
    const client = await openClient({ posts: [post], onApi: async ({api,json}) => {
        calls.push(api);
        if (api === '/users/-1' || api === '/users/Unknown_User') {await json({user:system});return true;}
        if (api === '/users/-1/posts') {await json({posts:[post],has_more:false});return true;}
        return false;
    } });
    t.after(client.close);
    const { page } = client;
    const author = page.locator('#timeline > .post .post-author').first();
    await author.waitFor();
    assert.match(await author.innerText(), /Unknown_User/);
    await page.locator('#timeline > .post .post-content a[href*="-1"]').waitFor();
    await author.click();
    await page.locator('#profile-header .profile-identity h2',{hasText:'Unknown_User'}).waitFor();
    assert.ok(calls.includes('/users/-1') || calls.includes('/users/Unknown_User'));
    await page.evaluate(() => {location.hash='#profile/-1';});
    await page.locator('#profile-header .profile-identity h2',{hasText:'Unknown_User'}).waitFor();
    assert.ok(calls.includes('/users/-1'),'numeric profile API was used');
    assert.deepEqual(client.errors,[]);
});
