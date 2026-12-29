import assert from 'node:assert/strict';
import test from 'node:test';
import {createNavigationPageFreshness} from '../js/modules/navigationPageFreshness.js';

const post = {visibility:'public',private:false};
test('only a newly read public page in this session survives a short navigation', () => {
    let time = 0;
    const policy = createNavigationPageFreshness({now:()=>time});
    const cache = {pages:new Map()};
    const put = (n,...posts) => { const data={posts};cache.pages.set(n,data);policy.received(cache,n,data); };
    put(0,post); time=9999;
    assert.equal(policy.fresh(cache),true);
    time++; assert.equal(policy.fresh(cache),false);
    put(1,post); assert.equal(policy.fresh(cache),false);
    put(0,post); assert.equal(policy.fresh(cache),true);
    assert.equal(policy.fresh({...cache}),false);
    policy.reset(); assert.equal(policy.fresh(cache),false);
    for (const restricted of [{}, {visibility:'followers'}, {...post,private:true}, {...post,group_id:2}, {...post,repost_to:9}, {...post,reply_to_post:{id:1}}, {...post,mask:true}]) {
        put(0,post); put(1,restricted); assert.equal(policy.fresh(cache),false);
        put(0,post); assert.equal(policy.fresh(cache),false); cache.pages.delete(1);
        put(0,restricted); assert.equal(policy.fresh(cache),false);
    }
    put(0); assert.equal(policy.fresh(cache),false);
});
