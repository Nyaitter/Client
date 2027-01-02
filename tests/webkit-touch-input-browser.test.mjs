import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts, openNewPostComposer } from './support/client-harness.mjs';

test('touch WebKit editable controls are already 16px on search, settings and post surfaces', {
    skip: !process.env.NYAITTER_WEBKIT_PATH, timeout: 90000,
}, async t => {
    const c = await openClient({engine:'webkit', mobile:true, width:390, height:844, posts:makePosts(3), initialHash:'#search/synthetic'});
    t.after(c.close);
    const {page} = c;
    async function check(field) {
        await field.waitFor({state:'visible'});
        const before = await field.evaluate(e => ({
            font: parseFloat(getComputedStyle(e).fontSize),
            scale: visualViewport.scale,
            width: document.documentElement.clientWidth,
            rect: e.getBoundingClientRect().toJSON(),
        }));
        assert.ok(before.font >= 16, JSON.stringify(before));
        await field.tap();
        assert.equal(await field.evaluate(e=>document.activeElement===e), true);
        const after=await field.evaluate(e=>({font:parseFloat(getComputedStyle(e).fontSize),scale:visualViewport.scale,width:document.documentElement.clientWidth}));
        assert.deepEqual(after,{font:before.font,scale:before.scale,width:before.width});
        assert.ok(before.rect.left>=-1 && before.rect.right<=before.width+1,JSON.stringify(before));
    }
    await check(page.locator('#search-input:visible'));
    await page.evaluate(()=>location.hash='#settings');
    const settingsSearch=page.locator('#settings-search-results').locator('xpath=..').locator('input').first();
    await settingsSearch.waitFor({state:'visible'});
    await check(settingsSearch);
    await page.evaluate(()=>location.hash='#');
    await page.locator('#timeline .post').first().waitFor();
    const modal=await openNewPostComposer(page);
    const editor=modal.locator('#post-content');
    await check(editor);
    await editor.fill('テスト投稿');
    const submit=modal.locator('#post-submit-button');
    await submit.waitFor({state:'visible'});
    const box=await submit.boundingBox();
    assert.ok(box.x>=0&&box.x+box.width<=390.5,JSON.stringify(box));
    const viewport=await page.locator('meta[name=viewport]').getAttribute('content');
    assert.ok(!/maximum-scale|user-scalable/i.test(viewport));
    assert.deepEqual(c.errors,[]);
});
