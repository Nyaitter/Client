import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient, postRoutes } from './support/client-harness.mjs';

for (const restricted of [false, true]) {
    test(`home return ${restricted ? 'rechecks private posts' : 'resumes the current public page'} and explicit refresh stays live`, async t => {
        const posts = makePosts(10).map(p=>({...p, visibility: restricted ? 'followers' : 'public', private: restricted,
            community_notes: [], community_notes_eligible: false}));
        const details = postRoutes(new Map(posts.map(p=>[String(p.id),p])));
        let home = 0, countStorage = 0, summary = 0, recommendations = 0;
        const client = await openClient({posts,setupContext:c=>c.routeWebSocket('**/realtime',ws=>ws.onMessage(()=>{})),onApi:async o=>{
            if (o.api === '/uploads/storage') {
                assert.equal(o.url.searchParams.get('lookup_name'),'nyaitter-advanced-themes.json');
                assert.equal(o.url.searchParams.has('limit'),false);
                countStorage++;
                await o.json({file:null}); return true;
            }
            if(o.api === '/posts/page' && o.url.searchParams.get('tab') === 'foryou') home++;
            if(o.api === '/users/recommended') recommendations++;
            if(o.api === '/ui/summary') {summary++;await o.json({notification_unread_count:0,dm_unread_count:0});return true;}
            return details(o);
        }});
        t.after(client.close);
        const {page}=client;
        const first=page.locator('#main-screen #timeline > .post').first();
        await first.waitFor();
        await first.evaluate(el=>{ window.__originalPost=el; });
        await page.evaluate(()=>location.hash='#post/101');
        await page.locator('#post-detail-screen .post[data-post-id="101"]').first().waitFor();
        await page.evaluate(()=>location.hash='#');
        await first.waitFor();
        await page.waitForTimeout(350);
        assert.equal(await first.evaluate(el=>el===window.__originalPost),!restricted);
        assert.equal(home,restricted?2:1);
        const old=home;
        await page.locator('.timeline-tab-button.active').click();
        for(let i=0;i<100 && home===old;i++) await page.waitForTimeout(20);
        assert.equal(home,old+1);
        assert.equal(recommendations,0);
        assert.ok(summary<=1);
        assert.equal(countStorage,1);
        assert.deepEqual(client.errors,[]);
    });
}

for (const legacy of [false, true]) test(legacy ? 'an older inventory continues its exact-name search without dropping the theme' : 'the saved active theme loads by name without listing unrelated files', async t=>{
    const names = [], downloads = [];
    const {page,close,errors}=await openClient({posts:makePosts(1), onApi:async ({api,url,json})=>{
        if(api==='/uploads/storage') {
            names.push([...url.searchParams.entries()]);
            const file={id:'index',name:'nyaitter-advanced-themes.json'};
            await json(!legacy ? {file} : {total_files:2,files:url.searchParams.has('offset') ? [file] : [{id:'other',name:'other'}]});
            return true;
        }
        if(api==='/uploads/download') {
            const id=url.searchParams.get('file_id');
            downloads.push(id);
            await json(id==='index' ? {active_id:'theme',themes:[{id:'theme',key:'body',title:'Fixture'}]} :
                {format:'nyaitter-advanced-theme',version:1,title:'Fixture',rules:[{selector:'#timeline',props:{opacity:0.9}}]});return true;
        }
        return false;
    }});
    t.after(close);
    await page.waitForFunction(()=>document.getElementById('nyaitter-advanced-theme')?.textContent.includes('opacity: 0.9'));
    const lookup=[['lookup_name','nyaitter-advanced-themes.json']];
    assert.deepEqual(names,legacy ? [lookup,[['limit','1000'],['offset','1']]] : [lookup]);
    assert.deepEqual(downloads,['index','body']);
    assert.deepEqual(errors,[]);
});

test('switching accounts or losing access does not reuse the previous viewer’s home', async t=>{
    const members=[17,18].map(id=>({id,name:'Account '+id,handle_id:'account'+id,settings:{theme:'light'}}));
    let viewer=members[0],deny=false;
    const reads=[];
    const client=await openClient({mobile:false,setupContext:c=>c.routeWebSocket('**/realtime',ws=>ws.onMessage(()=>{})),onApi:async ({api,json,url})=>{
        if(api==='/auth/me'){await json({user:viewer});return true;}
        if(api==='/auth/accounts'){await json({accounts:members});return true;}
        if(api==='/auth/accounts/switch'){viewer=members[1];await json({success:true});return true;}
        if(api==='/uploads/storage'){await json({file:null});return true;}
        if(api==='/posts/page'){
            reads.push(viewer.id);
            const posts=deny?[]:makePosts(1,{startId:viewer.id}).map(p=>({...p,visibility:'public',private:false,
                userid:viewer.id,author:viewer,content:'Visible for '+viewer.id,community_notes:[],community_notes_eligible:false}));
            await json({posts,has_more:false,context:{users:[viewer]}});return true;
        }
        return false;
    }});
    t.after(client.close);
    const {page}=client;
    await page.locator('#timeline > .post[data-post-id="17"]').waitFor();
    await page.locator('#account-button').click();
    await page.locator('.account-switcher-item[data-id="18"]').click();
    await page.locator('#timeline > .post[data-post-id="18"]').waitFor();
    assert.equal(await page.locator('#timeline > .post[data-post-id="17"]').count(),0);
    assert.deepEqual([...new Set(reads)],[17,18]);
    deny=true;
    await page.evaluate(()=>location.hash='#settings');
    await page.locator('#settings-screen').waitFor();
    await page.evaluate(()=>document.dispatchEvent(new CustomEvent('current-user-change')));
    await page.evaluate(()=>location.hash='#');
    await page.waitForFunction(()=>document.body.dataset.activeScreen==='main-screen' &&
        !document.querySelector('#timeline > .post') && document.querySelector('#timeline .load-more-trigger')?.textContent);
    assert.equal(await page.locator('#timeline > .post').count(),0);
});
