import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient,makePosts,postRoutes} from './support/client-harness.mjs';

const deps=process.env.NYAITTER_BROWSER_DEPS;
for (const engine of ['chromium','webkit']) test(engine+' repost state is authoritative, viewer-private and shared across cards', {
    skip:!deps || (engine==='webkit' && !process.env.NYAITTER_WEBKIT_PATH),timeout:100000,
}, async t=>{
    const [original,failed,lost,legacy]=makePosts(4);
    original.author={id:18,name:'Other'};original.userid=18;
    original.reposted_by_me=false;
    failed.reposted_by_me=false;
    lost.reposted_by_me=false;
    // 未対応のサーバーはフィールドを返さない。
    const repost={...original,id:200,author:{id:17,name:'Viewer'},userid:17,content:null,repost_to:original.id,reposted_post:{...original}};
    const quote={...original,id:201,content:'Quote',repost_to:original.id,reposted_post:{...original},reposted_by_me:false};
    const ownQuote={...quote,id:202,author:{id:17,name:'Viewer'},userid:17};
    const posts=[original,repost,quote,ownQuote,failed,lost,legacy];
    const routes=postRoutes(new Map(posts.map(post=>[String(post.id),post])));
    let ws,requests=0,deleteRequests=0;
    const metrics=[];
    let releaseFirst, firstStarted;
    const waitFirst=new Promise(resolve=>{firstStarted=resolve});
    const firstGate=new Promise(resolve=>{releaseFirst=resolve});
    const c=await openClient({engine,posts,onRealtime:socket=>{
        ws=socket;socket.onMessage(raw=>{try{if(JSON.parse(String(raw)).type==='ping')socket.send(JSON.stringify({type:'pong'}));}catch(_){}});
    },onApi:async({api,url,json,route})=>{
        if(api==='/posts'&&route.request().method()==='POST'){
            const body=route.request().postDataJSON();requests++;
            const id=body.repost_to;
            if(requests===1){firstStarted();await firstGate;}
            await route.fulfill({status:202,json:{success:true,queued:true,action_id:'create-'+id+'-'+requests}});
            return true;
        }
        if(/^\/posts\/(200|202)$/.test(api)&&route.request().method()==='DELETE'){
            deleteRequests++;
            await route.fulfill({status:202,json:{success:true,queued:true,action_id:'delete-'+api.split('/').at(-1)}});
            return true;
        }
        if(api==='/posts/metrics'){
            const ids=route.request().postDataJSON().post_ids;metrics.push(ids);
            await json({metrics:ids.map(id=>({post_id:id,...(id===lost.id?{reposted_by_me:true}:{})}))});return true;
        }
        return routes({api,url,json,route});
    }});t.after(c.close);t.after(()=>releaseFirst());
    const {page,errors}=c;
    const button=id=>page.locator(`#timeline > .post[data-post-id="${id}"] .repost-button`).first();
    const clickRepost=async id=>{
        await button(id).click();
        await page.locator('.post-menu.is-visible .repost-btn').click();
        await page.waitForFunction(id=>document.querySelector(`#timeline > .post[data-post-id="${id}"] .repost-button`)?.hasAttribute('data-repost-pending'),id);
    };
    const event=(value)=>ws.send(JSON.stringify({type:'post_repost_state',...value}));
    const active=async(id,value)=>page.waitForFunction(({id,value})=>
        document.querySelector(`#timeline > .post[data-post-id="${id}"] .repost-button`)?.classList.contains('reposted')===value,{id,value});
    const settled=async id=>page.waitForFunction(id=>
        !document.querySelector(`#timeline > .post[data-post-id="${id}"] .repost-button`)?.hasAttribute('data-repost-pending'),id);
    await button(original.id).waitFor();
    const deadline=Date.now()+10000;while(!ws&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
    assert.ok(ws,'logged-in realtime socket');
    await active(original.id,false);
    await clickRepost(original.id);
    await waitFirst;
    assert.equal(await button(repost.id).getAttribute('aria-busy'),'true');
    assert.equal(await button(quote.id).getAttribute('aria-busy'),null);
    // WSの完了通知はHTTP応答より先に届くこともある。
    event({post_id:original.id,reposted_by_me:true,success:true,action_id:'create-'+original.id+'-1'});
    await active(original.id,true);await active(repost.id,true);await active(quote.id,false);
    assert.equal(await button(original.id).getAttribute('aria-busy'),'true');
    releaseFirst();await settled(original.id);await settled(repost.id);
    await active(original.id,true);
    assert.notEqual(await button(original.id).evaluate(el=>getComputedStyle(el).color),
        await button(quote.id).evaluate(el=>getComputedStyle(el).color));
    // 同一投稿の新しい表示が古いレスポンスを受けても、直近の確定状態を保つ。
    await page.locator('a.nav-item.active[href="#"]').first().evaluate(el=>el.click());
    await page.waitForTimeout(900);
    await active(original.id,true);

    // 202だけでは確定しない。失敗した操作は未確認の状態を解除する。
    await clickRepost(failed.id);
    await page.waitForTimeout(250);
    assert.equal(await button(failed.id).getAttribute('aria-busy'),'true');
    event({post_id:failed.id,success:false,action_id:'create-'+failed.id+'-2'});
    await settled(failed.id);await active(failed.id,false);
    await page.locator('#app-dialog-submit-btn').click();
    // 引用でも同じ確定状態を使い、引用自体のボタンへ混ぜない。
    await button(failed.id).click();
    await page.locator('.post-menu.is-visible .quote-btn').click();
    const composer=page.locator('#post-modal:not(.hidden)');
    await composer.locator('#post-content').fill('Quote fixture');
    await composer.locator('#post-submit-button').click();
    await page.waitForFunction(id=>document.querySelector(`#timeline > .post[data-post-id="${id}"] .repost-button`)?.hasAttribute('data-repost-pending'),failed.id);
    event({post_id:failed.id,reposted_by_me:true,success:true,action_id:'create-'+failed.id+'-3'});
    await settled(failed.id);await active(failed.id,true);
    await composer.waitFor({state:'hidden'});
    // 候補ごとにポーリングせず、未着の2件をまとめて既存APIで再確認する。
    await clickRepost(lost.id);await clickRepost(legacy.id);
    await settled(lost.id);await settled(legacy.id);
    await active(lost.id,true);await active(legacy.id,false);
    assert.deepEqual(metrics.map(ids=>ids.slice().sort((a,b)=>a-b)),[[lost.id,legacy.id]]);
    // 削除は既存のポスト削除操作のみ。最後の自分のリポストが消えた通知で戻す。
    const deleteCard=async id=>{
        const card=page.locator(`#timeline > .post[data-post-id="${id}"]`);
        await card.locator(':scope > .post-main > .post-header .post-menu-btn').click();
        await card.locator(':scope > .post-main > .post-header .post-menu.is-visible .delete-btn').click();
        await page.locator('#app-dialog-submit-btn').click();
        await card.waitFor({state:'detached'});
    };
    await deleteCard(200);
    await active(original.id,true);
    event({post_id:original.id,reposted_by_me:true,success:true,action_id:'delete-200'});
    await settled(original.id);await active(original.id,true);
    await deleteCard(202);
    event({post_id:original.id,reposted_by_me:false,success:true,action_id:'delete-202'});
    await settled(original.id);await active(original.id,false);
    assert.equal(deleteRequests,2);
    assert.deepEqual(errors,[]);
});
