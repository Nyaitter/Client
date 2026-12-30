import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

for (const engine of ['chromium','webkit']) test(`Profile tabs use filtered and exact group pages (${engine})`, {
    skip: engine==='webkit' && !process.env.NYAITTER_WEBKIT_PATH,timeout:60000,
}, async t=>{
    const id=n=>'123e4567-e89b-42d3-a456-'+String(n).padStart(12,'0');
    const group=n=>({id:id(n),name:'Group '+n,has_posts:n>=701});
    const calls=[];
    const app=await openClient({engine,initialHash:'#profile/31',onApi:async({api,url,json})=>{
        if(api==='/users/31'||api==='/users/32'){
            await json({user:{id:Number(api.slice(7)),name:'Profile',me:'',handle_id:'fixture',following_count:0,follower_count:0,post_count:0,
                visibility:{posts:'public'},groups_total:720,groups_has_more:true,groups:Array.from({length:30},(_,i)=>group(i+1))}});return true;
        }
        if(/^\/users\/3[12]\/groups$/.test(api)){
            const params=url.searchParams, exact=params.get('group_id');
            calls.push([api,params.get('has_posts'),exact,params.get('offset')]);
            const groups=exact ? [group(720)] : Array.from({length:20},(_,i)=>group(701+i));
            await json({groups,total:groups.length,has_more:false,limit:exact?1:30,offset:0});return true;
        }
        if(api.endsWith('/posts')&&api.startsWith('/groups/')){await json({posts:[],has_more:false});return true;}
        return false;
    }});
    t.after(app.close);
    const tabs=app.page.locator('#profile-tabs');
    await tabs.locator('[data-tab="group:'+id(720)+'"]').waitFor();
    assert.deepEqual(calls,[['/users/31/groups','1',null,'0']]);
    assert.equal(await tabs.locator('.profile-group-tab').count(),20);
    await app.page.evaluate(hash=>{location.hash=hash;},'#profile/32/group:'+id(720));
    await tabs.locator('[data-tab="group:'+id(720)+'"].active').waitFor();
    assert.deepEqual(calls[1],['/users/32/groups','1',id(720),null]);
    assert.equal(calls.length,2);
    assert.deepEqual(app.errors,[]);
});

for (const engine of ['chromium','webkit']) test(`A wide profile row exposes additional groups without a scroll gesture (${engine})`, {
    skip: engine==='webkit' && !process.env.NYAITTER_WEBKIT_PATH, timeout:60000,
}, async t=>{
    const id=n=>'123e4567-e89b-42d3-a456-'+String(n).padStart(12,'0');
    const group=n=>({id:id(n),name:'G'+n,has_posts:n===1 || n===701});
    const calls=[];
    const app=await openClient({engine,mobile:false,width:1600,height:900,initialHash:'#profile/31',onApi:async({api,url,json})=>{
        if(api==='/users/31'){
            await json({user:{id:31,name:'Profile',handle_id:'fixture',visibility:{posts:'public'},
                groups_total:720,groups_has_more:true,groups:Array.from({length:30},(_,i)=>group(i+1))}});return true;
        }
        if(api==='/users/31/groups'){
            calls.push(url.searchParams.get('has_posts'));
            await json({groups:[group(1),group(701)],total:2,has_more:false});return true;
        }
        return false;
    }});
    t.after(app.close);
    await app.page.locator('#profile-tabs [data-tab="group:'+id(701)+'"]').waitFor();
    assert.equal(await app.page.locator('#profile-tabs .profile-group-tab').count(),2);
    assert.deepEqual(calls,['1']);
});
