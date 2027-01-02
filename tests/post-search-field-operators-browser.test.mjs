import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('Advanced search edits body and bio fields and sends quoted operators', { timeout: 60000 }, async t => {
    const query = '猫 from:#1234 content:"今日の 猫" -me:"犬 が好き"';
    const requests = [];
    const client = await openClient({
        initialHash: '#search/' + encodeURIComponent(query),
        onApi: async ({ api, json, url }) => {
            if (api !== '/posts/page' || url.searchParams.get('mode') !== 'search') return false;
            requests.push(url.searchParams.get('q'));
            await json({ posts: [], has_more: false });
            return true;
        },
    });
    t.after(client.close);
    const { page } = client;
    await page.locator('.advanced-search-button').click();
    const sheet = page.locator('.advanced-search-sheet');
    const editor = page.locator('.advanced-search-editor');
    await sheet.getByText('通常のキーワードは、本文・タグ・投稿者の名前・ハンドル・自己紹介を検索します。').waitFor();

    await sheet.locator('[data-edit="author"]').click();
    await editor.getByText('ID の完全一致を優先します。投稿者の名前やハンドルの一部でも検索できます。').waitFor();
    await editor.locator('[data-editor-close]').click();

    await sheet.locator('[data-edit="content"]').click();
    assert.equal(await editor.locator('[data-editor-text]').inputValue(), '今日の 猫');
    await editor.locator('[data-editor-text]').fill('猫の "写真"');
    await editor.locator('[data-editor-done]').click();

    await sheet.locator('[data-edit="me"]').click();
    assert.equal(await editor.locator('[data-editor-text]').inputValue(), '犬 が好き');
    assert.equal(await editor.locator('[data-editor-exclude]').isChecked(), true);
    await editor.locator('[data-editor-done]').click();

    await sheet.locator('[data-add="me"]').click();
    await editor.locator('[data-editor-text]').fill('水彩');
    await editor.locator('[data-editor-done]').click();
    await sheet.locator('[data-add="content"]').click();
    await editor.locator('[data-editor-text]').fill('不要');
    await editor.locator('[data-editor-done]').click();
    await sheet.locator('[data-remove="content"][data-index="1"]').click();

    const expected = String.raw`猫 content:"猫の \"写真\"" -me:"犬 が好き" me:水彩 from:#1234`;
    // The intercepted route records the request before responding; the
    // browser request event can arrive before that record is observable.
    const response = page.waitForResponse(response => new URL(response.url()).searchParams.get('q') === expected);
    await sheet.locator('[data-action="search"]').click();
    await response;
    await page.waitForURL(url => decodeURIComponent(url.hash) === '#search/' + expected);
    assert.deepEqual(requests, [query, expected]);
    assert.deepEqual(client.errors, []);
});
