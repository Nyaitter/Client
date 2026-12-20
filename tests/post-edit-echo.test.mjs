import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createPostEditEchoes} from '../js/modules/postEditEcho.js';

const account={}, api={};
const signal=(id,post_id=11)=>({type:'post_updated',post_id,edit_request_id:id});

test('only the originating tab and exact viewer, client, post and request consume the echo',()=>{
    const a=createPostEditEchoes({makeId:()=> 'save-A'});
    const b=createPostEditEchoes({makeId:()=> 'save-B'});
    const edit=a.begin(11,account,api);
    b.begin(11,account,api);
    const echo=signal(edit.id);
    assert.equal(b.receive(echo,account,api),false);
    assert.equal(a.receive(signal(edit.id,12),account,api),false);
    assert.equal(a.receive(echo,{},api),false);
    assert.equal(a.receive(echo,account,{}),false);
    assert.equal(a.receive(signal(undefined),account,api),false);
    assert.equal(a.receive(echo,account,api),true);
    assert.equal(edit.canApply(),true);
    assert.equal(edit.finish(true),false);
    assert.equal(a.receive(echo,account,api),true);
});

test('an unresolved acknowledgement releases only a received echo for one normal refresh',()=>{
    const a=createPostEditEchoes({makeId:()=> 'save-A'});
    let edit=a.begin(11,account,api);
    assert.equal(edit.finish(false),false);
    edit=a.begin(11,account,api);
    assert.equal(a.receive(signal(edit.id),account,api),true);
    assert.equal(edit.finish(false),true);
    assert.equal(edit.finish(false),false);
    assert.equal(a.receive(signal(edit.id),account,api),false);
});

test('a later independent event wins over a delayed confirmation',()=>{
    let sequence=0;
    const a=createPostEditEchoes({makeId:()=>String(++sequence)});
    const older=a.begin(11,account,api);
    const newer=a.begin(11,account,api);
    assert.equal(a.receive(signal(older.id),account,api),true);
    assert.equal(a.receive(signal(newer.id),account,api),true);
    assert.equal(older.canApply(),false);
    assert.equal(newer.canApply(),true);
    assert.equal(older.finish(false),false,'the current event owns the refresh');
    assert.equal(a.receive(signal('other-tab'),account,api),false);
    assert.equal(newer.canApply(),false);
});

test('a late success echo is held for a bounded time; unsupported browsers use the normal path',()=>{
    let clock=0;
    const a=createPostEditEchoes({now:()=>clock,makeId:()=> 'save-A'});
    const edit=a.begin(11,account,api);
    clock=5000;
    assert.equal(edit.finish(true),false);
    clock=34000;
    assert.equal(a.receive(signal(edit.id),account,api),true);
    clock=35000;
    assert.equal(a.receive(signal(edit.id),account,api),false);
    assert.equal(createPostEditEchoes({makeId:()=>undefined}).begin(11,account,api),null);
});

test('tracking capacity is bounded and expires when not used',()=>{
    let time=0,i=0;
    const tracker=createPostEditEchoes({now:()=>time,makeId:()=>String(++i)});
    for(let j=0;j<64;j++)assert.ok(tracker.begin(11,account,api));
    assert.equal(tracker.begin(11,account,api),null);
    time=31000;
    assert.ok(tracker.begin(11,account,api));
});
