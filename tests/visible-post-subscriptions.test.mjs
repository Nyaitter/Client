import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVisiblePostSubscriptions } from '../js/modules/visiblePostSubscriptions.js';

const card=(postId,actionTargetId=postId)=>({dataset:{postId,actionTargetId}});
const current=(state,pins=[])=>[...state.idsWithPins(pins)];

test('a visible repost keeps its own ID and the original; duplicate cards release only their own references',()=>{
    const state=createVisiblePostSubscriptions();
    const a=card('21','11'), b=card('21','11'), c=card('11');
    assert(state.setVisible(a,true));
    assert(!state.setVisible(a,true));
    assert(!state.setVisible(b,true));
    assert(!state.setVisible(c,true));
    assert.deepEqual(current(state),[21,11]);
    assert(!state.setVisible(a,false));
    assert(!state.setVisible(a,false));
    assert.deepEqual(current(state),[21,11]);
    assert(state.setVisible(b,false));
    assert.deepEqual(current(state),[11]);
    assert(state.setVisible(c,false));
    assert.deepEqual(current(state),[]);
});

test('subscriptions preserve the visible-first cap and deduplicate pinned IDs',()=>{
    const state=createVisiblePostSubscriptions();
    assert(!state.setVisible(card('unknown','11'),true));
    for(let i=1;i<=299;i++)state.setVisible(card(String(i),'bad'),true);
    const ids=current(state,[299,300,301]);
    assert.equal(ids.length,300);
    assert.equal(ids[299],300);
    assert.equal(ids.includes(301),false);
    state.setVisible(card('302'),true);
    assert.equal(current(state,[300]).at(-1),302);
});
