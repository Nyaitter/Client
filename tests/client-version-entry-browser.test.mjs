import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

for (const engine of ['chromium','webkit']) for(const mode of ['fresh','always-latest']) {
    test(engine + ': '+mode+' startup requests only the tiny bridge, not the raw version policy', async t => {
        if (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH) return t.skip('WebKit executable not configured');
        const assets=[];
        const {page,close,errors} = await openClient({engine,mobile:true,posts:makePosts(2),
            initialLocalStorage: mode==='always-latest'?{'nyaitter-always-latest':'1'}:null,
            // The app may asynchronously check the synthetic repository while this
            // test waits for idle. Serve its valid empty commit list rather than
            // report a WPE CORS error caused solely by the fixture's network block.
            async onExternalRoute({route,url}) {
                if(url.origin!=='https://api.github.com' || url.pathname!=='/repos/fixture/client/commits') return false;
                await route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},body:'[]'});
                return true;
            },
            transformAsset(file,body){assets.push(file);return body;}});
        t.after(close);
        // Test both initial states in independent documents: reloading can abort
        // unrelated translation/API reads and be reported as a WPE page error.
        await page.waitForFunction(()=>document.documentElement.dataset.guestAccess==='ready'
                && document.body?.dataset.activeScreen==='main-screen'
                && document.getElementById('loading-overlay')?.classList.contains('hidden')
                && !document.getElementById('main-screen')?.classList.contains('hidden'));
        await page.locator('#timeline > .post').first().waitFor();
        await page.waitForLoadState('networkidle');
        assert.equal(await page.evaluate(()=>localStorage.getItem('nyaitter-always-latest')), mode==='always-latest'?'1':null);
        assert.deepEqual(errors,[]);
        assert.equal(assets.filter(path=>path==='client-version-entry.js').length,1);
        assert.ok(!assets.includes('client-version-policy.js'), JSON.stringify(assets));
        assert.match(await page.locator('#client-version-bridge').getAttribute('src'),/^\.\/client-version-entry\.js\?v=[a-f0-9]{16}$/);
        assert.equal(await page.locator('#client-version-bridge').count(),1);
    });
}
