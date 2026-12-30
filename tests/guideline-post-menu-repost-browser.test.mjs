import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient,makePosts} from './support/client-harness.mjs';
test('keyboard post menus close immediately and reopen in a short viewport',{timeout:60000},async t=>{
 const posts=makePosts(3);posts[0].userid=18;posts[0].author={id:18,name:'Other',handle_id:'other'};
 const c=await openClient({posts,mobile:true,width:580,height:320,reducedMotion:'no-preference'});t.after(c.close);
 const {page,errors}=c;
 const post=page.locator('#timeline > .post').first();
 const trigger=post.locator('.post-menu-btn');
 const menu=post.locator('.post-header > .post-menu');
 await trigger.waitFor();await trigger.focus();await trigger.press('Enter');await menu.waitFor({state:'visible'});
 assert.equal(await trigger.getAttribute('aria-expanded'),'true');
 assert.equal(await menu.evaluate(el=>el.contains(document.activeElement)),true);
 const bounds=await menu.evaluate(el=>({height:el.clientHeight,content:el.scrollHeight,overflow:getComputedStyle(el).overflowY,top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom}));
 assert.equal(bounds.overflow,'auto');assert.ok(bounds.top>=0&&bounds.bottom<=320.5);
 if(bounds.content>bounds.height){await menu.evaluate(el=>{el.scrollTop=el.scrollHeight});assert.ok(await menu.evaluate(el=>el.scrollTop)>0);}
 await page.keyboard.press('Escape');
 assert.equal(await trigger.getAttribute('aria-expanded'),'false');assert.ok(await trigger.evaluate(el=>document.activeElement===el));
 assert.equal(await menu.evaluate(el=>el.inert),true);
 await trigger.press('Enter');assert.equal(await trigger.getAttribute('aria-expanded'),'true');assert.equal(await menu.evaluate(el=>el.inert),false);
 await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('.post-menu.is-visible'));
 assert.deepEqual(errors,[]);
});
test('repost pending is local, duplicate is blocked and result clears state',{timeout:60000},async t=>{
 const posts=makePosts(3);let requests=0,fail=false;let resolve;
 let started;let requestStart=new Promise(r=>started=r);let gate=new Promise(r=>resolve=r);
 const c=await openClient({posts,onApi:async({api,route,json})=>{
   if(api==='/posts'&&route.request().method()==='POST'){requests++;started();await gate;if(fail){await route.fulfill({status:500,json:{error:'fixture'}});}else await json({success:true,queued:true});return true;}
   return false;
 }});t.after(c.close);t.after(()=>resolve());
 const {page,errors}=c;
 const first=page.locator('#timeline > .post').first().locator('.repost-button'),second=page.locator('#timeline > .post').nth(1).locator('.repost-button');
 await first.waitFor();await first.click();await page.locator('.post-menu.is-visible .repost-btn').click();
 await page.waitForFunction(()=>document.querySelector('.repost-button[data-repost-pending]'));
 assert.equal(await first.getAttribute('aria-busy'),'true');assert.equal(await second.getAttribute('aria-busy'),null);
 assert.ok(await page.locator('#loading-overlay').isHidden());
 await requestStart;
 const box=await first.boundingBox();await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
 assert.equal(await page.locator('.post-menu.is-visible .repost-btn').count(),0);
 await second.click();assert.equal(await page.locator('.post-menu.is-visible .repost-btn').count(),1);
 await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('.post-menu.is-visible'));
 assert.equal(requests,1);resolve();
 await page.waitForFunction(()=>!document.querySelector('.repost-button[data-repost-pending]'));
 assert.equal(await first.getAttribute('aria-busy'),null);assert.equal(await first.getAttribute('aria-disabled'),null);
 fail=true;requestStart=new Promise(r=>started=r);gate=new Promise(r=>resolve=r);
 await first.click();await page.locator('.post-menu.is-visible .repost-btn').click();
 await page.waitForFunction(()=>document.querySelector('.repost-button[data-repost-pending]'));
 await requestStart;resolve();await page.waitForFunction(()=>!document.querySelector('.repost-button[data-repost-pending]'));
 assert.equal(requests,2);assert.ok(await page.locator('#loading-overlay').isHidden());assert.deepEqual(errors,[]);
});
