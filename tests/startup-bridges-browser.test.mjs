import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { openClient } from './support/client-harness.mjs';

test('Every generated bridge imports the promised names from the active startup build', { timeout: 60000 }, async t => {
    const root = new URL('../', import.meta.url);
    const index = await readFile(new URL('index.html', root), 'utf8');
    const build = index.match(/id="boot-module" src="\.\/(dist\/[a-f0-9]+)\/startup\.js"/)[1];
    const bridges = [];
    for (const file of await readdir(new URL(build + '/', root))) {
        if (!file.endsWith('.js') || file === 'startup.js') continue;
        const source = await readFile(new URL(build + '/' + file, root), 'utf8');
        const match = source.match(/^export \{ ([^{}]+) \} from '\.\/startup\.js';\s*$/);
        if (match) bridges.push([build + '/' + file, match[1].split(', ').map(pair => pair.split(' as ').at(-1)).sort()]);
    }
    assert.ok(bridges.length, 'the active build includes shared modules');
    const client = await openClient();
    t.after(client.close);
    const names = await client.page.evaluate(async paths => Promise.all(paths.map(async path => Object.keys(await import('/' + path)).sort())), bridges.map(([path]) => path));
    assert.deepEqual(names, bridges.map(([, expected]) => expected));
    t.diagnostic(`${bridges.length} bridges, ${names.reduce((n, list) => n + list.length, 0)} bindings`);
});
