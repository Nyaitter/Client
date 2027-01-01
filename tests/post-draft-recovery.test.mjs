import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDraftSyncStore, readPostDrafts, readLegacyWorkingDraft, composerDraftKey,postDraftsKey,archiveDraft,mergeDraftStates } from '../js/modules/postDraftStorage.js';

const draft=content=>({content,files:[],polls:[]});
function storage(){
    const values=new Map();
    return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
}
function fixture(){
    let revision=0,state={full:null,quick:null,manual:[]};
    const calls=[];let offline=false;
    const api={async requestResponse(method,path,{body,query}={}){
        calls.push({method,path,body,query});
        if(offline)return new Response('{}',{status:503});
        if(method==='GET')return new Response(JSON.stringify({revision,state}),{status:200});
        if(body.base_revision!==revision)return new Response(JSON.stringify({error:'draft_revision_conflict',revision,state}),{status:409});
        state=JSON.parse(JSON.stringify(body.state));revision++;
        return new Response(JSON.stringify({revision,state}),{status:200});
    }};
    function client(cache=storage(),viewer=17,account=viewer){
        return createDraftSyncStore({viewer,account,storage:cache,getClient:()=>api,delay:60_000});
    }
    return {client,calls,state:()=>state,revision:()=>revision,offline:()=>{offline=true;}};
}

test('legacy working key is automatically migrated only after cloud commit and readback',async()=>{
    const cache=storage(),oldKey=composerDraftKey(17),listKey=postDraftsKey(17),f=fixture();
    const old=draft('Working text');const manual={...draft('Explicit'),id:'manual',savedAt:1};
    cache.setItem(oldKey,JSON.stringify(old));cache.setItem(listKey,JSON.stringify([manual]));
    assert.deepEqual(readPostDrafts(17,cache),[manual]); // no side effects
    assert.deepEqual(readLegacyWorkingDraft(17,cache),old);
    assert.equal(cache.getItem(oldKey),JSON.stringify(old));
    const store=f.client(cache);
    assert.deepEqual(store.getWorking('full'),old);
    assert.equal(cache.getItem(oldKey),JSON.stringify(old));
    assert.equal(await store.flush({refresh:true}),true);
    assert.deepEqual(f.state(),{full:old,quick:null,manual:[manual]});
    assert.equal(cache.getItem(oldKey),null);assert.equal(cache.getItem(listKey),null);
    assert.deepEqual(f.calls.map(c=>c.method),['GET','PUT','GET']);
    const other=f.client();await other.flush({refresh:true});
    assert.deepEqual(other.getWorking('full'),old);
});
test('offline and quota failure never erase legacy local backup',async()=>{
    for(const quota of [false,true]){
        const cache=storage(),key=composerDraftKey(17),old=draft('retain');
        cache.setItem(key,JSON.stringify(old));
        const f=fixture();
        if(quota)cache.setItem=()=>{throw Error('quota');};else f.offline();
        const store=f.client(cache);
        await store.flush({refresh:true});
        assert.equal(cache.getItem(key),JSON.stringify(old));
        assert.deepEqual(store.getWorking('full'),old);
    }
});
test('legacy account-only data is not migrated into a different viewer impersonating that account',async()=>{
    const cache=storage(),key=composerDraftKey(17),f=fixture();
    cache.setItem(key,JSON.stringify(draft('private previous viewer')));
    const store=f.client(cache,18,17);await store.flush({refresh:true});
    assert.equal(store.getWorking('full'),null);
    assert.equal(f.calls[0].query.as_user_id,17);
    assert.equal(cache.getItem(key),JSON.stringify(draft('private previous viewer')));
});
test('two devices racing on a CAS slot preserve both instead of last writer wins',async()=>{
    const f=fixture(),a=f.client(),b=f.client();
    await a.flush({refresh:true});await b.flush({refresh:true});
    a.transact(s=>({...s,full:draft('device A')}));
    b.transact(s=>({...s,full:draft('device B')}));
    await a.flush();await b.flush();
    assert.equal(f.state().full.content,'device B');
    assert.equal(f.state().manual.length,1);
    assert.equal(f.state().manual[0].content,'device A');
    assert.equal(f.calls.filter(c=>c.method==='PUT').length,3);
    // Retry no-op must not archive duplicate.
    await b.flush({refresh:true});
    assert.equal(f.state().manual.length,1);
});
test('stale clear after confirmed submit does not erase a newer device edit',async()=>{
    const old=draft('submitted'),newer=draft('other device typed more');
    const merged=mergeDraftStates({full:old,quick:null,manual:[]},{full:null,quick:null,manual:[]},{
        full:newer,quick:null,manual:[]
    });
    assert.deepEqual(merged.full,newer);
});
test('quick promotion archives a distinct full provisional slot in a single CAS',async()=>{
    const f=fixture(),a=f.client();
    await a.flush({refresh:true});
    a.transact(s=>({...s,full:draft('earlier full'),quick:draft('quick to inherit')}));
    await a.flush();
    const before=f.calls.length;
    a.transact(s=>({...s,manual:archiveDraft(s.manual,s.full),full:s.quick,quick:null}));
    await a.flush();
    assert.equal(f.calls.length-before,1);
    assert.equal(f.state().full.content,'quick to inherit');
    assert.equal(f.state().quick,null);
    assert.equal(f.state().manual.length,1);
    assert.equal(archiveDraft(f.state().manual,draft('earlier full')).length,1);
});
test('rapid edits coalesce into one cloud write; local pending remains separate',async()=>{
    const f=fixture(),cache=storage(),a=f.client(cache);
    await a.flush({refresh:true});
    for(let i=0;i<10;i++)a.transact(s=>({...s,full:draft('editing '+i)}));
    assert.equal(f.calls.filter(c=>c.method==='PUT').length,0);
    a.setPending('quick',{token:'pending',draft:{...draft('upload pending'),files:[{id:'f',name:'x'}]}});
    assert.equal(await a.flush(),true);
    assert.equal(f.calls.filter(c=>c.method==='PUT').length,1);
    assert.equal(f.state().full.content,'editing 9');
    assert.equal(f.state().quick,null);
    assert.equal(a.isSynced(),false); // pending, never falsely report synchronized
    const b=f.client(cache);
    assert.equal(b.getWorking('quick').content,'upload pending');
});

test('joining an active save resolves with the same confirmed boolean result',async()=>{
    const cache=storage(),old={full:null,quick:null,manual:[]};
    let revision=0,state=old;
    const started=Promise.withResolvers(),release=Promise.withResolvers();
    let writes=0;
    const api={async requestResponse(method,path,{body}={}){
        if(method==='PUT'){
            writes++;started.resolve();await release.promise;
            state=body.state;revision++;
        }
        return new Response(JSON.stringify({revision,state}));
    }};
    const store=createDraftSyncStore({viewer:17,storage:cache,getClient:()=>api,delay:10});
    assert.equal(await store.flush({refresh:true}),true);
    store.transact(s=>({...s,full:draft('saved')}));
    const saving=store.flush();await started.promise;
    const joined=store.flush();release.resolve();
    assert.deepEqual(await Promise.all([saving,joined]),[true,true]);
    assert.equal(writes,1);
});

test('manual list refresh arriving during an older GET waits for one fresh read, shared by concurrent callers',async()=>{
    let revision=0,state={full:null,quick:null,manual:[]};
    const started=Promise.withResolvers(),release=Promise.withResolvers();
    let reads=0,writes=0;
    const api={async requestResponse(method){
        if(method==='PUT')writes++;
        const snapshot=JSON.stringify({revision,state});
        if(method==='GET'&&++reads===2){started.resolve();await release.promise;}
        return new Response(snapshot);
    }};
    const store=createDraftSyncStore({viewer:17,storage:storage(),getClient:()=>api,delay:10});
    assert.equal(await store.flush({refresh:true}),true);
    const old=store.flush({refresh:true});await started.promise;
    const manual={...draft('saved elsewhere'),id:'other',savedAt:1};
    state={...state,manual:[manual]};revision++;
    const latest=store.flush({refresh:true}),other=store.flush({refresh:true});
    release.resolve();
    const results=await Promise.all([old,latest,other]);
    const seen=store.getState().manual;
    assert.deepEqual(results,[true,true,true]);
    assert.deepEqual(seen,[manual]);
    assert.equal(reads,3,'all reopen callers share the one later GET');
    assert.equal(writes,0,'pure list refresh never sends a write');
});

test('joined explicit refresh does not hammer the API when the in-flight request fails',async()=>{
    const started=Promise.withResolvers(),release=Promise.withResolvers();
    let requests=0;
    const api={async requestResponse(){requests++;started.resolve();await release.promise;return new Response('{}',{status:503});}};
    const store=createDraftSyncStore({viewer:17,storage:storage(),getClient:()=>api,delay:10});
    const first=store.flush({refresh:true});await started.promise;
    const reopened=store.flush({refresh:true});release.resolve();
    assert.deepEqual(await Promise.all([first,reopened]),[false,false]);
    assert.equal(requests,1);
});
