import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setCurrentUser} from '../js/state.js';
import {currentIdentity,records,syncRepostButton} from '../js/modules/postRepostPending.js';

test('confirmed and pending repost states do not cross viewers or clients', () => {
    const c={}, attrs=new Map(), classes=new Set();
    globalThis.NyaitterClientInstance=c;
    const button={
        _repostViewer:17,_nyaitterPost:{id:1,reposted_by_me:true},
        classList:{toggle:(key,on)=>on?classes.add(key):classes.delete(key)},
        dataset:new Proxy({},{
            set(target,key,value){target[key]=value;attrs.set('data-repost-pending',value);return true;},
            deleteProperty(target,key){delete target[key];attrs.delete('data-repost-pending');return true;},
        }),
        hasAttribute:key=>attrs.has(key),
        setAttribute:(key,value)=>attrs.set(key,value),
        removeAttribute:key=>attrs.delete(key),
        getAttribute:key=>attrs.get(key),
    };
    setCurrentUser({id:17});
    const state={pending:new Set(),active:true,expiresAt:Date.now()+1000};
    records(currentIdentity(),true).set(1,state);
    state.pending.add({});
    syncRepostButton(button,1);assert.ok(classes.has('reposted'));assert.equal(attrs.get('aria-busy'),'true');
    setCurrentUser({id:99});
    syncRepostButton(button,1);assert.ok(!classes.has('reposted'));assert.ok(!attrs.has('aria-busy'));
    button._repostViewer=99;button._nyaitterPost={id:1};
    syncRepostButton(button,1);assert.ok(!classes.has('reposted'));
    setCurrentUser({id:17});
    syncRepostButton(button,1);assert.ok(classes.has('reposted'));assert.equal(attrs.get('aria-busy'),'true');
    globalThis.NyaitterClientInstance={};
    syncRepostButton(button,1);assert.ok(!classes.has('reposted'));assert.ok(!attrs.has('aria-busy'));
    setCurrentUser(null);delete globalThis.NyaitterClientInstance;
});
