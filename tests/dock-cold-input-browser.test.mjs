import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

async function coldFixture(t,engine) {
    const c=await openClient({engine,mobile:true,width:390,height:844,posts:makePosts(4),transformAsset(file,body) {
        if(!/\/dockGestures\.[^.]+\.js$/.test(file))return body;
        return Buffer.concat([Buffer.from('await new Promise(resolve=>{window.__dockColdRelease=resolve});\n'),body]);
    }});
    t.after(c.close);
    await c.page.locator('#timeline .post').first().waitFor();
    await c.page.waitForFunction(()=>typeof window.__dockColdRelease==='function');
    return c;
}
async function swipe(c,engine,dy,{cancel=false}={}) {
    const page=c.page, selector='#nav-menu-top a[href="#"]';
    if(engine==='chromium') {
        const r=await page.locator(selector).boundingBox();
        const x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);
        const cdp=await c.context.newCDPSession(page);
        try {
            await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
            for(let i=1;i<=4;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+Math.round(dy*i/4),id:1}]});
            await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
        }finally{await cdp.detach().catch(()=>{})}
    }else await page.evaluate(({selector,dy,cancel})=>{
        const target=document.querySelector(selector),r=target.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
        const send=(type,offset)=>{const p={target,identifier:1,clientX:x,clientY:y+offset},event=new Event(type,{bubbles:true,cancelable:true});Object.defineProperties(event,{touches:{value:type==='touchend'||type==='touchcancel'?[]:[p]},changedTouches:{value:[p]}});target.dispatchEvent(event);};
        send('touchstart',0);for(let i=1;i<=4;i++)send('touchmove',dy*i/4);send(cancel?'touchcancel':'touchend',dy);
    },{selector,dy,cancel});
}
const engines=['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])];
for(const engine of engines)test(engine+' first deliberate dock swipe while lazy controller is still loading opens when ready',{timeout:90000},async t=>{
    const c=await coldFixture(t,engine),page=c.page;
    await swipe(c,engine,-18); // too short, never arm an opening
    await swipe(c,engine,-100,{cancel:true}); // canceled gesture, never arm
    assert.equal(await page.locator('.modern-dock-composer').count(),0);
    await swipe(c,engine,-100);
    assert.equal(await page.locator('.modern-dock-composer').count(),0,'controller deliberately cold');
    await page.evaluate(()=>window.__dockColdRelease());
    await page.locator('.modern-dock-composer #post-content').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.activeElement?.id==='post-content');
    await page.locator('.modern-dock-composer .modal-close-btn').click();
    await page.locator('.modern-dock-composer').waitFor({state:'hidden'});
    await page.evaluate(()=>{
        document.querySelector('#left-nav').addEventListener('touchend',()=>{
            window.__warmFocus={id:document.activeElement?.id,activation:navigator.userActivation?.isActive};
        },{once:true});
    });
    await swipe(c,engine,-100);
    await page.locator('.modern-dock-composer #post-content').waitFor({state:'visible'});
    const warm=await page.evaluate(()=>window.__warmFocus);
    assert.equal(warm.id,'post-content','warm gesture focuses within touchend');
    if(engine==='chromium')assert.equal(warm.activation,true,'trusted touch activation remains available');
    assert.deepEqual(c.errors,[]);
});
for(const engine of engines)for(const scenario of ['short/canceled','route','new tap','session'])test(engine+' cold dock does not open after '+scenario,{timeout:90000},async t=>{
    const c=await coldFixture(t,engine),page=c.page;
    if(scenario==='short/canceled'){
        await swipe(c,engine,-20);
        await swipe(c,engine,-100,{cancel:true});
    }else {
        await swipe(c,engine,-100);
        if(scenario==='route'){
            await page.evaluate(()=>{location.hash='#explore';});
            await page.waitForFunction(()=>location.hash==='#explore');
        }else if(scenario==='new tap'){
            // The same dock item gets a fresh, real touch before the module
            // resolves. It must supersede the stale upward intent and still
            // behave as an ordinary navigation tap.
            await page.locator('#nav-menu-top a[href="#"]').tap();
        }else{
            await page.evaluate(()=>{
                const client=globalThis.NyaitterClientInstance;
                globalThis.NyaitterClientInstance={};
                document.dispatchEvent(new CustomEvent('current-user-change'));
                globalThis.NyaitterClientInstance=client;
            });
        }
    }
    await page.evaluate(()=>window.__dockColdRelease());
    if(scenario==='route')await page.locator('#explore-screen:not(.hidden)').waitFor();
    await page.waitForTimeout(350);
    assert.equal(await page.locator('.modern-dock-composer').count(),0);
    assert.notEqual(await page.evaluate(()=>document.activeElement?.id),'post-content');
    assert.deepEqual(c.errors,[]);
});
