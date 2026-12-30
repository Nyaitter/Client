import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { openClient, makePosts } from './support/client-harness.mjs';

const initial = makePosts(24, { startId: 100 }).map(post => ({
    ...post, userid: 18, author: { id: 18, name: '作者', handle_id: 'author' },
}));
function post(id, authorId = 19) {
    return {
        id, userid: authorId, author: { id: authorId, name: '新しい作者' },
        content: 'おすすめ', created_at: '2026-12-30T00:00:00Z',
    };
}
const idsInOrder = page => page.evaluate(() =>
    [...document.querySelectorAll('#timeline > .post[data-post-id]')].map(node => Number(node.dataset.postId)));

for (const engine of ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])]) {
    test(`ForYou adds only committed unique posts, reports actual count, and sends displayed history (${engine})`,
        { timeout: 90000 }, async (t) => {
            let batch = [];
            const requests = [];
            const viewer = { id: 17, name: '閲覧者', handle_id: 'viewer', block: [20], settings: {} };
            const client = await openClient({ engine, mobile: true, posts: initial, onApi: async ({ api, route, json }) => {
                if (api === '/auth/me') return json({ user: viewer }), true;
                if (api === '/posts/page') return json({ posts: initial, has_more: false }), true;
                if (api === '/posts/recommended/head') {
                    assert.equal(route.request().method(), 'POST');
                    requests.push(route.request().postDataJSON());
                    return json({ posts: batch, has_more: true, next_cursor: 'ignored' }), true;
                }
                return false;
            } });
            t.after(client.close);
            const { page, errors } = client;
            await page.locator('#timeline > .post').first().waitFor();
            await page.waitForTimeout(300);
            await page.locator('#timeline > .post[data-post-id="100"]').scrollIntoViewIfNeeded();
            await page.waitForTimeout(300);
            await page.evaluate(() => {
                const target = document.querySelector('#timeline > .post[data-post-id="108"]');
                window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY - window.innerHeight / 2);
            });
            await page.waitForTimeout(250);
            const active = page.locator('.timeline-tab-button.active').first();
            // Duplicate, blocked, and not renderable rows must never inflate the count.
            batch = [post(100), post(201), post(201), post(202, 20), {
                id: 203, content: 'No author', created_at: '2026-12-30T00:00:00Z',
            }, post(204)];
            await active.click();
            await page.waitForFunction(() => document.querySelector('#timeline > .post[data-post-id="204"]'));
            await page.waitForTimeout(300);
            assert.deepEqual(await idsInOrder(page), [201, 204, ...initial.map(p => p.id)]);
            const indicator = page.locator('#new-posts-indicator button');
            await indicator.waitFor({ state: 'visible' });
            assert.match(await indicator.getAttribute('aria-label'), /\(2\)$/);
            assert.equal(requests.length, 1);
            assert.equal(requests[0].present_ids.length, initial.length);
            const seen = requests[0].seen.map(row => row.id);
            assert.ok(seen.includes(100), JSON.stringify(seen));
            assert.ok(seen.includes(108), JSON.stringify(seen));
            assert.ok(!seen.includes(123), JSON.stringify(seen));
            assert.ok(requests[0].seen.length < requests[0].present_ids.length);
            batch = [post(201), post(204)];
            await active.click();
            await page.waitForTimeout(350);
            assert.deepEqual(await idsInOrder(page), [201, 204, ...initial.map(p => p.id)]);
            assert.match(await indicator.getAttribute('aria-label'), /\(2\)$/);
            // A second committed refresh adds exactly one; current contents and seen
            // history exclude unviewed newly fetched cards.
            batch = [post(204), post(205)];
            await active.click();
            await page.waitForFunction(() => document.querySelector('#timeline > .post[data-post-id="205"]'));
            await page.waitForTimeout(200);
            assert.match(await indicator.getAttribute('aria-label'), /\(3\)$/);
            assert.ok(requests.at(-1).present_ids.includes(201));
            assert.ok(!requests.at(-1).seen.some(row => row.id === 201));
            assert.equal(await page.locator('.timeline-gap').count(), 0);
            await indicator.click();
            await page.waitForFunction(() => window.scrollY <= 1);
            await page.locator('#new-posts-indicator').waitFor({ state: 'hidden' });
            assert.deepEqual(errors, []);
        });
}

test('ForYou view history survives reload but never crosses viewer identity', { timeout: 60000 }, async (t) => {
    let accountId = 17;
    const heads = [];
    const client = await openClient({
        mobile: true, posts: initial,
        onApi: async ({ api, route, json }) => {
            if (api === '/auth/me') return json({ user: { id: accountId, name: 'Viewer', settings: {} } }), true;
            if (api === '/posts/page') return json({ posts: initial, has_more: false }), true;
            if (api === '/posts/recommended/head') {
                heads.push({ viewer: accountId, ...route.request().postDataJSON() });
                return json({ posts: initial, has_more: false }), true;
            }
            return false;
        },
    });
    t.after(client.close);
    const { page } = client;
    await page.locator('#timeline > .post').first().waitFor();
    await page.locator('#timeline > .post[data-post-id="100"]').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
        const history = JSON.parse(localStorage.getItem('nyaitter_foryou_history') || '{}');
        return Object.values(history).some(rows => rows.some(([id]) => id === 100));
    });
    // Force the initial-page network route rather than an ordinary cache restoration.
    await page.evaluate(() => localStorage.removeItem('nyaitter_page_cache'));
    await page.reload();
    await page.locator('#timeline > .post').first().waitFor();
    assert.ok(heads.some(head => head.viewer === 17 && head.seen.some(row => row.id === 100)));
    accountId = 37;
    await page.evaluate(() => localStorage.removeItem('nyaitter_page_cache'));
    await page.reload();
    await page.locator('#timeline > .post').first().waitFor();
    assert.ok(!heads.some(head => head.viewer === 37 && head.seen.some(row => row.id === 100)));
});

async function builtTimelineModule() {
    const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
    const dir = index.match(/dist\/([^/]+)\/startup\.js/)[1];
    const filename = (await readdir(new URL('../dist/' + dir + '/', import.meta.url)))
        .find(name => /^timelineScreen\..+\.js$/.test(name));
    return '/dist/' + dir + '/' + filename;
}

test('hidden realtime signals coalesce and a superseded viewer cannot receive late head posts', { timeout: 90000 }, async t => {
    let accountId = 17;
    let releaseHead;
    const heads = [];
    const client = await openClient({
        posts: initial, mobile: true,
        onApi: async ({ api, route, json }) => {
            if (api === '/auth/me') return json({ user: { id: accountId, name: 'Viewer', settings: {} } }), true;
            if (api === '/posts/page') return json({ posts: initial, has_more: false }), true;
            if (api === '/posts/recommended/head') {
                const viewer = accountId;
                heads.push(viewer);
                if (viewer === 17 && heads.length === 1) {
                    await new Promise(resolve => { releaseHead = resolve; });
                    return json({ posts: [post(901)], has_more: false }), true;
                }
                return json({ posts: [], has_more: false }), true;
            }
            return false;
        },
    });
    t.after(client.close);
    const { page } = client;
    await page.locator('#timeline > .post').first().waitFor();
    const timelineModule = await builtTimelineModule();
    await page.evaluate(async url => {
        window.__testSignal = (await import(url)).handleRealtimeForyouSignal;
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
        for (let i = 0; i < 10; i++) window.__testSignal();
    }, timelineModule);
    await page.waitForTimeout(400);
    assert.deepEqual(heads, []);
    await page.evaluate(() => {
        delete document.visibilityState;
        document.dispatchEvent(new Event('visibilitychange'));
    });
    for (let i = 0; i < 20 && !releaseHead; i++) await page.waitForTimeout(100);
    assert.deepEqual(heads, [17]);
    await page.evaluate(() => {
        for (let i = 0; i < 20; i++) window.__testSignal();
    });
    accountId = 37;
    await page.evaluate(() => window.NyaitterOnLoginSuccess());
    releaseHead();
    await page.waitForTimeout(500);
    assert.ok(!(await idsInOrder(page)).includes(901));
    assert.ok(!heads.slice(1).includes(17));
    assert.equal(await page.locator('#new-posts-indicator').isVisible(), false);
    assert.deepEqual(client.errors, []);
});

test('oversized present list, zero additions, and preserved bottom paging', { timeout: 90000 }, async t => {
    const base = initial.slice(0, 10);
    const headRequests = [];
    const bottomQueries = [];
    let reply = [];
    const client = await openClient({ posts: base, mobile: true,
        onApi: async ({ api, url, route, json }) => {
            if (api === '/posts/page') {
                const offset = Number(url.searchParams.get('offset') || 0);
                if (offset) {
                    bottomQueries.push(offset);
                    return json({ posts: [post(481)], has_more: false }), true;
                }
                return json({ posts: base, has_more: true, next_cursor: 'existing-cursor' }), true;
            }
            if (api === '/posts/recommended/head') {
                headRequests.push(route.request().postDataJSON());
                return json({ posts: reply, has_more: true, next_cursor: 'must-not-replace-bottom' }), true;
            }
            return false;
        },
    });
    t.after(client.close);
    const { page } = client;
    await page.locator('#timeline > .post').first().waitFor();
    await page.evaluate(() => {
        const timeline = document.getElementById('timeline');
        const trigger = timeline.querySelector('.load-more-trigger');
        const fragment = document.createDocumentFragment();
        for (let i = 0; i < 1030; i++) {
            const node = document.createElement('div');
            node.className = 'post';
            node.dataset.postId = String(1000 + i);
            node.style.minHeight = '40px';
            fragment.appendChild(node);
        }
        timeline.insertBefore(fragment, trigger);
        window.scrollTo(0, 400);
    });
    await page.waitForTimeout(300);
    const active = page.locator('.timeline-tab-button.active').first();
    // The duplicate is outside the server-bound present list; the client must
    // still deduplicate against every mounted top-level card at commit.
    reply = [post(2029), post(900), post(900)];
    await active.click();
    await page.waitForFunction(() => document.querySelector('#timeline > .post[data-post-id="900"]'));
    assert.equal(headRequests[0].present_ids.length, 1024);
    assert.ok(!headRequests[0].present_ids.includes(2029));
    assert.equal(await page.locator('#timeline > .post[data-post-id="2029"]').count(), 1);
    assert.equal(await page.locator('#timeline > .post[data-post-id="900"]').count(), 1);
    assert.match(await page.locator('#new-posts-indicator button').getAttribute('aria-label'), /\(1\)$/);
    reply = [];
    await active.click();
    await page.waitForTimeout(350);
    assert.equal(headRequests.length, 2);
    assert.match(await page.locator('#new-posts-indicator button').getAttribute('aria-label'), /\(1\)$/);
    await page.waitForTimeout(350);
    assert.equal(headRequests.length, 2, 'an empty response must not trigger another request');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    for (let i = 0; i < 20 && !bottomQueries.length; i++) await page.waitForTimeout(150);
    assert.ok(bottomQueries.length > 0);
    assert.equal(bottomQueries[0], 30);
});

test('another browser tab contributes only its matching server/viewer history', { timeout: 60000 }, async t => {
    const requests = [];
    const client = await openClient({ posts: initial, mobile: true,
        onApi: async ({ api, route, json }) => {
            if (api !== '/posts/recommended/head') return false;
            requests.push(route.request().postDataJSON());
            return json({ posts: [], has_more: false }), true;
        },
    });
    t.after(client.close);
    const { page, context } = client;
    await page.locator('#timeline > .post').first().waitFor();
    await page.locator('#timeline > .post[data-post-id="100"]').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
        const history = JSON.parse(localStorage.getItem('nyaitter_foryou_history') || '{}');
        return Object.values(history).some(rows => rows.some(([id]) => id === 100));
    });
    const endpoint = await page.evaluate(() => globalThis.NyaitterClientConfig.apiUrl('/posts'));
    const other = await context.newPage();
    const url = new URL('/history-fixture', page.url()).href;
    await other.route(url, route => route.fulfill({ contentType: 'text/html', body: '<html><body>history</body></html>' }));
    await other.goto(url);
    await other.evaluate(endpoint => {
        const now = Date.now();
        localStorage.setItem('nyaitter_foryou_history', JSON.stringify({
            [JSON.stringify([endpoint, 17])]: [[777, now]],
            [JSON.stringify([endpoint, 37])]: [[888, now]],
            [JSON.stringify([endpoint + '/another', 17])]: [[889, now]],
        }));
    }, endpoint);
    await other.close();
    await page.bringToFront();
    await page.waitForTimeout(300);
    await page.locator('.timeline-tab-button.active').first().click();
    for (let i = 0; i < 20 && requests.length === 0; i++) await page.waitForTimeout(100);
    const seen = requests[0].seen.map(row => row.id);
    assert.ok(seen.includes(100), JSON.stringify(seen));
    assert.ok(seen.includes(777), JSON.stringify(seen));
    assert.ok(!seen.includes(888) && !seen.includes(889), JSON.stringify(seen));
});

for (const engine of ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])]) {
    test(`ForYou canonicalizes plain reposts while keeping text and media quotes (${engine})`, { timeout: 90000 }, async t => {
        const original = post(701);
        const another = post(702);
        const wrapper = (id, source, props = {}) => ({
            ...post(id), content: '', repost_to: source.id, reposted_post: source, ...props,
        });
        const base = [wrapper(500, original), ...initial];
        let requests = [];
        const client = await openClient({ engine, mobile: true, posts: base,
            onApi: async ({ api, route, json }) => {
                if (api === '/posts/page') return json({ posts: base, has_more: false }), true;
                if (api === '/uploads/file') return route.fulfill({ contentType: 'image/gif',
                    body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') }), true;
                if (api === '/posts/recommended/head') {
                    requests.push(route.request().postDataJSON());
                    return json({ posts: [
                        original, wrapper(501, original), wrapper(502, original, { content: '引用' }),
                        wrapper(503, original, { attachments: [{ id: 1, type: 'image', key: '19/quote-fixture.gif', name: '画像', width: 80, height: 80 }] }),
                        wrapper(506, original, { isArticle: true, articleTitle: '記事引用' }),
                        wrapper(504, another), another, wrapper(505, another),
                    ], has_more: false }), true;
                }
                return false;
            },
        });
        t.after(client.close);
        const { page } = client;
        await page.locator('#timeline > .post[data-post-id="500"]').waitFor();
        await page.locator('#timeline > .post[data-post-id="500"]').scrollIntoViewIfNeeded();
        await page.waitForTimeout(350);
        await page.evaluate(() => {
            const node = document.querySelector('#timeline > .post[data-post-id="108"]');
            window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - window.innerHeight / 2);
        });
        await page.waitForTimeout(250);
        await page.locator('.timeline-tab-button.active').first().click();
        await page.waitForFunction(() => document.querySelector('#timeline > .post[data-post-id="504"]'));
        assert.deepEqual((await idsInOrder(page)).slice(0, 5), [502, 503, 506, 504, 500]);
        assert.ok(requests[0].present_ids.includes(500) && requests[0].present_ids.includes(701));
        assert.ok(requests[0].seen.some(row => row.id === 500) && requests[0].seen.some(row => row.id === 701));
        assert.equal(await page.locator('#timeline > .post[data-post-id="503"]').getAttribute('data-action-target-id'), '503');
        assert.equal(await page.locator('#timeline > .post[data-post-id="503"] .nested-repost-container .post').count(), 1);
        assert.equal(await page.locator('#timeline > .post[data-post-id="503"] .attachment-image').count(), 1);
        assert.equal(await page.locator('#timeline > .post[data-post-id="506"]').getAttribute('data-action-target-id'), '506');
        assert.equal(await page.locator('#timeline > .post[data-post-id="506"] .post-content h3').textContent(), '記事引用');
        assert.match(await page.locator('#new-posts-indicator button').getAttribute('aria-label'), /\(4\)$/);
        assert.deepEqual(client.errors, []);
    });
}
