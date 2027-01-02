import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];
const peer = {id:18, name:'Peer', handle_id:'peer', follower_count:0, following_count:0, post_count:0, visibility:{posts:'public',followers:'public',following:'public'}};

for (const engine of engines) {
    test(`${engine}: cold post controller honors synchronous menu lifecycle after delayed import`, {timeout:60000}, async t => {
        const c=await openClient({engine, mobile:true, reducedMotion:'no-preference', posts:makePosts(3)});
        t.after(c.close);
        const {page,errors}=c;
        let release,requested;
        const gate=new Promise(resolve=>release=resolve);
        const started=new Promise(resolve=>requested=resolve);
        t.after(release);
        await page.route(/\/postMenu(?:\.[^/]+)?\.js$/,async route=>{
            requested();
            await gate;
            await route.fallback();
        });
        const trigger=page.locator('#timeline > .post').first().locator('.post-menu-btn');
        await trigger.waitFor();
        await trigger.focus();
        await trigger.press('Enter');
        await started;
        assert.equal(await page.locator('.post-menu.is-visible').count(),0);
        // Escape cancels the exact pending opening intent, not the module itself.
        await page.keyboard.press('Escape');
        const response=page.waitForResponse(/\/postMenu(?:\.[^/]+)?\.js$/);
        release();
        await response;
        // Controller registration and menu construction are asynchronous; wait
        // for the original post's menu to exist before testing the cancellation.
        const menu=page.locator('#timeline > .post').first().locator('.post-menu');
        await menu.waitFor({state:'attached'});
        assert.equal(await menu.evaluate(el=>el.classList.contains('is-visible')),false);
        await trigger.press('Enter');
        await menu.waitFor({state:'visible'});
        assert.equal(await trigger.getAttribute('aria-expanded'),'true');
        assert.equal(await menu.evaluate(el=>el.contains(document.activeElement)),true);
        await page.keyboard.press('Escape');
        assert.equal(await trigger.getAttribute('aria-expanded'),'false');
        assert.equal(await menu.evaluate(el=>el.inert),true);
        assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
        // Reopening while the prior close animation is running must cancel it.
        await trigger.press('Enter');
        assert.equal(await menu.evaluate(el=>el.inert),false);
        await page.keyboard.press('Escape');
        await menu.waitFor({state:'hidden'});
        assert.deepEqual(errors,[]);
    });

    test(`${engine}: repost is the first menu producer and Escape/outside close immediately`, {timeout:60000}, async t => {
        const c=await openClient({engine, posts:makePosts(3), reducedMotion:'no-preference'});
        t.after(c.close);
        const {page,errors}=c;
        const trigger=page.locator('#timeline > .post').first().locator('.repost-button');
        await trigger.waitFor();
        await trigger.click();
        const menu=page.locator('.post-menu[role="menu"].is-visible');
        await menu.waitFor();
        await page.keyboard.press('Escape');
        await menu.waitFor({state:'hidden'});
        // Current repost implementation removes on the next outside click;
        // the lazy controller must still handle global dismissal and not
        // block a later post-menu opening.
        const postTrigger=page.locator('#timeline > .post').first().locator('.post-menu-btn');
        await postTrigger.waitFor();
        await postTrigger.click();
        assert.equal(await page.locator('.post-menu[role="menu"]').count(),0);
        await page.locator('.post-menu.nui-menu-surface.is-visible').waitFor();
        await page.keyboard.press('Escape');
        await page.locator('.post-menu.nui-menu-surface.is-visible').waitFor({state:'hidden'});
        assert.deepEqual(errors,[]);
    });

    test(`${engine}: profile menu is the first menu producer and closes from keyboard`, {timeout:60000}, async t => {
        const c=await openClient({engine, initialHash:'#profile/18', reducedMotion:'no-preference',
            onApi:async({api,json})=>{
                if(api==='/users/18')return json({user:peer}),true;
                return false;
            },
        });
        t.after(c.close);
        const {page,errors}=c;
        const trigger=page.locator('.profile-menu-button:visible').first();
        await trigger.waitFor();
        await trigger.tap();
        const menu=page.locator('#profile-menu');
        await menu.waitFor();
        await page.keyboard.press('Escape');
        assert.equal(await menu.evaluate(el=>el.inert),true);
        await menu.waitFor({state:'hidden'});
        await trigger.tap();
        await menu.waitFor();
        await page.keyboard.press('Escape');
        await menu.waitFor({state:'hidden'});
        const notifyTrigger=page.locator('.profile-notify-button:visible').first();
        await notifyTrigger.tap();
        const notifyMenu=page.locator('#profile-notification-menu');
        await notifyMenu.waitFor();
        assert.equal(await notifyMenu.evaluate(el=>el.classList.contains('nui-menu-surface')),true);
        await page.keyboard.press('Escape');
        assert.equal(await notifyMenu.evaluate(el=>el.inert),true);
        await notifyMenu.waitFor({state:'hidden'});
        assert.deepEqual(errors,[]);
    });
}
