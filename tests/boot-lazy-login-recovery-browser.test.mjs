import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient,makePosts} from './support/client-harness.mjs';
for(const engine of ['chromium','webkit'])test(engine+' startup connection retry and actual lazy login error/cancel preserve session',{timeout:60000},async t=>{
    let statusOK=false,generate=0,verify=0;const writes=[];
    const client=await openClient({engine,posts:makePosts(2),onApi:async({api,json,route})=>{
        if(api==='/status'&&!statusOK){await route.fulfill({status:503,json:{error:'Synthetic unavailable'}});return true;}
        if(api==='/auth/accounts')return json({accounts:[{id:17,name:'Viewer',handle_id:'viewer'}]}),true;
        if(api==='/auth/providers')return json({providers:[{name:'scratch',displayName:'Scratch'}],guestBrowsingAllowed:true}),true;
        if(api.endsWith('/auth/scratch/generate')){
            writes.push(api);generate++;
            if(generate===1){await route.fulfill({status:400,json:{error:'Synthetic retry'}});return true;}
            return json({code:'QA-CODE',session_token:'synthetic-flow',profileUrl:'https://scratch.mit.edu/users/fixture/'}),true;
        }
        if(api.endsWith('/auth/scratch/verify')){
            writes.push(api);verify++;
            return json({approval_required:true,approval_id:'a'.repeat(20),approval_token:'b'.repeat(24),expires_at:'2099-01-01T00:00:00Z'}),true;
        }
        if(api.includes('approval'))return json({success:false,pending:true}),true;
        return false;
    }});
    t.after(client.close);const {page}=client;
    await page.locator('#connection-error-overlay').waitFor();
    assert.equal(await page.locator('#login-modal').count(),0,'lazy modal not present at old config boot observer stage');
    statusOK=true;await page.locator('#retry-connection-btn').click();
    await page.locator('#timeline > .post').first().waitFor();
    const session=await page.evaluate(()=>JSON.stringify(localStorage.getItem('nyaitter_accounts')));
    await page.evaluate(()=>location.hash='#settings/account');
    const accountSwitcher=page.locator('#settings-account-switcher-btn');await accountSwitcher.click();
    await page.locator('.account-switcher-add-btn').click();
    const modal=page.locator('#login-modal');await modal.waitFor();
    await modal.locator('.login-provider-btn').filter({hasText:'Scratch'}).click();
    const username=modal.locator('#username-input');await username.fill('synthetic');
    const getCode=modal.locator('#get-code-btn');await getCode.click();
    await modal.getByText('Synthetic retry',{exact:true}).waitFor();
    assert.equal(await getCode.isEnabled(),true);
    await getCode.click();await modal.locator('#verification-code').filter({hasText:'QA-CODE'}).waitFor();
    await modal.locator('#verify-comment-btn').click();
    const waiting=page.locator('#login-approval-wait-modal');await waiting.waitFor();
    // Cancel the synthetic wait; do not decide on a real account approval.
    await waiting.locator('#login-approval-wait-cancel-btn').click();
    await modal.waitFor();await username.waitFor();assert.equal(await username.inputValue(),'');
    assert.equal(await getCode.isEnabled(),true);
    await modal.locator('.modal-close-btn').click();await modal.waitFor({state:'hidden'});
    await accountSwitcher.click();await page.locator('.account-switcher-add-btn').click();await modal.waitFor();
    await modal.locator('.modal-close-btn').click();await modal.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>JSON.stringify(localStorage.getItem('nyaitter_accounts'))),session);
    assert.equal(generate,2);assert.equal(verify,1);
    assert.deepEqual(client.errors,[]);
});
