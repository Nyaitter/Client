import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, openNewPostComposer, makePosts, postRoutes } from './support/client-harness.mjs';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const queued = id => ({success:true,queued:true,action_id:id,result_event:true});

async function fixture(t, {mobile=true}={}) {
    const accounts = [
        {id:17,name:'Viewer',handle_id:'viewer',settings:{toast_duration:15}},
        {id:72,name:'Other',handle_id:'other',settings:{toast_duration:15}},
    ];
    let viewer = 17;
    const initial=makePosts(1);
    const created = new Map(initial.map(p=>[String(p.id),p]));
    const routes=postRoutes(created);
    const responses=[],requests=[];
    let socket;
    const c=await openClient({
        mobile,posts:initial, accountSettings:{toast_duration:15},
        onRealtime: ws => {
            socket=ws;
            ws.onMessage(raw=>{try{if(JSON.parse(String(raw)).type==='ping')ws.send(JSON.stringify({type:'pong'}));}catch(_){}});
        },
        onApi:async({api,url,json,route})=>{
            requests.push({api,method:route.request().method()});
            if(api==='/auth/me'){await json({user:accounts.find(a=>a.id===viewer)});return true;}
            if(api==='/auth/accounts'){await json({accounts});return true;}
            if(api==='/auth/accounts/switch'){viewer=route.request().postDataJSON().user_id;await json({success:true});return true;}
            if(api==='/posts'&&route.request().method()==='POST'){
                const p=responses.shift();
                assert.ok(p,'unexpected create request');
                const body=route.request().postDataJSON();
                if(p.postId){
                    created.set(String(p.postId),{id:p.postId,userid:viewer,content:body.content,author:accounts.find(a=>a.id===viewer),created_at:'2027-01-01T00:00:00Z'});
                }
                p.started.resolve(body);
                if(p.gate)await p.gate.promise;
                await route.fulfill({status:202,json:p.json});
                return true;
            }
            return routes({api,url,json,route});
        },
    });
    t.after(c.close);
    await c.page.locator('#timeline .post').first().waitFor();
    for(let i=0;i<100&&!socket;i++)await sleep(50);
    assert.ok(socket,'logged-in realtime socket');
    return {...c,requests,responses,viewer:()=>viewer,
        result:event=>socket.send(JSON.stringify({type:'post_create_result',...event})),
        prepare(json,postId,hold=false){
            const p={json,postId,started:Promise.withResolvers(),gate:hold?Promise.withResolvers():null};
            responses.push(p);
            return p;
        },
    };
}

function activeToast(page,text=/ポストしました|Posted/) {
    return page.locator('.nyaitter-toast:not(.is-leaving)').filter({hasText:text});
}
async function startPost(c, content, {scheduled=false}={}) {
    await c.page.locator('#main-screen:not(.hidden)').waitFor();
    const modal=await openNewPostComposer(c.page);
    await modal.locator('#post-content').fill(content);
    await modal.locator('.markdown-preview-button').waitFor();
    if(scheduled) {
        await modal.locator('.post-schedule-button').click();
        await modal.locator('.post-schedule-apply').click();
        await modal.locator('.post-schedule-menu').waitFor({state:'hidden'});
    }
    const button=modal.locator('#post-submit-button');
    if(c.page.viewportSize().width<=544) await button.tap();
    else await button.click();
    return modal;
}
async function ensureNoPostToast(c) {
    assert.equal(await activeToast(c.page).count(),0);
}

test('real queued create toast navigates after matching completion arriving before HTTP 202', {skip:!deps,timeout:60000},async t=>{
    const c=await fixture(t,{mobile:true});
    const {page}=c;

    // Real HTTP request is deliberately held while the WebSocket result arrives.
    const p1=c.prepare(queued('early-create'),801,true);
    t.after(()=>p1.gate.resolve());
    const first=await startPost(c,'Early completion');
    const body=await p1.started.promise;
    assert.equal(body.content,'Early completion');
    assert.equal(body.post_as_user_id,17);
    c.result({action_id:'unknown-create',success:true,post_id:999});
    c.result({action_id:'early-create',success:true,scheduled:false,post_id:801});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await ensureNoPostToast(c);
    p1.gate.resolve();
    await first.waitFor({state:'hidden'});
    const toast1=activeToast(page);
    await toast1.waitFor();
    assert.ok(await toast1.evaluate(el=>el.classList.contains('is-clickable')));
    await toast1.tap();
    await page.waitForFunction(()=>location.hash==='#post/801');
    await page.waitForFunction(()=>document.body.dataset.activeScreen==='post-detail-screen');
    assert.ok(c.requests.some(r=>r.api==='/posts/801/thread' || r.api==='/posts/801'));
    await toast1.waitFor({state:'hidden'});
    assert.deepEqual(c.errors,[]);
});

test('late queued create toast appears and its close button never navigates', {skip:!deps,timeout:25000},async t=>{
    const c=await fixture(t,{mobile:true});
    const {page}=c;
    // A normal 202 is acceptance only. The later matching event creates a toast.
    const p2=c.prepare(queued('late-create'),802);
    const second=await startPost(c,'Late completion');
    await p2.started.promise;
    await second.waitFor({state:'hidden'});
    await ensureNoPostToast(c);
    c.result({action_id:'late-create',success:true,scheduled:false,post_id:802});
    const toast2=activeToast(page);
    await toast2.waitFor();
    const hashBeforeClose=await page.evaluate(()=>location.hash);
    await toast2.locator('.nyaitter-toast-close').tap();
    await toast2.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>location.hash),hashBeforeClose);

    assert.deepEqual(c.errors,[]);
});

test('swiping a completed create toast does not navigate', {skip:!deps,timeout:20000},async t=>{
    const c=await fixture(t,{mobile:true});
    const {page}=c;
    const p3=c.prepare(queued('swipe-create'),803);
    const third=await startPost(c,'Swipe completion');
    await p3.started.promise;await third.waitFor({state:'hidden'});
    c.result({action_id:'swipe-create',success:true,scheduled:false,post_id:803});
    const toast3=activeToast(page);
    await toast3.waitFor();
    const box=await toast3.boundingBox();
    const beforeSwipe=await page.evaluate(()=>location.hash);
    const cdp=await c.context.newCDPSession(page);
    const point={x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)};
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    for(let i=1;i<=5;i++) {
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x-i*20,y:point.y}]});
        await sleep(15);
    }
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await toast3.waitFor({state:'hidden',timeout:3000});
    assert.equal(await page.evaluate(()=>location.hash),beforeSwipe);

    assert.deepEqual(c.errors,[]);
});

test('legacy queue is an accepted toast with no fabricated link', {skip:!deps,timeout:20000},async t=>{
    const c=await fixture(t,{mobile:true});
    const {page}=c;
    // Old server accepted toast is preserved, not a fabricated detail target.
    const legacy=c.prepare({success:true,queued:true,action_id:'legacy-create'},804);
    const fourth=await startPost(c,'Legacy completion');
    await legacy.started.promise;await fourth.waitFor({state:'hidden'});
    const legacyToast=activeToast(page);
    await legacyToast.waitFor();
    assert.equal(await legacyToast.evaluate(el=>el.classList.contains('is-clickable')),false);
    await legacyToast.locator('.nyaitter-toast-close').tap();
    await legacyToast.waitFor({state:'hidden'});

    assert.deepEqual(c.errors,[]);
});

test('scheduled post completion remains non-clickable', {skip:!deps,timeout:20000},async t=>{
    const c=await fixture(t,{mobile:true});
    const {page}=c;
    const reserved=c.prepare(queued('reserved-create'),805);
    const fifth=await startPost(c,'Scheduled completion',{scheduled:true});
    assert.ok((await reserved.started.promise).scheduled_at);
    await fifth.waitFor({state:'hidden'});
    c.result({action_id:'reserved-create',success:true,scheduled:true,post_id:805});
    const scheduledToast=activeToast(page,/予約投稿しました|Post scheduled/);
    await scheduledToast.waitFor();
    assert.equal(await scheduledToast.evaluate(el=>el.classList.contains('is-clickable')),false);
    await scheduledToast.locator('.nyaitter-toast-close').tap();
    await scheduledToast.waitFor({state:'hidden'});

    assert.deepEqual(c.errors,[]);
});

test('definitive queued rejection does not show successful toast', {skip:!deps,timeout:20000},async t=>{
    const c=await fixture(t,{mobile:true});
    const {page}=c;
    const blocked=c.prepare(queued('blocked-create'));
    const sixth=await startPost(c,'Rejected completion');
    await blocked.started.promise;await sixth.waitFor({state:'hidden'});
    c.result({action_id:'blocked-create',success:false});
    await page.locator('#app-dialog-modal:not(.hidden)').waitFor();
    assert.match(await page.locator('#app-dialog-message').textContent(),/投稿に失敗|Failed to post/);
    await ensureNoPostToast(c);
    await page.locator('#app-dialog-submit-btn').tap();
    await page.locator('#app-dialog-modal').waitFor({state:'hidden'});

    assert.deepEqual(c.errors,[]);
});

test('lost completion produces unconfirmed instead of success', {skip:!deps,timeout:20000},async t=>{
    const c=await fixture(t,{mobile:true});
    const {page}=c;
    // Real delayed-result deadline, shortened only in the fixture.
    await page.evaluate(()=>{
        const before=window.setTimeout;
        window.setTimeout=(fn,ms,...args)=>before(fn,ms===30000?1000:ms,...args);
    });
    const timeout=c.prepare(queued('lost-create'));
    const seventh=await startPost(c,'No completion');
    await timeout.started.promise;await seventh.waitFor({state:'hidden'});
    const missing=activeToast(page,/送信結果を確認できません|Couldn't confirm/);
    await missing.waitFor();
    assert.equal(await missing.evaluate(el=>el.classList.contains('is-clickable')),false);
    await ensureNoPostToast(c);
    assert.deepEqual(c.errors,[]);
});

test('completion from an old account cannot navigate or show a success toast after an actual switch', {skip:!deps,timeout:40000},async t=>{
    const c=await fixture(t,{mobile:false});
    const {page}=c;
    const p=c.prepare(queued('old-account'),806);
    const modal=await startPost(c,'Old account post');
    await p.started.promise;
    await modal.waitFor({state:'hidden'});
    await ensureNoPostToast(c);

    await page.locator('#account-button').click();
    await page.locator('.account-switcher-item[data-id="72"]').click();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('nyaitter_accounts')||'[]')[0]?.id===72);
    assert.equal(c.viewer(),72);
    c.result({action_id:'old-account',success:true,post_id:806});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await ensureNoPostToast(c);
    assert.notEqual(await page.evaluate(()=>location.hash),'#post/806');
    assert.deepEqual(c.errors,[]);
});

test('visible old-account post toast is dismissed on account switch even past result-event retention', {skip:!deps,timeout:25000},async t=>{
    const c=await fixture(t,{mobile:false});
    const {page}=c;
    const p=c.prepare(queued('visible-old-account'),807);
    const modal=await startPost(c,'Old account success');
    await p.started.promise;
    await modal.waitFor({state:'hidden'});
    c.result({action_id:'visible-old-account',success:true,post_id:807});
    const toast=activeToast(page);
    await toast.waitFor();
    assert.equal(await toast.evaluate(el=>el.classList.contains('is-clickable')),true);
    // An interactive toast can outlive the result-event retention window;
    // simulate logical deadline passage without reducing the toast duration.
    await page.evaluate(()=>{
        const original=Date.now.bind(Date);
        Date.now=()=>original()+31_000;
    });
    c.result({action_id:'unmatched-later-result',success:true,post_id:909});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await toast.waitFor();
    await page.locator('#account-button').click();
    await page.locator('.account-switcher-item[data-id="72"]').click();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('nyaitter_accounts')||'[]')[0]?.id===72);
    await toast.waitFor({state:'hidden',timeout:3000});
    assert.notEqual(await page.evaluate(()=>location.hash),'#post/807');
    assert.deepEqual(c.errors,[]);
});
