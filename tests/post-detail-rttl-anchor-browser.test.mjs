import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatchPostClick, makePosts, openClient, postRoutes } from './support/client-harness.mjs';

const twoFrames = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
const row = id => `#post-detail-content .post[data-post-id="${id}"]`;
const author = { id: 18, name: 'Fixture reader', handle_id: 'reader' };
const make = (n, startId, parent = null) => makePosts(n, { startId }).map(post => ({
    ...post, userid: 18, author, ...(parent ? { reply_id: parent } : {}),
}));
const gate = () => Promise.withResolvers();
for (const engine of ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])]) {
    test(`${engine}: post_reply Add preserves visible rows, focus and cursor; late replies cannot cross Back`, { timeout: 120000 }, async t => {
        const [root] = make(1, 2000), initial = make(20, 2100, root.id);
        const live = make(6, 3100, root.id), related = make(17, 2300);
        const [pageTwo] = make(1, 2500, root.id), racing = live[3], late = live[4];
        const all = [root, ...initial, ...live, ...related, pageTwo];
        const common = postRoutes(new Map(all.map(post => [String(post.id), post])));
        const beganRace = gate(), releaseRace = gate(), beganStale = gate(), releaseStale = gate();
        const counts = new Map(), cursorCalls = [];
        let socket, pageTwoSeen = false;
        const c = await openClient({ engine, posts: [root], onRealtime(ws) {
            socket = ws; ws.onMessage(raw => { if (JSON.parse(String(raw)).type === 'ping') ws.send(JSON.stringify({type:'pong'})); });
        }, onApi: async args => {
            const { api, json, url } = args;
            if (api === `/posts/${root.id}/thread`) {
                await json({ post: {...root, reply_count:22}, ancestors:[], replies:initial,
                    list_page: { order:'related', posts:initial, has_more:false } }); return true;
            }
            if (api === `/posts/${root.id}/replies`) {
                const cursor = url.searchParams.get('cursor'); cursorCalls.push(cursor);
                if (cursor) pageTwoSeen = true;
                await json({ replies:cursor ? [racing, pageTwo] : initial, has_more:!cursor, next_cursor:cursor ? null : 'test-next' }); return true;
            }
            if (api === `/posts/${root.id}/related`) { await json({posts:related,has_more:false}); return true; }
            const id = Number(api.match(/^\/posts\/(\d+)$/)?.[1]);
            if (id) counts.set(id, (counts.get(id) || 0) + 1);
            if (id === racing.id) { beganRace.resolve(); await releaseRace.promise; }
            if (id === late.id) { beganStale.resolve(); await releaseStale.promise; }
            return common(args);
        }});
        t.after(async () => { releaseRace.resolve(); releaseStale.resolve(); await c.close(); });
        const { page } = c;
        const send = reply => socket.send(JSON.stringify({type:'post_reply',post_id:root.id,reply_id:reply.id,author_id:author.id}));
        await page.locator('#timeline .post').first().waitFor();
        await dispatchPostClick(page, root.id);
        await page.locator(row(initial.at(-1).id)).waitFor({state:'attached'});
        const capture = async (id, where) => page.evaluate(async ({id,where})=>{
            const node = document.querySelector(`#post-detail-content .post[data-post-id="${id}"]`);
            if(where === 'middle') scrollBy(0, node.getBoundingClientRect().top - 120);
            if(where === 'top') scrollTo(0,0);
            if(where === 'bottom') scrollTo(0,document.documentElement.scrollHeight);
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            const button = node.querySelector('button');
            button?.focus({preventScroll:true});
            window.__rttlAnchor = {node,button};
            return {top:node.getBoundingClientRect().top,y:scrollY};
        }, {id,where});
        const verify = async(before, label)=>{
            await twoFrames(page);
            const actual = await page.evaluate(()=>({
                top:window.__rttlAnchor.node.getBoundingClientRect().top,
                connected:window.__rttlAnchor.node.isConnected,
                focus:document.activeElement === window.__rttlAnchor.button,
            }));
            assert.ok(actual.connected && actual.focus, `${label}: retained exact DOM and focus`);
            assert.ok(Math.abs(actual.top - before.top) <= 2,`${label} position ${before.top}→${actual.top}`);
        };
        const atTop = await capture(root.id,'top');
        send(live[0]); send(live[0]); await page.locator(row(live[0].id)).waitFor({state:'attached'});
        await verify(atTop,'top'); assert.equal(counts.get(live[0].id),1);
        await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
        await page.locator(row(related.at(-1).id)).waitFor({state:'attached'});
        const atBottom = await capture(related.at(-1).id,'bottom');
        send(live[1]); await page.locator(row(live[1].id)).waitFor({state:'attached'}); await verify(atBottom,'bottom');
        await page.locator('.post-detail-mode-button').click();
        await page.locator('.post-detail-mode-menu [data-mode="latest"]').click();
        await page.waitForFunction(()=>document.querySelector('.post-detail-mode-button')?.getAttribute('aria-expanded')==='false');
        await page.locator(row(initial[10].id)).waitFor({state:'attached'});
        const atMiddle = await capture(initial[8].id,'middle');
        send(live[2]); await page.locator(row(live[2].id)).waitFor({state:'attached'}); await verify(atMiddle,'middle');
        assert.equal(await page.locator('#post-detail-content .post-list > .post').first().getAttribute('data-post-id'),String(live[2].id));
        send(racing); await beganRace.promise;
        await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
        await page.locator(row(pageTwo.id)).waitFor({state:'attached'}); assert.ok(pageTwoSeen);
        releaseRace.resolve(); send(racing); send(late); await beganStale.promise;
        assert.equal(await page.locator(row(racing.id)).count(),1);
        assert.equal(counts.get(racing.id),1);
        assert.equal(cursorCalls.filter(x=>x === 'test-next').length,1);
        await page.evaluate(() => { window.__oldReplyList = document.querySelector("#post-detail-content .post-list"); });
        const staleResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith(`/posts/${late.id}`));
        await page.goBack(); await page.waitForFunction(()=>document.body.dataset.activeScreen==='main-screen');
        releaseStale.resolve(); await (await staleResponse).finished(); await twoFrames(page);
        assert.ok(await page.evaluate(id => !window.__oldReplyList.querySelector(`[data-post-id="${id}"]`), late.id),
            'delayed RTTL response did not update the retired list');
        assert.equal(await page.locator(`#timeline .post[data-post-id="${late.id}"]`).count(),0);
        assert.deepEqual(c.errors,[]);
    });
}
