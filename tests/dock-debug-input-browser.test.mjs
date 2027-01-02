import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';
import { readZipEntries } from '../js/utils/zip.js';

for(const engine of ['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])]) test(engine+' debug ZIP diagnoses dock hit blockers without exposing links or content',{timeout:90000},async t=>{
    const c=await openClient({engine,mobile:true,width:360,height:726,posts:makePosts(30)});
    t.after(c.close);
    const {page}=c;
    await page.locator('#timeline .post').first().waitFor();
    await page.evaluate(()=>scrollTo(0,1230));
    const secret='private-link-and-content-fixture-98765';
    await page.locator('#nav-menu-top > a[href="#explore"]').evaluate((a,s)=>{a.dataset.privateValue=s;a.href='#'+s;},secret);
    async function report(){
        const download=page.waitForEvent('download');
        await page.keyboard.press('Alt+d');
        const dialog=page.locator('#debug-export');await dialog.waitFor();
        await dialog.locator('a[download]').click();
        await dialog.waitFor({state:'hidden'});
        const zip=await readFile(await (await download).path());
        const entries=new Map((await readZipEntries(zip)).map(entry=>[entry.name,Buffer.from(entry.data)]));
        assert.ok(!entries.get('diagnostics.json').toString().includes(secret));
        assert.ok(!entries.get('diagnostics.json').toString().includes('http://127.0.0.1'));
        return JSON.parse(entries.get('diagnostics.json')).dockInput;
    }
    const normal=await report();
    assert.equal(normal.inert,false);
    t.diagnostic(JSON.stringify(normal));
    assert.ok(normal.items.length>=5);
    assert.ok(normal.items.every(item=>item.hit==='item'&&item.pointerEvents==='auto'));
    await page.locator('#left-nav').evaluate(nav=>nav.inert=true);
    const blocked=await report();
    assert.equal(blocked.inert,true);
    assert.ok(blocked.items.every(item=>item.inert&&item.hit!=='item'));
    await page.locator('#left-nav').evaluate(nav=>nav.inert=false);
    assert.deepEqual(c.errors,[]);
});
