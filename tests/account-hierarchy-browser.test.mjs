import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';
import { accountHierarchyRows, accountParentId } from '../js/utils/accountHierarchy.js';
const parent=(id)=>({id,name:'Parent '+id,handle_id:'parent'+id,settings:{theme:'light'},imposter_parent_id:null});
const child=(id,owner)=>({id,name:'長いインポスターの名前'.repeat(5)+id,handle_id:'verylonghandle'.repeat(5),is_imposter:true,automatic_imposter:true,auth_provider:'imposter',imposter_parent_id:owner});
const accounts=[parent(17),parent(18),child(21,18),child(33,null),child(11,17),child(12,17)];
const expected=[17,11,12,18,21,33];
test('hierarchy is stable and orphan/cyclic/invalid parents are not guessed',()=>{
 const malformed=[...accounts,child(41,42),child(42,41),child(43,43),child(44,999),child(45,'17e0'),{...child(46,null),settings:{imposter:{parent_id:17}}}];const before=JSON.stringify(malformed);
 const rows=accountHierarchyRows(malformed);assert.deepEqual(rows.map(r=>r.account.id),[...expected,41,42,43,44,45,46]);assert.deepEqual(rows.filter(r=>r.indented).map(r=>r.account.id),[11,12,21]);assert.equal(accountParentId(malformed.at(-1)),null);assert.equal(JSON.stringify(malformed),before);
});
for (const engine of ['chromium','webkit']) for(const mobile of [true,false]) test(`${engine} ${mobile?'mobile':'desktop'} account parent groups and switches`,{skip:engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH,timeout:60000},async t=>{
 let current=accounts[0], switches=[], listCalls=0;
 const client=await openClient({engine,mobile,width:mobile?320:1280,initialHash:'#settings/account',onApi:async({api,route,json})=>{
  if(api==='/auth/me'){await json({user:{...current,settings:{theme:'light',...(current.imposter_parent_id?{imposter:{parent_id:current.imposter_parent_id}}:{})}}});return true;}
  if(api==='/auth/accounts'){listCalls++;await json({accounts});return true;}
  if(api==='/auth/imposters/11/switch'){switches.push('imposter');current=accounts.find(a=>a.id===11);await json({success:true});return true;}
  if(api==='/auth/accounts/switch'){switches.push('parent');current=accounts.find(a=>a.id===route.request().postDataJSON().user_id);await json({success:true});return true;}
  return false;
 }});t.after(client.close);const {page}=client;
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('nyaitter_accounts')||'[]').length===6);
 await page.evaluate(()=>{const a=JSON.parse(localStorage.getItem('nyaitter_accounts'));for(const x of a)delete x.imposter_parent_id;localStorage.setItem('nyaitter_accounts',JSON.stringify(a));});
 const button=page.locator('#settings-account-switcher-btn'),modal=page.locator('#account-switcher-modal'),rows=modal.locator('.account-switcher-item');const before=listCalls;
 await button.click();await page.waitForFunction(()=>document.querySelectorAll('#account-switcher-modal .account-switcher-item.is-imposter-child').length===3);
 assert.deepEqual(await rows.evaluateAll(els=>els.map(el=>Number(el.dataset.id))),expected);assert.equal(listCalls,before+1);assert.equal(await modal.locator('.account-switcher-add-btn').count(),1);assert.equal(await modal.locator('.switcher-delete-btn').count(),2);
 const geometry=await rows.evaluateAll(els=>els.map(el=>{const box=el.getBoundingClientRect(),icon=el.querySelector('.switcher-user-icon').getBoundingClientRect(),info=el.querySelector('.switcher-user-info');return {id:Number(el.dataset.id),indent:icon.left-box.left,overflow:info.scrollWidth-info.clientWidth,active:el.classList.contains('active'),padding:getComputedStyle(el).paddingInlineStart,rootSize:getComputedStyle(document.documentElement).fontSize};}));
 t.diagnostic(JSON.stringify(geometry));assert.equal(geometry.find(x=>x.active).id,17);assert.ok(geometry.every(x=>x.overflow<=1),JSON.stringify(geometry));assert.ok([11,12,21].every(id=>Math.abs(geometry.find(x=>x.id===id).indent-geometry.find(x=>x.id===17).indent-parseFloat(geometry.find(x=>x.id===17).rootSize))<=1),'each child is exactly one root rem indented');assert.ok(Math.abs(geometry.find(x=>x.id===33).indent-geometry.find(x=>x.id===17).indent)<=1);
 await modal.locator('.modal-close-btn').click();await modal.waitFor({state:'hidden'});await button.click();await rows.first().waitFor();assert.equal(listCalls,before+1,'explicit unknown parent does not trigger refetch');
 await modal.locator('.account-switcher-item[data-id="11"]').click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('nyaitter_accounts')||'[]')[0]?.id===11);await button.click();await modal.locator('.account-switcher-item.active[data-id="11"].is-imposter-child').waitFor();assert.deepEqual(switches,['imposter']);
 await modal.locator('.account-switcher-item[data-id="17"]').click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('nyaitter_accounts')||'[]')[0]?.id===17);assert.deepEqual(switches,['imposter','parent']);assert.deepEqual(client.errors,[]);
});
