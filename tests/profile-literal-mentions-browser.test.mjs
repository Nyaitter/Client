import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

for (const engine of ['chromium','webkit']) test(`Profile post mentions only fetch rendered identities (${engine})`, {
    skip: engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH, timeout: 60000,
}, async t => {
    const requests = [];
    let timelineResponseAt;
    const author = { id: 31, name: 'Fixture profile', handle_id: 'profile', follower_count: 0, following_count: 0, post_count: 5, visibility: {} };
    const contents = [
        'Visible @actual and @4321',
        'See https://example.test/profiles/@pathname and https://example.test/doc#5209',
        'Code: `@inline` and `#5432`',
        '```js\nconst example = "@fenced";\n// @5612\n```\nAfter @after',
        '[Visible link](https://example.test/u/@destination) and @after',
    ];
    const client = await openClient({ engine, initialHash:'#profile/31', onApi: async ({ api, url, json }) => {
        if (api === '/users/31') { await json({ user: author }); return true; }
        if (api === '/posts/page' && url.searchParams.get('mode') === 'profile') {
            timelineResponseAt = performance.now();
            await json({ posts: contents.map((content,i)=>({ id:101+i, userid:31, author, content, created_at:'2026-12-29T00:00:00Z' })), context:{ users:[author] }, has_more:false });
            return true;
        }
        if (api.startsWith('/users/') && decodeURIComponent(api).startsWith('/users/@')) {
            const name = decodeURIComponent(api).split('@')[1];
            requests.push(name);
            if (!['actual','after'].includes(name)) await new Promise(r=>setTimeout(r,650));
            await json({ user:{ id:['actual','after','pathname','inline','fenced','destination'].indexOf(name)+800, name:'Mention '+name, handle_id:name } });
            return true;
        }
        if (api === '/users' && url.searchParams.has('ids')) {
            const ids = url.searchParams.get('ids').split(',').map(Number);
            requests.push(...ids);
            await json({ users:ids.map(id=>({ id,name:'Mention '+id })) }); return true;
        }
        return false;
    }});
    t.after(client.close);
    const {page,errors}=client;
    const content=page.locator('#profile-content > .post .post-content');
    await content.last().waitFor();
    const firstPageMs = Math.round(performance.now()-timelineResponseAt);
    assert.equal(await content.count(),5);
    assert.equal(await content.locator('a[href="#profile/800"]').count(),1);
    assert.equal(await content.locator('a[href="#profile/801"]').count(),2);
    assert.equal(await content.locator('a[href="#profile/4321"]').count(),1);
    assert.equal(await content.locator('a[href="#profile/802"], a[href="#profile/803"], a[href="#profile/804"], a[href="#profile/805"]').count(),0);
    assert.ok((await content.nth(2).textContent()).includes('@inline'));
    assert.ok((await content.nth(3).textContent()).includes('@fenced'));
    assert.equal(await content.nth(4).locator('a[href="https://example.test/u/@destination"]').count(),1);
    console.log(JSON.stringify({engine,firstPageMs,lookups:requests}));
    assert.deepEqual(requests.map(String).sort(),['4321','actual','after']);
    assert.deepEqual(errors,[]);
});
