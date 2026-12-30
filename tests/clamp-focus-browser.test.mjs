import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const author={id:17,name:'Fixture',handle_id:'fixture'};
const lines=Array.from({length:17},(_,i)=>'Line '+(i+1)).join('\n');
const post={id:100,userid:17,author,content:'https://example.com/visible\n'+lines+'\nhttps://example.com/hidden',created_at:'2026-12-30T00:00:00Z'};
for(const engine of ['chromium','webkit'])test(`keyboard focus reveals a clipped link without losing focus (${engine})`,{timeout:45000,skip:engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH},async t=>{
    const c=await openClient({engine,mobile:true,posts:[post]});t.after(c.close);
    const p=c.page,content=p.locator('#timeline > .post > .post-main > .post-body > .post-content'),button=p.locator('#timeline > .post > .post-main > .post-clamp-toggle');
    const visible=content.locator('a[href="https://example.com/visible"]'),hidden=content.locator('a[href="https://example.com/hidden"]');
    await button.waitFor({state:'visible'});
    const clipped=await hidden.evaluate(el=>el.getBoundingClientRect().bottom>el.closest('[data-post-size-target]').getBoundingClientRect().bottom+1);
    assert.equal(clipped,true);
    await visible.focus();
    assert.equal(await button.getAttribute('aria-expanded'),'false','visible links do not expand');
    await p.keyboard.press('Tab');
    await p.waitForFunction(()=>document.activeElement?.getAttribute('href')==='https://example.com/hidden');
    await p.waitForFunction(()=>document.querySelector('#timeline > .post > .post-main > .post-clamp-toggle')?.getAttribute('aria-expanded')==='true');
    assert.equal(await hidden.evaluate(el=>{const r=el.getBoundingClientRect(),c=el.closest('[data-post-size-target]').getBoundingClientRect();return r.bottom<=c.bottom+1&&r.top>=c.top-1;}),true);
    assert.equal(await hidden.evaluate(el=>el===document.activeElement),true);
    assert.deepEqual(c.errors,[]);
});
