import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

test('inline and gallery images share a single file URL lookup per attachment', { timeout: 90000 }, async (t) => {
    const [post] = makePosts(1);
    post.content = 'Image [attach=inline-image /]';
    post.attachments = [
        { id: 'inline-image', type: 'image', key: 'fixture-inline', width: 320, height: 180 },
        { id: 'gallery-image', type: 'image', key: 'fixture-gallery', width: 320, height: 180 },
    ];
    const client = await openClient({
        posts: [post],
        transformAsset(file, body) {
            if (!/^boot-globals\.[^.]+\.js$/.test(file)) return body;
            return String(body).replace(/attachmentFileUrl:([\w$]+),/, (_, original) =>
                `attachmentFileUrl:(key)=>{(window.fixtureAttachmentLookups ??= []).push(key);return ${original}(key)},`);
        },
    });
    t.after(client.close);
    const { page } = client;
    await page.locator('#timeline .attachment-image').nth(1).waitFor({ state: 'attached' });
    const result = await page.evaluate(() => ({
        keys: (window.fixtureAttachmentLookups || []).filter(key => key.startsWith('fixture-')),
        images: [...document.querySelectorAll('#timeline .attachment-image')].map(image => ({
            key: new URL(image.src).searchParams.get('file_id'),
            loading: image.loading,
            decoding: image.decoding,
        })),
    }));
    assert.deepEqual(result, {
        keys: ['fixture-inline', 'fixture-gallery'],
        images: [
            { key: 'fixture-inline', loading: 'lazy', decoding: 'async' },
            { key: 'fixture-gallery', loading: 'lazy', decoding: 'async' },
        ],
    });
});
