import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const existing = makePosts(10, { startId: 100 });
const author = { id: 18, name: 'Author', handle_id: 'author' };
const viewer = {
    id: 17,
    name: 'Viewer',
    handle_id: 'viewer',
    settings: {
        theme: 'light',
        large_post_display: 'clamp',
        home_tabs: ['foryou', 'following', 'all', 'announce', 'groups'],
        home_group_tabs: { order: ['grp1'], hidden: [] },
        home_list_tabs: { order: ['news'], visible: ['news'] },
    },
};

const tabDefs = [
    { key: 'foryou' },
    { key: 'following' },
    { key: 'announce' },
    { key: 'group:grp1' },
    { key: 'list:news' },
];

function newPost(id) {
    return {
        id,
        userid: author.id,
        content: `新着ポスト ${id}`,
        author,
        created_at: '2026-12-29T00:00:00Z',
    };
}

function createApi() {
    const states = new Map(tabDefs.map(({ key }) => [key, {
        posts: [...existing],
        requests: [],
    }]));
    const stateFor = ({ api, url }) => {
        if (api === '/groups/grp1/posts') return states.get('group:grp1');
        if (api === '/lists/news/timeline') return states.get('list:news');
        if (api === '/posts/recommended/head') return states.get('foryou');
        if (api === '/posts/page') {
            const mode = url.searchParams.get('mode');
            const tab = url.searchParams.get('tab');
            if (mode === 'recommended') return states.get('foryou');
            if (tab === 'following') return states.get('following');
            if (tab === 'announce') return states.get('announce');
        }
        return null;
    };
    const onApi = async ({ api, url, json }) => {
        if (api === '/auth/me') return json({ user: viewer }), true;
        if (api === '/groups/mine') {
            return json({ groups: [{ id: 'grp1', name: 'グループ' }], home_tab_limit: 0 }), true;
        }
        if (api === '/lists') {
            return json({ lists: [{ id: 'news', name: 'リスト', owner_id: author.id }] }), true;
        }
        if (api === '/lists/subscriptions') return json({ lists: [] }), true;
        const state = stateFor({ api, url });
        if (!state) return false;
        state.requests.push({
            api,
            mode: url.searchParams.get('mode'),
            tab: url.searchParams.get('tab'),
        });
        return json({
            posts: state.posts,
            context: { users: [viewer, author] },
            has_more: false,
        }), true;
    };
    return { states, onApi };
}

const postIds = (page) => page.evaluate(() => [...document.querySelectorAll('#timeline > .post[data-post-id]')]
    .map((element) => element.dataset.postId));

async function tapActiveTab(page, mobile) {
    const tab = page.locator('.timeline-tab-button.active').first();
    if (mobile) await tab.tap();
    else await tab.click();
}

async function clickActiveHome(page, mobile) {
    const link = page.locator('a.nav-item.active[href="#"]:visible').first();
    if (mobile) await link.tap();
    else await link.click();
}

async function scrollToPost(page, id) {
    await page.evaluate((postId) => {
        const target = document.querySelector(`#timeline > .post[data-post-id="${postId}"]`);
        window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY - 30);
    }, String(id));
    await page.waitForTimeout(120);
}

async function markNodes(page) {
    await page.evaluate(() => {
        window.__keptPosts = [...document.querySelectorAll('#timeline > .post[data-post-id]')];
    });
}

const keptNodesConnected = (page) => page.evaluate(() =>
    window.__keptPosts.every((node) => node.isConnected && document.getElementById('timeline')?.contains(node)));

async function swipePullToRefresh(page, cdp) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(60);
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: 195, y: 300, id: 1, force: 1 }],
    });
    for (let y = 330; y <= 500; y += 34) {
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: 195, y, id: 1, force: 1 }],
        });
        await page.waitForTimeout(12);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function triggerPullToRefresh(page, mobile, cdp) {
    if (!mobile) await page.keyboard.press('Alt+KeyR');
    else if(cdp) await swipePullToRefresh(page, cdp);
    else await page.evaluate(()=>{
        scrollTo(0,0);
        const target=document.elementFromPoint(195,300);
        const fire=(type,y)=>{const touch={identifier:1,clientX:195,clientY:y,pageX:195,pageY:y,screenX:195,screenY:y,target};
            const e=new Event(type,{bubbles:true,cancelable:true});Object.defineProperties(e,{touches:{value:type==='touchend'?[]:[touch]},changedTouches:{value:[touch]}});target.dispatchEvent(e);};
        fire('touchstart',300);fire('touchmove',500);fire('touchend',500);
    });
}

async function waitForPost(page, id) {
    await page.waitForFunction((postId) => Boolean(
        document.querySelector(`#timeline > .post[data-post-id="${postId}"]`),
    ), String(id), { timeout: 6000 });
}

function assertTabRequest(request, key) {
    if (key === 'foryou') assert.equal(request.api, '/posts/recommended/head');
    else if (key === 'group:grp1') assert.equal(request.api, '/groups/grp1/posts');
    else if (key === 'list:news') assert.equal(request.api, '/lists/news/timeline');
    else assert.equal(request.tab, key);
}

for (const [engine, mobile] of [['chromium',true],['chromium',false],['webkit',true],['webkit',false]]) {
    test(`manual reload replaces every Home timeline (${engine} ${mobile?'mobile':'pc'})`, { timeout: 180000, skip:engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH }, async (t) => {
        const { states, onApi } = createApi();
        const client = await openClient({ engine, mobile, posts: existing, onApi });
        t.after(client.close);
        const { page, errors } = client;
        const cdp = engine==='chromium'&&mobile ? await client.context.newCDPSession(page) : null;
        await page.locator('#timeline > .post').first().waitFor();
        await page.waitForTimeout(250);

        for (const [tabIndex, tab] of tabDefs.entries()) {
            const state = states.get(tab.key);
            if (tab.key !== 'foryou') {
                state.requests.length = 0;
                await page.locator(`.timeline-tab-button[data-tab="${tab.key}"]`).click();
                await page.waitForFunction((key) =>
                    document.querySelector('.timeline-tab-button.active')?.dataset.tab === key, tab.key);
                await page.waitForFunction(() =>
                    document.querySelectorAll('#timeline > .post[data-post-id]').length === 10);
                await page.waitForTimeout(150);
                assert.ok(state.requests.length >= 1, `${tab.key} should load`);
            }
            assert.deepEqual(await postIds(page), existing.map((post) => String(post.id)));
            await page.evaluate(() => window.scrollTo(0, 0));

            // Active re-tap must use the response as the entire new head:
            // removed rows disappear, and overlapping rows can change rank.
            const firstId = 1000 + tabIndex * 10 + 1;
            state.posts = [newPost(firstId), existing[6], ...existing.slice(0,6)];
            state.requests.length = 0;
            await markNodes(page);
            await tapActiveTab(page, mobile);
            await waitForPost(page, firstId);
            assert.equal(state.requests.length, 1, `${tab.key} active tab should request once`);
            assertTabRequest(state.requests[0], tab.key);
            assert.deepEqual(await postIds(page), state.posts.map(post=>String(post.id)));
            assert.equal(await keptNodesConnected(page), false);
            assert.equal(await page.evaluate(() => window.scrollY), 0);

            // Explicit active Home re-tap shares the same replacement.
            await scrollToPost(page, '105');
            const secondId = firstId + 1;
            state.posts = [newPost(secondId), existing[1], existing[4], newPost(firstId)];
            state.requests.length = 0;
            await markNodes(page);
            await clickActiveHome(page, mobile);
            await waitForPost(page, secondId);
            assert.equal(state.requests.length, 1);
            assert.deepEqual(await postIds(page), state.posts.map(post=>String(post.id)));
            assert.equal(await keptNodesConnected(page), false);
            assert.equal(await page.evaluate(() => window.scrollY), 0);

            // PTR is also an authoritative replacement, including empty.
            state.posts = [];
            state.requests.length = 0;
            const completed = page.waitForResponse(response => {
                const u = new URL(response.url());
                const req = {api:u.pathname.replace('/fixture-api',''),tab:u.searchParams.get('tab')};
                try {assertTabRequest(req,tab.key);return true;} catch {return false;}
            });
            await triggerPullToRefresh(page, mobile, cdp);
            await completed;
            await page.waitForFunction(()=>document.querySelector('#timeline .load-more-trigger:not([aria-busy])')&&!document.querySelector('#timeline > .post'));
            assert.equal(state.requests.length, 1,`${tab.key} PTR should request once`);
            assert.deepEqual(await postIds(page), []);
            assert.equal(await page.evaluate(() => window.scrollY), 0);

            // Wait for the previous PTR lifecycle to finish (including its
            // 220 ms completion feedback), then pull on an empty feed.
            await page.waitForFunction(()=>!document.querySelector('#pull-to-refresh-indicator.is-refreshing'));
            const thirdId = firstId + 2;
            state.posts = [newPost(thirdId)];
            state.requests.length = 0;
            await triggerPullToRefresh(page, mobile, cdp);
            await waitForPost(page, thirdId);
            assert.equal(state.requests.length,1);
            assert.deepEqual(await postIds(page),[String(thirdId)]);
            await page.waitForFunction(()=>!document.querySelector('#pull-to-refresh-indicator.is-refreshing'));

            if (tab.key === 'group:grp1') {
                for (const [modeIndex, mode] of ['recommended', 'announcements'].entries()) {
                    await page.evaluate((value) => {
                        localStorage.setItem('nyaitter_group_timeline_mode_17_grp1', value);
                    }, mode);
                    const modeId = firstId + 3 + modeIndex;
                    state.posts = [newPost(modeId)];
                    state.requests.length = 0;
                    await markNodes(page);
                    await tapActiveTab(page, mobile);
                    await waitForPost(page, modeId);
                    assert.equal(state.requests.length, 1);
                    assert.equal(state.requests[0].mode, mode);
                    assert.deepEqual(await postIds(page), [String(modeId)]);
                    assert.equal(await keptNodesConnected(page),false);
                }
            }
            assert.deepEqual(errors, []);
            await page.waitForTimeout(150);
        }
    });
}

test('mobile sidebar active Home re-tap replaces ForYou', { timeout: 60000 }, async (t) => {
    const { states, onApi } = createApi();
    const client = await openClient({ mobile: true, posts: existing, onApi });
    t.after(client.close);
    const { page, errors } = client;
    const state = states.get('foryou');
    await page.locator('#timeline > .post').first().waitFor();
    await page.waitForTimeout(250);
    await markNodes(page);

    await page.locator('#page-header > #account-button').evaluate((button) => button.click());
    const drawerLink = page.locator('#mobile-sidebar-overlay .mobile-sidebar-menu a.nav-item[href="#"]').first();
    await drawerLink.waitFor();
    state.posts = [newPost(777), ...state.posts];
    state.requests.length = 0;
    await drawerLink.tap();
    await waitForPost(page, 777);
    await page.waitForTimeout(150);

    const ids = await postIds(page);
    assert.equal(state.requests.length, 1);
    assert.deepEqual(ids, ['777', ...existing.map((post) => String(post.id))]);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(await keptNodesConnected(page), false);
    assert.deepEqual(errors, []);
});

test('consecutive following refreshes share one replacement and failed replacement can retry', { timeout: 60000 }, async (t) => {
    const started = Promise.withResolvers(), release = Promise.withResolvers();
    let phase = 'initial', calls=0;
    const onApi=async ({api,json,route})=>{
        if(api!=='/posts/page'&&api!=='/posts/recommended/head') return false;
        if(phase==='initial') return json({posts:existing,has_more:false}),true;
        calls++;
        if(phase==='held'){
            started.resolve();await release.promise;
            return json({posts:[newPost(910),existing[4]],has_more:false}),true;
        }
        if(phase==='error') return route.fulfill({status:500,json:{error:'failed'}}),true;
        return json({posts:[newPost(908)],has_more:false}),true;
    };
    const client=await openClient({mobile:true,posts:existing,onApi});
    t.after(async()=>{release.resolve();await client.close();});
    const {page}=client;
    await page.locator('#timeline > .post').first().waitFor();
    await page.locator('.timeline-tab-button[data-tab="following"]').click();
    await page.locator('#timeline > .post').first().waitFor();
    await markNodes(page);
    phase='held';
    await tapActiveTab(page,true);
    await started.promise;
    await tapActiveTab(page,true);
    assert.equal(calls,1);
    release.resolve();
    await waitForPost(page,910);
    assert.deepEqual(await postIds(page),['910','104']);
    assert.equal(await keptNodesConnected(page),false);
    phase='error';
    const failed=page.waitForResponse(r=>r.status()===500&&r.url().includes('/posts/page'));
    await tapActiveTab(page,true);
    await failed;
    await page.locator('#timeline .load-more-trigger').waitFor();
    phase='recover';
    await tapActiveTab(page,true);
    await waitForPost(page,908);
    assert.deepEqual(await postIds(page),['908']);
});


test('recommended pagination preserves ranking order with offset and no inferred chronological cursor', { timeout: 60000 }, async t => {
    const requests = [];
    const ranked = makePosts(120).reverse();
    const client = await openClient({ mobile: true, posts: [], onApi: async ({ api, url, json }) => {
        if (api !== '/posts/page' || url.searchParams.get('mode') !== 'recommended') return false;
        const limit = Number(url.searchParams.get('limit'));
        const offset = Number(url.searchParams.get('offset') || 0);
        requests.push({ offset, limit, cursor: url.searchParams.get('cursor'), before: url.searchParams.get('before_id') });
        await json({ posts: ranked.slice(offset, offset + limit), has_more: offset + limit < ranked.length, next_cursor: null });
        return true;
    }});
    t.after(client.close);
    await client.page.locator('#timeline > .post').first().waitFor();
    await client.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await client.page.waitForFunction(() => document.querySelectorAll('#timeline > .post').length > 25, { timeout: 15000 }).catch(() => {});
    // The next page may be prefetched before the sentinel renders it.
    for (let i = 0; i < 20 && requests.length < 2; i++) await client.page.waitForTimeout(150);
    assert.ok(requests.length >= 2, JSON.stringify(requests));
    assert.equal(requests[0].offset, 0);
    assert.ok(requests.some(r => r.offset === requests[0].limit), JSON.stringify(requests));
    assert.ok(requests.every(r => r.cursor === null && r.before === null), JSON.stringify(requests));
});

for (const tab of ['foryou', 'following']) {
    test(`${tab}: request the next page only near the bottom`, { timeout: 60000 }, async t => {
        const ranked = makePosts(120), requests = [];
        const client = await openClient({
            mobile: true,
            initialHash: '#',
            accountSettings: { home_tabs: ['foryou', 'following'] },
            onApi: async ({ api, url, json }) => {
                if (api !== '/posts/page' && api !== '/posts/recommended/head') return false;
                const key = url.searchParams.get('mode') === 'recommended' ? 'foryou' : url.searchParams.get('tab');
                const offset = Number(url.searchParams.get('offset') || 0);
                const cursor = url.searchParams.get('cursor');
                const limit = Number(url.searchParams.get('limit'));
                const start = cursor ? ranked.findIndex(post => post.id === Number(cursor)) + 1 : offset;
                requests.push({ key, start });
                await json({
                    posts: ranked.slice(start, start + limit),
                    has_more: start + limit < ranked.length,
                    next_cursor: String(ranked[start + limit - 1]?.id),
                });
                return true;
            },
        });
        t.after(client.close);
        const { page, errors } = client;
        await page.locator('#timeline > .post').first().waitFor();
        if (tab !== 'foryou') {
            await page.locator(`.timeline-tab-button[data-tab="${tab}"]`).click();
            await page.locator('#timeline > .post').first().waitFor();
        }
        const trigger = page.locator('#timeline .load-more-trigger');
        await trigger.waitFor({ state: 'attached' });
        const farAway = await trigger.evaluate(el => el.getBoundingClientRect().top > window.innerHeight + 240);
        assert.equal(farAway, true);
        await page.waitForTimeout(400);
        assert.deepEqual(requests.filter(r => r.key === tab).map(r => r.start), [0]);
        const firstCount = await page.locator('#timeline > .post').count();
        await trigger.evaluate(el => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - window.innerHeight - 100));
        await page.waitForFunction(count => document.querySelectorAll('#timeline > .post').length > count, firstCount);
        await page.waitForTimeout(300);
        assert.deepEqual(requests.filter(r => r.key === tab).map(r => r.start), [0, firstCount]);
        assert.deepEqual(errors, []);
    });
}

test('Changing Home tabs cancels an unfinished old page and never paints its response', { timeout: 60000 }, async t => {
    const started = Promise.withResolvers(), release = Promise.withResolvers(), aborted = Promise.withResolvers();
    const posts = makePosts(10);
    const client = await openClient({
        initialHash: '#',
        accountSettings: { home_tabs: ['foryou', 'following'] },
        onApi: async ({ api, url, json }) => {
            if (api !== '/posts/page' && api !== '/posts/recommended/head') return false;
            if (url.searchParams.get('mode') === 'recommended') {
                started.resolve();
                await release.promise;
                await json({ posts: makePosts(1, { startId: 777 }), has_more: false }).catch(() => {});
            } else {
                await json({ posts, has_more: false });
            }
            return true;
        },
    });
    t.after(async () => { release.resolve(); await client.close(); });
    const { page, errors } = client;
    page.on('requestfailed', request => {
        if (new URL(request.url()).searchParams.get('mode') === 'recommended') aborted.resolve();
    });
    await started.promise;
    await page.locator('.timeline-tab-button[data-tab="following"]').click();
    await page.locator('#timeline > .post[data-post-id="100"]').waitFor();
    await Promise.race([
        aborted.promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Superseded request not aborted')), 2000)),
    ]);
    release.resolve();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#timeline > .post[data-post-id="777"]').count(), 0);
    assert.deepEqual(errors, []);
});

for(const engine of ['chromium','webkit']) test(`${engine}: following and group new-post notices remain Add and wait for explicit replacement`,{
    timeout:90000,skip:engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH
},async t=>{
    const {states,onApi}=createApi();
    let socket, held=null, idReads=[];
    const client=await openClient({engine,mobile:true,posts:existing,onRealtime:ws=>{
        socket=ws;ws.onMessage(raw=>{if(JSON.parse(String(raw)).type==='ping')ws.send(JSON.stringify({type:'pong'}));});
    },onApi:async args=>{
        const {api,url,json}=args;
        if(api==='/posts/page'&&url.searchParams.get('mode')==='ids'){
            const raw=url.searchParams.get('ids');
            const ids=raw?.split(',').map(Number)||[];
            idReads.push(...ids);
            return json({posts:ids.map(newPost),context:{users:[author]},has_more:false}),true;
        }
        if(held && (api==='/groups/grp1/posts'||api==='/posts/page'&&url.searchParams.get('tab')==='following')){
            const gate=held;held=null;gate.started.resolve();await gate.release.promise;
        }
        return onApi(args);
    }});
    t.after(client.close);
    const {page,errors}=client;
    await page.locator('#timeline > .post').first().waitFor();
    for(const [index,tab] of ['following','group:grp1'].entries()){
        const state=states.get(tab);
        const selected=page.locator(`.timeline-tab-button[data-tab="${tab}"]`);
        await selected.click();
        await page.waitForFunction(()=>document.querySelectorAll('#timeline > .post').length===10);
        for(let n=0;n<50&&!socket;n++)await page.waitForTimeout(50);
        assert.ok(socket);
        const oldNodes=await page.locator('#timeline > .post').elementHandles();
        const ordinaryId=800+10*index;
        const notify=id=>socket.send(JSON.stringify({type:'timeline_post',stream:tab,post_id:id,author_id:author.id}));
        notify(ordinaryId);
        await waitForPost(page,ordinaryId);
        assert.deepEqual(await postIds(page),[String(ordinaryId),...existing.map(p=>String(p.id))]);
        assert.ok(await page.evaluate(nodes=>nodes.every(n=>n.isConnected),oldNodes));
        const replacementId=ordinaryId+1, realtimeId=ordinaryId+2;
        state.posts=[newPost(replacementId),existing[4]];
        const gate={started:Promise.withResolvers(),release:Promise.withResolvers()};
        held=gate;
        t.after(()=>gate.release.resolve());
        await selected.tap();await gate.started.promise;
        notify(realtimeId);
        // When the explicit head is pending the ID request must not overtake
        // it and paint a row that the refreshed head would remove.
        await page.waitForTimeout(500);
        assert.equal(idReads.filter(id=>id===realtimeId).length,0);
        gate.release.resolve();
        await waitForPost(page,realtimeId);
        assert.deepEqual(await postIds(page),[String(realtimeId),String(replacementId),'104']);
        assert.equal(idReads.filter(id=>id===realtimeId).length,1);
    }
    assert.deepEqual(errors,[]);
});

test('aborted replacement for a previously selected Home tab cannot paint into its successor', {timeout:60000},async t=>{
    const {states,onApi}=createApi();
    const held=Promise.withResolvers(),release=Promise.withResolvers(),aborted=Promise.withResolvers();
    let replace=false;
    const client=await openClient({mobile:true,posts:existing,onApi:async args=>{
        if(replace&&args.api==='/posts/page'&&args.url.searchParams.get('tab')==='following'){
            held.resolve();await release.promise;
            await args.json({posts:[newPost(999)],has_more:false}).catch(()=>{});
            return true;
        }
        return onApi(args);
    }});
    t.after(async()=>{release.resolve();await client.close();});
    const {page}=client;
    await page.locator('#timeline > .post').first().waitFor();
    const following=page.locator('.timeline-tab-button[data-tab="following"]');
    await following.click();
    await page.waitForFunction(()=>document.querySelector('#timeline [data-post-id="100"]'));
    await page.waitForTimeout(100);
    replace=true;
    page.on('requestfailed',request=>{
        if(new URL(request.url()).searchParams.get('tab')==='following')aborted.resolve();
    });
    await following.tap();await held.promise;
    await page.locator('.timeline-tab-button[data-tab="list:news"]').click();
    await page.waitForFunction(()=>document.querySelector('#timeline [data-post-id="100"]'));
    await Promise.race([aborted.promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error('old request not aborted')),2000))]);
    release.resolve();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#timeline > .post[data-post-id="999"]').count(),0);
    assert.deepEqual(await postIds(page),states.get('list:news').posts.map(p=>String(p.id)));
});

test('replacing one Home tab leaves another retained tab and its independent scroll untouched', {timeout:60000},async t=>{
    const {states,onApi}=createApi();
    const original=makePosts(24,{startId:400}), followingRows=makePosts(24,{startId:500}), freshFollowing=makePosts(24,{startId:600});
    states.get('foryou').posts=original;
    states.get('following').posts=followingRows;
    const client=await openClient({mobile:true,posts:original,onApi});
    t.after(client.close);
    const {page,errors}=client;
    await waitForPost(page,418);
    await scrollToPost(page,418);
    await page.waitForFunction(()=>JSON.stringify(sessionStorage).includes('418'));
    const anchor=page.locator('#timeline > .post[data-post-id="418"]');
    const top=await anchor.evaluate(el=>el.getBoundingClientRect().top);
    const originalAnchor=await anchor.elementHandle();
    const requestsBefore=states.get('foryou').requests.length;
    await page.locator('.timeline-tab-button[data-tab="following"]').click();
    await waitForPost(page,508);
    assert.equal(await page.evaluate(()=>scrollY),0);
    states.get('following').posts=freshFollowing;
    await tapActiveTab(page,true);
    await waitForPost(page,608);
    assert.deepEqual(await postIds(page),freshFollowing.map(p=>String(p.id)));
    await page.locator('.timeline-tab-button[data-tab="foryou"]').click();
    await waitForPost(page,418);
    assert.ok(await anchor.evaluate((el,original)=>el===original,originalAnchor));
    await page.waitForFunction(({top})=>Math.abs(document.querySelector('#timeline > .post[data-post-id="418"]').getBoundingClientRect().top-top)<=3,{top});
    assert.equal(states.get('foryou').requests.length,requestsBefore);
    assert.deepEqual(errors,[]);
});
