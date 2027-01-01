import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient, postRoutes } from './support/client-harness.mjs';

for (const engine of ['chromium','webkit']) for (const reducedMotion of ['no-preference','reduce']) {
    test(`${engine} ${reducedMotion}: open detail and return to the same visible post`, {skip: engine==='webkit' && !process.env.NYAITTER_WEBKIT_PATH,timeout:90000}, async t => {
        const posts=makePosts(36);
        const fulfill=postRoutes(new Map(posts.map(p=>[String(p.id),p])));
        const client=await openClient({engine,posts,reducedMotion,onApi:async args=>{
            if(args.api.endsWith('/thread')) await new Promise(r=>setTimeout(r,160));
            return fulfill(args);
        }});
        t.after(client.close);
        const {page}=client;
        const clicked=page.locator('#timeline > .post .post-content').nth(12);
        await clicked.waitFor();
        await clicked.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await page.waitForTimeout(180);
        const tap = node => engine === 'webkit' ? node.click() : node.tap();
        const id=await clicked.evaluate(el=>el.closest('.post').dataset.postId);
        const before=await page.evaluate(id=>{
            const main=document.querySelector('#main-screen');
            const detail=document.querySelector('#post-detail-screen');
            window.frameSamples=[]; window.sampling=true; window.detailMotions=[];
            const animate = Element.prototype.animate;
            Element.prototype.animate=function(keyframes,options){
                if(this===detail && Array.isArray(keyframes) && 'opacity' in keyframes[0])
                    window.detailMotions.push({at:performance.now(),from:keyframes[0].opacity,to:keyframes.at(-1).opacity,duration:options.duration});
                return animate.call(this,keyframes,options);
            };
            const pixel=document.createElement('canvas'); pixel.width=pixel.height=1;
            const ctx=pixel.getContext('2d');
            function headerAlpha(){ctx.clearRect(0,0,1,1);ctx.fillStyle=getComputedStyle(document.querySelector('#page-header')).backgroundColor;ctx.fillRect(0,0,1,1);return ctx.getImageData(0,0,1,1).data[3];}
            function sample(){
                const target=main.querySelector('.post[data-post-id="'+id+'"]');
                const s=getComputedStyle(detail);
                const content=detail.querySelector('.post-detail-main,.spinner,.error-message');
                const p=detail.querySelector('.post-detail-main');
                window.frameSamples.push({
                    at:Math.round(performance.now()),hash:location.hash,active:document.body.dataset.activeScreen,
                    y:Math.round(scrollY),top:Math.round(target?.getBoundingClientRect().top??-9999),
                    mainShown:getComputedStyle(main).display!=='none'&&getComputedStyle(main).visibility!=='hidden',detailShown:s.display!=='none',
                    detailTop:Math.round(detail.getBoundingClientRect().top),detailOpacity:Number(s.opacity),
                    content:!!content,post:!!p,detailAnim:s.animationName,animate:detail.getAnimations().some(a=>a.effect?.target===detail),
                    mainLayer:main.dataset.detailLayer,detailLayer:detail.dataset.detailLayer,
                    headerAlpha:detail.dataset.detailLayer ? headerAlpha() : null, handoff:document.body.dataset.detailHandoff, animations:detail.getAnimations().map(a=>[a.constructor.name,a.transitionProperty,a.animationName]), mainVisibility:getComputedStyle(main).visibility, mainTransitions:main.getAnimations().map(a=>[a.constructor.name,a.transitionProperty,a.animationName]),underTop:main.getBoundingClientRect().top
                });
                if(window.sampling) requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
            return {top:Math.round(main.querySelector('.post[data-post-id="'+id+'"]').getBoundingClientRect().top),y:Math.round(scrollY),headerAlpha:headerAlpha()};
        },id);
        await tap(clicked);
        const detail=page.locator('#post-detail-screen');
        await detail.locator('.post-detail-main').waitFor();
        await page.waitForTimeout(390);
        await tap(page.locator('#page-header .header-back-btn[data-action="history-back"]'));
        await page.waitForFunction(()=>document.body.dataset.activeScreen==='main-screen');
        await page.waitForTimeout(500);
        const steadyUntil=await page.evaluate(()=>performance.now());
        // Change direction while the shared screen instances may still be animating.
        await clicked.evaluate(el=>el.click());
        await detail.locator('.post-detail-main').waitFor();
        await page.goBack();
        await page.waitForFunction(()=>document.body.dataset.activeScreen==='main-screen');
        await clicked.evaluate(el=>el.click());
        await detail.locator('.post-detail-main').waitFor();
        const finalRenderAt=await page.evaluate(()=>performance.now());
        // Content readiness and the 300 ms visual handoff are separate.
        await page.waitForFunction(()=>!document.querySelector('.screen-leaving-zoom,[data-detail-layer]'),null,{timeout:1500});
        const finalSettledMs=Math.round((await page.evaluate(()=>performance.now()))-finalRenderAt);
        const result=await page.evaluate(()=>{window.sampling=false;return {motions:window.detailMotions,frames:window.frameSamples,screen:document.body.dataset.activeScreen,hidden:!!document.querySelector('#post-detail-screen.hidden'),leavers:document.querySelectorAll('.screen-leaving-zoom,[data-detail-layer]').length};});
        const detailAt=result.frames.findIndex(f=>f.active==='post-detail-screen');
        let a=result.frames.findIndex((f,i)=>i>detailAt&&f.active==='main-screen');
        let b=result.frames.findIndex((f,i)=>i>a&&f.active==='post-detail-screen'); if(b<0)b=result.frames.length;
        const forward=result.frames.slice(detailAt,a),back=result.frames.slice(a,b).filter(f=>f.at<=steadyUntil);
        const stats={width:390,before,finalSettledMs,forwardFrames:forward.length,backFrames:back.length,
            blankFrames:forward.filter(f=>!f.mainShown&&(!f.content||f.detailOpacity<0.05)).length,
            maxBackAnchorDelta:Math.max(0,...back.filter(f=>f.mainShown).map(f=>Math.abs(f.top-before.top))),
            rapidBackAnchorDelta:Math.max(0,...result.frames.slice(b).filter(f=>f.active==='main-screen'&&f.mainShown).map(f=>Math.abs(f.top-before.top))),
            zoomFrames:forward.filter(f=>f.animate&&f.detailOpacity<0.99).length,
            overlaidBackFrames:back.filter(f=>f.mainShown&&f.detailShown&&f.detailOpacity>0.01).length,
            movements:result.motions.map(m=>[Math.round(100*m.from)/100,m.to]),active:result.screen,pending:result.leavers};
        t.diagnostic(JSON.stringify(stats));
        if(process.env.MOTION_TRACE) {const {writeFile}=await import('node:fs/promises');await writeFile(process.env.MOTION_TRACE+'-'+engine+'-'+reducedMotion+'.json',JSON.stringify({before,...result}));}
        assert.ok(a>=0 && forward.length>0 && back.length>0);
        assert.equal(stats.blankFrames,0,'do not paint a blank surface while the focused post enters');
        assert.ok(back[0]?.mainShown,'retained timeline must be visible on first frame of Back');
        assert.ok(result.frames.filter(f=>f.handoff==='opening').every(f=>f.headerAlpha===255),'header must be opaque during detail opening');
        assert.ok(result.frames.filter(f=>f.handoff==='closing').every(f=>f.headerAlpha===before.headerAlpha),'Back preserves timeline header material');
        assert.ok(stats.maxBackAnchorDelta<=2,'restore the retained timeline on its first visible frame: '+stats.maxBackAnchorDelta);
        assert.ok(stats.rapidBackAnchorDelta<=2,'rapid reversal must not expose a different row: '+stats.rapidBackAnchorDelta);
        if(reducedMotion==='reduce'){assert.equal(stats.zoomFrames,0);assert.equal(stats.overlaidBackFrames,0);assert.deepEqual(result.motions,[]);}
        else {assert.ok(stats.zoomFrames>0 || result.motions.some(m=>m.to===1));assert.ok(stats.overlaidBackFrames>0 || result.motions.some(m=>m.to===0));}
        assert.equal(result.hidden,false);
        assert.equal(result.screen,'post-detail-screen');
        assert.equal(result.leavers,0);
        assert.deepEqual(client.errors,[]);
    });
}

// Resuming measurement must not strand or duplicate later pages.
test('return reuses the exact timeline rows and resumes pagination at the next offset', {timeout:45000},async t=>{
    const posts=makePosts(80), common=postRoutes(new Map(posts.map(p=>[String(p.id),p]))), offsets=[];
    const client=await openClient({posts,onApi:async args=>{
        if(args.api!=='/posts/page')return common(args);
        const at=Number(args.url.searchParams.get('offset')||0), limit=Number(args.url.searchParams.get('limit')||20);
        offsets.push(at);
        await args.json({posts:posts.slice(at,at+limit),context:{users:[posts[0].author]},has_more:at+limit<posts.length});
        return true;
    }});
    t.after(client.close);
    const {page}=client, target=page.locator('#timeline > .post .post-content').nth(8);
    await target.waitFor();
    await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await page.waitForTimeout(220);
    const marker=await target.evaluate(el=>{window.retainedRow=el.closest('.post');return window.retainedRow.dataset.postId;});
    await target.tap();
    await page.locator('#post-detail-screen .post-detail-main').waitFor();
    await page.locator('#page-header .header-back-btn').tap();
    await page.waitForFunction(()=>document.body.dataset.activeScreen==='main-screen'&&!document.querySelector('[data-detail-layer]'));
    assert.equal(await page.evaluate(id=>window.retainedRow===document.querySelector('#timeline > .post[data-post-id="'+id+'"]'),marker),true);
    const previous=await page.locator('#timeline > .post').count();
    // scrolling from Playwright's DOM helper is not user input: Back's in-flight
    // anchor restoration rightly corrects it. A trusted End key interrupts the
    // restore exactly as a reader does, without relaxing pagination assertions.
    await page.keyboard.press('End');
    await page.waitForFunction(n=>document.querySelectorAll('#timeline > .post').length>n,previous);
    const ids=await page.locator('#timeline > .post').evaluateAll(rows=>rows.map(el=>el.dataset.postId));
    assert.equal(new Set(ids).size,ids.length);
    assert.ok(offsets.some(at=>at>0));
    assert.equal(offsets.filter(at=>at===0).length,1);
    assert.deepEqual(client.errors,[]);
});

for (const engine of ['chromium','webkit']) for(const embedded of [true,false]) test(`${engine}: related and initial reply load independently (${embedded?'thread page':'legacy thread'})`,{skip:engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH,timeout:45000},async t=>{
 const posts=makePosts(30),main=posts[5],reply={...makePosts(1,{startId:9001})[0],reply_id:main.id},related=makePosts(1,{startId:9002})[0];
 let releaseThread,markThread,markRelated; const threadGate=new Promise(r=>releaseThread=r), threadSeen=new Promise(r=>markThread=r),relatedSeen=new Promise(r=>markRelated=r);let relatedCalls=0,repliesCalls=0;
 const common=postRoutes(new Map(posts.map(p=>[String(p.id),p])));
 const client=await openClient({engine,posts,reducedMotion:'no-preference',onApi:async args=>{
  if(args.api===`/posts/${main.id}/thread`){markThread();await threadGate;await args.json({post:main,ancestors:[],replies:[reply],...(embedded?{list_page:{order:'related',posts:[reply],has_more:false,next_cursor:null}}:{})});return true;}
  if(args.api===`/posts/${main.id}/related`){relatedCalls++;markRelated();await args.json({posts:[related],has_more:false,next_cursor:null});return true;}
  if(args.api===`/posts/${main.id}/replies`){repliesCalls++;await args.json({replies:[reply],has_more:false,next_cursor:null});return true;}
  return common(args);
 }});t.after(()=>{releaseThread();return client.close();});const {page}=client;
 const target=page.locator(`#timeline > .post[data-post-id="${main.id}"] .post-content`);await target.waitFor();await target.click();
 await threadSeen;
 try{await Promise.race([relatedSeen,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Related waited for thread release')),1500))]);}finally{releaseThread();}
 await page.locator('#post-detail-screen .post-list .post[data-post-id="9002"]').waitFor();
 assert.deepEqual(await page.locator('#post-detail-screen .post-list > .post').evaluateAll(rows=>rows.map(el=>Number(el.dataset.postId))),[9001,9002]);
 assert.equal(relatedCalls,1);assert.equal(repliesCalls,embedded?0:1);assert.deepEqual(client.errors,[]);
});
