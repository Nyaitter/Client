import assert from 'node:assert/strict';
import {test} from 'node:test';
import {writeFileSync} from 'node:fs';
import {openClient,makePosts} from './support/client-harness.mjs';

const engines=['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])];
const WIDTH=390, FULL=844;
async function swipe(c,engine,dy=-105,selector='#nav-menu-top a[href="#"]',{pause=0,cancel=false}={}) {
    const {page}=c;
    const {x,y,hit}=await page.locator(selector).evaluate(el=>{
        const r=el.getBoundingClientRect();let top=r.top,bottom=r.bottom;
        for(let p=el.parentElement;p&&p.id!=='left-nav';p=p.parentElement){
            if(/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowY)){const b=p.getBoundingClientRect();top=Math.max(top,b.top);bottom=Math.min(bottom,b.bottom);}
        }
        const x=Math.round(r.left+r.width/2),y=Math.round((top+bottom)/2);
        return {x,y,hit:el.contains(document.elementFromPoint(x,y))};
    });
    assert.ok(hit,'gesture starts on the visible target '+selector+' '+JSON.stringify({x,y}));
    if(engine==='chromium'){
        const cdp=await page.context().newCDPSession(page);
        try{
            const point=(offset)=>[{x,y:y+Math.round(offset),id:1}];
            await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:point(0)});
            if(pause)await page.waitForTimeout(pause);
            for(let i=1;i<=5;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:point(dy*i/5)});
            await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
        } finally {await cdp.detach();}
    }else await page.evaluate(async ({x,y,dy,selector,pause,cancel})=>{
        const target=document.querySelector(selector);
        const send=(type,offset)=>{const p={target,identifier:1,clientX:x,clientY:y+offset};const e=new Event(type,{bubbles:true,cancelable:true});Object.defineProperties(e,{touches:{value:type==='touchend'||type==='touchcancel'?[]:[p]},changedTouches:{value:[p]}});target.dispatchEvent(e);};
        send('touchstart',0);if(pause)await new Promise(r=>setTimeout(r,pause));for(let i=1;i<=5;i++)send('touchmove',dy*i/5);send(cancel?'touchcancel':'touchend',dy);
    },{x,y,dy,selector,pause,cancel});
}
async function simulateViewport(page,{height,top=0,reported=height}){
    return page.evaluate(({height,top,reported})=>{
        const m=window.__simulatedKeyboardMetrics;
        Object.assign(m,{height,top,reported});
        visualViewport.dispatchEvent(new Event('resize'));visualViewport.dispatchEvent(new Event('scroll'));
        return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    },{height,top,reported});
}
async function state(page){
    return page.evaluate(()=>{
        const nav=document.getElementById('left-nav'),host=nav.querySelector('.modern-dock-composer');
        const input=host?.querySelector('#post-content'),close=host?.querySelector('.modal-close-btn'),submit=host?.querySelector('button[type="submit"],.post-submit-btn');
        const box=x=>x?.getBoundingClientRect().toJSON();
        return {open:document.documentElement.classList.contains('modern-dock-composer-open'),nav:box(nav),host:box(host),input:box(input),close:box(close),submit:box(submit),focus:document.activeElement?.id,
            actualLayout:document.documentElement.clientHeight,reported:innerHeight,view:{top:visualViewport.offsetTop,height:visualViewport.height},
            inset:nav.style.getPropertyValue('--dock-keyboard-inset'),budget:getComputedStyle(nav).maxHeight,
            closeHit:close&&document.elementFromPoint(close.getBoundingClientRect().x+close.offsetWidth/2,close.getBoundingClientRect().y+close.offsetHeight/2)?.closest('.modal-close-btn')===close};
    });
}
function assertVisible(s,label){
    assert.ok(s.open&&s.nav&&s.host&&s.input,label+': composer missing '+JSON.stringify(s));
    const bottom=s.view.top+s.view.height;
    assert.ok(s.nav.bottom<=bottom-2&&s.nav.bottom>=bottom-45&&s.nav.top>=s.view.top-1,label+': dock outside visible viewport '+JSON.stringify(s));
    assert.ok(s.input.bottom<=bottom-2&&s.close.bottom<=bottom-2&&s.closeHit,label+': editor or close not reachable '+JSON.stringify(s));
}
for(const engine of engines)test(engine+' deliberate Quick Post swipe remains above the actual keyboard viewport',{timeout:90000},async t=>{
    const accounts=[{id:17,name:'Viewer',handle_id:'viewer'}, {id:18,name:'Fixture imposter',handle_id:'fixture',is_imposter:true}];
    const c=await openClient({engine,mobile:true,width:WIDTH,height:FULL,posts:makePosts(12),reducedMotion:'no-preference',
        initialLocalStorage:{nyaitter_accounts:JSON.stringify(accounts)},
        onApi:async({api,json,route})=>{
            if(api==='/auth/accounts'){await json({accounts});return true;}
            if(api==='/uploads/prepare'||(api.startsWith('/uploads/')&&route.request().method()==='PUT')){
                await json({key:'attachments/18/note.txt',id:'attachments/18/note.txt'});return true;
            }
            return false;
        }});
    t.after(c.close);const {page}=c;
    await page.locator('#timeline .post').first().waitFor();
    await page.evaluate(async()=>{
        const m=window.__simulatedKeyboardMetrics={height:visualViewport.height,top:0,reported:innerHeight};
        Object.defineProperty(window,'innerHeight',{configurable:true,get:()=>m.reported});
        Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>m.height});
        Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>m.top});
        Object.defineProperty(visualViewport,'scale',{configurable:true,get:()=>1});
    });
    await swipe(c,engine);
    await page.waitForFunction(()=>document.activeElement?.id==='post-content'&&document.documentElement.classList.contains('modern-dock-composer-open'));
    // Native UI has begun reporting its visible height before CSS fixed viewport
    // follows. This is a distinct observable geometry, not a keyboard height guess.
    const openingFrames=await page.evaluate(async()=>{
        const frames=[],m=window.__simulatedKeyboardMetrics,nav=document.getElementById('left-nav');
        for(let i=0;i<28;i++){
            const height=844-(844-480)*(i+1)/28;
            Object.assign(m,{height,top:0,reported:height});
            visualViewport.dispatchEvent(new Event('resize'));
            await new Promise(resolve=>requestAnimationFrame(resolve));
            const r=nav.getBoundingClientRect();frames.push({time:performance.now(),viewBottom:height,top:r.top,bottom:r.bottom,height:r.height});
        }
        return frames;
    });
    assert.ok(openingFrames.every(f=>f.height>0&&f.bottom<=f.viewBottom+1&&f.bottom>=f.viewBottom-45),JSON.stringify(openingFrames));
    await page.waitForFunction(()=>!document.documentElement.classList.contains('modern-dock-composer-animating'));
    const s=await state(page);assertVisible(s,'mixed reported and actual layout height');
    if(process.env.NYAITTER_DOCK_EVIDENCE_DIR){
        writeFileSync(process.env.NYAITTER_DOCK_EVIDENCE_DIR+'/'+engine+'-opening-frames.json',JSON.stringify(openingFrames,null,2));
        await page.screenshot({path:process.env.NYAITTER_DOCK_EVIDENCE_DIR+'/'+engine+'-keyboard-visible.png',clip:{x:0,y:0,width:390,height:480}});
    }
    for(const [height,top] of [[455,32],[385,48],[475,75],[480,0]]){
        await simulateViewport(page,{height,top,reported:height});
        const frame=await state(page);assertVisible(frame,'visual viewport pan/large keyboard');
        assert.equal(frame.focus,'post-content');
    }
    // The actual CSS containing block can shrink before the native height
    // property catches up; measure it, rather than lifting twice.
    await page.setViewportSize({width:WIDTH,height:480});
    await simulateViewport(page,{height:480,reported:FULL});
    assertVisible(await state(page),'layout resized independently');
    await page.setViewportSize({width:WIDTH,height:FULL});
    await simulateViewport(page,{height:480,reported:480});
    await page.locator('.modern-dock-composer .modal-close-btn').click();
    await simulateViewport(page,{height:FULL,reported:FULL});
    await page.locator('.modern-dock-composer').waitFor({state:'hidden'});
    await page.waitForFunction(()=>!document.querySelector('.modern-dock-viewport-probe'));
    await swipe(c,engine);
    await page.waitForFunction(()=>document.activeElement?.id==='post-content'&&document.documentElement.classList.contains('modern-dock-composer-open'));
    await simulateViewport(page,{height:480,reported:480});
    await page.waitForFunction(()=>!document.documentElement.classList.contains('modern-dock-composer-animating'));
    assertVisible(await state(page),'repeat open');
    // A true upward drag of the visible editor must promote without losing
    // the live editable. This is not a synthetic tap on the timeline.
    const quick=page.locator('.modern-dock-composer');
    await quick.locator('.post-account-selector').click();
    await quick.locator('.post-account-menu-item').filter({hasText:'Fixture imposter'}).click();
    await page.waitForFunction(()=>document.querySelector('.modern-dock-composer .post-form-container-modal')?.dataset.postAsUserId==='18');
    const editor=quick.locator('#post-content');
    await editor.fill('quick draft');
    await quick.locator('#file-input').setInputFiles({name:'note.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic attachment')});
    await quick.locator('.file-preview-item').waitFor();
    await quick.locator('.post-lock-button').click();
    await editor.evaluate(el=>{el.dataset.testIdentity='same-editor';});
    await swipe(c,engine,-100,'.modern-dock-composer #post-content');
    const modal=page.locator('#post-modal:not(.hidden)');
    await modal.waitFor();
    assert.equal(await modal.locator('#post-content').getAttribute('data-test-identity'),'same-editor');
    assert.match(await modal.locator('#post-content').evaluate(el=>el.value??el.textContent),/quick draft/);
    assert.equal(await modal.locator('.post-form-container-modal').getAttribute('data-post-as-user-id'),'18');
    assert.equal(await modal.locator('#file-input').evaluate(el=>el.files[0]?.name),'note.txt');
    assert.equal(await modal.locator('.post-lock-button').evaluate(el=>el.classList.contains('active')),true);
    assert.deepEqual(c.errors,[]);
});

for(const engine of engines)for(const scenario of ['inactive-grab-hold','inactive-empty-editor','editor-at-scroll-end'])test(engine+' promotes from usable sheet area: '+scenario,{timeout:60000},async t=>{
    const c=await openClient({engine,mobile:true,width:390,height:844,posts:makePosts(8)});
    t.after(c.close);const {page}=c;
    await page.locator('#timeline .post').first().waitFor();
    await swipe(c,engine);
    const editor=page.locator('.modern-dock-composer #post-content');
    await editor.waitFor();
    await page.waitForFunction(()=>!document.documentElement.classList.contains('modern-dock-composer-animating'));
    let target='.modern-dock-composer .modern-dock-composer-grab',pause=600;
    if(scenario==='inactive-empty-editor'){target='.modern-dock-composer #post-content';pause=0;}
    if(scenario==='editor-at-scroll-end'){
        await editor.fill(Array.from({length:36},(_,i)=>'line '+i).join('\n'));
        const scroller=page.locator('.modern-dock-composer .markdown-textarea-editor');
        await editor.evaluate(el=>el.blur());
        await scroller.evaluate(e=>e.scrollTop=0);
        // A gesture that can still scroll editable content is not a sheet command.
        await swipe(c,engine,-100,'.modern-dock-composer #post-content');
        assert.equal(await page.locator('#post-modal:not(.hidden)').count(),0);
        await scroller.evaluate(e=>e.scrollTop=e.scrollHeight);
        const info=await scroller.evaluate(e=>({top:e.scrollTop,height:e.clientHeight,total:e.scrollHeight}));
        assert.ok(info.total>info.height+10&&info.top+info.height>=info.total-1,JSON.stringify(info));
        target='.modern-dock-composer #post-content';pause=0;
    }
    await editor.evaluate(el=>{el.blur();el.dataset.testIdentity='preserved'});
    // Keyboard dismissed; the visible grab/body remain valid start surfaces,
    // even after a brief rest or when real text scrolling is exhausted.
    await swipe(c,engine,-110,target,{pause});
    const modal=page.locator('#post-modal:not(.hidden)');await modal.waitFor({timeout:3000});
    assert.equal(await modal.locator('#post-content').getAttribute('data-test-identity'),'preserved');
    assert.deepEqual(c.errors,[]);
});

for(const engine of engines)test(engine+' Quick Post already follows keyboard while lazy post-modal bindings are still loading',{timeout:60000},async t=>{
    const c=await openClient({engine,mobile:true,width:390,height:844,posts:makePosts(4),
        transformAsset(file,body){
            if(!/^dist\/[a-f0-9]+\/postModal\.[A-Z0-9]+\.js$/.test(file)&&file!=='js/modules/postModal.js')return body;
            return Buffer.concat([Buffer.from('await new Promise(resolve=>window.__releasePostModal=resolve);\n'),body]);
        }});
    t.after(c.close);const {page}=c;
    await page.locator('#timeline .post').first().waitFor();
    await page.evaluate(()=>{
        const m=window.__simulatedKeyboardMetrics={height:visualViewport.height,top:0,reported:innerHeight};
        Object.defineProperty(window,'innerHeight',{configurable:true,get:()=>m.reported});
        Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>m.height});
        Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>m.top});
    });
    await swipe(c,engine);
    await page.waitForFunction(()=>typeof window.__releasePostModal==='function'&&document.activeElement?.id==='post-content');
    await simulateViewport(page,{height:475,reported:475});
    assertVisible(await state(page),'before late post-modal setup');
    await page.evaluate(()=>window.__releasePostModal());
    await page.waitForFunction(()=>!document.querySelector('.modern-dock-composer .post-form-container-modal')?._dockSurface?.pending||document.querySelector('.modern-dock-composer .post-form-container-modal')._dockSurface.pending.signal.aborted);
    assertVisible(await state(page),'after late post-modal setup');
    await page.locator('.modern-dock-composer .modal-close-btn').click();
    await simulateViewport(page,{height:844,reported:844});
    await page.locator('.modern-dock-composer').waitFor({state:'hidden'});
    assert.deepEqual(c.errors,[]);
});
