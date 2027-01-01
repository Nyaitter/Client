import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { openClient, makePosts } from './support/client-harness.mjs';

for(const engine of ['chromium','webkit']) {
test(`A following feed gap uses a circular loading indicator and retains retry on failure (${engine})`, {timeout:60000}, async t=>{
    const existing=makePosts(3,{startId:100});
    let gate, fail=false, requests=0;
    let arrived,release;
    const next=()=>{
        const arrival=new Promise(resolve=>{arrived=resolve;});
        gate=new Promise(resolve=>{release=resolve;});
        return arrival;
    };
    const c=await openClient({engine,posts:existing,accountSettings:{home_tabs:['foryou','following','announce']},onApi:async({api,url,json,route})=>{
        if(api!=='/posts/page'||url.searchParams.get('tab')!=='following')return false;
        if(url.searchParams.get('cursor')==='fixture-gap'){
            requests++;arrived();await gate;
            if(fail){await route.fulfill({status:500,json:{error:'fixture'}});return true;}
            await json({posts:existing,has_more:false});return true;
        }
        await json({posts:existing,has_more:false});return true;
    }});t.after(c.close);t.after(()=>release?.());
    const {page,errors}=c;
    await page.locator('.timeline-tab-button[data-tab="following"]').click();
    await page.waitForFunction(()=>document.querySelector('.timeline-tab-button.active')?.dataset.tab==='following'&&document.querySelector('#timeline > .post[data-post-id="100"]'));
    // A manual second tap is Replace, not an Add that creates a gap. Exercise the
    // actual gap control independently of the realtime stream's delivery policy.
    const repo = fileURLToPath(new URL('../', import.meta.url));
    const sourceMode = process.env.NYAITTER_TEST_SOURCE === '1';
    const index = await readFile(repo + 'index.html', 'utf8');
    const dir = index.match(/dist\/[a-f0-9]{16}\/startup\.js/)?.[0].replace('/startup.js', '');
    assert.ok(sourceMode || dir, 'built startup directory is available');
    const file = sourceMode ? '/js/modules/timelineGap.js' : '/' + dir + '/' + (await readdir(repo + dir)).find(name => /^timelineGap\.[^.]+\.js$/.test(name));
    await page.evaluate(async(modulePath)=>{
        const {createTimelineGapElement}=await import(modulePath);
        const container=document.getElementById('timeline');
        const gap=createTimelineGapElement({cursor:'fixture-gap',tab:'following',type:'timeline',
            options:{tab:'following'},viewerId:17,container,syncRealtimeTimelineCache(){}});
        container.prepend(gap);
    },file);
    const gap=page.locator('.timeline-gap-button');await gap.waitFor();
    const original=await gap.innerText();
    let arrival=next();fail=true;await gap.click();await arrival;
    assert.equal(await gap.isDisabled(),true);
    assert.equal(await gap.locator('.spinner.spinner-compact').count(),1);
    assert.equal(await gap.innerText(),'');
    assert.equal(await gap.getAttribute('aria-busy'),'true');
    release();await page.waitForFunction(()=>document.querySelector('.timeline-gap-button')?.disabled===false);
    assert.equal(await gap.innerText(),original);
    assert.equal(await gap.getAttribute('aria-busy'),null);
    arrival=next();fail=false;await gap.click();await arrival;release();
    await gap.waitFor({state:'detached'});assert.equal(requests,2);
    assert.deepEqual(errors,[]);
});

test(`DM attachment and message decryption wait with the shared circle, then render content (${engine})`, {timeout:60000},async t=>{
    const c=await openClient({engine,posts:makePosts(1),initialHash:'#dm'});
    t.after(c.close);
    const {page,errors}=c;
    await page.locator('#dm-screen').waitFor();
    await page.evaluate(async()=>{
        for(const name of ['mcs-base','mcs-message']){
            await new Promise((resolve,reject)=>{
                const link=document.createElement('link');link.rel='stylesheet';link.href='/css/'+name+'.css';link.onload=resolve;link.onerror=reject;document.head.append(link);
            });
        }
        const host=document.createElement('div');
        Object.assign(host.style,{position:'fixed',inset:'0',background:'var(--main-bg-color)',zIndex:'10000',display:'flex',flexDirection:'column',minHeight:'0'});
        host.id='fixture-thread';document.body.append(host);
        const {mountThread}=await import('/js/modules/mcs/message/threadView.js');
        const me={id:17,name:'Viewer'},other={id:31,name:'Friend'};
        const now=new Date().toISOString();
        const messages=[
            {id:'cipher',type:'user',userid:31,e2e:true,content:'encrypted fixture',created_at:now},
            {id:'picture',type:'user',userid:31,content:'image',created_at:now,attachments:[{id:'att',e2e:true,type:'image/png',name:'fixture.png'}]},
        ];
        const textGate=new Promise(resolve=>{window.releaseFixtureText=resolve;});
        const imageGate=new Promise(resolve=>{window.releaseFixtureImage=resolve;});
        const dm={id:'fixture-dm',member:[17,31],is_accepted:true,is_pending:false};
        mountThread(host,{
            dm,dmId:dm.id,currentUser:me,getUser:id=>Number(id)===17?me:other,
            api:{getConversation:async()=>({dm:[{...dm,post:messages,has_more_messages:false}],members:[me,other]}),
                getCallState:async()=>({active:false}),markRead:async()=>({}),
                decryptMessage:async()=>textGate,
                decryptAttachmentMeta:async()=>({kind:'image',name:'fixture.png'}),
                decryptAttachment:async()=>imageGate,
                getPreferences:async()=>({autoLoadImages:true}),setPreferences:async()=>({}),
                getAttachmentUrl:()=>''},
            handlers:{onToast(){},onRead(){}},storage:null,renderMarkdown:text=>'<p>'+text+'</p>',
        });
    });
    const pending=page.locator('#fixture-thread .mcs-msg-decrypting');
    const image=page.locator('#fixture-thread .mcs-msg-att-placeholder');
    await pending.waitFor();await image.waitFor();
    const state=await Promise.all([pending,image].map(el=>el.evaluate(node=>({
        circles:node.querySelectorAll('.spinner.spinner-compact[role="status"]').length,
        text:node.innerText.trim(),
        circleVisible:!!node.querySelector('.spinner')?.getClientRects().length,
    }))));
    assert.deepEqual(state,[{circles:1,text:'',circleVisible:true},{circles:1,text:'',circleVisible:true}]);
    await page.evaluate(()=>{
        window.releaseFixtureText('Decrypted fixture');
        window.releaseFixtureImage('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+R2uoAAAAASUVORK5CYII=');
    });
    await page.getByText('Decrypted fixture',{exact:true}).waitFor();
    await page.locator('#fixture-thread .mcs-msg-att-image img').waitFor();
    assert.equal(await pending.count(),0);assert.equal(await image.count(),0);
    assert.deepEqual(errors,[]);
});

test(`The ranking screen uses the shared circle and keeps its retry state (${engine})`, {timeout:60000},async t=>{
    let release,requestCount=0;
    const pending=new Promise(resolve=>{release=resolve;});
    const c=await openClient({engine,posts:makePosts(1),initialHash:'#ranking',onApi:async({api,json,route})=>{
        if(api!=='/ranking/daily/users/followers')return false;
        if(++requestCount===1){await pending;await route.fulfill({status:500,json:{error:'fixture'}});return true;}
        await json({scope:'users',metric:'followers',top:[],me:null});return true;
    }});t.after(c.close);t.after(release);
    const {page,errors}=c;
    const results=page.locator('#ranking-results');
    await results.waitFor();
    assert.equal(await results.getAttribute('aria-busy'),'true');
    assert.equal(await results.locator('.spinner[role="status"]').count(),1);
    assert.equal(await results.innerText(),'');
    release();
    await results.locator('button').waitFor();
    assert.equal(await results.locator('.spinner').count(),0);
    assert.equal(await results.getAttribute('aria-busy'),null);
    await results.locator('button').click();
    await results.locator('.ranking-own').waitFor();
    assert.equal(await results.getAttribute('aria-busy'),null);
    assert.equal(requestCount,2);assert.deepEqual(errors,[]);
});

}
