import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const existing = makePosts(10, { startId: 100 });

function newPost(id, content) {
    return {
        id,
        userid: 17,
        content,
        author: { id: 17, name: 'Viewer', handle_id: 'viewer' },
        created_at: '2026-12-29T00:00:00Z',
    };
}

const batchA = [newPost(90, '新着ポスト A'), newPost(91, '新着ポスト B'), newPost(92, '新着ポスト C')];
const batchB = [newPost(80, '新着ポスト X'), newPost(81, '新着ポスト Y'), newPost(82, '新着ポスト Z')];

const listIds = (page) => page.evaluate(() => [...document.querySelectorAll('#timeline > .post[data-post-id]')]
    .map((element) => element.dataset.postId));

function pullToRefresh(page, mobile) {
    if (!mobile) return page.keyboard.press('Alt+KeyR');
    return page.evaluate(() => {
        const target = document.querySelector('#timeline > .post');
        const makeTouch = (y) => new Touch({
            identifier: 7, target, clientX: 120, clientY: y, pageX: 120, pageY: y,
            radiusX: 2, radiusY: 2, force: 1,
        });
        const fire = (type, touch, active) => {
            target.dispatchEvent(new TouchEvent(type, {
                bubbles: true, cancelable: true,
                touches: active ? [touch] : [],
                targetTouches: active ? [touch] : [],
                changedTouches: [touch],
            }));
        };
        const start = makeTouch(200);
        fire('touchstart', start, true);
        fire('touchmove', makeTouch(420), true);
        fire('touchend', makeTouch(420), false);
    });
}

function tapActiveTab(page) {
    return page.evaluate(() => {
        document.querySelector('.timeline-tab-button.active')
            .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    });
}

for (const [label, mobile] of [['mobile', true], ['pc', false]]) {
    test(`pull-to-refresh replaces recommended posts (${label})`, { timeout: 90000 }, async (t) => {
        let serverHead = existing;
        const client = await openClient({
            mobile,
            posts: existing,
            onApi: async ({ api, json }) => {
                if (api === '/posts/page' || api === '/posts/recommended/head') return json({
                    posts: serverHead,
                    context: { users: [{ id: 17, name: 'Viewer', handle_id: 'viewer' }] },
                    has_more: false,
                }), true;
                return false;
            },
        });
        t.after(client.close);
        const { page, errors } = client;
        await page.locator('#timeline > .post').first().waitFor();
        await page.waitForTimeout(300);
        assert.equal((await listIds(page)).length, 10);

        serverHead = [batchA[0], existing[4], batchA[1], batchA[2]];
        await pullToRefresh(page, mobile);
        await page.waitForFunction(() => document.querySelectorAll('#timeline > .post[data-post-id]').length === 4);
        const ids = await listIds(page);
        assert.deepEqual(ids, ['90', '104', '91', '92']);
        assert.equal(new Set(ids).size, 4);
        assert.equal(await page.evaluate(() => window.scrollY), 0);
        assert.deepEqual(errors, []);
    });

    test(`tab re-tap replaces recommended posts and returns to the top (${label})`, { timeout: 90000 }, async (t) => {
        let serverHead = existing;
        const client = await openClient({
            mobile,
            posts: existing,
            onApi: async ({ api, json }) => {
                if (api === '/posts/page' || api === '/posts/recommended/head') return json({
                    posts: serverHead,
                    context: { users: [{ id: 17, name: 'Viewer', handle_id: 'viewer' }] },
                    has_more: false,
                }), true;
                return false;
            },
        });
        t.after(client.close);
        const { page, errors } = client;
        await page.locator('#timeline > .post').first().waitFor();
        await page.waitForTimeout(300);
        await page.evaluate(() => {
            const target = document.querySelector('#timeline > .post[data-post-id="106"]');
            window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY - 30);
        });
        await page.waitForTimeout(200);
        // An already displayed post remains eligible and can be placed first.
        serverHead = [existing[6], ...batchB];
        await tapActiveTab(page);
        await page.waitForFunction(() => document.querySelectorAll('#timeline > .post[data-post-id]').length === 4);
        assert.deepEqual(await listIds(page), ['106', '80', '81', '82']);
        assert.equal(await page.evaluate(() => window.scrollY), 0);
        assert.deepEqual(errors, []);
    });
}

test('a full ranked replacement has no chronological gap (mobile)', { timeout: 90000 }, async (t) => {
    const freshPage = Array.from({ length: 30 }, (_, index) => newPost(300 + index, `大量の新着 ${index}`));
    let mode = 'initial';
    const client = await openClient({
        mobile: true,
        posts: existing,
        onApi: async ({ api, url, json }) => {
            if (api !== '/posts/page' && api !== '/posts/recommended/head') return false;
            if (mode === 'initial') {
                return json({ posts: existing, context: { users: [] }, has_more: false }), true;
            }
            return json({
                posts: freshPage,
                context: { users: [] },
                has_more: true,
                next_cursor: 'gap-cursor',
            }), true;
        },
    });
    t.after(client.close);
    const { page, errors } = client;
    await page.locator('#timeline > .post').first().waitFor();
    await page.waitForTimeout(300);
    mode = 'refresh';

    await tapActiveTab(page);
    await page.waitForFunction(() => document.querySelectorAll('#timeline > .post[data-post-id]').length === 30);
    const ids = await listIds(page);
    assert.deepEqual(ids, freshPage.map((post) => String(post.id)));
    assert.equal(new Set(ids).size, 30);
    assert.equal(await page.locator('.timeline-gap').count(), 0);
    assert.deepEqual(errors, []);
});
