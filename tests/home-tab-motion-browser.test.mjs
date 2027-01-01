import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

const rowKey = (key) => ({foryou:100,following:300,announce:500})[key];
const tabSelector = key => `.timeline-tab-button[data-tab="${key}"]`;
const rowSelector = id => `#timeline > .post[data-post-id="${id}"]`;
function fixture() {
    const posts = {
        foryou: makePosts(38,{startId:100}),
        following: makePosts(24,{startId:300}),
        announce: makePosts(2,{startId:500}),
    };
    // Distinct content heights exercise real row anchors, not equal-height mocks.
    for (const [key, rows] of Object.entries(posts)) {
        rows.forEach((post,i)=>{post.content = `${key} / ${post.id} `+ ('異なる長さの本文。\n'.repeat(i % 4));});
    }
    const calls = [];
    const onApi = async ({api,url,json}) => {
        if (api !== '/posts/page' && api !== '/posts/recommended/head') return false;
        const key = api.endsWith('/head') || url.searchParams.get('mode')==='recommended'
            ? 'foryou' : url.searchParams.get('tab') || 'following';
        calls.push(key);
        // Cold load slower than transition. Warm changes must not wait or refetch.
        if (key === 'announce') await new Promise(r=>setTimeout(r,450));
        return json({posts:posts[key] || [],has_more:false,context:{users:[posts.foryou[0].author]}}),true;
    };
    return {posts,calls,onApi};
}
async function waitTab(page,key) {
    await page.waitForFunction(key=>document.querySelector('.timeline-tab-button.active')?.dataset.tab===key,key);
    await page.locator(rowSelector(rowKey(key))).waitFor({state:'attached'});
    await page.waitForFunction(()=>!document.querySelector('.home-tab-motion-layer,.modern-tab-scroll-strip,.modern-tab-swipe-peek'));
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
}
async function select(page,key) {
    await page.locator(tabSelector(key)).evaluate(el=>el.click());
}
async function anchor(page,id,top) {
    await page.evaluate(({id,top})=>{
        const row=document.querySelector(`#timeline > .post[data-post-id="${id}"]`);
        window.scrollTo({top:scrollY+row.getBoundingClientRect().top-top,behavior:'instant'});
    },{id,top});
    await page.waitForFunction(({id,top})=>Math.abs(document.querySelector(`#timeline > .post[data-post-id="${id}"]`).getBoundingClientRect().top-top)<=3,{id,top});
    // Wait for the actual debounced scroll save, not a fixed guessed duration.
    await page.waitForFunction(id=>Object.values(JSON.parse(sessionStorage.getItem('nyaitter_scroll_anchors')||'{}')).some(a=>a.id===String(id) || String(Number(id)-1)===a.id),id);
    return page.evaluate(id=>{
        const row = document.querySelector(`#timeline > .post[data-post-id="${id}"]`);
        return {id:String(id),top:row.getBoundingClientRect().top,y:scrollY};
    },id);
}
async function startFrames(page, marks) {
    await page.evaluate(marks=>{
        window.__frames=[]; window.__sampleMotion=true;
        function frame(){
            const layer=document.querySelector('.home-tab-motion-layer');
            const track=layer?.querySelector('.home-tab-motion-track');
            const lr=layer?.getBoundingClientRect();
            // All panes share exactly one compositor transform. In WebKit,
            // repeated sibling bounding-rect reads can sample that animation
            // at different times within the same callback. Use one painted
            // track position and their static layout slots to compare edges.
            const tr=track?.getBoundingClientRect();
            const panes=layer?[...layer.querySelectorAll('.home-tab-motion-pane')].map(p=>{
                const style=getComputedStyle(p);
                const left=tr.left+p.offsetLeft,right=left+p.offsetWidth;
                return {key:p.dataset.tabMotionKey,left,right,shown:style.display!=='none'&&style.visibility!=='hidden',loading:!!p.querySelector('.spinner,.timeline-skeleton'),rows:p.querySelectorAll('.post').length,
                    markers:marks.flatMap(m=>{const row=p.querySelector(`[data-motion-post-id="${m.id}"]`);return row?[{id:m.id,top:row.getBoundingClientRect().top}]:[]})};
            }):[];
            const live=document.getElementById('timeline'), rect=live.getBoundingClientRect();
            const indicator=document.querySelector('.home-tab-motion-indicator');
            const ir=indicator?.getBoundingClientRect();
            const bar=document.querySelector('.timeline-tabs-sticky-container');
            const centers=Object.fromEntries([...bar.querySelectorAll('.timeline-tab-button')].map(el=>{
                const r=el.getBoundingClientRect();return [el.dataset.tab,r.left+r.width/2];
            }));
            window.__frames.push({t:performance.now(),active:document.querySelector('.timeline-tab-button.active')?.dataset.tab,y:scrollY,
                liveShown:getComputedStyle(live).visibility!=='hidden', liveWidth:rect.width, liveParent:live.parentElement.id,
                liveIds:[...live.querySelectorAll(':scope > .post')].map(el=>el.dataset.postId),
                liveLoading:!!live.querySelector('.spinner,.timeline-skeleton'),
                liveMarkers:marks.flatMap(m=>{const row=live.querySelector(`[data-post-id="${m.id}"]`);return row?[{id:m.id,top:row.getBoundingClientRect().top}]:[]}),
                layer:lr?{left:lr.left,right:lr.right,top:lr.top,width:lr.width,z:Number(getComputedStyle(layer).zIndex)}:null,
                x:tr?tr.left-lr.left:null,
                panes,strip:!!document.querySelector('.modern-tab-scroll-strip'),
                indicator:ir?ir.left+ir.width/2:null,centers,
                headerZ:Number(getComputedStyle(document.querySelector('#page-header')).zIndex),
                tabZ:Number(getComputedStyle(document.querySelector('.timeline-tabs-sticky-container')).zIndex)});
            if(window.__sampleMotion)requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    },marks);
}
async function endFrames(page) {
    return page.evaluate(()=>{window.__sampleMotion=false;return window.__frames;});
}
async function drag(client,engine,{from=315,to=75,release=true,cancel=false,steps=8}={}) {
    const {page,context}=client;
    const y=320;
    if (engine==='chromium') {
        const cdp=await context.newCDPSession(page);
        const send=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y,id:1,force:1}]});
        await send('touchStart',from);
        for(let i=1;i<=steps;i++) {
            await send('touchMove',Math.round(from+(to-from)*i/steps));
            await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
        }
        if(release)await send(cancel?'touchCancel':'touchEnd');
        await cdp.detach();
    } else {
        // WPE exposes no CDP touch channel. Use TouchEvent listeners on the actual
        // visible timeline target to exercise the same state machine.
        await page.evaluate(async({from,to,y,steps,release,cancel})=>{
            const target=document.elementFromPoint(from,y);
            const point=x=>({identifier:1,target,clientX:x,clientY:y,pageX:x,pageY:y+scrollY,screenX:x,screenY:y});
            const event=(name,x,end=false)=>{
                const ev=new Event(name,{bubbles:true,cancelable:true});
                Object.defineProperties(ev,{touches:{value:end?[]:[point(x)]},changedTouches:{value:[point(x)]}});
                target.dispatchEvent(ev);
            };
            event('touchstart',from);
            for(let i=1;i<=steps;i++){event('touchmove',Math.round(from+(to-from)*i/steps));await new Promise(r=>requestAnimationFrame(r));}
            if(release)event(cancel?'touchcancel':'touchend',to,true);
        },{from,to,y,steps,release,cancel});
    }
}
function verifyFrames(frames, marks) {
    assert.ok(frames.length>4);
    const moving=frames.filter(f=>f.layer);
    const errors=[];
    let maxAnchorDelta=0,maxGap=0,maxIndicatorDelta=0,mismatches=0,blank=0;
    for(const f of frames) {
        if(f.strip)errors.push('legacy shared strip');
        if(f.layer) {
            if(f.liveShown)errors.push('two independently visible timelines');
            if(f.layer.top!==0 || !(f.layer.z<f.headerZ && f.layer.z<f.tabZ))errors.push('viewport covers sticky glass controls');
            if(Math.abs(f.liveWidth-f.layer.width)>2)errors.push('live width changed');
            const visible=f.panes.filter(p=>p.shown&&p.right>f.layer.left+.5&&p.left<f.layer.right-.5).sort((a,b)=>a.left-b.left);
            let right=f.layer.left;
            for(const p of visible) {
                maxGap=Math.max(maxGap,p.left-right);
                right=Math.max(right,p.right);
                if(!p.rows&&!p.loading)blank++;
                for(const marker of p.markers) {
                    const expected=marks.find(m=>m.id===marker.id);
                    maxAnchorDelta=Math.max(maxAnchorDelta,Math.abs(marker.top-expected.top));
                }
            }
            maxGap=Math.max(maxGap,f.layer.right-right);
            if(!visible.length)blank++;
            if(f.indicator==null)errors.push('moving tab underline missing');
            else if(visible.length===1) {
                maxIndicatorDelta=Math.max(maxIndicatorDelta,Math.abs(f.indicator-f.centers[visible[0].key]));
            } else if(visible.length>=2) {
                const left=visible[0],rightPane=visible[1];
                const progress=Math.min(1,Math.max(0,(f.layer.left-left.left)/f.layer.width));
                const expected=f.centers[left.key]+(f.centers[rightPane.key]-f.centers[left.key])*progress;
                maxIndicatorDelta=Math.max(maxIndicatorDelta,Math.abs(f.indicator-expected));
            }
        } else {
            if(f.indicator!=null)errors.push('stale tab underline');
            if(!f.liveShown)blank++;
            if(f.liveIds.length && f.active && f.liveIds.some(id=>Math.floor(Number(id)/100)!==Math.floor(rowKey(f.active)/100))) mismatches++;
            if(!f.liveIds.length&&!f.liveLoading)blank++;
        }
    }
    return {frames:frames.length,moving:moving.length,maxAnchorDelta,maxGap,maxIndicatorDelta,blank,mismatches,errors};
}
for(const engine of ['chromium','webkit']) for(const reducedMotion of ['no-preference','reduce']) {
    test(`${engine} ${reducedMotion}: Home tab panes keep independently saved scroll anchors and actual rows`,{skip:engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH,timeout:90000},async t=>{
        const f=fixture();
        const client=await openClient({engine,reducedMotion,onApi:f.onApi,posts:f.posts.foryou,accountSettings:{home_tabs:['foryou','following','announce']}});
        t.after(client.close);
        const {page}=client;
        await waitTab(page,'foryou');
        const a=await anchor(page,110,118);
        await page.evaluate(id=>{window.__originalA=document.querySelector(`#timeline > .post[data-post-id="${id}"]`);},a.id);
        await select(page,'following');
        await waitTab(page,'following');
        assert.equal(await page.evaluate(()=>scrollY),0,'first opening must ignore the outgoing tab position');
        const b=await anchor(page,306,125);
        await page.evaluate(id=>{window.__originalB=document.querySelector(`#timeline > .post[data-post-id="${id}"]`);},b.id);
        await startFrames(page,[a,b]);
        await drag(client,engine,{from:72,to:308});
        await waitTab(page,'foryou');
        assert.equal(await page.evaluate(id=>window.__originalA===document.querySelector(`#timeline > .post[data-post-id="${id}"]`),a.id),true);
        assert.ok(Math.abs(await page.locator(rowSelector(a.id)).evaluate(el=>el.getBoundingClientRect().top)-a.top)<=2);
        // Warm reverse: the opposite pane must keep its own vertical position
        // while the outgoing document remains at another scroll offset.
        await drag(client,engine);
        await waitTab(page,'following');
        assert.equal(await page.evaluate(id=>window.__originalB===document.querySelector(`#timeline > .post[data-post-id="${id}"]`),b.id),true);
        assert.ok(Math.abs(await page.locator(rowSelector(b.id)).evaluate(el=>el.getBoundingClientRect().top)-b.top)<=2);
        // Cold short tab: settle despite network wait, then reverse back to a
        // long pane without a document-height clamp spilling into its anchor.
        await select(page,'announce');
        await waitTab(page,'announce');
        assert.equal(await page.evaluate(()=>scrollY),0);
        await select(page,'following');
        await waitTab(page,'following');
        assert.ok(Math.abs(await page.locator(rowSelector(b.id)).evaluate(el=>el.getBoundingClientRect().top)-b.top)<=2);
        const frames=await endFrames(page);
        const metrics=verifyFrames(frames,[a,b]);
        t.diagnostic(JSON.stringify({a,b,...metrics,calls:f.calls}));
        if (process.env.HOME_MOTION_TRACE) {
            const {writeFile}=await import('node:fs/promises');
            await writeFile(process.env.HOME_MOTION_TRACE+'-'+engine+'-'+reducedMotion+'.json',JSON.stringify({a,b,frames,metrics}));
        }
        assert.deepEqual(metrics.errors,[]);
        assert.ok(metrics.maxGap<=1.5);
        assert.ok(metrics.maxIndicatorDelta<=8,'underline detached from moving pane: '+metrics.maxIndicatorDelta);
        assert.ok(metrics.maxAnchorDelta<=2,`wrong adjacent scroll position: ${metrics.maxAnchorDelta}`);
        assert.equal(metrics.blank,0);
        assert.equal(metrics.mismatches,0);
        assert.equal(metrics.moving>0,reducedMotion==='no-preference');
        assert.deepEqual(f.calls,['foryou','following','announce'],'warm tabs must not re-fetch or rebuild');
        assert.deepEqual(client.errors,[]);
    });
}

for (const engine of ['chromium','webkit']) {
    test(`${engine}: cancelled gesture, interrupted settle and cold-request reversal keep one viewport track`, {
        skip:engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH,timeout:90000,
    },async t=>{
        const f=fixture();
        const client=await openClient({engine,reducedMotion:'no-preference',onApi:f.onApi,posts:f.posts.foryou,accountSettings:{home_tabs:['foryou','following','announce']}});
        t.after(client.close);
        const {page}=client;
        await waitTab(page,'foryou');
        const a=await anchor(page,110,118);
        await select(page,'following');
        await waitTab(page,'following');
        const b=await anchor(page,306,125);
        await startFrames(page,[a,b]);
        // Cancel a warm preview rather than replacing a tab. Both panes must
        // keep their anchors for the entire snapback, not disappear at touchend.
        await drag(client,engine,{from:80,to:220,cancel:true});
        await waitTab(page,'following');
        assert.ok(Math.abs(await page.locator(rowSelector(b.id)).evaluate(el=>el.getBoundingClientRect().top)-b.top)<=2);
        // Interrupt an actual in-flight compositor animation with the opposite
        // action. Freeze precisely where the previous track was drawn instead
        // of jumping to the logical destination and starting over.
        const reversal=await page.evaluate(()=>{
            document.querySelector('.timeline-tab-button[data-tab="foryou"]').click();
            // A busy software compositor can draw only the first and last frames
            // of a short transition. Seek the actual CSS transitions to the same
            // intermediate time, then issue the opposite action in that task.
            // The independent drag/frame tests above still sample natural motion.
            const track=document.querySelector('.home-tab-motion-track');
            const indicator=document.querySelector('.home-tab-motion-indicator');
            for (const element of [track, indicator]) {
                const transition=element?.getAnimations().find(a=>a.transitionProperty==='transform');
                if (!transition) throw Error('missing native transform transition');
                transition.pause();
                transition.currentTime=Number(transition.effect.getComputedTiming().duration)/2;
            }
            const x0=new DOMMatrixReadOnly(getComputedStyle(track).transform).m41;
            if (!(Math.abs(x0)>5 && Math.abs(x0)<track.offsetWidth-5)) throw Error('not an intermediate transform: '+x0);
            document.querySelector('.timeline-tab-button[data-tab="following"]').click();
            const next=document.querySelector('.home-tab-motion-track');
            return {same:next===track,before:x0,after:new DOMMatrixReadOnly(getComputedStyle(next).transform).m41};
        });
        assert.equal(reversal.same,true);
        assert.ok(Math.abs(reversal.before-reversal.after)<=4,'interruption moved the compositor track before the next frame: '+JSON.stringify(reversal));
        await waitTab(page,'following');
        // Slow intentional drag (>550 ms) still commits; the old gesture
        // rejected it after displaying the neighbor.
        await drag(client,engine,{from:70,to:320,steps:48});
        await waitTab(page,'foryou');
        // Reverse with actual touch input while a previous move is settling.
        await drag(client,engine,{from:315,to:88,steps:6});
        await drag(client,engine,{from:75,to:308,steps:6});
        await waitTab(page,'foryou');
        // A stale cold response is not allowed to repaint a newer selection.
        await select(page,'following');
        await waitTab(page,'following');
        await select(page,'announce');
        await page.waitForFunction(()=>document.querySelector('.timeline-tab-button.active')?.dataset.tab==='announce');
        await select(page,'following');
        await waitTab(page,'following');
        await page.waitForTimeout(480); // fixture cold endpoint is deliberately delayed 450ms
        const finalTop=await page.locator(rowSelector(b.id)).evaluate(el=>el.getBoundingClientRect().top);
        assert.equal(await page.locator('#timeline > .post').count(),24);
        const frames=await endFrames(page);
        const metrics=verifyFrames(frames,[a,b]);
        t.diagnostic(JSON.stringify({reversal,finalAnchorDelta:finalTop-b.top,...metrics,calls:f.calls}));
        if(process.env.HOME_MOTION_TRACE) {
            const {writeFile}=await import('node:fs/promises');
            await writeFile(process.env.HOME_MOTION_TRACE+'-'+engine+'-rapid.json',JSON.stringify({a,b,frames,metrics,reversal}));
        }
        assert.ok(Math.abs(finalTop-b.top)<=2,'final anchor delta '+(finalTop-b.top));
        assert.deepEqual(metrics.errors,[]);
        assert.equal(metrics.blank,0);
        assert.equal(metrics.mismatches,0);
        assert.ok(metrics.maxGap<=1.5);
        assert.ok(metrics.maxIndicatorDelta<=8,'underline detached from moving pane: '+metrics.maxIndicatorDelta);
        assert.ok(metrics.maxAnchorDelta<=2);
        assert.ok(metrics.moving>0);
        assert.deepEqual(client.errors,[]);
    });
}

for (const engine of ['chromium','webkit']) test(engine+': reduced motion accepts a deliberate slow horizontal swipe without a preview', {
    skip:!process.env.NYAITTER_BROWSER_DEPS||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH),timeout:45000,
},async t=>{
    const f=fixture();const c=await openClient({engine,reducedMotion:'reduce',onApi:f.onApi,posts:f.posts.foryou,accountSettings:{home_tabs:['foryou','following','announce']}});
    t.after(c.close);await waitTab(c.page,'foryou');
    const swipe=async({dx,dy=0,duration=0,input=false})=>c.page.evaluate(async({dx,dy,duration,input})=>{
        const content=document.querySelector('#timeline .post-content');
        const el=input?content.appendChild(document.createElement('textarea')):content;
        const fire=(type,x,y)=>{
            const ev=new Event(type,{bubbles:true,cancelable:true});
            const touch={target:el,identifier:1,clientX:x,clientY:y};
            Object.defineProperties(ev,{touches:{value:type==='touchend'?[]:[touch]},changedTouches:{value:[touch]}});
            el.dispatchEvent(ev);
        };
        try {
            fire('touchstart',315,300);fire('touchmove',315+dx/3,300+dy/3);
            if(duration)await new Promise(r=>setTimeout(r,duration));
            fire('touchmove',315+dx,300+dy);fire('touchend',315+dx,300+dy);
        } finally { if(input)el.remove(); }
        await new Promise(resolve=>requestAnimationFrame(resolve));
        return document.querySelector('.timeline-tab-button.active')?.dataset.tab;
    },{dx,dy,duration,input});
    for(const ignored of [{dx:-28},{dx:-65,duration:650},{dx:-40,dy:-210},{dx:-235,input:true}]){
        assert.equal(await swipe(ignored),'foryou','short, slow subthreshold, vertical or text input must not switch tabs');
    }
    await swipe({dx:-237,duration:650});
    await waitTab(c.page,'following');
    assert.equal(await c.page.locator('.home-tab-motion-layer').count(),0);
});
