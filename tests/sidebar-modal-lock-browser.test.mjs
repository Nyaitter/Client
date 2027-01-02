import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

async function snapshot(page) {
    return page.evaluate(()=>{
        const rect=el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height,width:r.width,left:r.left};};
        const nav=document.getElementById('left-nav'),right=document.getElementById('right-sidebar');
        const header=document.getElementById('page-header');
        const modal=document.getElementById('post-modal');
        const footer=document.getElementById('nav-menu-bottom');
        return {y:scrollY,innerHeight,innerWidth,visualHeight:visualViewport.height,visualTop:visualViewport.offsetTop,visualScale:visualViewport.scale,
            nav:rect(nav),right:rect(right),header:rect(header),footer:rect(footer),rootOverflow:getComputedStyle(document.documentElement).overflow,
            bodyOverflow:getComputedStyle(document.body).overflow,rootStyle:document.documentElement.style.overflow,bodyStyle:document.body.style.overflow,
            modal:!modal.classList.contains('hidden'),scrim:getComputedStyle(modal).backgroundColor,bodyHeight:document.body.getBoundingClientRect().height,
            screen:document.body.dataset.activeScreen,main:rect(document.getElementById('main-content'))};
    });
}
for(const engine of ['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])])test(`${engine}: sidebar geometry when opening a real post composer on a scrolled timeline`,{timeout:90000},async t=>{
    const c=await openClient({engine,mobile:false,width:1280,height:659,posts:makePosts(45)});t.after(c.close);
    const {page}=c;
    await page.locator('#timeline > .post').nth(9).waitFor();
    await page.evaluate(()=>window.scrollTo(0,236));
    await page.waitForTimeout(170);
    const before=await snapshot(page);
    await page.locator('#nav-menu-top .nav-item-post').click();
    await page.locator('#post-modal:not(.hidden)').waitFor();
    await page.waitForTimeout(250);
    const after=await snapshot(page);t.diagnostic(JSON.stringify({before,after}));
    if(process.env.SIDEBAR_SCREENSHOTS) await page.screenshot({path:`/tmp/sidebar-${engine}-composer-${process.env.SIDEBAR_SCREENSHOTS}.png`});
    await page.mouse.move(12,610);await page.mouse.wheel(0,500);await page.waitForTimeout(100);
    const wheel=await snapshot(page);
    assert.ok(Math.abs(wheel.y-after.y)<1,'background remains locked');
    await page.keyboard.press('Escape');await page.locator('#post-modal').waitFor({state:'hidden'});
    const closed=await snapshot(page);t.diagnostic(JSON.stringify({wheel,closed}));
    assert.ok(Math.abs(before.nav.top)<1&&Math.abs(before.nav.bottom-before.innerHeight)<1);
    assertUnshifted(before,after,'desktop composer');
    assert.deepEqual(c.errors,[]);
});

for(const engine of ['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])])test(`${engine}: actual account switcher maintains sidebar while scrolled`,{timeout:90000},async t=>{
    const c=await openClient({engine,mobile:false,width:1280,height:659,posts:makePosts(45)});t.after(c.close);
    const {page}=c;
    await page.locator('#timeline > .post').nth(9).waitFor();
    await page.evaluate(()=>window.scrollTo(0,236));await page.waitForTimeout(170);
    const before=await snapshot(page);
    await page.locator('#left-nav #account-button').click();
    const account=page.locator('#account-switcher-modal');await account.waitFor();await page.waitForTimeout(250);
    const after=await snapshot(page);
    t.diagnostic(JSON.stringify({before,after}));
    if(process.env.SIDEBAR_SCREENSHOTS) await page.screenshot({path:`/tmp/sidebar-${engine}-account-${process.env.SIDEBAR_SCREENSHOTS}.png`});
    assertUnshifted(before,after,'desktop account');
    await page.mouse.move(12,610);await page.mouse.wheel(0,500);await page.waitForTimeout(100);
    assertUnshifted(before,await snapshot(page),'desktop account wheel');
    await closeAndCheck(page,account,()=>account.locator('.modal-close-btn').click(),before);
    assert.deepEqual(c.errors,[]);
});

function assertUnshifted(before, after, label) {
    assert.equal(after.y,before.y,`${label}: document scroll is retained`);
    for (const area of ['nav','right','header','footer']) {
        if (!before[area].height) continue;
        for (const side of ['top','bottom','left','width']) {
            assert.ok(Math.abs(before[area][side]-after[area][side])<1,`${label}: ${area}.${side} ${before[area][side]} -> ${after[area][side]}`);
        }
    }
    assert.equal(after.rootOverflow,'hidden',`${label}: root locks document scroll`);
    assert.equal(after.bodyOverflow,'clip',`${label}: body is not a scroll container`);
    assert.equal(after.rootStyle,before.rootStyle,`${label}: shared CSS owns the lock, not inline overrides`);
    assert.equal(after.bodyStyle,before.bodyStyle);
}

async function openAndCheck(page, click, modal, label, {wheel=true}={}) {
    const before=await snapshot(page);
    assert.ok(before.y>100,'test must actually be scrolled');
    assert.ok(Math.abs(before.nav.top)<1&&Math.abs(before.nav.bottom-before.innerHeight)<1,'visible full-height sidebar before dialog');
    await click();await modal.waitFor();await page.waitForTimeout(170);
    const after=await snapshot(page);assertUnshifted(before,after,label);
    // Playwright mobile WebKit has no mouse-wheel input; its desktop case
    // exercises wheel locking, and Chromium tablets also use a real touch drag.
    if(wheel){
        await page.mouse.move(8,Math.round(before.innerHeight/2));await page.mouse.wheel(0,380);await page.waitForTimeout(120);
        assertUnshifted(before,await snapshot(page),label+' wheel');
    }
    return before;
}
async function closeAndCheck(page,modal,close,before,{wheel=true}={}) {
    await close();await modal.waitFor({state:'hidden'});
    await page.waitForFunction(()=>!history.state?.nyaitterModal);
    const closed=await snapshot(page);
    assert.equal(closed.y,before.y);
    assert.equal(closed.rootOverflow,before.rootOverflow);
    assert.equal(closed.bodyOverflow,before.bodyOverflow);
    // Wheel on the actual scrollable main pane, not the touch tablet's
    // left navigation which intentionally captures vertical gestures.
    if(wheel){
        await page.mouse.move(Math.min(before.innerWidth-30,before.nav.width+100),Math.round(before.innerHeight/2));
        await page.mouse.wheel(0,180);
        await page.waitForFunction(y=>window.scrollY>y+30,before.y,{timeout:2500});
    }
}

for (const engine of ['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])]) {
    for(const width of [820,720])test(`${engine}: touch tablet ${width}px account and full composer preserve sticky geometry`,{timeout:90000},async t=>{
        const c=await openClient({engine,mobile:true,width,height:860,posts:makePosts(45)});t.after(c.close);
        const {page}=c;
        await page.locator('#timeline > .post').nth(9).waitFor();
        await page.evaluate(()=>window.scrollTo(0,320));await page.waitForTimeout(160);
        const account=page.locator('#account-switcher-modal');
        const input={wheel:engine==='chromium'};
        const before=await openAndCheck(page,()=>page.locator('#left-nav #account-button').tap(),account,'tablet account',input);
        await closeAndCheck(page,account,()=>account.locator('.modal-close-btn').tap(),before,input);
        if(engine==='chromium'&&width===820){
            const cdp=await c.context.newCDPSession(page);
            await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1.25});
            await page.waitForFunction(()=>visualViewport.scale>1.2);
            // Actual keyboard activation of the account button avoids panning the
            // magnified viewport merely to reach the button at its lower edge.
            await page.locator('#left-nav #account-button').evaluate(el=>el.focus({preventScroll:true}));
            const zoomed=await snapshot(page);
            await page.keyboard.press('Enter');await account.waitFor();await page.waitForTimeout(170);
            const after=await snapshot(page);assertUnshifted(zoomed,after,'pinch zoom account');
            assert.ok(after.visualScale>1.2);
            await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
            await account.locator('.modal-close-btn').tap();await account.waitFor({state:'hidden'});
            await page.waitForFunction(()=>!history.state?.nyaitterModal);
            await cdp.detach();
        }
        await page.evaluate(()=>window.scrollTo(0,400));await page.waitForTimeout(160);
        const post=page.locator('#post-modal');
        const prev=await openAndCheck(page,()=>page.locator('#nav-menu-top .nav-item-post').tap(),post,'tablet composer',input);
        if(engine==='chromium'){
            const cdp=await c.context.newCDPSession(page);
            await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:12,y:500}]});
            for(let y=480;y>=280;y-=40)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:12,y}]});
            await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
            await page.waitForTimeout(180);
            assertUnshifted(prev,await snapshot(page),'tablet composer touch drag');
            await cdp.detach();
        }
        await closeAndCheck(page,post,()=>page.keyboard.press('Escape'),prev,input);
        assert.deepEqual(c.errors,[]);
    });
    for(const screen of ['search','notifications'])test(`${engine}: ${screen} filter shares the same scroll lock and sticky geometry`,{timeout:90000},async t=>{
        const posts=makePosts(45);const notifications=Array.from({length:40},(_,i)=>({id:i+1,type:'admin_notice',message:'Fixture notice '+i,created_at:'2027-01-01T00:00:00Z',read:true,clicked:true}));
        const c=await openClient({engine,mobile:false,width:1280,height:760,posts,initialHash:screen==='search'?'#search/test':'#notifications',onApi:async({api,json})=>{
            if(api==='/posts/search'){await json({posts,context:{users:[{id:17,name:'Viewer'}]},has_more:false});return true;}
            if(api==='/notifications'){await json({notifications,has_more:false});return true;}
            return false;
        }});t.after(c.close);
        const {page}=c;
        const search=screen==='search';
        await page.locator(search?'#search-results-content .post':'.notification-item').nth(9).waitFor();
        await page.evaluate(()=>window.scrollTo(0,230));await page.waitForTimeout(160);
        const modal=page.locator(search?'.advanced-search-overlay':'.notification-filter-overlay');
        const before=await openAndCheck(page,()=>page.locator(search?'.advanced-search-button':'#notification-filter-btn').click(),modal,screen+' filter');
        if(search){
            await modal.locator('[data-add="keywords"]').click();
            const nested=page.locator('.advanced-search-editor-overlay');await nested.waitFor();
            assertUnshifted(before,await snapshot(page),'nested search editor');
            await nested.locator('[data-editor-close]').click();await nested.waitFor({state:'hidden'});
            assertUnshifted(before,await snapshot(page),'search parent retained after closing editor');
        }
        await closeAndCheck(page,modal,()=>modal.locator(search?'.advanced-search-close':'.notification-filter-close').click(),before);
        assert.deepEqual(c.errors,[]);
    });
}
