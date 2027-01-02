import assert from 'node:assert/strict';
import { test } from 'node:test';

const wait = ms => new Promise(resolve => setTimeout(resolve,ms));

async function withHistory(t, run) {
    const window = new EventTarget();
    let states=[{}], index=0, backRequests=0;
    const location={href:'http://example.test/#search/cat',hash:'#search/cat'};
    const history={
        get state(){return states[index];},
        pushState(state){states.splice(index+1,Infinity,state);index++;},
        back(){backRequests++;},
    };
    const prior={window:globalThis.window,history:globalThis.history,location:globalThis.location};
    Object.assign(globalThis,{window,history,location});
    try{
        const module=await import('../js/modules/modalHistory.js?case='+encodeURIComponent(t.name));
        await run({
            ...module,history,location,get backRequests(){return backRequests;},
            popBack(){assert.ok(index>0);index--;window.dispatchEvent(new Event('popstate'));},
            popForward(){assert.ok(index<states.length-1);index++;window.dispatchEvent(new Event('popstate'));},
            get token(){return history.state?.nyaitterModalToken??null;},
            get id(){return history.state?.nyaitterModal??null;},
        });
    }finally{
        Object.assign(globalThis,prior);
    }
}

test('drain a queued chain of three close intents, without transiently restoring any ancestor; Forward still restores',async t=>{
    await withHistory(t,async h=>{
        let restores=0, userCloses=0;
        for(const id of ['outer','parent','child']){
            h.restoreModalOnNavigation(id,()=>{restores++;h.trackModalOpen(id,()=>userCloses++,{reuse:true});});
            h.trackModalOpen(id,()=>userCloses++,{reuse:true});
        }
        const childToken=h.token;
        h.trackModalClose('child');
        h.trackModalClose('parent');
        h.trackModalClose('outer');
        await wait(130);
        assert.equal(h.backRequests,1);
        assert.equal(h.token,childToken);
        h.popBack();
        assert.equal(h.id,'parent');
        assert.equal(h.backRequests,2);
        h.popBack();
        assert.equal(h.id,'outer');
        assert.equal(h.backRequests,3);
        h.popBack();
        assert.equal(h.id,null);
        assert.equal(restores,0);
        assert.equal(userCloses,0);
        h.popForward();
        assert.equal(h.id,'outer');
        assert.equal(restores,1);
        // A user Back, not a close timer, closes exactly that restored modal.
        h.popBack();
        assert.equal(userCloses,1);
        assert.equal(h.backRequests,3);
    });
});

test('parent close after child Back is issued still consumes both exact entries',async t=>{
    await withHistory(t,async h=>{
        let restored=0;
        h.restoreModalOnNavigation('parent',()=>restored++);
        h.trackModalOpen('parent',()=>{});
        h.trackModalOpen('child',()=>{});
        h.trackModalClose('child');
        await wait(130);
        assert.equal(h.backRequests,1);
        h.trackModalClose('parent');
        h.popBack();
        assert.equal(h.backRequests,2);
        h.popBack();
        assert.equal(restored,0);
        assert.equal(h.token,null);
    });
});

test('reopen before a scheduled Back cancels the close, then genuine Back closes once',async t=>{
    await withHistory(t,async h=>{
        let closed=0;
        h.trackModalOpen('preview',()=>closed++,{reuse:true});
        const token=h.token;
        h.trackModalClose('preview');
        h.trackModalOpen('preview',()=>closed++,{reuse:true});
        await wait(140);
        assert.equal(h.backRequests,0);
        assert.equal(h.token,token);
        h.popBack();
        assert.equal(closed,1);
    });
});

test('reopen then close again during an issued Back retains a subsequent parent close',async t=>{
    await withHistory(t,async h=>{
        let restored=0;
        h.restoreModalOnNavigation('parent',()=>restored++);
        h.trackModalOpen('parent',()=>{});
        h.trackModalOpen('preview',()=>{},{reuse:true});
        h.trackModalClose('preview');
        await wait(140);
        assert.equal(h.backRequests,1);
        h.trackModalOpen('preview',()=>{},{reuse:true});
        h.trackModalClose('preview');
        h.trackModalClose('parent');
        h.popBack();
        assert.equal(h.backRequests,2);
        h.popBack();
        assert.equal(restored,0);
        assert.equal(h.token,null);
        await wait(120);
        assert.equal(h.backRequests,2);
    });
});

test('route navigation invalidates a reserved close without issuing Back on the destination',async t=>{
    await withHistory(t,async h=>{
        h.trackModalOpen('preview',()=>{});
        h.trackModalClose('preview');
        h.location.href='http://example.test/#settings';
        h.location.hash='#settings';
        await wait(140);
        assert.equal(h.backRequests,0);
    });
});
