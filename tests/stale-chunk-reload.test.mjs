import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

const staleChunkReload = await import(pathToFileURL(new URL('../js/modules/staleChunkReload.js', import.meta.url).pathname).href);

function setupGlobals(t, { build, online = true }) {
    const store = new Map();
    const reloads = [];
    let currentBuild = build;
    const values = {
        navigator: { onLine: online },
        window: globalThis,
        nuiBootRetry: undefined,
        nuiBootTheme: undefined,
        nuiBootCheck: undefined,
        sessionStorage: {
            getItem: (key) => (store.has(key) ? store.get(key) : null),
            setItem: (key, value) => { store.set(key, value); },
        },
        document: {
            getElementById: (id) => (id === 'boot-module' ? { src: `https://client.test/dist/${build}/startup.js` } : null),
        },
        location: { reload: () => reloads.push(currentBuild) },
        __nyaitterChunkReloading: false,
    };
    for (const [name, value] of Object.entries(values)) {
        const previous = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
        t.after(() => {
            if (previous) Object.defineProperty(globalThis, name, previous);
            else delete globalThis[name];
        });
    }
    // Use the actual boot script shared by static and dynamic module recovery.
    Function(readFileSync(new URL('../js/bootRecovery.js',import.meta.url),'utf8'))();
    return {
        reloads,
        setBuild(next) {
            currentBuild = next;
            values.document.getElementById = (id) => (id === 'boot-module' ? { src: `https://client.test/dist/${next}/startup.js` } : null);
        },
    };
}

const chunkError = (name = 'sidebarMobile.abc.js') =>
    new TypeError(`Failed to fetch dynamically imported module: https://nyaitter.jp/dist/0123456789abcdef/${name}`);

test('stale chunk failure reloads once per build and reloads again after the build changes', (t) => {
    const env = setupGlobals(t, { build: '0123456789abcdef' });
    assert.equal(staleChunkReload.reloadAfterChunkFailure(chunkError()), true);
    assert.deepEqual(env.reloads, ['0123456789abcdef']);
    assert.equal(staleChunkReload.reloadAfterChunkFailure(chunkError()), false);
    assert.deepEqual(env.reloads, ['0123456789abcdef']);
    env.setBuild('fedcba9876543210');
    globalThis.__nyaitterChunkReloading = false;
    assert.equal(staleChunkReload.reloadAfterChunkFailure(chunkError()), true);
    assert.deepEqual(env.reloads, ['0123456789abcdef', 'fedcba9876543210']);
});

test('unrelated errors and offline states do not reload', (t) => {
    const online = setupGlobals(t, { build: '0123456789abcdef' });
    assert.equal(staleChunkReload.reloadAfterChunkFailure(new Error('other failure')), false);
    assert.deepEqual(online.reloads, []);
    const offline = setupGlobals(t, { build: '0123456789abcdef', online: false });
    assert.equal(staleChunkReload.reloadAfterChunkFailure(chunkError()), false);
    assert.deepEqual(offline.reloads, []);
});
