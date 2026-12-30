import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOffsetPager } from '../js/utils/offsetPager.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('uses matched offset and retries same page; stale request never commits',async()=>{
    const requests=[],items=[],slow=deferred();
    let fail=true;
    const pager=createOffsetPager({pageSize:2,fetchPage:async(offset,{query,signal})=>{
        requests.push({offset,query,signal});
        if(query==='slow')return slow.promise;
        if(offset===2&&fail){fail=false;throw Error('failed');}
        return offset===0?{items:[1,2],hasMore:true,nextOffset:2}:{items:[3],hasMore:false,nextOffset:null};
    },onReset:()=>items.splice(0),onPage:x=>items.push(...x)});
    const pending=pager.reset('slow')&&pager.load();
    pager.reset('new');
    assert.equal(requests[0].signal.aborted,true);
    assert.equal(await pager.load(),true);
    slow.resolve({items:[99],hasMore:false,nextOffset:null});
    await pending;
    assert.deepEqual(items,[1,2]);
    assert.equal(await pager.load(),false);assert.equal(pager.snapshot().phase,'failed');
    assert.equal(await pager.load(),true);assert.deepEqual(items,[1,2,3]);
    assert.deepEqual(requests.map(r=>[r.query,r.offset]),[['slow',0],['new',0],['new',2],['new',2]]);
});
test('malformed metadata and abort cannot advance or mark as done',async()=>{
    const signal=new AbortController();const pending=deferred();let count=0;
    const pager=createOffsetPager({pageSize:50,signal:signal.signal,fetchPage:()=>++count===1?{items:[1]}:pending.promise});
    assert.equal(await pager.load(),false);assert.equal(pager.snapshot().phase,'failed');assert.equal(pager.snapshot().offset,0);
    const request=pager.load();signal.abort();pending.resolve({items:[1],hasMore:false,nextOffset:null});
    assert.equal(await request,false);assert.equal(pager.snapshot().offset,0);
});

test('existing array list pagination, single uncapped list, and manual retry retain behavior',async()=>{
    const requests=[],items=[];
    const pager=createOffsetPager({pageSize:2,fetchPage:async offset=>{requests.push(offset);return offset===0?[1,2]:[3];},onPage:page=>items.push(...page)});
    assert.equal(await pager.load(),true);assert.equal(pager.snapshot().phase,'more');
    assert.equal(await pager.load(),true);assert.equal(pager.snapshot().phase,'done');
    assert.deepEqual(items,[1,2,3]);assert.deepEqual(requests,[0,2]);
    const single=createOffsetPager({fetchPage:async()=>[1,2]});await single.load();assert.equal(single.snapshot().phase,'done');
});
