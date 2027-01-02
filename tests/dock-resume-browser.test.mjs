import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const engines=['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])];
const dock='#left-nav', menu='#nav-menu-top';
const life=(page,type)=>page.evaluate(type=>window.dispatchEvent(new PageTransitionEvent(type,{persisted:true})),type);
async function fixture(t,engine,opts={}) {
    const c=await openClient({engine,mobile:true,width:360,height:726,posts:makePosts(30),...opts,
        reducedMotion:'no-preference',onApi:async({api,json})=>{
            if(api==='/dm')return json({dm:[],members:[]}),true;
            if(api==='/notifications')return json({notifications:[],has_more:false}),true;
            return false;
        }});
    t.after(c.close);
    await c.page.locator('#timeline .post').first().waitFor();
    await c.page.waitForFunction(()=>document.querySelector('#nav-menu-top')?.dataset.holdableBound);
    await c.page.evaluate(()=>scrollTo(0,1230));
    await c.page.waitForFunction(()=>scrollY>1000);
    return c;
}
async function visibleHits(page) {
    return page.locator(menu+' > a.nav-item:visible').evaluateAll(items=>items.map(a=>{
        const r=a.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
        return {href:a.getAttribute('href'),hit:document.elementFromPoint(x,y)?.closest('a.nav-item')===a,pointer:getComputedStyle(a).pointerEvents};
    }));
}
async function tapNav(page,href,screen){
    await page.locator(menu+' > a[href='+JSON.stringify(href)+']').tap();
    await page.waitForFunction(screen=>document.body.dataset.activeScreen===screen,screen);
}

for(const engine of engines) {
    test(engine+' scrolled dock normal taps after pagehide/pageshow', {timeout:60000},async t=>{
        const c=await fixture(t,engine),page=c.page;
        assert.ok((await visibleHits(page)).every(item=>item.hit&&item.pointer==='auto'));
        await life(page,'pagehide');await life(page,'pageshow');
        assert.ok((await visibleHits(page)).every(item=>item.hit&&item.pointer==='auto'));
        await tapNav(page,'#explore','explore-screen');
        await tapNav(page,'#dm','dm-screen');
        await tapNav(page,'#notifications','notifications-screen');
        await tapNav(page,'#settings','settings-screen');
        await tapNav(page,'#','main-screen');
        assert.deepEqual(c.errors,[]);
    });
    test(engine+' interrupted held-pill cancels on pagehide, and a late release cannot navigate', {timeout:60000},async t=>{
        const c=await fixture(t,engine),page=c.page;
        const item=page.locator(menu+' > a[href="#"]');
        const rect=await item.boundingBox(), target=await page.locator(menu+' > a[href="#settings"]').boundingBox();
        const x=Math.round(rect.x+rect.width/2),y=Math.round(rect.y+rect.height/2);
        const tx=Math.round(target.x+target.width/2);
        let cdp;
        if(engine==='chromium'){
            cdp=await c.context.newCDPSession(page);
            await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:3}]});
        }else{
            await item.dispatchEvent('pointerdown',{pointerId:3,isPrimary:true,pointerType:'touch',clientX:x,clientY:y,button:0,buttons:1});
        }
        await page.waitForFunction(()=>document.querySelector('#nav-menu-top').classList.contains('nav-pill-holding'));
        if(cdp) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:tx,y,id:3}]});
        else await item.dispatchEvent('pointermove',{pointerId:3,isPrimary:true,pointerType:'touch',clientX:tx,clientY:y,button:0,buttons:1});
        await life(page,'pagehide');
        const heldAfterHide=await page.locator(menu).evaluate(el=>el.classList.contains('nav-pill-holding'));
        await life(page,'pageshow');
        if(cdp) {
            await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
            await cdp.detach();
        }else await item.dispatchEvent('pointerup',{pointerId:3,isPrimary:true,pointerType:'touch',clientX:tx,clientY:y,button:0,buttons:0});
        await page.waitForTimeout(350);
        const after=await page.evaluate(()=>({hash:location.hash||'#',holding:document.querySelector('#nav-menu-top').classList.contains('nav-pill-holding')}));
        t.diagnostic(JSON.stringify({heldAfterHide,...after}));
        assert.equal(heldAfterHide,false,'pagehide releases obsolete held pill');
        assert.equal(after.hash,'#','late pointerup must not select another route');
        assert.equal(after.holding,false);
        await tapNav(page,'#explore','explore-screen');
        assert.deepEqual(c.errors,[]);
    });
}

async function touchSwipe(c,engine,selector,dx,dy,{cancel=false}={}){
    const page=c.page,rect=await page.locator(selector).boundingBox();
    const x=Math.round(rect.x+rect.width/2),y=Math.round(rect.y+rect.height/2);
    if(engine==='chromium') {
        const cdp=await c.context.newCDPSession(page);
        try {
            await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:7}]});
            for(let i=1;i<=5;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+Math.round(dx*i/5),y:y+Math.round(dy*i/5),id:7}]});
            await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
        } finally { await cdp.detach(); }
    } else await page.evaluate(({x,y,dx,dy,cancel})=>{
        const target=document.elementFromPoint(x,y);
        function send(type,n){
            const p={identifier:7,target,clientX:x+dx*n,clientY:y+dy*n};
            const e=new Event(type,{bubbles:true,cancelable:true});
            Object.defineProperties(e,{touches:{value:type.endsWith('end')||type.endsWith('cancel')?[]:[p]},changedTouches:{value:[p]}});
            target.dispatchEvent(e);
        }
        send('touchstart',0);for(let i=1;i<=5;i++)send('touchmove',i/5);send(cancel?'touchcancel':'touchend',1);
    },{x,y,dx,dy,cancel});
}

for(const engine of engines) {
    test(engine+' cold quick-post intent is discarded on BFCache suspension', {timeout:60000},async t=>{
        const c=await fixture(t,engine,{transformAsset(file,body){
            if(!/\/dockGestures\.[^.]+\.js$/.test(file))return body;
            return Buffer.concat([Buffer.from('await new Promise(resolve=>{window.__dockColdRelease=resolve});\n'),body]);
        }}),page=c.page;
        await page.waitForFunction(()=>typeof window.__dockColdRelease==='function');
        await touchSwipe(c,engine,menu+' > a[href="#"]',0,-100);
        assert.equal(await page.locator('.modern-dock-composer').count(),0);
        await life(page,'pagehide');await life(page,'pageshow');
        await page.evaluate(()=>window.__dockColdRelease());
        await page.waitForTimeout(600);
        assert.equal(await page.locator('.modern-dock-composer').count(),0,'no old intent resumes after suspension');
        await touchSwipe(c,engine,menu+' > a[href="#"]',0,-100);
        await page.locator('.modern-dock-composer #post-content').waitFor({state:'visible'});
        await page.locator('.modern-dock-composer .modal-close-btn').click();
        await page.locator('.modern-dock-composer').waitFor({state:'hidden'});
        await tapNav(page,'#explore','explore-screen');
        assert.deepEqual(c.errors,[]);
    });
    test(engine+' canceled downward drawer swipe cannot close the menu', {timeout:60000},async t=>{
        const c=await fixture(t,engine),page=c.page;
        await page.locator('#page-header #account-button').tap();
        await page.locator('#mobile-sidebar-overlay .mobile-sidebar-panel').waitFor();
        await page.waitForTimeout(400);
        // The logo sits at the top of the drawer; there is room below for
        // the downward close gesture in both engines.
        await touchSwipe(c,engine,'#mobile-sidebar-overlay .mobile-sidebar-logo',0,110,{cancel:true});
        await page.waitForTimeout(350);
        assert.equal(await page.locator('#mobile-sidebar-overlay').count(),1);
        await touchSwipe(c,engine,'#mobile-sidebar-overlay .mobile-sidebar-logo',0,110);
        await page.locator('#mobile-sidebar-overlay').waitFor({state:'detached'});
        await tapNav(page,'#explore','explore-screen');
        assert.deepEqual(c.errors,[]);
    });
}

for(const engine of engines) for(const loseCapture of [false,true]) {
    test(engine+' '+(loseCapture?'lost pointer capture cancels a held dock pill':'ordinary held dock pill selects the intended item'),{timeout:60000},async t=>{
        const c=await fixture(t,engine),page=c.page;
        const item=page.locator(menu+' > a[href="#"]');
        const rect=await item.boundingBox(),target=await page.locator(menu+' > a[href="#settings"]').boundingBox();
        const x=Math.round(rect.x+rect.width/2),y=Math.round(rect.y+rect.height/2),tx=Math.round(target.x+target.width/2);
        await item.evaluate(el=>el.addEventListener('pointerdown',e=>{window.__heldPointer=e.pointerId;},{once:true}));
        await page.locator(menu).evaluate(el=>el.addEventListener('gotpointercapture',e=>{
            if(e.target===el)window.__gotHeldCapture=true;
        }));
        let cdp;
        if(engine==='chromium'){
            cdp=await c.context.newCDPSession(page);
            await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:4}]});
        }else await item.dispatchEvent('pointerdown',{pointerId:4,isPrimary:true,pointerType:'touch',clientX:x,clientY:y,button:0,buttons:1});
        await page.locator(menu+'.nav-pill-holding').waitFor();
        if(cdp) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:tx,y,id:4}]});
        else await item.dispatchEvent('pointermove',{pointerId:4,isPrimary:true,pointerType:'touch',clientX:tx,clientY:y,button:0,buttons:1});
        if(loseCapture){
            if(cdp){
                // The first move requests a pending capture. Deliver the next
                // actual pointer event to activate it before releasing it.
                await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:tx-12,y,id:4}]});
                await page.waitForFunction(()=>window.__gotHeldCapture===true);
                assert.equal(await page.locator(menu).evaluate(el=>el.hasPointerCapture(window.__heldPointer)),true);
                await page.locator(menu).evaluate(el=>el.releasePointerCapture(window.__heldPointer));
                await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:tx-28,y,id:4}]});
            }else await page.locator(menu).dispatchEvent('lostpointercapture',{pointerId:4,isPrimary:true,pointerType:'touch'});
            await page.locator(menu+'.nav-pill-holding').waitFor({state:'detached'});
        }
        if(cdp){await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();}
        else await page.locator(menu).dispatchEvent('pointerup',{pointerId:4,isPrimary:true,pointerType:'touch',clientX:tx,clientY:y,button:0,buttons:0});
        if(loseCapture){
            await page.waitForTimeout(350);
            assert.equal(await page.evaluate(()=>location.hash||'#'),'#');
            // A canceled sequence never eats keyboard activation.
            await page.locator(menu+' > a[href="#explore"]').focus();
            await page.keyboard.press('Enter');
            await page.waitForFunction(()=>document.body.dataset.activeScreen==='explore-screen');
        }else await page.waitForFunction(()=>document.body.dataset.activeScreen==='settings-screen');
        assert.deepEqual(c.errors,[]);
    });
}
