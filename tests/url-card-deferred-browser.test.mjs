import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

for (const mobile of [true,false]) {
    test(`unreached url cards wait without delaying a visible card (${mobile?'mobile':'desktop'})`, async t => {
        const posts = makePosts(16).map((p,i)=>({...p,community_notes:[],content:'行を含む投稿本文。\n'.repeat(16)+'https://example.com/card/'+i,translation_noop_language:'ja'}));
        const calls=[];
        const c=await openClient({mobile,posts,onApi:async({api,url,json})=>{
            if(api==='/url-cards'){
                const target=new URL(url.searchParams.get('url'));
                calls.push(target.pathname);
                await json({card:{type:'link',title:'Preview '+target.pathname,url:target.href,hostname:target.hostname}});
                return true;
            }
            return false;
        }});
        t.after(c.close);
        const first=c.page.locator('#timeline > .post[data-post-id="100"]');
        const last=c.page.locator('#timeline > .post[data-post-id="115"]');
        await last.waitFor({state:'attached'});
        await first.locator('.url-card').waitFor({state:'attached'});
        assert.ok(await last.evaluate(e=>e.getBoundingClientRect().top>innerHeight+160));
        assert.equal(await last.locator('.url-card-skeleton').count(),1);
        assert.ok(!calls.includes('/card/15'));
        const before=calls.length;
        assert.ok(before<16);
        await last.scrollIntoViewIfNeeded();
        await last.locator('.url-card').waitFor({state:'attached'});
        assert.equal(await last.locator('.url-card').getAttribute('href'),'https://example.com/card/15');
        assert.equal(calls.filter(p=>p==='/card/15').length,1);
        assert.ok(calls.length<16);
        assert.deepEqual(c.errors,[]);
    });
}
