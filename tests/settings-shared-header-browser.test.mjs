import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];
const box = async locator => {
    const rect = await locator.boundingBox();
    assert.ok(rect, 'control must have a visible layout box');
    return rect;
};
function sameBox(before, after, label) {
    for (const key of ['x','y','width','height']) assert.ok(
        Math.abs(before[key]-after[key])<=1,
        label+' '+key+': '+before[key]+' -> '+after[key],
    );
}

async function openAccount(page, mobile) {
    const avatar = page.locator(mobile ? '#page-header > #account-button' : '#left-nav #account-button');
    await avatar.click();
    if (mobile) {
        const drawer = page.locator('#mobile-sidebar-overlay');
        await drawer.waitFor();
        await drawer.locator('.mobile-sidebar-account-button').click();
    }
    const modal=page.locator('#account-switcher-modal');
    await modal.waitFor();
    await modal.locator('.modal-close-btn').click();
    await modal.waitFor({state:'hidden'});
    // Modal history removes its entry asynchronously; do not start another
    // navigation until that existing close operation has finished.
    await page.waitForFunction(()=>!history.state?.nyaitterModal);
}

for(const engine of engines) for(const theme of ['light','dark']){
    test(`${engine} ${theme}: mobile settings avatar, title and search stay in place through nested navigation`,{timeout:60000},async t=>{
        const client=await openClient({engine,mobile:true,width:390,height:844,theme,initialHash:'#settings'});
        t.after(client.close);
        const {page}=client;
        const search=page.locator('#settings-search-input');
        const avatar=page.locator('#page-header > #account-button');
        const root=page.locator('#settings-screen');
        const results=page.locator('#settings-search-results');
        const title=page.locator('#page-title');
        const back=page.locator('#settings-back-btn');
        await search.waitFor();
        await avatar.waitFor();
        await page.locator('[data-settings-panel="overview"]').waitFor();
        const expected={search:await box(search),avatar:await box(avatar),title:await box(title)};
        const expectedTitle=await title.textContent();
        assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
        const palette=await search.evaluate(el=>getComputedStyle(el).backgroundColor);
        t.diagnostic(JSON.stringify({theme,palette,geometry:expected}));
        async function assertHeader(group){
            await page.locator('[data-settings-panel="'+group+'"]').waitFor();
            assert.equal(await root.getAttribute('data-settings-group'),group);
            assert.deepEqual({search:await search.isVisible(),avatar:await avatar.isVisible()},{search:true,avatar:true},group);
            assert.equal(await title.textContent(),expectedTitle);
            assert.equal(await page.locator('#account-button').count(),1);
            assert.equal(await page.locator('#settings-search-input').count(),1);
            sameBox(expected.search,await box(search),group+' search');
            sameBox(expected.avatar,await box(avatar),group+' avatar');
            sameBox(expected.title,await box(title),group+' title');
            assert.equal(await search.evaluate(el=>getComputedStyle(el).backgroundColor),palette);
            assert.equal(await back.isVisible(),group!=='overview');
        }
        await page.locator('[data-settings-panel="overview"] a[href="#settings/cat-account"]').click();
        await assertHeader('cat-account');
        assert.equal(await page.locator('#settings-group-title').textContent(),'アカウント');
        await page.locator('[data-settings-panel="cat-account"] a[href="#settings/account"]').click();
        await assertHeader('account');
        await back.click();
        await assertHeader('cat-account');

        // The search is the same cross-category discovery component even in a child panel.
        await search.fill('絵文字のフォント');
        const match=results.locator('[data-settings-destination="fonts"][data-settings-target="setting-emoji-kind"]');
        await match.waitFor();
        const resultTop=await box(match);
        assert.ok(resultTop.y>=expected.search.y+expected.search.height-1);
        await match.click();
        await assertHeader('fonts');
        assert.ok(await page.locator('#setting-emoji-kind').evaluate(el=>document.activeElement===el));
        assert.ok(await results.isHidden());
        // A retained nonempty query is usable again without the user having to edit it.
        await search.click();
        await match.waitFor();
        await search.fill('存在しない設定フィクスチャ');
        assert.ok(await results.isVisible());
        assert.equal(await results.locator('a').count(),0);
        await search.fill('');
        await results.waitFor({state:'hidden'});
        await back.click();
        await assertHeader('cat-account');
        await back.click();
        await assertHeader('overview');
        // Opening the shared avatar still follows the existing mobile drawer
        // and account switcher, including their independent history entries.
        await page.locator('[data-settings-panel="overview"] a[href="#settings/cat-account"]').click();
        await assertHeader('cat-account');
        await openAccount(page,true);
        await assertHeader('cat-account');
        assert.deepEqual(client.errors,[]);
    });
    test(`${engine} ${theme}: desktop keeps shared discovery and existing account access in nested settings`,{timeout:60000},async t=>{
        const client=await openClient({engine,mobile:false,width:1366,height:900,theme,initialHash:'#settings'});
        t.after(client.close);
        const {page}=client;
        const search=page.locator('#settings-search-input'),avatar=page.locator('#left-nav #account-button');
        await search.waitFor();await avatar.waitFor();
        const expected={search:await box(search),avatar:await box(avatar)};
        assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
        t.diagnostic(JSON.stringify({theme,palette:await search.evaluate(el=>getComputedStyle(el).backgroundColor),geometry:expected}));
        const root=page.locator('#settings-screen');
        const authGroup=page.locator('.settings-group-list [data-settings-group="account"]');
        await authGroup.click();
        await page.locator('[data-settings-panel="account"]').waitFor();
        assert.equal(await root.getAttribute('data-settings-group'),'account');
        assert.deepEqual({search:await search.isVisible(),avatar:await avatar.isVisible()},{search:true,avatar:true});
        sameBox(expected.search,await box(search),'desktop search');
        sameBox(expected.avatar,await box(avatar),'desktop account');
        await openAccount(page,false);
        await search.fill('絵文字のフォント');
        const result=page.locator('#settings-search-results [data-settings-target="setting-emoji-kind"]');
        await result.waitFor();
        await result.click();
        assert.ok(await page.locator('[data-settings-panel="fonts"]').isVisible());
        assert.ok(await page.locator('#setting-emoji-kind').evaluate(el=>document.activeElement===el));
        assert.ok(await search.isVisible());
        assert.ok(await page.locator('#settings-search-results').isHidden());
        await page.locator('#settings-back-btn').click();
        await page.waitForFunction(()=>document.querySelector('#settings-screen')?.dataset.settingsGroup==='overview');
        assert.ok(await search.isVisible());
        assert.ok(await avatar.isVisible());
        assert.deepEqual(client.errors,[]);
    });
}
