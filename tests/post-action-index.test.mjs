import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    activateDisplayedPostIndex, getDisplayedPostActionElements, getDisplayedPostElements,
    registerDisplayedPostElement, unregisterDisplayedPostElement,
} from '../js/modules/displayedPostIndex.js';

const card=(postId,actionTargetId)=>({
    dataset:{postId:String(postId),actionTargetId:String(actionTargetId)},isConnected:true,
});
test('post action lookup joins originals and repost copies without confusing their own post IDs',()=>{
    const original=card(1,1), repost=card(2,1), quote=card(3,3), repost2=card(4,1);
    assert.equal(getDisplayedPostActionElements(1),null);
    activateDisplayedPostIndex();
    for(const el of [original,repost,quote,repost2]) registerDisplayedPostElement(el);
    assert.deepEqual(getDisplayedPostActionElements(1),[original,repost,repost2]);
    assert.deepEqual(getDisplayedPostElements(2),[repost]);
    assert.deepEqual(getDisplayedPostActionElements(2),[]);
    assert.deepEqual(getDisplayedPostActionElements(3),[quote]);
    unregisterDisplayedPostElement(repost);
    repost2.isConnected=false;
    assert.deepEqual(getDisplayedPostActionElements(1),[original]);
    unregisterDisplayedPostElement(original);
    assert.deepEqual(getDisplayedPostActionElements(1),[]);
});
