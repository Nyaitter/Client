import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('hashtag suggestions share exact lookups without crossing accounts', { timeout: 90000 }, async (t) => {
    const client = await openClient();
    t.after(client.close);
    const { page } = client;

    await page.evaluate(async () => {
        const { setupHashtagSuggest } = await import('/js/modules/hashtagSuggest.js');
        const { setCurrentUser, getCurrentUser } = await import('/js/state.js');
        const requests = [];
        const resolve = {};
        globalThis.NyaitterClientInstance = {
            posts: {
                searchHashtags({ query }) {
                    const key = `${getCurrentUser().id}:${query}`;
                    requests.push(key);
                    return new Promise(done => {
                        resolve[key] = () => done([{ tag: `#${query}-${key.split(':')[0]}` }]);
                    });
                },
            },
        };
        const editors = [0, 1].map(index => {
            const container = document.createElement('section');
            container.id = `hashtag-composer-${index}`;
            const editor = document.createElement('textarea');
            editor.id = 'post-content';
            container.append(editor);
            document.body.append(container);
            setupHashtagSuggest(container);
            return editor;
        });
        const type = (index, value) => {
            const editor = editors[index];
            editor.value = `#${value}`;
            editor.setSelectionRange(editor.value.length, editor.value.length);
            editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
        };
        window.suggestFixture = { requests, resolve, setCurrentUser, type };
        setCurrentUser({ id: 17 });
        type(0, 'cat');
        type(1, 'cat');
    });

    await page.waitForFunction(() => window.suggestFixture.resolve['17:cat']);
    await page.evaluate(() => window.suggestFixture.resolve['17:cat']());
    for (const index of [0, 1]) {
        await page.locator(`#hashtag-composer-${index} .hashtag-suggest-tag`).getByText('#cat-17').waitFor();
    }
    assert.deepEqual(await page.evaluate(() => window.suggestFixture.requests), ['17:cat']);

    // A request for a discarded token cannot replace the cached result for the current token.
    await page.evaluate(() => window.suggestFixture.type(0, 'car'));
    await page.waitForFunction(() => window.suggestFixture.resolve['17:car']);
    await page.evaluate(() => window.suggestFixture.type(0, 'cat'));
    await page.locator('#hashtag-composer-0 .hashtag-suggest-tag').getByText('#cat-17').waitFor();
    await page.evaluate(() => window.suggestFixture.resolve['17:car']());
    assert.deepEqual(await page.evaluate(() => window.suggestFixture.requests), ['17:cat', '17:car']);
    assert.equal(await page.locator('#hashtag-composer-0 .hashtag-suggest-tag').textContent(), '#cat-17');

    await page.evaluate(() => {
        window.suggestFixture.setCurrentUser({ id: 18 });
        window.suggestFixture.type(0, 'cat');
    });
    await page.locator('#hashtag-composer-1 .hashtag-suggest').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => window.suggestFixture.resolve['18:cat']);
    await page.evaluate(() => window.suggestFixture.resolve['18:cat']());
    await page.locator('#hashtag-composer-0 .hashtag-suggest-tag').getByText('#cat-18').waitFor();
    assert.deepEqual(await page.evaluate(() => window.suggestFixture.requests), ['17:cat', '17:car', '18:cat']);
});

test('タグのない入力では選択範囲を読まず、全角の＃と長さの上限を扱う', async t => {
    const client = await openClient();
    t.after(client.close);
    const result = await client.page.evaluate(async () => {
        const { setupHashtagSuggest, findHashtagQuery } = await import('/js/modules/hashtagSuggest.js');
        const container = document.createElement('section');
        const editor = document.createElement('textarea');
        editor.id = 'post-content';
        container.append(editor);
        document.body.append(container);
        const state = setupHashtagSuggest(container);
        let reads = 0;
        Object.defineProperty(editor, 'selectionStart', { get() { reads++; return editor.value.length; } });
        const type = text => {
            editor.value = text;
            editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
        };
        type('＃猫');
        const query = state.query;
        reads = 0;
        for (let i = 0; i < 100; i++) type('本文' + i);
        const tag = 'あ'.repeat(48);
        return {
            reads, query, cleared: state.query === null && state.timer === null,
            max: findHashtagQuery('＃' + tag, 49)?.query.length,
            over: findHashtagQuery('#' + tag + 'a', 50),
        };
    });
    assert.deepEqual(result, { reads: 0, query: '猫', cleared: true, max: 48, over: null });
});
