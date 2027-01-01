import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createZipBlob, readZipEntries } from '../js/utils/zip.js';

test('early and lazy ZIP consumers share the same writer and preserve Unicode and binary members', async () => {
    const files = [
        { name: '診断.json', data: '{"text":"猫"}' },
        { name: 'empty.json', data: '' },
        { name: 'image.bin', data: new Uint8Array([0, 1, 127, 255]) },
        { name: 'blob.txt', data: new Blob(['共有']) },
    ];
    const lazy = await createZipBlob(files);
    const shared = globalThis.NyaitterZipWriter;
    assert.equal(typeof shared, 'function');
    const direct = await shared(files);
    assert.equal(globalThis.NyaitterZipWriter, shared);
    for (const archive of [lazy, direct]) {
        assert.equal(archive.type, 'application/zip');
        const entries = await readZipEntries(archive);
        assert.deepEqual(entries.map(x => x.name), files.map(x => x.name));
        assert.equal(new TextDecoder().decode(entries[0].data), '{"text":"猫"}');
        assert.equal(entries[1].data.length, 0);
        assert.deepEqual([...entries[2].data], [0, 1, 127, 255]);
        assert.equal(new TextDecoder().decode(entries[3].data), '共有');
    }
});
