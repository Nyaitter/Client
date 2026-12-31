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
                    mainLayer:main.dataset.detailLayer,detailLayer:detail.dataset.detailLayer, animations:detail.getAnimations().map(a=>[a.constructor.name,a.transitionProperty,a.animationName]), mainVisibility:getComputedStyle(main).visibility, mainTransitions:main.getAnimations().map(a=>[a.constructor.name,a.transitionProperty,a.animationName]),underTop:main.getBoundingClientRect().top
                });
                if(window.sampling) requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
            return {top:Math.round(main.querySelector('.post[data-post-id="'+id+'"]').getBoundingClientRect().top),y:Math.round(scrollY)};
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
        await page.waitForTimeout(480);
        const result=await page.evaluate(()=>{window.sampling=false;return {motions:window.detailMotions,frames:window.frameSamples,screen:document.body.dataset.activeScreen,hidden:!!document.querySelector('#post-detail-screen.hidden'),leavers:document.querySelectorAll('.screen-leaving-zoom,[data-detail-layer]').length};});
        const detailAt=result.frames.findIndex(f=>f.active==='post-detail-screen');
        let a=result.frames.findIndex((f,i)=>i>detailAt&&f.active==='main-screen');
        let b=result.frames.findIndex((f,i)=>i>a&&f.active==='post-detail-screen'); if(b<0)b=result.frames.length;
        const forward=result.frames.slice(detailAt,a),back=result.frames.slice(a,b).filter(f=>f.at<=steadyUntil);
        const stats={width:390,before,forwardFrames:forward.length,backFrames:back.length,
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
    await page.locator('#timeline .load-more-trigger').scrollIntoViewIfNeeded();
    await page.waitForFunction(n=>document.querySelectorAll('#timeline > .post').length>n,previous);
    const ids=await page.locator('#timeline > .post').evaluateAll(rows=>rows.map(el=>el.dataset.postId));
    assert.equal(new Set(ids).size,ids.length);
    assert.ok(offsets.some(at=>at>0));
    assert.equal(offsets.filter(at=>at===0).length,1);
    assert.deepEqual(client.errors,[]);
});
