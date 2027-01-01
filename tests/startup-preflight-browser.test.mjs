import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

for (const engine of ['chromium','webkit']) {
    test(engine+': authenticated startup uses one status/session and no speculative guest request',async t=>{
        if(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH)return t.skip('WebKit executable not configured');
        const calls=[];
        const {page,close,errors}=await openClient({engine,mobile:true,posts:makePosts(4),onApi({api}){calls.push(api);return false;}});
        t.after(close);
        await page.locator('#timeline > .post').first().waitFor();
        assert.equal(calls.filter(api=>api==='/status').length,1);
        assert.equal(calls.filter(api=>api==='/auth/me').length,1);
        assert.equal(calls.filter(api=>api==='/auth/providers').length,0);
        assert.deepEqual(errors,[]);
    });
    test(engine+': restricted guest startup uses one status/session/policy and no private timeline request',async t=>{
        if(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH)return t.skip('WebKit executable not configured');
        const calls=[];
        const {page,close,errors}=await openClient({engine,mobile:true,onApi({api,json}){
            calls.push(api);
            if(api==='/auth/me'){json({user:null});return true;}
            if(api==='/auth/providers'){json({providers:[{name:'email',displayName:'Email'}],guestBrowsingAllowed:false});return true;}
            return false;
        }});
        t.after(close);
        await page.locator('#login-provider-buttons button').first().waitFor();
        assert.equal(calls.filter(api=>api==='/status').length,1);
        assert.equal(calls.filter(api=>api==='/auth/me').length,1);
        assert.equal(calls.filter(api=>api==='/auth/providers').length,1);
        assert.equal(calls.filter(api=>api==='/posts/page').length,0);
        assert.deepEqual(errors,[]);
    });
}
