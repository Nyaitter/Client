import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

const drawerChunk=/\/sidebarMobile\.[A-Z0-9]{8}\.js$/;
const overlay='#mobile-sidebar-overlay';
async function ready(page){
    await page.locator('#timeline > .post').first().waitFor();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
async function swipe(page,engine){
    const box=await page.locator('#timeline > .post').first().locator('.post-content').boundingBox();
    const x=box.x+10,y=box.y+Math.min(20,box.height/2),to=x+160;
    if(engine==='chromium'){
        const cdp=await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:to,y,id:1}]});
        return ()=>cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    await page.evaluate(({x,y,to})=>{
        const target=document.elementFromPoint(x,y);
        const send=(type,cx)=>{
            const event=new Event(type,{bubbles:true,cancelable:true});
            Object.defineProperty(event,'touches',{value:type==='touchend'?[]:[{identifier:1,clientX:cx,clientY:y}]});
            Object.defineProperty(event,'changedTouches',{value:[{identifier:1,clientX:cx,clientY:y}]});
            target.dispatchEvent(event);
        };
        window.__fixtureEndSidebarSwipe=()=>send('touchend',to);
        send('touchstart',x);send('touchmove',to);
    },{x,y,to});
    return ()=>page.evaluate(()=>window.__fixtureEndSidebarSwipe());
}

for(const engine of ['chromium','webkit']){
    test(engine+': the cold mobile sidebar imports on actual swipe intent, not first screen, and remains interactive',async t=>{
        if(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH)return t.skip('WebKit executable not configured');
        const assets=[];
        const {page,close,errors}=await openClient({engine,mobile:true,posts:makePosts(8),
            transformAsset(file,body){assets.push('/'+file);return body;}});
        t.after(close);
        await ready(page);
        assert.equal(assets.filter(file=>drawerChunk.test(file)).length,0);
        assert.equal(await page.locator('#nav-menu-top .nav-item-icon-container').evaluateAll(nodes=>
            nodes.filter(node=>!node.querySelector('svg')||node.textContent.includes('undefined')).length),0,'initial navigation icons are still initialized');
        const requested=page.waitForRequest(request=>drawerChunk.test(new URL(request.url()).pathname));
        const end=await swipe(page,engine);
        await requested;
        assert.equal(await page.locator(overlay).count(),0,'loading before release must not commit the drawer');
        await end();
        await page.locator(overlay).waitFor();
        assert.equal(assets.filter(file=>drawerChunk.test(file)).length,1);
        await page.keyboard.press('Escape');
        await page.locator(overlay).waitFor({state:'detached'});
        await page.locator('#page-header > #account-button').click();
        await page.locator(overlay).waitFor();
        assert.equal(assets.filter(file=>drawerChunk.test(file)).length,1,'tap and swipe share the loaded module');
        await page.keyboard.press('Escape');
        await page.locator(overlay).waitFor({state:'detached'});
        assert.deepEqual(errors,[]);
    });

    test(engine+': a cold drawer intent cannot appear over a different route if its chunk is late',async t=>{
        if(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH)return t.skip('WebKit executable not configured');
        const {page,close,errors}=await openClient({engine,mobile:true,posts:makePosts(5)});
        t.after(close);
        await ready(page);
        let release;
        const pending=new Promise(resolve=>{release=resolve;});
        t.after(release);
        await page.route(drawerChunk,async route=>{
            const path=new URL(route.request().url()).pathname;
            await pending;
            await route.fulfill({contentType:'application/javascript',body:await readFile(new URL('..'+path,import.meta.url))});
        });
        const requested=page.waitForRequest(request=>drawerChunk.test(new URL(request.url()).pathname));
        await page.locator('#page-header > #account-button').click();
        const request=await requested;
        await page.evaluate(()=>location.hash='#notifications');
        await page.waitForFunction(()=>document.body.dataset.activeScreen==='notifications-screen');
        release();
        await page.evaluate(async url=>{
            await import(url);
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        },request.url());
        assert.equal(await page.locator(overlay).count(),0);
        await page.locator('#page-header > #account-button').click();
        await page.locator(overlay).waitFor();
        await page.keyboard.press('Escape');
        await page.locator(overlay).waitFor({state:'detached'});
        assert.equal(new URL(page.url()).hash,'#notifications');
        assert.deepEqual(errors,[]);
    });
}
