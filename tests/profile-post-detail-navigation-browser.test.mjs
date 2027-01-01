import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient, postRoutes } from './support/client-harness.mjs';

for (const engine of ['chromium', 'webkit']) for (const reducedMotion of ['no-preference', 'reduce']) {
    test(`${engine} ${reducedMotion}: profile post detail retains rows, tabs and read position`, {
        skip: engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH, timeout: 90000,
    }, async t => {
        const author = { id: 31, name: 'Profile fixture', handle_id: 'profile-fixture',
            follower_count: 2, following_count: 3, post_count: 80, groups: [],
            visibility: { posts: 'public', likes: 'public', stars: 'public' } };
        const posts = makePosts(80).map((p, i) => ({
            ...p, userid: author.id, author,
            content: `ポスト ${p.id} ${'本文です。'.repeat(i % 5 + 2)}`,
        }));
        const fulfill = postRoutes(new Map(posts.map(p => [String(p.id), p])));
        const pages = [];
        let profileLoads = 0;
        const client = await openClient({
            engine, width: 390, mobile: true, reducedMotion, initialHash: '#profile/31',
            onApi: async args => {
                if (args.api === '/users/31') {
                    profileLoads++;
                    await args.json({ user: author });
                    return true;
                }
                if (args.api === '/posts/page' && args.url.searchParams.get('mode') === 'profile') {
                    const cursor = args.url.searchParams.get('cursor') || args.url.searchParams.get('before_id');
                    const offset = cursor ? posts.findIndex(p => String(p.id) === cursor) + 1
                        : Number(args.url.searchParams.get('offset') || 0);
                    const limit = Number(args.url.searchParams.get('limit') || 20);
                    pages.push(offset);
                    await args.json({
                        posts: posts.slice(offset, offset + limit),
                        context: { users: [author] }, has_more: offset + limit < posts.length,
                    });
                    return true;
                }
                if (args.api.endsWith('/thread')) await new Promise(r => setTimeout(r, 190));
                return fulfill(args);
            },
        });
        t.after(client.close);
        const { page } = client;
        const target = page.locator('#profile-content > .post .post-content').nth(12);
        await target.waitFor();
        await page.waitForTimeout(400);
        await target.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await page.waitForTimeout(250);
        const initial = await target.evaluate(el => {
            window.profileRow = el.closest('.post');
            window.profileHeader = document.querySelector('#profile-header .user-me');
            window.profileTab = document.querySelector('#profile-tabs .tab-button.active');
            const sticky = document.getElementById('profile-tabs');
            const profile = document.getElementById('profile-screen');
            const detail = document.getElementById('post-detail-screen');
            const state = () => ({ at: performance.now(),
                hash: location.hash, active: document.body.dataset.activeScreen,
                y: scrollY, row: window.profileRow.getBoundingClientRect().top,
                sticky: sticky.getBoundingClientRect().top,
                shown: getComputedStyle(profile).display !== 'none' && getComputedStyle(profile).visibility !== 'hidden',
                detailShown: getComputedStyle(detail).display !== 'none',
                handoff: document.body.dataset.detailHandoff,
                detailLayer: detail.dataset.detailLayer,
                sameRow: window.profileRow.isConnected,
            });
            window.trace = []; window.sampling = true;
            const sample = () => { window.trace.push(state()); if (window.sampling) requestAnimationFrame(sample); };
            requestAnimationFrame(sample);
            return state();
        });
        for (let n = 0; n < 3; n++) {
            await target.evaluate(el => el.click());
            await page.locator('#post-detail-screen .post-detail-main').waitFor();
            await page.waitForFunction(() => !document.querySelector('[data-detail-layer]'));
            await page.locator('#page-header .header-back-btn').click();
            await page.waitForFunction(() => document.body.dataset.activeScreen === 'profile-screen'
                && !document.querySelector('[data-detail-layer]'));
            await page.waitForTimeout(200);
            const state = await page.evaluate(() => ({
                y: scrollY,
                row: window.profileRow === document.querySelector('#profile-content > .post[data-post-id="' + window.profileRow.dataset.postId + '"]'),
                header: window.profileHeader === document.querySelector('#profile-header .user-me'),
                tab: window.profileTab === document.querySelector('#profile-tabs .tab-button.active'),
                top: window.profileRow.getBoundingClientRect().top,
            }));
            assert.equal(state.row, true, 'return must reuse exact row');
            assert.equal(state.header, true, 'return must reuse profile header');
            assert.equal(state.tab, true, 'return must reuse profile tab');
            assert.ok(Math.abs(state.top - initial.row) <= 3, 'return must preserve row coordinate: ' + JSON.stringify({initial,state}));
        }
        const traces = await page.evaluate(() => { window.sampling = false; return window.trace; });
        const returnFrames = traces.filter(f => f.active === 'profile-screen' && f.shown && f.sameRow);
        const moving = traces.filter(f => f.handoff === 'opening' || f.handoff === 'closing');
        const forward = moving.filter(f => f.handoff === 'opening' && f.shown);
        const back = moving.filter(f => f.handoff === 'closing' && f.shown);
        const maxDrift = Math.max(0, ...returnFrames.map(f => Math.abs(f.row - initial.row)));
        const stickyDrift = Math.max(0, ...forward.map(f => Math.abs(f.sticky - initial.sticky)));
        const maxGap = Math.max(0, ...moving.slice(1).map((f, i) => f.handoff === moving[i].handoff && f.at - moving[i].at < 500 ? f.at - moving[i].at : 0));
        t.diagnostic(JSON.stringify({ frames: traces.length, moving: moving.length, forward: forward.length, back: back.length,
            maxDrift, stickyDrift, maxGap, profileLoads, pages }));
        if (reducedMotion === 'no-preference') {
            assert.ok(forward.length > 0 && back.length > 0, 'both directions use shared visual handoff');
            assert.ok(stickyDrift <= 3, 'sticky tabs keep their own viewport offset');
        }
        assert.ok(maxDrift <= 3, 'no visible return-frame anchor jump: ' + maxDrift);
        assert.equal(profileLoads, 1);
        assert.equal(pages.filter(p => p === 0).length, 1, 'no new first-page request on Back');
        const count = await page.locator('#profile-content > .post').count();
        // Release any anchor-following session with a user input, then scroll
        // to the pagination trigger (End is not implemented by all WPE builds).
        await page.keyboard.press('End');
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
        try { await page.waitForFunction(n => document.querySelectorAll('#profile-content > .post').length > n, count); } catch(error) { t.diagnostic(JSON.stringify({pages, state:await page.evaluate(()=>({y:scrollY,height:document.documentElement.scrollHeight,trigger:document.querySelector('#profile-content > .load-more-trigger')?.getBoundingClientRect().toJSON()}))})); throw error; }
        assert.ok(pages.some(offset => offset > 0), 'next page must advance its offset');
        const ids = await page.locator('#profile-content > .post').evaluateAll(rows => rows.map(row => row.dataset.postId));
        assert.equal(new Set(ids).size, ids.length, 'resumed pagination must not duplicate existing rows');
        // A fresh visit to that same profile must not use the retained
        // history entry: the router invalidates the previous page cache.
        await target.evaluate(el => el.click());
        await page.locator('#post-detail-screen .post-detail-main').waitFor();
        await page.evaluate(() => { location.hash = '#profile/31'; });
        await page.waitForFunction(() => document.body.dataset.activeScreen === 'profile-screen'
            && document.querySelector('#profile-content > .post')
            && !window.profileRow.isConnected);
        assert.equal(profileLoads, 2);
        assert.equal(pages.filter(p => p === 0).length, 2);
        assert.equal(await page.evaluate(() => scrollY), 0);
        assert.deepEqual(client.errors, []);
    });
}
