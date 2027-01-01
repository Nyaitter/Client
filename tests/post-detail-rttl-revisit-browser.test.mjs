import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatchPostClick, makePosts, openClient, postRoutes } from './support/client-harness.mjs';

const row = id => '#post-detail-content .post[data-post-id="' + id + '"]';
const author = { id: 18, name: 'Fixture reader', handle_id: 'reader' };
const me = { id: 17, name: 'Viewer', handle_id: 'viewer' };
function make(n, startId, parent = null, by = author) {
    return makePosts(n, { startId }).map(post => ({
        ...post, userid: by.id, author: by, ...(parent ? { reply_id: parent } : {}),
    }));
}
const twoFrames = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const wait = async (predicate, message) => {
    for (let i = 0; i < 200; i++) {
        if (predicate()) return;
        await new Promise(r => setTimeout(r, 25));
    }
    assert.fail(message);
};

for (const engine of ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])]) {
    test(engine + ': a later-page reply receives live children, and history reentry refetches authoritative head', { timeout: 90000 }, async t => {
        const [root] = make(1, 7000, null, me);
        const first = make(15, 7100, root.id);
        const [pageTwoParent] = make(1, 7200, root.id);
        const [child] = make(1, 7300, pageTwoParent.id);
        const [live] = make(1, 7400, root.id);
        const common = postRoutes(new Map([root, ...first, pageTwoParent, child, live].map(p => [String(p.id), p])));
        let socket, headCalls = 0, cursorCalls = 0, threadCalls = 0, currentHead = first;
        const gets = new Map();
        const c = await openClient({
            engine, posts: [root], onRealtime(ws) {
                socket = ws;
                ws.onMessage(raw => { if (JSON.parse(String(raw)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' })); });
            },
            onApi: async args => {
                const { api, url, json } = args;
                if (api === '/posts/' + root.id + '/thread') {
                    threadCalls++;
                    await json({ post: { ...root, reply_count: 16 }, ancestors: [], replies: first,
                        list_page: { order: 'related', posts: first, has_more: true, next_cursor: 'later' } });
                    return true;
                }
                if (api === '/posts/' + root.id + '/replies') {
                    const cursor = url.searchParams.get('cursor');
                    if (cursor) { cursorCalls++; await json({ replies: [pageTwoParent], has_more: false }); }
                    else { headCalls++; await json({ replies: currentHead, has_more: true, next_cursor: 'later' }); }
                    return true;
                }
                const id = Number(api.match(/^\/posts\/(\d+)$/)?.[1]);
                if (id) gets.set(id, (gets.get(id) || 0) + 1);
                return common(args);
            },
        });
        t.after(c.close);
        const { page } = c;
        await page.locator('#timeline .post').first().waitFor();
        await wait(() => socket, 'realtime socket absent');
        await dispatchPostClick(page, root.id);
        await page.locator(row(first.at(-1).id)).waitFor({ state: 'attached' });
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await page.locator(row(pageTwoParent.id)).waitFor({ state: 'attached' });
        assert.equal(cursorCalls, 1);
        const send = post => socket.send(JSON.stringify({ type: 'post_reply',
            post_id: post.reply_id, reply_id: post.id, author_id: post.author.id }));
        send(child); send(child);
        await page.locator('.thread-nested-reply ' + row(child.id).replace('#post-detail-content ', '')).waitFor({ state: 'attached', timeout: 10000 });
        assert.equal(await page.locator(row(child.id)).count(), 1);
        assert.equal(gets.get(child.id), 1);
        const parentOwnsChild = await page.evaluate(({ parent, child }) => {
            const node = document.querySelector('.post[data-post-id="' + parent + '"]');
            return Boolean(node?.nextElementSibling?.querySelector('.post[data-post-id="' + child + '"]'));
        }, { parent: pageTwoParent.id, child: child.id });
        assert.ok(parentOwnsChild, 'child is immediately after its actual cursor-page parent');
        // In the live related view Add preserves rows; only the server may
        // determine the newly ranked head on subsequent navigation.
        currentHead = [live, ...first];
        send(live);
        await page.locator(row(live.id)).waitFor({ state: 'attached' });
        assert.equal(await page.locator('#post-detail-content .post-list > .post').first().getAttribute('data-post-id'), String(first[0].id));
        const threadBefore = threadCalls, headsBefore = headCalls;
        await page.goBack();
        await page.waitForFunction(() => document.body.dataset.activeScreen === 'main-screen');
        await page.goForward();
        await page.waitForFunction(() => document.body.dataset.activeScreen === 'post-detail-screen');
        await page.locator('#post-detail-content .post-list > .post').first().waitFor({ state: 'visible' });
        await page.waitForFunction(id => document.querySelector('#post-detail-content .post-list > .post')?.dataset.postId === String(id), live.id, { timeout: 10000 });
        assert.equal(threadCalls, threadBefore, 'cached main/ancestry remains reusable');
        assert.ok(headCalls > headsBefore, 'embedded stale server head was invalidated');
        assert.equal(await page.locator(row(live.id)).count(), 1);
        assert.deepEqual(c.errors, []);
    });

    test(engine + ': own receipt adds exact reply once, and late receipt does not mutate a retired detail', { timeout: 90000 }, async t => {
        const [root] = make(1, 8000, null, me);
        const [old] = make(1, 8100, root.id, me);
        const firstText = 'same as previous reply';
        old.content = firstText;
        const [other] = make(1, 8101, root.id);
        const first = [old, other], created = new Map(), requests = [], posted = [];
        let socket, threadCalls = 0;
        const legacyGate = Promise.withResolvers();
        t.after(() => legacyGate.resolve());
        const all = new Map([root, ...first].map(p => [String(p.id), p]));
        const common = postRoutes(all);
        const c = await openClient({
            engine, posts: [root], reducedMotion: 'no-preference', accountSettings: { toast_duration: 15 },
            onRealtime(ws) {
                socket = ws;
                ws.onMessage(raw => { if (JSON.parse(String(raw)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' })); });
            },
            onApi: async args => {
                const { api, json, route } = args;
                requests.push({ api, method: route.request().method() });
                if (api === '/posts/' + root.id + '/thread') {
                    threadCalls++;
                    // Older cached thread does not identify the new post by text.
                    await json({ post: { ...root, reply_count: first.length }, ancestors: [], replies: first,
                        list_page: { order: 'related', posts: first, has_more: false } });
                    return true;
                }
                if (api === '/posts/' + root.id + '/replies') {
                    await json({ replies: [...first, ...created.values()], has_more: false });
                    return true;
                }
                if (api === '/posts' && route.request().method() === 'POST') {
                    const body = route.request().postDataJSON(), id = 9000 + posted.length;
                    const post = { ...make(1, id, root.id, me)[0], content: body.content };
                    posted.push({ id, body, post });
                    const legacy = id === 9002;
                    if (legacy) await legacyGate.promise;
                    await route.fulfill({ status: 202, json: { success: true, queued: true,
                        action_id: 'fixture-reply-' + id, ...(legacy ? {} : { result_event: true }) } });
                    return true;
                }
                return common(args);
            },
        });
        t.after(c.close);
        const { page } = c;
        await page.locator('#timeline .post').first().waitFor();
        await wait(() => socket, 'realtime socket absent');
        await dispatchPostClick(page, root.id);
        await page.locator(row(old.id)).waitFor({ state: 'attached' });
        const submit = async (text, index) => {
            await page.locator('.post-detail-reply-collapsed').click();
            const composer = page.locator('.post-form-container-detail');
            await composer.locator('#post-content').fill(text);
            await composer.locator('#post-submit-button').click();
            await wait(() => posted.length > index, 'own reply was not submitted');
            const receipt = posted[index];
            assert.equal(receipt.body.content, text);
            assert.equal(Number(receipt.body.post_as_user_id), me.id);
            await page.waitForFunction(() => {
                const wrap = document.querySelector('.post-detail-reply-wrap');
                return wrap && !wrap.classList.contains('is-morphing')
                    && !wrap.querySelector('.post-detail-reply-collapsed').classList.contains('hidden')
                    && wrap.querySelector('.post-form-container-detail').classList.contains('hidden');
            });
            return receipt;
        };
        const confirm = ({ id, post }) => {
            created.set(id, post); all.set(String(id), post);
            socket.send(JSON.stringify({ type: 'post_create_result', action_id: 'fixture-reply-' + id, success: true, scheduled: false, post_id: id }));
        };
        const echo = ({ id }) => socket.send(JSON.stringify({ type: 'post_reply', post_id: root.id, reply_id: id, author_id: me.id }));
        const before = threadCalls;
        const a = await submit(firstText, 0);
        assert.equal(threadCalls, before, 'accepted receipt never polls thread by message text');
        confirm(a); echo(a);
        await page.locator(row(a.id)).waitFor({ state: 'attached' });
        assert.equal(await page.locator(row(old.id)).count(), 1);
        assert.equal(await page.locator(row(a.id)).count(), 1);
        assert.equal(requests.filter(r => r.api === '/posts/' + a.id && r.method === 'GET').length, 1);
        assert.equal(await page.locator('#post-detail-content .post-list > .post').first().getAttribute('data-post-id'), String(old.id), 'own Add does not switch list mode or replace existing rows');
        const toast = page.locator('.nyaitter-toast.is-clickable:not(.is-leaving)').first();
        await toast.waitFor({ state: 'visible' });
        await toast.locator('.nyaitter-toast-close').click();

        const b = await submit('reply after leaving', 1);
        await page.evaluate(() => { window.__oldOwnList = document.querySelector('#post-detail-content .post-list'); });
        await page.goBack();
        await page.waitForFunction(() => document.body.dataset.activeScreen === 'main-screen');
        confirm(b);
        await page.locator('.nyaitter-toast.is-clickable:not(.is-leaving)').first().waitFor({ state: 'visible' });
        await twoFrames(page);
        assert.equal(requests.filter(r => r.api === '/posts/' + b.id && r.method === 'GET').length, 0,
            'private receipt does not fetch a stale detail after Back');
        assert.ok(await page.evaluate(id => !window.__oldOwnList.querySelector('[data-post-id="' + id + '"]'), b.id));
        await page.goForward();
        await page.waitForFunction(() => document.body.dataset.activeScreen === 'post-detail-screen');
        await page.locator(row(b.id)).waitFor({ state: 'attached' });
        assert.equal(await page.locator(row(b.id)).count(), 1);
        assert.equal(threadCalls, before, 'stale thread head was refreshed without thread polling');

        // Legacy server accepts after navigation but offers neither receipt nor
        // an echo to this retired screen. Never infer the post by its text:
        // a history reentry must instead request the authoritative reply head.
        const visibleToast = page.locator('.nyaitter-toast.is-clickable:not(.is-leaving)').first();
        if (await visibleToast.count()) await visibleToast.locator('.nyaitter-toast-close').click();
        await page.locator('.post-detail-reply-collapsed').click();
        const legacyComposer = page.locator('.post-form-container-detail');
        await legacyComposer.locator('#post-content').fill('legacy accepted on previous screen');
        await legacyComposer.locator('#post-submit-button').click();
        await wait(() => posted.length === 3, 'legacy request did not start');
        const legacy = posted[2];
        await page.goBack();
        await page.waitForFunction(() => document.body.dataset.activeScreen === 'main-screen');
        const accepted = page.waitForResponse(r => new URL(r.url()).pathname === '/fixture-api/posts'
            && r.request().method() === 'POST');
        created.set(legacy.id, legacy.post); all.set(String(legacy.id), legacy.post);
        legacyGate.resolve();
        await (await accepted).finished();
        await page.locator('.nyaitter-toast:not(.is-leaving)').filter({ hasText: /ポストしました|Posted/ }).first().waitFor({ state: 'visible' });
        assert.equal(requests.filter(r => r.api === '/posts/' + legacy.id && r.method === 'GET').length, 0);
        await page.goForward();
        await page.waitForFunction(() => document.body.dataset.activeScreen === 'post-detail-screen');
        await page.locator(row(legacy.id)).waitFor({ state: 'attached' });
        assert.equal(await page.locator(row(legacy.id)).count(), 1);
        assert.equal(threadCalls, before, 'legacy reentry uses authoritative head, no text-match polling');
        assert.deepEqual(c.errors, []);
    });
}
