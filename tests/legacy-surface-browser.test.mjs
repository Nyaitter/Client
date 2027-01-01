import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient} from './support/client-harness.mjs';

for (const engine of ['chromium','webkit']) {
    test(engine + ': settings only fetch visible panels and preserve their controls', async t => {
        const requests = [];
        const client = await openClient({engine, initialHash:'#settings', onApi: async ({api,json}) => {
            requests.push(api);
            if(api === '/users/me/status'){
                await json({trust:{rank:'Neutral',label:'Neutral',description:'状態',benefits:[],restrictions:[]}});return true;
            }
            if(api === '/uploads/storage'){await json({file:null});return true;}
            return false;
        }});
        t.after(client.close);
        const {page}=client;
        const visit = async (category, group) => {
            await page.locator('[data-settings-panel="overview"] [href="#settings/'+category+'"]').click();
            await page.locator('[data-settings-panel="'+category+'"] [href="#settings/'+group+'"]').click();
        };
        await page.locator('[data-settings-panel="overview"] a:visible').first().waitFor();
        const initialLookups=requests.filter(p=>p==='/uploads/storage').length;
        await visit('cat-privacy','privacy');
        const row=page.locator('[data-settings-panel="privacy"] label[for], [data-settings-panel="privacy"] label.settings-switch-row').filter({has:page.locator('input[type=checkbox]')}).first();
        await row.waitFor();
        assert.ok((await row.boundingBox()).height >= 44);
        await row.locator('input').focus();
        assert.equal(await row.locator('input').evaluate(n=>n===document.activeElement),true);
        assert.equal(await page.locator('#settings-search-input').isVisible(),true);
        assert.equal(requests.filter(p=>p==='/uploads/storage').length,initialLookups);
        assert.equal(requests.includes('/verification-applications/me'),false);
        await page.evaluate(()=>location.hash='#settings/status');
        await page.locator('#settings-status-panel-trust .settings-status-current, #settings-status-panel-trust button').first().waitFor();
        assert.equal(requests.filter(p=>p==='/users/me/status').length,1);
        await page.evaluate(()=>location.hash='#settings/account');
        await page.locator('.settings-danger-details summary').click();
        assert.equal(await page.locator('#settings-delete-account-btn').isVisible(),true);
        assert.equal(await page.locator('#settings-account-switcher-btn').isVisible(),true);
        assert.equal(await page.locator('#settings-logout-btn').isVisible(),true);
        assert.deepEqual(client.errors,[]);
    });

    test(engine + ': document categories search and keyboard tabs work on both routes', async t => {
        const client=await openClient({engine,initialHash:'#docs',onApi:async ({api,json})=>{
            if(api==='/docs'){
                await json({documents:[
                    {category:'guidelines',title:'読む',description:'はじめに',url:'#docs/a'},
                    {category:'developer',title:'作る',description:'API',url:'#docs/b'},
                ]});return true;
            }
            if(api==='/spec/endpoints'){await json({endpoints:[{tag:'account',fullPath:'/example',summary:'読む',method:'GET'}]});return true;}
            return false;
        }});
        t.after(client.close);
        const {page}=client;
        for(const hash of ['#docs','#docs/api']){
            await page.evaluate(h=>location.hash=h,hash);
            const host=page.locator(hash==='#docs'?'#docs-portal-content:visible':'#docs-api-content:visible');
            const tabs=host.getByRole('tablist').filter({has:page.getByRole('tab',{name:'すべて'})});
            await tabs.getByRole('tab',{name:'すべて'}).focus();
            await tabs.getByRole('tab',{name:'すべて'}).press('ArrowRight');
            const current=tabs.locator('[aria-selected="true"]');
            const state=await current.evaluate(b=>({current:b.id,focus:document.activeElement?.id,idx:b.tabIndex,all:[...b.parentElement.children].map(n=>[n.id,n.className,n.getAttribute('aria-selected')])}));
            assert.ok(state.current===state.focus&&state.idx===0,JSON.stringify({hash,...state}));
            const search=page.locator('.docs-search-input:visible');
            await search.fill('見つからない文字列');
            assert.equal(await page.locator('[role="tabpanel"]:visible .docs-empty').count(),1);
            await search.fill('');
            assert.equal(await page.locator('[role="tabpanel"]:visible .nui-list-item').count(),1);
            if(hash==='#docs/api'){
                const disclosure=host.locator('details');
                await disclosure.locator('summary').press('Enter');
                assert.ok(await disclosure.locator('.docs-api-item-body').isVisible());
                await disclosure.locator('summary').press('Space');
                assert.equal(await disclosure.locator('.docs-api-item-body').isVisible(),false);
            }
        }
        assert.deepEqual(client.errors,[]);
    });
    test(engine + ': existing approval and recovery dialogs remain closable without deciding', async t => {
        const c=await openClient({engine,initialHash:'#settings/account'});t.after(c.close);
        await c.page.locator('#settings-logout-btn').waitFor();
        for(const [method,id] of [['openLoginApprovalModal','login-approval'],['openAccountRecoveryModal','account-recovery']]){
            await c.page.evaluate(async ({method})=>{
                const mod=await import('/js/modules/authModals.js');
                await mod[method]({id:'fixture',status:'waiting',user_agent:'Synthetic browser',ip_masked:'Example',started_at:'2027-01-01T00:00:00Z',wait_until:'2027-01-03T00:00:00Z'});
            },{method});
            const dialog=c.page.locator('#'+id+'-modal');
            const close=dialog.locator('.modal-close-btn');
            await close.waitFor();
            const rect=await close.boundingBox();
            assert.ok(rect.width>=44 && rect.height>=44,JSON.stringify(rect));
            await close.focus();await close.press('Enter');
            await dialog.waitFor({state:'hidden'});
        }
        assert.deepEqual(c.errors,[]);
    });

}
