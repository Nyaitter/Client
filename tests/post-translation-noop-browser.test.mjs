import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openClient, makePosts } from './support/client-harness.mjs';

test('no-op hints skip only matching text and disappear after saving an edit', async t => {
    const same = 'これは翻訳が不要です。';
    const sameMask = 'ここから先はネタバレです。';
    const other = 'Needs translation now';
    const otherMask = 'Warning before opening';
    const explicitNull = 'Try the old path with null';
    const omitted = 'Try the old path without a field';
    const cardText = 'This text is separate from the link card';
    const edited = 'My post became English';
    const posts = makePosts(6).map((post, i) => ({ ...post, attachments: [], community_notes: [], ...[
        { content: same, translation_noop_language: 'ja' },
        { content: other, translation_noop_language: 'ko', mask: true, mask_reason: sameMask, translation_noop_mask_language: 'ja' },
        { content: 'この本文は翻訳不要です。', translation_noop_language: 'ja', mask: true, mask_reason: otherMask, translation_noop_mask_language: null },
        { content: explicitNull, translation_noop_language: null },
        { content: omitted },
        { content: '[attach=@url-v1 /]\n' + cardText, translation_noop_language: 'ja' },
    ][i] }));
    const calls = [];
    const c = await openClient({ posts, onApi: async ({ api, route, json }) => {
        if (api === '/translate') {
            const text = route.request().postDataJSON().text;
            calls.push(text);
            const japanese = text === same || text === sameMask || text === posts[2].content;
            await json({ translated_text: japanese ? text : '訳:' + text, source_language: japanese ? 'ja' : 'en', target_language: 'ja' });
            return true;
        }
        if (api === '/posts/100' && route.request().method() === 'PUT') {
            const { translation_noop_language, ...old } = posts[0];
            assert.equal(route.request().postDataJSON().content, edited);
            posts[0] = { ...old, content: edited, translation_noop_mask_language: null };
            await json({ success: true, queued: false, post: posts[0] });
            return true;
        }
        if (api === '/posts/100' && route.request().method() === 'GET') {
            await json({ post: posts[0] });
            return true;
        }
        return false;
    } });
    t.after(c.close);
    const card = id => c.page.locator(`#timeline > .post[data-post-id="${id}"]`);
    for (const { id } of posts) {
        await card(id).scrollIntoViewIfNeeded();
        await c.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }
    for (const id of [101, 103, 104, 105]) await card(id).locator('.post-translation-bar').waitFor({state:'attached'});
    await card(102).getByText('訳:' + otherMask, { exact: true }).waitFor({state:'attached'});
    assert.deepEqual(calls.slice().sort(), [other, otherMask, explicitNull, omitted, cardText].sort());
    assert.equal(await card(100).locator('.post-content').textContent(), same);
    assert.equal(await card(101).locator('.post-mask-alert-text').textContent(), sameMask);
    const foreign = card(103);
    await foreign.locator('.post-translation-toggle').click();
    assert.equal(await foreign.locator('.post-content').textContent(), explicitNull);
    await foreign.locator('.post-translation-toggle').click();
    assert.equal(await foreign.locator('.post-content').textContent(), '訳:' + explicitNull);
    await card(100).locator('.post-menu-btn').click();
    await c.page.locator('.edit-btn:visible').click();
    const edit = c.page.locator('#edit-post-modal:not(.hidden) #edit-post-textarea');
    await edit.click();
    await c.page.keyboard.press('Control+A');
    await c.page.keyboard.insertText(edited);
    await c.page.locator('#update-post-button').click();
    await c.page.locator('#edit-post-modal').waitFor({ state: 'hidden' });
    await card(100).getByText('訳:' + edited, { exact: true }).waitFor();
    assert.equal(calls.filter(text => text === edited).length, 1);
    assert.deepEqual(c.errors, []);
});

test('translation toggles reuse markup and keep URL cards in the right place', { timeout: 60000 }, async t => {
    const c = await openClient({
        onApi: async ({ api, json }) => {
            if (api !== '/translate') return false;
            await json({ translated_text: '**Translated**', source_language: 'en', target_language: 'ja' });
            return true;
        },
    });
    t.after(c.close);
    await c.page.evaluate(async () => {
        const { setupPostTranslationNow } = await import('/js/modules/postTranslation.js');
        const body = document.createElement('div');
        body.id = 'fixture-translation-body';
        body.innerHTML = '<div class="post-content"><span>Before</span><div class="post-url-attachment"></div><span>After</span></div>';
        document.body.append(body);
        setupPostTranslationNow({ content: 'Original fixture text' }, body, new Map());
    });
    const body = c.page.locator('#fixture-translation-body');
    await body.locator('.post-translation-toggle').waitFor({ state: 'attached' });
    const outcome = await body.evaluate(node => {
        const content = node.querySelector('.post-content');
        const translated = content.querySelector('strong');
        const card = content.querySelector('.post-url-attachment');
        const toggle = node.querySelector('button');
        toggle.click();
        const original = {
            before: card.previousSibling.previousSibling.textContent,
            after: card.nextSibling.textContent,
            text: content.textContent,
        };
        toggle.click();
        return {
            original, sameTranslation: content.querySelector('strong') === translated,
            sameCard: content.lastElementChild === card, translation: content.textContent,
        };
    });
    assert.deepEqual(outcome, {
        original: { before: 'Before', after: 'After', text: 'BeforeAfter' },
        sameTranslation: true, sameCard: true, translation: 'Translated',
    });
});
