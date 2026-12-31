import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const cases=[{width:320,height:740,mobile:true,theme:'light'},{width:1280,height:720,mobile:false,theme:'dark'}];
for(const options of cases)test(`white accent foreground and one-row scrollable tabs (${options.width}/${options.theme})`,{timeout:60000},async t=>{
    const client=await openClient({...options,posts:makePosts(2),initialHash:'#search/test',onApi:async({api,json})=>{
        if(api==='/auth/me'){await json({user:{id:17,name:'Viewer',handle_id:'viewer',settings:{theme:options.theme,color_theme:'custom',custom_colors:{primary_color:'#80e0d0',primary_hover_color:'#70cfc0'}}}});return true;}
        return false;
    }});
    t.after(client.close);
    const {page,errors}=client;
    await page.locator('.advanced-search-button').waitFor();
    await page.locator('.advanced-search-button').click();
    const main=page.locator('.advanced-search-overlay button[data-action="search"]');
    await main.waitFor();
    const read=el=>({color:getComputedStyle(el).color,background:getComputedStyle(el).backgroundColor});
    assert.deepEqual(await main.evaluate(read),{color:'rgb(255, 255, 255)',background:'rgb(128, 224, 208)'});
    await page.locator('.advanced-search-overlay [data-add="keywords"]').click();
    const done=page.locator('.advanced-search-editor-overlay [data-editor-done]');
    await done.waitFor();
    assert.equal(await done.isDisabled(),true);
    assert.notEqual((await done.evaluate(read)).background,"rgb(128, 224, 208)");
    await page.locator(".advanced-search-editor-overlay [data-editor-text]").fill("fixture");
    assert.equal(await done.isEnabled(),true);
    await page.waitForFunction(()=>getComputedStyle(document.querySelector(".advanced-search-editor-overlay [data-editor-done]")).backgroundColor==="rgb(128, 224, 208)");
    const editStyle=await done.evaluate(read);
    assert.equal(editStyle.color,'rgb(255, 255, 255)');
    assert.equal(editStyle.background,'rgb(128, 224, 208)');
    await page.locator('.advanced-search-editor-overlay [data-editor-close]').click();
    await page.locator('.advanced-search-close').click();
    await page.evaluate(()=>location.hash='#settings/menu');
    const tabs=page.locator('.side-menu-outlet-tabs');
    await tabs.waitFor();
    const check=()=>tabs.evaluate(el=>({wrap:getComputedStyle(el).flexWrap,overflow:getComputedStyle(el).overflowX,width:el.clientWidth,scroll:el.scrollWidth,buttons:[...el.querySelectorAll('button')].map(x=>({y:x.offsetTop,w:x.clientWidth,sw:x.scrollWidth}))}));
    if(options.mobile){
        const names=await page.locator('.side-menu-item .side-menu-name').evaluateAll(items=>items.filter(el=>el.getClientRects().length).map(el=>({text:el.textContent,width:el.clientWidth,scroll:el.scrollWidth,wrap:getComputedStyle(el).whiteSpace})));
        assert.ok(names.length>0);
        assert.ok(names.every(el=>el.width>=el.scroll-1 && el.wrap==='normal'),JSON.stringify(names));
    }
    let state=await check();
    assert.equal(state.wrap,'nowrap');
    assert.equal(state.overflow,'auto');
    assert.equal(new Set(state.buttons.map(x=>x.y)).size,1);
    assert.ok(state.buttons.every(x=>x.w>=x.sw-1));
    await tabs.evaluate(el=>{el.querySelector('[data-outlet="pc"]').textContent='PC and tablet navigation customization';el.querySelector('[data-outlet="mobile"]').textContent='Mobile navigation customization settings';});
    state=await check();
    assert.equal(new Set(state.buttons.map(x=>x.y)).size,1);
    assert.ok(state.buttons.every(x=>x.w>=x.sw-1));
    if(options.mobile){
        assert.ok(state.scroll>state.width);
        await tabs.evaluate(el=>el.scrollLeft=el.scrollWidth);
        assert.ok(await tabs.evaluate(el=>el.scrollLeft)>0);
        await tabs.locator('[data-outlet="mobile"]').click();
        assert.equal(await tabs.locator('[data-outlet="mobile"]').getAttribute('aria-selected'),'true');
        assert.equal(await page.locator('#side-menu-mobile-bar').isVisible(),true);
    }
    assert.deepEqual(errors,[]);
});
