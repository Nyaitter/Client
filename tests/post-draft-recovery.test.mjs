import assert from 'node:assert/strict';
import { test } from 'node:test';
import { postDraftsKey, readPostDrafts } from '../js/modules/postDraftStorage.js';

function fixture() {
    const values = new Map();
    const storage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key),
    };
    const oldKey = 'nyaitter-composer-draft:17';
    const old = { content: 'Saved text', files: [{ id: 'a', key: 'file', name: 'a.png', type: 'image/png' }], polls: [{ id: 'p' }] };
    storage.setItem(oldKey, JSON.stringify(old));
    storage.setItem(postDraftsKey(17), JSON.stringify([{ id: 'existing', content: 'Other draft' }]));
    return { storage, oldKey, old };
}

test('recovers the previous timeline draft into the common draft list exactly once', () => {
    const { storage, oldKey, old } = fixture();
    const results = readPostDrafts(17, storage);
    assert.equal(results.length, 2);
    assert.deepEqual([results[0].content, results[0].files, results[0].polls], [old.content, old.files, old.polls]);
    assert.equal(storage.getItem(oldKey), null);
    assert.deepEqual(readPostDrafts(17, storage), results);
    assert.deepEqual(readPostDrafts(18, storage), []);
});

test('keeps original draft when storage is full or the write is not confirmed', () => {
    const { storage, oldKey, old } = fixture();
    storage.setItem = () => { throw Error('Quota exceeded'); };
    assert.equal(readPostDrafts(17, storage)[0].content, old.content);
    assert.equal(storage.getItem(oldKey), JSON.stringify(old));
    storage.setItem = () => {};
    assert.equal(readPostDrafts(17, storage)[0].content, old.content);
    assert.equal(storage.getItem(oldKey), JSON.stringify(old));
});
