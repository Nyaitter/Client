import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    clearCachedHubEmojiSets, getCachedHubEmojiSets, getHubEmojiImage,
    mergeHubEmojiSets, removeCachedHubEmojiSet, replaceCachedHubEmojiSet,
} from '../js/modules/hubEmoji.js';

test('updating Hub emoji sets refreshes only their images and evicts old entries', t => {
    let imageUrls = 0;
    const originalConfig = globalThis.NyaitterClientConfig;
    globalThis.NyaitterClientConfig = { apiUrl(path) { imageUrls++; return path; } };
    t.after(() => {
        clearCachedHubEmojiSets();
        globalThis.NyaitterClientConfig = originalConfig;
    });

    const sets = Array.from({ length: 300 }, (_, i) => ({
        id: 'set-' + i, emojis: [{ id: 'old' }],
    }));
    mergeHubEmojiSets(sets);
    assert.equal(imageUrls, 300);
    const unchanged = getHubEmojiImage('set-1:old');

    const update = { id: 'set-2', emojis: [{ id: 'new', format: 'PNG' }, { id: 'invalid emoji' }] };
    mergeHubEmojiSets([update]);
    assert.equal(imageUrls, 301);
    assert.equal(getHubEmojiImage('set-1:old'), unchanged);
    assert.equal(getHubEmojiImage('set-2:old'), null);
    assert.equal(getHubEmojiImage('set-2:new').format, 'png');

    replaceCachedHubEmojiSet(update.id, { ...update, liked: true });
    assert.equal(imageUrls, 301);
    assert.ok(getCachedHubEmojiSets()[2].liked);
    replaceCachedHubEmojiSet(update.id, { ...update, emojis: [] }, { rebuild: true });
    assert.equal(getHubEmojiImage('set-2:new'), null);

    mergeHubEmojiSets([{ id: 'latest', emojis: [{ id: 'added' }] }]);
    assert.equal(getCachedHubEmojiSets().length, 300);
    assert.equal(getCachedHubEmojiSets()[0].id, 'set-1');
    assert.equal(getHubEmojiImage('set-0:old'), null);
    removeCachedHubEmojiSet('latest');
    assert.equal(getHubEmojiImage('latest:added'), null);
});
