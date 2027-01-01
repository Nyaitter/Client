import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts, topVisiblePostId, postTop } from './support/client-harness.mjs';

const viewer = { id: 17, name: 'Viewer', handle_id: 'viewer', settings: { home_tabs: ['foryou', 'following'] } };
const posts = (startId, count = 24) => makePosts(count, { startId })
    .map(post => ({ ...post, userid: 19, author: { id: 19, name: 'Author', handle_id: 'author' } }));
const ids = page => page.evaluate(() => [...document.querySelectorAll('#timeline > .post[data-post-id]')]
    .map(node => Number(node.dataset.postId)));
const postIdList = rows => rows.map(row => row.id);
const waitForPost = (page, id) => page.locator(`#timeline > .post[data-post-id="${id}"]`).waitFor();
async function waitFor(predicate) {
    for (let i = 0; i < 150; i++) {
        if (predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(predicate(), 'expected request did not arrive');
}

for (const engine of ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])]) {
    test(`manual replacement cancels old Add, coalesces concurrent notifications, and future Add stays unique (${engine})`,
        { timeout: 90000 }, async t => {
            const original = posts(100), replacement = [original[7], ...posts(300, 23)];
            const oldAdd = Promise.withResolvers(), fresh = Promise.withResolvers(), newAdd = Promise.withResolvers();
            const heads = [];
            let socket;
            const client = await openClient({ engine, mobile: true, posts: original, onRealtime: ws => {
                socket = ws;
                ws.onMessage(raw => { if (JSON.parse(String(raw)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' })); });
            }, onApi: async ({ api, route, json }) => {
                if (api === '/auth/me') return json({ user: viewer }), true;
                if (api === '/posts/page') return json({ posts: original, has_more: false }), true;
                if (api !== '/posts/recommended/head') return false;
                const body = route.request().postDataJSON();
                heads.push(body);
                if (heads.length === 1) {
                    await oldAdd.promise;
                    await json({ posts: posts(901, 1), has_more: false }).catch(() => {});
                } else if (heads.length === 2) {
                    await fresh.promise;
                    await json({ posts: replacement, has_more: false });
                } else {
                    await newAdd.promise;
                    await json({ posts: [replacement[0], ...posts(501, 1), ...posts(501, 1), ...posts(502, 1)], has_more: false });
                }
                return true;
            } });
            t.after(async () => { oldAdd.resolve(); fresh.resolve(); newAdd.resolve(); await client.close(); });
            const { page, errors } = client;
            await waitForPost(page, 100);
            await waitFor(() => socket);
            const send = () => socket.send(JSON.stringify({ type: 'timeline_new', stream: 'foryou', author_id: 19 }));
            await page.evaluate(() => window.scrollTo(0, 400));
            await page.waitForTimeout(300);
            send();
            await waitFor(() => heads.length === 1);
            assert.ok(heads[0].present_ids.includes(107));
            await page.locator('.timeline-tab-button[data-tab="foryou"]').tap();
            await waitFor(() => heads.length === 2);
            assert.deepEqual(heads[1].present_ids, []);
            assert.ok(heads[1].seen.length > 0);
            // Multiple re-taps during the request do not issue multiple reloads.
            await page.locator('.timeline-tab-button[data-tab="foryou"]').tap();
            for (let i = 0; i < 12; i++) send();
            await page.waitForTimeout(250);
            assert.equal(heads.length, 2);
            // Simulate elapsed wall time while loading; the successful replacement
            // may service only one batch of notifications from this generation.
            await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 16000; });
            fresh.resolve();
            await waitForPost(page, 300);
            await waitFor(() => heads.length === 3);
            assert.deepEqual(await ids(page), postIdList(replacement));
            assert.equal(await page.evaluate(() => window.scrollY), 0);
            assert.equal(await page.locator('#new-posts-indicator').isVisible(), false);
            assert.deepEqual(heads[2].present_ids, postIdList(replacement));
            oldAdd.resolve();
            await page.locator('#timeline > .post[data-post-id="307"]').evaluate(el =>
                el.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await page.waitForFunction(() => window.scrollY > 1);
            await page.waitForTimeout(350);
            const anchorId = await topVisiblePostId(page);
            const anchor = await postTop(page, anchorId);
            newAdd.resolve();
            await waitForPost(page, 502);
            await page.waitForTimeout(250);
            assert.deepEqual(await ids(page), [501, 502, ...postIdList(replacement)]);
            assert.equal(await page.locator('#timeline > .post[data-post-id="901"]').count(), 0);
            assert.match(await page.locator('#new-posts-indicator button').getAttribute('aria-label'), /\(2\)$/);
            // WPE's software compositor can deliver the ResizeObserver after
            // a fixed 250ms sleep; await the actual bounded frame correction.
            await page.waitForFunction(({anchorId,anchor})=>Math.abs(document.querySelector(`#timeline > .post[data-post-id="${anchorId}"]`).getBoundingClientRect().top-anchor)<=3,{anchorId,anchor},{timeout:1500});
            const anchorAfter = await postTop(page, anchorId);
            assert.ok(Math.abs(anchorAfter - anchor) <= 3, `anchor ${anchorId}: ${anchor} -> ${anchorAfter}`);
            await page.locator('#new-posts-indicator button').tap();
            await page.waitForFunction(() => window.scrollY <= 1);
            assert.equal(await page.locator('#new-posts-indicator').isVisible(), false);
            assert.equal(heads.length, 3);
            assert.deepEqual(errors, []);
        });

    test(`menu Home and history Back restore the same ForYou; only explicit reload changes it (${engine})`,
        { timeout: 90000 }, async t => {
            const original = posts(100), replacement = [original[9], ...posts(300, 10)];
            let count = 0, socket;
            const requests = [];
            const client = await openClient({ engine, mobile: true, posts: original, onRealtime: ws => {
                socket = ws;
                ws.onMessage(raw => { if (JSON.parse(String(raw)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' })); });
            }, onApi: async ({ api, url, route, json }) => {
                if (api === '/auth/me') return json({ user: viewer }), true;
                if (api === '/posts/page' && url.searchParams.get('mode') === 'recommended') {
                    requests.push({ kind: 'initial' });
                    return json({ posts: count++ === 0 ? original : posts(900), has_more: false }), true;
                }
                if (api === '/posts/recommended/head') {
                    const body = route.request().postDataJSON();
                    requests.push(body);
                    return json({ posts: body.present_ids.length ? posts(501, 2) : replacement, has_more: false }), true;
                }
                if (api === '/users/19') return json({ user: { id: 19, name: 'Author', handle_id: 'author' } }), true;
                if (api === '/posts/page') return json({ posts: [], has_more: false }), true;
                return false;
            } });
            t.after(client.close);
            const { page, errors } = client;
            await waitForPost(page, 100);
            await waitFor(() => socket);
            await page.waitForTimeout(250);
            const send = () => socket.send(JSON.stringify({ type: 'timeline_new', stream: 'foryou', author_id: 19 }));
            // Signals that belong to other screens are not queued for a later Home visit.
            await page.evaluate(() => window.location.hash = '#profile/19');
            await page.waitForFunction(() => document.body.dataset.activeScreen === 'profile-screen');
            send();
            await page.waitForTimeout(250);
            await page.locator('a.nav-item[href="#"]:visible').first().tap();
            await page.waitForFunction(() => document.body.dataset.activeScreen === 'main-screen');
            await waitForPost(page, 100);
            await page.waitForTimeout(250);
            assert.deepEqual(await ids(page), postIdList(original));
            assert.equal(requests.length, 1);
            await page.evaluate(() => window.location.hash = '#profile/19');
            await page.waitForFunction(() => document.body.dataset.activeScreen === 'profile-screen');
            await page.goBack();
            await page.waitForFunction(() => document.body.dataset.activeScreen === 'main-screen');
            await waitForPost(page, 100);
            await page.waitForTimeout(250);
            assert.deepEqual(await ids(page), postIdList(original));
            assert.equal(requests.length, 1);
            // A real notification adds cards. A further ordinary menu open
            // restores those exact cards but does not fetch another head.
            await page.evaluate(() => window.scrollTo(0, 400));
            send();
            await waitForPost(page, 501);
            assert.equal(requests.length, 2);
            await page.evaluate(() => window.location.hash = '#profile/19');
            await page.waitForFunction(() => document.body.dataset.activeScreen === 'profile-screen');
            await page.locator('a.nav-item[href="#"]:visible').first().tap();
            await page.waitForFunction(() => document.body.dataset.activeScreen === 'main-screen');
            await waitForPost(page, 501);
            await page.waitForTimeout(250);
            assert.deepEqual(await ids(page), [501, 502, ...postIdList(original)]);
            assert.equal(requests.length, 2);
            await page.locator('.timeline-tab-button[data-tab="foryou"]').tap();
            await waitForPost(page, 300);
            assert.deepEqual(await ids(page), postIdList(replacement));
            assert.deepEqual(requests.at(-1).present_ids, []);
            assert.equal(await page.evaluate(() => window.scrollY), 0);
            assert.deepEqual(errors, []);
        });
}

test('a replacement resets the bottom page window and never reuses an old page cache', { timeout: 90000 }, async t => {
    const original = posts(100, 90), ranked = posts(600, 60);
    const offsets = [];
    let replaced = false;
    const client = await openClient({ mobile: true, posts: original, onApi: async ({ api, url, route, json }) => {
        if (api === '/posts/recommended/head') {
            assert.deepEqual(route.request().postDataJSON().present_ids, []);
            replaced = true;
            return json({ posts: ranked.slice(0, 30), has_more: true }), true;
        }
        if (api !== '/posts/page' || url.searchParams.get('mode') !== 'recommended') return false;
        const offset = Number(url.searchParams.get('offset') || 0);
        const current = replaced ? ranked : original;
        offsets.push({ offset, replaced });
        return json({ posts: current.slice(offset, offset + 30), has_more: offset + 30 < current.length }), true;
    } });
    t.after(client.close);
    const { page, errors } = client;
    await waitForPost(page, 100);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await waitForPost(page, 130);
    await page.locator('.timeline-tab-button[data-tab="foryou"]').tap();
    await waitForPost(page, 600);
    assert.deepEqual(await ids(page), postIdList(ranked.slice(0, 30)));
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await waitForPost(page, 630);
    assert.deepEqual(await ids(page), postIdList(ranked));
    assert.equal(offsets.filter(row => row.replaced)[0].offset, 30);
    assert.deepEqual(errors, []);
});

test('blocking from a profile invalidates the Home cache and does not restore old offline additions', { timeout: 90000 }, async t => {
    const original = [...posts(100, 12), ...posts(200, 8).map(p => ({ ...p, userid: 21, author: { id: 21, name: 'Visible' } }))];
    const addition = { ...posts(501, 1)[0], userid: 22, author: { id: 22, name: 'Previous' } };
    const safe = { ...posts(601, 1)[0], userid: 21, author: { id: 21, name: 'Visible' } };
    const heads = [];
    let blocked = false, socket;
    const client = await openClient({ mobile: true, posts: original, onRealtime: ws => {
        socket = ws;
        ws.onMessage(raw => { if (JSON.parse(String(raw)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' })); });
    }, onApi: async ({ api, url, route, json }) => {
        if (api === '/auth/me') return json({ user: { ...viewer, block: blocked ? [19] : [] } }), true;
        if (api === '/users/19/block') {
            blocked = true;
            return json({ blocked: true, block: [19] }), true;
        }
        if (api === '/users/19') return json({ user: { id: 19, name: 'Author', handle_id: 'author', me: '', groups_total: 0,
            follower_count: 0, following_count: 0, post_count: 12, visibility: { following: 'public', followers: 'public', friends: 'public' } } }), true;
        if (api === '/posts/page' && url.searchParams.get('mode') === 'recommended')
            return json({ posts: blocked ? [safe] : original, has_more: false }), true;
        if (api === '/posts/recommended/head') {
            heads.push(route.request().postDataJSON());
            return json({ posts: blocked ? [safe] : [addition], has_more: false }), true;
        }
        if (api === '/posts/page') return json({ posts: [], has_more: false }), true;
        return false;
    } });
    t.after(client.close);
    const { page, errors } = client;
    await waitForPost(page, 100);
    await waitFor(() => socket);
    await page.waitForTimeout(300);
    socket.send(JSON.stringify({ type: 'timeline_new', stream: 'foryou', author_id: 22 }));
    await waitForPost(page, 501);
    await page.evaluate(() => window.location.hash = '#profile/19');
    await page.locator('#profile-header .profile-menu-button').click();
    await page.locator('.block-menu-btn').click();
    await page.locator('#app-dialog-submit-btn').click();
    await waitFor(() => blocked);
    await page.locator('#profile-screen .freeze-notice').first().waitFor();
    await page.locator('a.nav-item[href="#"]:visible').first().tap();
    await waitForPost(page, 601);
    assert.deepEqual(await ids(page), [601], 'cached blocked posts and previous Add must not survive invalidation');
    assert.equal(heads.length, 2);
    assert.deepEqual(heads[1].present_ids, []);
    assert.deepEqual(errors, []);
});

for(const engine of ['chromium','webkit']) test(`${engine}: explicit new-post top scroll finishes despite late row layout and does not start passive corrections`,{
    timeout:60000,skip:engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH,
},async t=>{
    const original=posts(100,40), added=posts(801,1);
    let socket;
    const client=await openClient({engine,mobile:true,reducedMotion:'no-preference',posts:original,onRealtime:ws=>{
        socket=ws;ws.onMessage(raw=>{if(JSON.parse(String(raw)).type==='ping')ws.send(JSON.stringify({type:'pong'}));});
    },onApi:async({api,json})=>{
        if(api==='/auth/me')return json({user:viewer}),true;
        if(api==='/posts/page')return json({posts:original,has_more:false}),true;
        if(api==='/posts/recommended/head')return json({posts:added,has_more:false}),true;
        return false;
    }});
    t.after(client.close);
    const {page,errors}=client;
    await waitForPost(page,100);await waitFor(()=>socket);
    await page.evaluate(()=>scrollTo(0,1800));
    await page.waitForFunction(()=>scrollY>1000);
    await page.waitForTimeout(300);
    socket.send(JSON.stringify({type:'timeline_new',stream:'foryou',author_id:19}));
    const indicator=page.locator('#new-posts-indicator button');
    await indicator.waitFor();
    await waitForPost(page,801);
    await page.evaluate(()=>{
        window._topScrollLog={start:scrollY,writes:[],frames:[],grew:false};
        const by=window.scrollBy, to=window.scrollTo;
        window.scrollBy=function(...args){window._topScrollLog.writes.push({method:'by',args,y:scrollY});return by.apply(this,args);};
        window.scrollTo=function(...args){window._topScrollLog.writes.push({method:'to',args,y:scrollY});return to.apply(this,args);};
        addEventListener('scroll',()=>{
            const log=window._topScrollLog, y=scrollY;
            log.frames.push(y);
            // Model late layout work between native smooth-scroll frames.
            // Only mutate if the software compositor actually presents an
            // intermediate frame (the engine can coalesce them).
            if(!log.grew&&y>1&&y<log.start-10){
                log.grew=true;
                const row=document.querySelector('#timeline > .post[data-post-id="801"]');
                row.style.paddingBottom='42px';
            }
        },{passive:true});
    });
    await indicator.tap();
    await page.waitForFunction(()=>scrollY<=1,null,{timeout:5000});
    assert.equal(await page.locator('#new-posts-indicator').isVisible(),false);
    const trace=await page.evaluate(()=>window._topScrollLog);
    const explicit=trace.writes.findIndex(w=>w.method==='to'&&w.args[0]?.behavior==='smooth'&&w.args[0]?.top===0);
    assert.ok(explicit>=0,JSON.stringify(trace));
    assert.equal(trace.writes.slice(explicit+1).filter(w=>w.method==='by').length,0,'passive corrections must not cancel user smooth scroll');
    t.diagnostic(JSON.stringify({start:trace.start,frames:trace.frames.length,layoutGrowthDuringScroll:trace.grew,writes:trace.writes}));
    assert.deepEqual(errors,[]);
});
