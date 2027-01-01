import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient,makePosts} from './support/client-harness.mjs';
for (const engine of ['chromium','webkit']) test(`${engine}: header and same activity tab use explicit smooth-to-top ownership`,{
    timeout:90000,skip:engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH,
},async t=>{
    const original=makePosts(40,{startId:100});
    let quoteReads=0;
    const c=await openClient({engine,mobile:true,reducedMotion:'no-preference',posts:original,onApi:async({api,json})=>{
        if(api==='/posts/100/activity')return json({is_author:true,counts:{quotes:40,reposts:0,likes:0},impressions:{}}),true;
        if(api==='/posts/100/quotes'){quoteReads++;return json({quotes:original}),true;}
        return false;
    }});
    t.after(c.close);
    const {page}=c;
    const timeline=page.locator('#timeline > .post');
    await timeline.first().waitFor();
    await page.evaluate(()=>{
        window.__smoothWrites=[];
        const oldTo=window.scrollTo;
        window.scrollTo=function(...args){window.__smoothWrites.push({args,y:scrollY});return oldTo.apply(this,args);};
        scrollTo(0,900);
    });
    await page.waitForFunction(()=>scrollY>400);
    const point=await page.locator('#page-header').evaluate(header=>{
        const r=header.getBoundingClientRect();
        for(let x=r.left+5;x<r.right-5;x+=10){
            const y=r.top+r.height/2,el=document.elementFromPoint(x,y);
            if(header.contains(el)&&!el.closest('a,button,input,select,textarea,label,[role="button"],[role="tab"]'))return {x,y};
        }
        return null;
    });
    assert.ok(point,'header must expose ordinary noninteractive space');
    await page.mouse.click(point.x,point.y);
    await page.waitForFunction(()=>scrollY<=1);
    assert.ok(await page.evaluate(()=>window.__smoothWrites.some(w=>w.args[0]?.behavior==='smooth'&&w.args[0]?.top===0&&w.y>0)));
    await page.evaluate(()=>location.hash='#post/100/activity/quotes');
    const tab=page.locator('#post-activity-screen .tab-button[data-tab="quotes"]');
    await tab.waitFor();
    await page.locator('#post-activity-screen .post').first().waitFor();
    await page.evaluate(()=>{window.__smoothWrites=[];scrollTo(0,1000)});
    await page.waitForFunction(()=>scrollY>400);
    const reads=quoteReads;
    await tab.tap();
    await page.waitForFunction(()=>window.__smoothWrites.some(w=>w.args[0]?.behavior==='smooth'&&w.args[0]?.top===0));
    await page.waitForFunction(()=>scrollY<=1);
    for(let i=0;i<40&&quoteReads===reads;i++)await page.waitForTimeout(50);
    assert.ok(quoteReads>reads,'same tab refresh makes a fresh request');
    assert.deepEqual(c.errors,[]);
});
