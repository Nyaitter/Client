import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

for (const engine of ['chromium', 'webkit']) {
    test(`Ordinary profile likes and stars advance with opaque cursors (${engine})`, {timeout:60000}, async t => {
        const calls=[];
        const user={id:31,name:'Archive',handle_id:'archive',me:'',following_count:0,follower_count:0,
            post_count:1,visibility:{posts:'public',likes:'public',stars:'public'},groups_total:0};
        const c=await openClient({engine,initialHash:'#profile/31/likes',onApi:async({api,url,json})=>{
            if(api==='/users/31'){await json({user});return true;}
            if(!/^\/users\/31\/(likes|stars)$/.test(api))return false;
            const section=api.split('/').at(-1),cursor=url.searchParams.get('cursor'),offset=url.searchParams.get('offset');
            calls.push({section,cursor,offset});
            const base=section==='likes'?100:200;
            if(!cursor) await json({posts:makePosts(1,{startId:base}),has_more:true,next_cursor:section+'-cursor'});
            else await json({posts:makePosts(1,{startId:base+1}),has_more:false,next_cursor:null});
            return true;
        }});
        t.after(c.close);
        const {page,errors}=c;
        await page.locator('#profile-content .post[data-post-id="101"]').waitFor();
        await page.locator('#profile-tabs [data-tab="stars"]').click();
        await page.locator('#profile-content .post[data-post-id="201"]').waitFor();
        assert.deepEqual(calls,[
            {section:'likes',cursor:null,offset:'0'},
            {section:'likes',cursor:'likes-cursor',offset:null},
            {section:'stars',cursor:null,offset:'0'},
            {section:'stars',cursor:'stars-cursor',offset:null},
        ]);
        assert.deepEqual(errors,[]);
    });
}
