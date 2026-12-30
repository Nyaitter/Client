import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const TWEMOJI_BASE = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/';
const TWEMOJI_HAND = `${TWEMOJI_BASE}1f595.svg`;
const STUB_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36"><rect width="36" height="36" fill="#ffcc4d"/></svg>';

const author = { id: 18, name: 'マレンコフ🖕', handle_id: 'marenkov' };
const viewer = { id: 17, name: 'nyantorusabu', handle_id: 'nyantorusabu' };

function makePosts() {
    return [
        { id: 101, userid: viewer.id, content: '🖕', author: viewer, created_at: '2026-12-30T00:00:00Z' },
        { id: 102, userid: viewer.id, content: 'てすと🖕', author: viewer, created_at: '2026-12-30T00:01:00Z' },
        { id: 103, userid: viewer.id, content: '**太字** 🖕', author: viewer, created_at: '2026-12-30T00:02:00Z' },
        { id: 104, userid: viewer.id, content: '[color=red]赤🖕[/color]', author: viewer, created_at: '2026-12-30T00:03:00Z' },
        { id: 105, userid: viewer.id, content: '[リンク](https://example.com) 🖕', author: viewer, created_at: '2026-12-30T00:04:00Z' },
        { id: 106, userid: author.id, content: '通常本文', author, created_at: '2026-12-30T00:05:00Z' },
    ];
}

async function openTwemojiClient({ emoji = 'twemoji', mobile = true, posts = makePosts() } = {}) {
    const twemojiRequests = [];
    const byId = new Map(posts.map((post) => [String(post.id), post]));
    const client = await openClient({
        mobile,
        posts,
        accountSettings: emoji === undefined ? {} : { emoji },
        onApi: async ({ api, json }) => {
            let match;
            if ((match = api.match(/^\/posts\/(\d+)\/thread$/))) {
                return json({ post: byId.get(match[1]), ancestors: [], replies: [], has_more: false }), true;
            }
            if ((match = api.match(/^\/posts\/(\d+)\/activity$/))) return json({ counts: { quotes: 0 } }), true;
            if ((match = api.match(/^\/posts\/(\d+)\/replies$/))) return json({ replies: [], has_more: false }), true;
            if ((match = api.match(/^\/posts\/(\d+)\/related$/))) return json({ posts: [], has_more: false }), true;
            if (api === '/notes/bulk') return json({ notes: {} }), true;
            if ((match = api.match(/^\/posts\/(\d+)$/))) return json({ post: byId.get(match[1]) }), true;
            return false;
        },
        onExternalRoute: async ({ route, url }) => {
            if (url.href.startsWith(TWEMOJI_BASE)) {
                twemojiRequests.push(url.href);
                await route.fulfill({ contentType: 'image/svg+xml', body: STUB_SVG });
                return true;
            }
            return false;
        },
    });
    return { ...client, twemojiRequests };
}

async function waitForImages(page) {
    await page.waitForFunction(() => [...document.querySelectorAll('img.emoji')]
        .every((img) => img.complete && img.naturalWidth > 0));
}

const postEmojiInfo = (page, postId, scope = '#timeline') => page.evaluate(({ postId, scope }) => {
    const root = document.querySelector(`${scope} .post[data-post-id="${postId}"]`)
        || document.querySelector(`${scope}[data-post-id="${postId}"]`);
    const content = root?.querySelector('.post-content');
    const name = root?.querySelector('.post-author-name');
    return {
        contentHTML: content?.innerHTML,
        contentText: content?.textContent,
        contentImgs: [...(content?.querySelectorAll('img.emoji') || [])].map((img) => ({
            src: img.getAttribute('src'), alt: img.getAttribute('alt'), loaded: img.complete && img.naturalWidth > 0,
        })),
        nameHTML: name?.innerHTML,
        nameText: name?.textContent,
        nameImgs: [...(name?.querySelectorAll('img.emoji') || [])].map((img) => img.getAttribute('src')),
    };
}, { postId: String(postId), scope });

for (const [label, mobile] of [['mobile', true], ['pc', false]]) {
    test(`twemoji setting renders post bodies and author names as Twemoji images (${label})`, { timeout: 90000 }, async (t) => {
        const client = await openTwemojiClient({ emoji: 'twemoji', mobile });
        t.after(client.close);
        const { page, errors, twemojiRequests } = client;
        await page.locator('#timeline > .post[data-post-id="101"]').waitFor();
        await page.waitForFunction(() => document.querySelectorAll('#timeline .post-content img.emoji').length >= 5);
        await waitForImages(page);

        for (const id of [101, 102, 103, 104, 105]) {
            const info = await postEmojiInfo(page, id);
            assert.equal(info.contentImgs.length, 1, `post ${id} should have one Twemoji image: ${info.contentHTML}`);
            assert.equal(info.contentImgs[0].src, TWEMOJI_HAND);
            assert.equal(info.contentImgs[0].alt, '🖕');
            assert.equal(info.contentImgs[0].loaded, true);
            assert.ok(!info.contentText.includes('🖕'), `post ${id} must not leave the raw emoji in text: ${info.contentHTML}`);
        }

        const strong = await postEmojiInfo(page, 103);
        assert.ok(strong.contentHTML.includes('<strong>太字</strong>'), strong.contentHTML);
        const decorated = await postEmojiInfo(page, 104);
        assert.ok(decorated.contentHTML.includes('nyarkdown-decoration'), decorated.contentHTML);
        const linked = await postEmojiInfo(page, 105);
        assert.ok(linked.contentHTML.includes('href="https://example.com/"'), linked.contentHTML);

        // 絵文字を含む表示名も Twemoji になる。
        const named = await postEmojiInfo(page, 106);
        assert.deepEqual(named.nameImgs, [TWEMOJI_HAND]);
        assert.ok(!named.nameText.includes('🖕'), named.nameHTML);
        assert.ok(named.contentHTML.includes('<p>通常本文</p>'), named.contentHTML);

        // 投稿詳細でも同じ。
        await page.evaluate(() => { window.location.hash = '#post/101'; });
        await page.locator('.post-detail-main').waitFor();
        await page.waitForFunction(() => Boolean(document.querySelector('.post-detail-main .post-content img.emoji')));
        const detail = await page.evaluate(() => ({
            contentHTML: document.querySelector('.post-detail-main .post-content')?.innerHTML,
            nameHTML: document.querySelector('.post-detail-main .post-author-name')?.innerHTML,
        }));
        assert.ok(detail.contentHTML.includes('img class="emoji"'), detail.contentHTML);
        assert.ok(detail.contentHTML.includes(TWEMOJI_HAND), detail.contentHTML);
        assert.ok(twemojiRequests.includes(TWEMOJI_HAND), `Twemoji CDN was not requested: ${JSON.stringify(twemojiRequests)}`);
        assert.deepEqual(errors, []);
    });
}

test('unset emoji setting defaults to Twemoji conversion', { timeout: 90000 }, async (t) => {
    const client = await openTwemojiClient({ emoji: undefined });
    t.after(client.close);
    const { page, errors } = client;
    await page.locator('#timeline > .post[data-post-id="101"]').waitFor();
    await page.waitForFunction(() => Boolean(document.querySelector('#timeline > .post[data-post-id="101"] .post-content img.emoji')));
    const info = await postEmojiInfo(page, 101);
    assert.equal(info.contentImgs.length, 1);
    assert.equal(info.contentImgs[0].src, TWEMOJI_HAND);
    assert.deepEqual(errors, []);
});

test('default (OS) emoji setting keeps raw emoji instead of Twemoji images', { timeout: 90000 }, async (t) => {
    const client = await openTwemojiClient({ emoji: 'default' });
    t.after(client.close);
    const { page, errors, twemojiRequests } = client;
    await page.locator('#timeline > .post[data-post-id="101"]').waitFor();
    await page.waitForTimeout(300);
    for (const id of [101, 102, 103, 104, 105]) {
        const info = await postEmojiInfo(page, id);
        assert.equal(info.contentImgs.length, 0, `post ${id} must keep the raw emoji: ${info.contentHTML}`);
        assert.ok(info.contentText.includes('🖕'), `post ${id} should show the raw emoji: ${info.contentHTML}`);
    }
    const named = await postEmojiInfo(page, 106);
    assert.equal(named.nameImgs.length, 0);
    assert.ok(named.nameText.includes('🖕'));
    assert.ok(!twemojiRequests.some((url) => url.endsWith('1f595.svg') && named.nameHTML.includes('img')), named.nameHTML);
    assert.equal(await page.locator('#timeline .post-content img.emoji').count(), 0);
    assert.deepEqual(errors, []);
});

test('emojione setting goes through the emoji renderer instead of bypassing it', { timeout: 90000 }, async (t) => {
    const client = await openTwemojiClient({ emoji: 'emojione', posts: makePosts().slice(0, 1) });
    t.after(client.close);
    const { page, errors } = client;
    await page.locator('#timeline > .post[data-post-id="101"]').waitFor();
    await page.evaluate(() => {
        globalThis.emojione = {
            toImage: (html) => html.replaceAll('🖕', '<img class="emojione" src="/emoji/emojione-hand.svg" alt="🖕">'),
        };
        window.location.hash = '#post/101';
    });
    await page.locator('.post-detail-main').waitFor();
    await page.waitForFunction(() => Boolean(document.querySelector('.post-detail-main .post-content img.emojione')));
    const html = await page.evaluate(() => document.querySelector('.post-detail-main .post-content')?.innerHTML);
    assert.ok(html.includes('class="emojione"'), html);
    assert.ok(html.includes('/emoji/emojione-hand.svg'), html);
    assert.deepEqual(errors, []);
});
