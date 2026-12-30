import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient, postRoutes } from './support/client-harness.mjs';

async function readHitTargets(row) {
    return row.evaluate(el => [...el.querySelectorAll('.post-action > button')].map(button => {
        const r = button.getBoundingClientRect();
        const cx = (r.left + r.right) / 2;
        const cy = (r.top + r.bottom) / 2;
        const ownHit = (x, y) => document.elementFromPoint(x, y)?.closest('button') === button;
        return {
            action: button.classList[0], width: r.width, height: r.height,
            cx, cy, top: r.top, bottom: r.bottom,
            inside: [ownHit(cx, cy), ownHit(cx, r.top + 2), ownHit(cx, r.bottom - 2),
                ownHit(r.left + 2, cy), ownHit(r.right - 2, cy)],
            outside: [ownHit(cx, r.top - 3), ownHit(cx, r.top - 8), ownHit(cx, r.bottom + 3),
                ownHit(cx, r.bottom + 8), ownHit(r.left - 3, cy), ownHit(r.right + 3, cy)],
        };
    }));
}

for (const engine of ['chromium', 'webkit']) {
    for (const [width, height, mobile] of [[320, 700, true], [390, 844, true], [1280, 900, false]]) {
        test(`post action hit target stays in its button (${engine}, ${width})`, {
            timeout: 45000, skip: engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH,
        }, async t => {
            const posts = makePosts(3);
            let likes = 0;
            let stars = 0;
            const fallback = postRoutes(new Map(posts.map(post => [String(post.id), post])));
            const c = await openClient({ engine, mobile, width, height, posts, onApi: async req => {
                if (req.api === '/posts/100/like') {
                    likes++;
                    await req.json({ liked: true, count: 1 });
                    return true;
                }
                if (req.api === '/posts/100/star') {
                    stars++;
                    await req.json({ starred: true, count: 1 });
                    return true;
                }
                return fallback(req);
            } });
            t.after(c.close);
            const { page } = c;
            const post = page.locator('#timeline > .post[data-post-id="100"]');
            const row = post.locator(':scope > .post-main > .post-actions');
            await row.waitFor();
            await page.locator('#loading-overlay.hidden').waitFor({ state: 'attached' });
            await row.locator('.reply-button').evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            const targets = await readHitTargets(row);
            assert.equal(targets.length, 5);
            for (const target of targets) {
                assert.ok(target.width >= 24 && target.height >= 24, JSON.stringify(target));
                assert.ok(target.inside.every(Boolean), JSON.stringify(target));
                assert.ok(target.outside.every(hit => !hit), JSON.stringify(target));
            }

            // An action center keeps its own action, without navigating the post.
            const button = row.locator('.like-button');
            await (mobile ? button.tap() : button.click());
            await row.locator('.like-button.liked').waitFor();
            assert.equal(likes, 1);
            assert.equal(new URL(page.url()).hash.includes('post/100'), false);
            if (mobile && engine === 'chromium') {
                const cdp = await c.context.newCDPSession(page);
                const { cx: x, cy: y } = targets.find(target => target.action === 'like-button');
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 25 }] });
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
                assert.equal(likes, 1);
                // The canceled drag must not contaminate a later keyboard activation.
                await cdp.detach();
            }
            const star = row.locator('.star-button');
            await star.focus();
            await page.keyboard.press('Enter');
            await row.locator('.star-button.starred').waitFor();
            assert.equal(stars, 1);

            // Clicking the body immediately above the action row opens the post,
            // even in the column of the like button.
            const point = await button.evaluate(el => {
                const r = el.getBoundingClientRect();
                return { x: r.left + r.width / 2, y: r.top - 8 };
            });
            await (mobile ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y));
            await page.waitForFunction(() => location.hash === '#post/100'
                || document.querySelector('#post-detail-content .post[data-post-id="100"]'));
            assert.equal(likes, 1);
            assert.deepEqual(c.errors, []);
        });
    }
}
