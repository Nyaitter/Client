import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const posts = makePosts(6, { startId: 100 });

for (const [label, mobile] of [['mobile', true], ['pc', false]]) {
    test(`post menu stays outside the post box while closing (${label})`, { timeout: 60000 }, async (t) => {
        const client = await openClient({ mobile, posts, reducedMotion: 'no-preference' });
        t.after(client.close);
        const { page, errors } = client;
        await page.locator('#timeline > .post').first().waitFor();
        await page.waitForTimeout(200);

        await page.locator('#timeline > .post').nth(1).locator('.post-menu-btn').click();
        await page.waitForSelector('.post-menu.is-visible');
        await page.waitForTimeout(300);

        const before = await page.evaluate(() => {
            const menu = document.querySelector('.post-menu.is-visible');
            const post = menu.closest('.post');
            return {
                menuBottom: menu.getBoundingClientRect().bottom,
                postBottom: post.getBoundingClientRect().bottom,
            };
        });
        assert.ok(before.menuBottom > before.postBottom + 20, 'menu should open past the post box');

        await page.evaluate(() => {
            window.__closeFrames = [];
            window.__closeFramesDone = false;
            const start = performance.now();
            const step = () => {
                const t = performance.now() - start;
                const menu = document.querySelector('.post-menu');
                const post = menu?.closest('.post');
                const menuStyle = menu ? getComputedStyle(menu) : null;
                const postStyle = post ? getComputedStyle(post) : null;
                const menuRect = menu?.getBoundingClientRect();
                const postRect = post?.getBoundingClientRect();
                const opacity = menuStyle ? Number(menuStyle.opacity) : 0;
                window.__closeFrames.push({
                    t,
                    className: menu?.className || '',
                    display: menuStyle?.display || 'none',
                    opacity,
                    position: menuStyle?.position || '',
                    contentVisibility: postStyle?.contentVisibility || '',
                    menuBottom: menuRect?.bottom || 0,
                    postBottom: postRect?.bottom || 0,
                    visible: Boolean(menuStyle) && menuStyle.display !== 'none' && opacity > 0.01,
                });
                if (t < 450) requestAnimationFrame(step);
                else window.__closeFramesDone = true;
            };
            requestAnimationFrame(step);
        });

        await page.evaluate(() => {
            document.querySelector('#timeline').dispatchEvent(new MouseEvent('click', {
                bubbles: true,
                cancelable: true,
                view: window,
            }));
        });
        await page.waitForFunction(() => window.__closeFramesDone === true);

        const frames = await page.evaluate(() => window.__closeFrames);
        const closing = frames.filter((frame) => frame.className.includes('is-closing'));
        assert.ok(closing.length >= 5, `expected continuous closing frames, got ${closing.length}`);
        for (const frame of closing) {
            if (!frame.visible) continue;
            assert.equal(frame.position, 'fixed', `menu must stay fixed at ${Math.round(frame.t)}ms`);
            assert.equal(frame.contentVisibility, 'visible', `post must not clip the menu at ${Math.round(frame.t)}ms`);
            assert.ok(frame.menuBottom > frame.postBottom,
                `closing menu was inside the post box at ${Math.round(frame.t)}ms`);
        }
        const visibleClosing = closing.filter((frame) => frame.visible);
        assert.ok(visibleClosing.length >= 2, 'closing animation should have visible frames');
        assert.ok(visibleClosing[0].opacity > visibleClosing.at(-1).opacity,
            'menu should fade out while closing');
        const lateFrames = frames.filter((frame) => frame.t > 320);
        assert.ok(lateFrames.length > 0);
        assert.ok(lateFrames.every((frame) => !frame.visible), 'menu should be gone after closing');
        assert.deepEqual(errors, []);
    });
}
