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
