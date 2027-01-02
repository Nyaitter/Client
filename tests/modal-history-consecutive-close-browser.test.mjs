import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];
for (const engine of engines) {
    test(`${engine}: closing nested advanced search sheets before history catches up is uninterrupted`, { timeout:60_000 }, async t => {
        const client = await openClient({engine,initialHash:'#search/'+encodeURIComponent('猫 犬')});
        t.after(client.close);
        const {page}=client;
        const open=page.locator('.advanced-search-button');
        const sheet=page.locator('.advanced-search-sheet');
        const editor=page.locator('.advanced-search-editor');
        await open.waitFor();
        const initial=await page.evaluate(()=>({href:location.href, token:history.state?.nyaitterModalToken??null}));
        await open.click();
        await sheet.locator('[data-add="phrase"]').click();
        await editor.waitFor();
        const before=await page.evaluate(()=>{
            const out={token:history.state?.nyaitterModalToken,id:history.state?.nyaitterModal};
            window.__modalPops=[];
            window.addEventListener('popstate',()=>window.__modalPops.push({id:history.state?.nyaitterModal??null, token:history.state?.nyaitterModalToken??null, sheet:Boolean(document.querySelector('.advanced-search-sheet'))}));
            // Same-turn rapid close deterministically preserves the history race
            // instead of relying on driver scheduling around the 100ms delay.
            document.querySelector('.advanced-search-editor [data-editor-close]').click();
            document.querySelector('.advanced-search-sheet .advanced-search-close').click();
            return out;
        });
        await sheet.waitFor({state:'detached'});
        await editor.waitFor({state:'detached'});
        await page.waitForTimeout(450);
        const after=await page.evaluate(()=>({href:location.href,token:history.state?.nyaitterModalToken??null,sheet:Boolean(document.querySelector('.advanced-search-sheet')),pops:window.__modalPops}));
        t.diagnostic(JSON.stringify({initial,before,after}));
        assert.equal(after.href,initial.href);
        assert.equal(after.sheet,false);
        assert.equal(after.token,initial.token);
        assert.ok(after.pops.every(event=>!event.sheet),'a closed sheet must not briefly restore during the drain');
        assert.deepEqual(client.errors,[]);
    });
    test(`${engine}: real Back, Forward, immediate reopen and route replacement keep their meanings`, {timeout:60_000},async t=>{
        const client=await openClient({engine, initialHash:'#search/'+encodeURIComponent('猫 犬'), reducedMotion:'no-preference'});
        t.after(client.close);
        const {page}=client;
        // Removed overlays are temporarily reinserted for their fade-out
        // in this motion-enabled case. The active sheet excludes that
        // intentionally non-interactive visual remnant.
        const open=page.locator('.advanced-search-button');
        const sheet=page.locator('.advanced-search-overlay:not(.modal-animate-leave) .advanced-search-sheet');
        const editor=page.locator('.advanced-search-editor');
        const state=()=>page.evaluate(()=>({href:location.href,token:history.state?.nyaitterModalToken??null,length:history.length}));
        const initial=await state();
        await open.click();
        const parent=await state();
        await sheet.locator('[data-add="phrase"]').click();
        await editor.waitFor();
        const child=await state();
        assert.notEqual(child.token,parent.token);

        // Browser navigation, not an explicit UI close, consumes just one
        // modal entry per Back; the parent remains on its own entry.
        await page.evaluate(()=>history.back());
        await editor.waitFor({state:'detached'});
        await sheet.waitFor();
        assert.equal((await state()).token,parent.token);
        await page.evaluate(()=>history.back());
        await sheet.waitFor({state:'detached'});
        assert.equal((await state()).token,initial.token);
        await page.evaluate(()=>history.forward());
        await sheet.waitFor();
        const forwarded=await state();
        assert.equal(forwarded.token,parent.token);
        assert.equal(forwarded.length,child.length);

        // Reopen before a queued Back starts, using the actual two buttons.
        await page.evaluate(()=>{
            document.querySelector('.advanced-search-overlay:not(.modal-animate-leave) .advanced-search-close').click();
            document.querySelector('.advanced-search-button').click();
        });
        await page.waitForTimeout(320);
        assert.equal((await state()).token,parent.token);
        assert.equal(await sheet.count(),1);
        await sheet.locator('.advanced-search-close').click();
        await page.waitForFunction(token=>(history.state?.nyaitterModalToken??null)===token,initial.token);
        await sheet.waitFor({state:'detached'});

        // A modal-initiated search replaces its own history entry. Back must
        // land on the preceding search route, not resurrect a closed sheet.
        await open.click();
        await sheet.locator('[data-add="phrase"]').click();
        await editor.locator('[data-editor-text]').fill('新しい検索条件');
        await editor.locator('[data-editor-done]').click();
        await editor.waitFor({state:'detached'});
        await page.waitForFunction(()=>history.state?.nyaitterModal==='advanced-search');
        await sheet.locator('[data-action="search"]').click();
        await page.waitForFunction(href=>location.href!==href,initial.href);
        await sheet.waitFor({state:'detached'});
        await page.evaluate(()=>history.back());
        await page.waitForFunction(href=>location.href===href,initial.href);
        await open.waitFor();
        assert.equal(await sheet.count(),0);
        await page.locator('.advanced-search-sheet').waitFor({state:'detached'});
        assert.equal((await state()).token,initial.token);
        assert.deepEqual(client.errors,[]);
    });

}
