import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('..', import.meta.url).pathname;

function memoryStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => { map.set(key, String(value)); },
        removeItem: (key) => { map.delete(key); },
    };
}

function memoryCaches(initial = {}) {
    const stores = new Map(Object.entries(initial).map(([name, entries]) => [name, new Map(Object.entries(entries))]));
    const open = async (name) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const entries = stores.get(name);
        return {
            match: async (key) => {
                const value = entries.get(key);
                return value === undefined ? undefined : new Response(value);
            },
            put: async (key, response) => { entries.set(key, await response.text()); },
        };
    };
    return { open, stores, keys: async () => [...stores.keys()] };
}

// bootstrap.js を、版の状態だけを差し替えられる最小のブラウザ相当で動かす。
async function runBootstrap({ stored, recorded, latestMirror }) {
    const dir = mkdtempSync(join(tmpdir(), 'nyaitter-bootstrap-'));
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    writeFileSync(join(dir, 'bootstrap.js'), readFileSync(join(ROOT, 'bootstrap.js')));
    const moduleDir = join(dir, 'nap_modules/nyaitter/nap/client');
    mkdirSync(moduleDir, { recursive: true });
    writeFileSync(join(moduleDir, 'nap-page.js'), `
        export async function ensurePersistentStorage() { return true; }
        export function createNapPage() {
            const page = globalThis.__bootstrapTestPage;
            return {
                storedVersions: async () => page.stored.slice(),
                activate: async (versionId) => { page.activated.push(versionId); },
                latest: async () => null,
                fetchVersion: async () => { throw new Error('unexpected fetchVersion'); },
                fetchLatest: async () => { throw new Error('unexpected fetchLatest'); },
                store: async () => { throw new Error('unexpected store'); },
            };
        }
    `);
    const state = { activated: [], reloads: [], stored };
    const caches = memoryCaches({
        'nyaitter-version-record': recorded
            ? { 'https://version.record/current': recorded }
            : {},
    });
    const localStorage = memoryStorage({
        'nyaitter-latest-formal-version': latestMirror,
    });
    const element = () => ({
        dataset: {},
        style: {},
        hidden: false,
        children: [],
        appendChild() {},
        addEventListener() {},
        setAttribute() {},
        remove() {},
        classList: { add() {}, remove() {} },
    });
    const document = {
        currentScript: null,
        baseURI: pathToFileURL(`${dir}/`).href,
        documentElement: { dataset: {} },
        head: { appendChild() {} },
        getElementById: () => null,
        createElement: () => {
            const created = element();
            created.addEventListener = (name, handler) => {
                if (name === 'load') queueMicrotask(handler);
            };
            return created;
        },
        querySelectorAll: () => [],
    };
    const window = {
        localStorage,
        sessionStorage: memoryStorage(),
        location: { href: 'https://client.test/', reload: () => state.reloads.push(Date.now()) },
        setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms || 0, 5)),
        dispatchEvent() {},
    };
    const navigator = {
        serviceWorker: {
            controller: { postMessage() {} },
            register: async () => ({ active: true, update: async () => {} }),
        },
    };
    const previousNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const previous = {
        window: globalThis.window,
        document: globalThis.document,
        caches: globalThis.caches,
        __bootstrapTestPage: globalThis.__bootstrapTestPage,
        NyaitterClientConfig: globalThis.NyaitterClientConfig,
        NyaitterI18n: globalThis.NyaitterI18n,
    };
    globalThis.window = window;
    globalThis.document = document;
    Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true, writable: true });
    globalThis.caches = caches;
    globalThis.__bootstrapTestPage = state;
    globalThis.NyaitterClientConfig = {
        clientNap: 'nyantorusabu/Client',
        apiEndpoint: 'https://api.client.test/',
        ready: Promise.resolve(),
    };
    globalThis.NyaitterI18n = { ready: Promise.resolve(), t: (key) => key };
    try {
        await import(pathToFileURL(join(dir, 'bootstrap.js')).href);
        await new Promise((resolve) => setTimeout(resolve, 60));
    } finally {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
        if (previousNavigatorDescriptor) Object.defineProperty(globalThis, 'navigator', previousNavigatorDescriptor);
        else delete globalThis.navigator;
        rmSync(dir, { recursive: true, force: true });
    }
    const recordCache = caches.stores.get('nyaitter-version-record');
    return {
        activated: state.activated,
        reloads: state.reloads.length,
        recorded: recordCache?.get('https://version.record/current') || '',
        currentMirror: localStorage.getItem('nyaitter-current-version'),
    };
}

test('旧版で起動し新版が格納済みなら、版を有効化して記録を更新し、画面を読み直す', async () => {
    const result = await runBootstrap({
        stored: ['old-version', 'new-version'],
        recorded: 'old-version',
        latestMirror: 'new-version',
    });
    assert.deepEqual(result.activated, ['new-version']);
    assert.equal(result.recorded, 'new-version');
    assert.equal(result.currentMirror, 'new-version');
    assert.equal(result.reloads, 1);
});

test('すでに記録済みの最新版なら読み直さない', async () => {
    const result = await runBootstrap({
        stored: ['old-version', 'new-version'],
        recorded: 'new-version',
        latestMirror: 'new-version',
    });
    assert.deepEqual(result.activated, ['new-version']);
    assert.equal(result.recorded, 'new-version');
    assert.equal(result.reloads, 0);
});
