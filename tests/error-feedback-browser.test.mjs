import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';
import { readZipEntries } from '../js/utils/zip.js';

const secret = 'private-DM_bearer_token_fixture_75931';
const activeToast = '.nyaitter-toast.is-error.is-visible:not(.is-leaving)';
async function downloadReport(page, { fallback = false } = {}) {
    const downloading = page.waitForEvent('download');
    await page.locator('#mainjs-error-save').click();
    if (!fallback) {
        const normal = page.locator('#debug-export');
        await normal.waitFor();
        await normal.locator('a[download]').click();
        await normal.waitFor({state:'hidden'});
    }
    const download = await downloading;
    assert.match(download.suggestedFilename(), /^Nyaitter_Debug_.*\.zip$/);
    const raw = await readFile(await download.path());
    assert.ok(!raw.includes(Buffer.from(secret)), 'diagnostic ZIP must not export exception, content, URL or credentials');
    const entries = new Map((await readZipEntries(raw)).map(entry => [entry.name, Buffer.from(entry.data)]));
    assert.ok(entries.has('console.json') && entries.has('settings.json') && entries.has('diagnostics.json'));
    const report = entries.get('diagnostics.json').toString();
    assert.ok(!report.includes('http://127.0.0.1'), 'diagnostic file must not include page URLs');
    assert.ok(!entries.get('console.json').toString().includes('http://127.0.0.1'));
    return JSON.parse(report);
}

for (const engine of ['chromium','webkit']) {
    test(engine + ': unexpected error/rejection show one actionable toast and safe local report, not a blocking overlay', async t => {
        if (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH) return t.skip('WebKit executable not configured');
        const {page,close} = await openClient({engine,mobile:true,width:320,height:640,theme:'dark', accountSettings:{toast_duration:30}, posts:makePosts(4)});
        t.after(close);
        await page.locator('#timeline > .post').first().waitFor();
        const before = await page.locator('#timeline > .post').count();
        await page.evaluate(secret => {
            localStorage.setItem('secret-fixture',secret);
            sessionStorage.setItem('secret-fixture',secret);
            document.cookie = 'private=' + secret;
            history.replaceState(history.state,'','?debug=' + secret + location.hash);
            // Real error events from JS execution; a single action failing repeatedly
            // must not create a stack of blocking overlays or duplicate notices.
            const err = () => { throw new TypeError(secret); };
            for (let i=0;i<5;i++) setTimeout(err,0);
            setTimeout(() => Promise.reject(new Error(secret)),0);
        },secret);
        const toast=page.locator(activeToast);
        await toast.waitFor();
        assert.equal(await toast.count(),1);
        assert.equal(await page.locator('#mainjs-error-dialog').isVisible(),false);
        assert.equal(await page.locator('#mainjs-error-overlay').count(),0);
        assert.equal(await page.locator('#timeline > .post').count(),before);
        // Clicking the existing common toast content is the actual user entry point.
        await toast.locator('.nyaitter-toast-content').click();
        const dialog=page.locator('#mainjs-error-dialog');
        await dialog.waitFor();
        const bounds=await dialog.evaluate(el=>({x:el.getBoundingClientRect().x,right:el.getBoundingClientRect().right,
            close:el.querySelector('header button').getBoundingClientRect().x,
            title:el.querySelector('h2').getBoundingClientRect().x,
            color:getComputedStyle(el).color,bg:getComputedStyle(el).backgroundColor}));
        assert.ok(bounds.x>=0&&bounds.right<=320&&bounds.close>bounds.title,JSON.stringify(bounds));
        assert.ok(!((await dialog.innerText()).includes(secret)));
        const report=await downloadReport(page);
        assert.equal(report.format,1);
        assert.equal(await dialog.locator('[data-i18n="error.app.debug_privacy"]').count(),0);
        assert.match(report.build,/^[a-f0-9]{16}$/);
        assert.ok(report.incidents.some(e=>e.code==='error'&&e.type==='TypeError'&&e.count===5),JSON.stringify(report));
        assert.ok(report.incidents.some(e=>e.code==='rejection'),JSON.stringify(report));
        assert.ok(report.incidents.every(e=>Array.isArray(e.frames)&&e.time&&e.message));
        assert.equal(report.environment.touch,await page.evaluate(()=>navigator.maxTouchPoints>0));
        await page.locator('#mainjs-error-close').click();
        await dialog.waitFor({state:'hidden'});
        assert.equal(await page.locator('#timeline > .post').count(),before);

        // Exhausted stale-chunk recovery must still surface a recoverable
        // actual dynamic import failure without navigating away.
        const sequence = await page.evaluate(()=>{
            const boot=document.getElementById('boot-module').src;
            sessionStorage.setItem('nyaitter_stale_chunk_reloaded',/dist\/([^/]+)/.exec(boot)[1]);
            const marker=window.__errorFixtureMarker=performance.now();
            void import(new URL('missing-error-fixture.ABCDEFG2.js',boot).href);
            return marker;
        });
        await page.locator(activeToast).waitFor();
        assert.equal(await page.evaluate(()=>window.__errorFixtureMarker),sequence);
        // Keyboard-only activation of toast content; Escape closes only the
        // modal rather than triggering the underlying application handlers.
        await page.locator(activeToast+' .nyaitter-toast-content').focus();
        await page.keyboard.press('Enter');
        await dialog.waitFor();
        const second=await downloadReport(page);
        assert.ok(second.incidents.some(e=>e.code==='chunk'),JSON.stringify(second));
        if(engine==='chromium') assert.ok(second.incidents.some(e=>e.chunkHash==='ABCDEFG2'),JSON.stringify(second));
        await page.keyboard.press('Escape');
        await dialog.waitFor({state:'hidden'});
        assert.equal(await page.locator('#timeline > .post').count(),before);
    });

    test(engine + ': the toast chunk can itself fail without trapping the app or losing error diagnostics', async t=>{
        if (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH) return t.skip('WebKit executable not configured');
        const {page,close} = await openClient({engine,mobile:true,accountSettings:{toast_duration:30},posts:makePosts(3),transformAsset(file,body){
            if (/^dist\/[a-f0-9]{16}\/appFeedback\.[A-Z0-9]{8}\.js$/.test(file)) return "import './missing-feedback-dependency.js';";
            return body;
        }});
        t.after(close);
        await page.locator('#timeline > .post').first().waitFor();
        await page.evaluate(secret=>setTimeout(()=>{throw new Error(secret);},0),secret);
        await page.locator('#boot-error-toast').waitFor();
        assert.equal(await page.locator('#mainjs-error-dialog').isVisible(),false);
        assert.equal(await page.locator('#loading-overlay').isVisible(),false);
        await page.locator('#boot-error-toast').click();
        await page.locator('#mainjs-error-dialog').waitFor();
        const report=await downloadReport(page);
        assert.ok(report.incidents.some(e=>e.code==='error'));
        await page.locator('#mainjs-error-close').click();
        await page.locator('#mainjs-error-dialog').waitFor({state:'hidden'});
        assert.equal(await page.locator('#timeline > .post').count(),3);
    });

    test(engine + ': missing full debug exporter still downloads the standard ZIP', async t=>{
        if (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH) return t.skip('WebKit executable not configured');
        const {page,close} = await openClient({engine,mobile:true,accountSettings:{toast_duration:30},posts:makePosts(3),transformAsset(file,body){
            if (/^dist\/[a-f0-9]{16}\/debugExport\.[A-Z0-9]{8}\.js$/.test(file)) return "import './missing-debug-export-dependency.js';";
            return body;
        }});
        t.after(close);
        await page.locator('#timeline > .post').first().waitFor();
        await page.evaluate(value=>setTimeout(()=>{throw new Error(value);},0),secret);
        await page.locator(activeToast+' .nyaitter-toast-content').click();
        await page.locator('#mainjs-error-dialog').waitFor();
        const report=await downloadReport(page,{fallback:true});
        assert.equal(report.format,1);
        assert.ok(report.incidents.some(e=>e.code==='error'));
    });

    test(engine + ': missing startup chunk provides retry and dismissible downloadable diagnostics', async t=>{
        if (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH) return t.skip('WebKit executable not configured');
        const {page,close} = await openClient({engine,mobile:true,width:320,height:640,transformAsset(file,body){
            if (/^dist\/[a-f0-9]{16}\/startup\.js$/.test(file)) return "import './missing-startup-dependency.js';";
            return body;
        }});
        t.after(close);
        await page.locator('#boot-error-details').waitFor();
        assert.ok(await page.locator('#boot-retry-btn').isVisible());
        assert.equal(await page.locator('#loading-overlay .spinner').isVisible(),false);
        assert.equal(await page.locator('#mainjs-error-dialog').isVisible(),false);
        await page.locator('#boot-error-details').click();
        await page.locator('#mainjs-error-dialog').waitFor();
        const report=await downloadReport(page,{fallback:true});
        assert.equal(report.format,1);
        assert.ok(report.incidents.some(e=>e.code==='startup'));
        await page.locator('#mainjs-error-close').click();
        await page.locator('#mainjs-error-dialog').waitFor({state:'hidden'});
        assert.ok(await page.locator('#boot-retry-btn').isVisible());
        const navigating=page.waitForEvent('framenavigated');
        await page.locator('#boot-retry-btn').click();
        await navigating;
        await page.locator('#boot-error-details').waitFor();
    });
}
