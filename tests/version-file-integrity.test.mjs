import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

const ROOT = new URL('..', import.meta.url).pathname;
const swSource = await readFile(join(ROOT, 'sw.js'), 'utf8');

function loadServiceWorker() {
    const listeners = new Map();
    const sandbox = {
        console,
        Promise,
        URL,
        Response,
        Request: globalThis.Request,
        Headers: globalThis.Headers,
        TextEncoder,
        TextDecoder,
        Uint8Array,
        ArrayBuffer,
        crypto: globalThis.crypto,
        setTimeout,
        clearTimeout,
        atob,
        btoa,
        fetch: async () => { throw new Error('unexpected network fetch'); },
        caches: { open: async () => { throw new Error('unexpected caches.open'); }, keys: async () => [] },
        importScripts: () => {},
    };
    sandbox.self = sandbox;
    sandbox.location = new URL('https://client.test/sw.js');
    sandbox.registration = { scope: 'https://client.test/' };
    sandbox.addEventListener = (name, handler) => listeners.set(name, handler);
    sandbox.NyaitterClientConfig = {
        ready: Promise.resolve(),
        apiUrl: (path) => new URL(path, 'https://api.client.test/').href,
        userFileEndpoint: '',
        clientNap: 'nyantorusabu/Client',
    };
    vm.runInNewContext(swSource, sandbox, { filename: 'sw.js' });
    return Object.assign(sandbox, { listeners });
}

function fakeVersionCache(entries) {
    const map = new Map(Object.entries(entries).map(([key, value]) => [key, typeof value === 'string' ? new TextEncoder().encode(value) : value]));
    return {
        match: async (key) => {
            const bytes = map.get(key);
            return bytes === undefined ? undefined : new Response(bytes.slice());
        },
        put: async (key, response) => { map.set(key, new Uint8Array(await response.arrayBuffer())); },
    };
}

function fakeCaches(byName) {
    return {
        keys: async () => [...byName.keys()],
        open: async (name) => {
            if (!byName.has(name)) byName.set(name, fakeVersionCache({}));
            return byName.get(name);
        },
    };
}

const COMMIT = 'a'.repeat(40);

test('版のファイルはキャッシュに無ければ CDN のコミット固定パスから取得し、版キャッシュへ入れる', async () => {
    const sw = loadServiceWorker();
    const byName = new Map();
    const fetchCalls = [];
    sw.caches = fakeCaches(byName);
    sw.fetch = async (url) => {
        fetchCalls.push(String(url));
        return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    sw.__url = new URL('https://client.test/langs/ja.json');
    sw.__commit = COMMIT;
    const first = await vm.runInNewContext('matchVersionResponse(__url, false, __commit)', sw);
    const versionCache = `client-version:nyantorusabu/client:${COMMIT}`;
    assert.deepEqual(fetchCalls, [`https://cdn.nyaitter.jp/nyantorusabu/client/${COMMIT}/langs/ja.json`]);
    assert.equal(first.versionId, COMMIT);
    assert.equal(await first.response.text(), '{"ok":true}');
    assert.ok(byName.has(versionCache));
    const second = await vm.runInNewContext('matchVersionResponse(__url, false, __commit)', sw);
    assert.equal(fetchCalls.length, 1);
    assert.equal(await second.response.text(), '{"ok":true}');
});

test('版キャッシュに格納済みのファイルは CDN に取りに行かずそのまま返す', async () => {
    const sw = loadServiceWorker();
    const byName = new Map();
    sw.caches = fakeCaches(byName);
    byName.set(`client-version:nyantorusabu/client:${COMMIT}`, fakeVersionCache({ 'index.html': '<html>cached</html>' }));
    sw.fetch = async () => { throw new Error('unexpected network fetch'); };
    sw.__url = new URL('https://client.test/some/path');
    sw.__commit = COMMIT;
    const result = await vm.runInNewContext('matchVersionResponse(__url, true, __commit)', sw);
    assert.equal(await result.response.text(), '<html>cached</html>');
    assert.equal(result.versionId, COMMIT);
});

test('版の指定がコミットでなければ版キャッシュも CDN も使わない', async () => {
    const sw = loadServiceWorker();
    sw.caches = fakeCaches(new Map());
    sw.fetch = async () => { throw new Error('unexpected network fetch'); };
    sw.__url = new URL('https://client.test/langs/ja.json');
    sw.__legacy = 'e3f408c2de3efcb81e1f3c6ceeddac5c63458c302b326f19dbb35e6ad8d8d29b';
    const result = await vm.runInNewContext('matchVersionResponse(__url, false, __legacy)', sw);
    assert.equal(result, null);
});

test('記録された版が旧形式の ID のときは版として扱わない', async () => {
    const sw = loadServiceWorker();
    const legacy = 'e3f408c2de3efcb81e1f3c6ceeddac5c63458c302b326f19dbb35e6ad8d8d29b';
    const byName = new Map([['nyaitter-version-record', fakeVersionCache({ 'https://version.record/selected': legacy })]]);
    sw.caches = fakeCaches(byName);
    const recorded = await vm.runInNewContext('readRecordedVersionId()', sw);
    assert.equal(recorded, '');
    byName.set('nyaitter-version-record', fakeVersionCache({ 'https://version.record/selected': COMMIT }));
    assert.equal(await vm.runInNewContext('readRecordedVersionId()', sw), COMMIT);
});

test('push notification previews omit truncated URL attachment metadata', async () => {
    const sw = loadServiceWorker();
    const content = '[attach=@url-v1 /]\nhttps://example.com/\n[attach=@url+ /][attach=@partial';
    let shown;
    sw.registration.showNotification = async (title, options) => { shown = options.body; };
    let pending;
    sw.listeners.get('push')({
        data: { json: () => ({ user_id: 17, body: content.slice(0, 60), target_post: { content } }) },
        waitUntil: promise => { pending = promise; },
    });
    await pending;
    assert.equal(shown, 'https://example.com/');
});

test('language requests read cached data only on failure and share concurrent downloads', async () => {
    const sw = loadServiceWorker();
    let reads = 0;
    let downloads = 0;
    sw.caches.open = async () => ({
        async match() { reads++; return new Response('saved'); },
    });
    sw.fetch = async () => { downloads++; return new Response('fresh'); };
    function load() {
        let result;
        sw.listeners.get('fetch')({
            request: new Request('https://client.test/langs/ja.json'),
            respondWith(promise) { result = promise; },
        });
        return result.then(response => response.text());
    }
    assert.deepEqual(await Promise.all([load(), load()]), ['fresh', 'fresh']);
    assert.equal(downloads, 1);
    assert.equal(reads, 0);
    sw.fetch = async () => new Response('error', { status: 502 });
    assert.equal(await load(), 'saved');
    sw.fetch = async () => { throw new Error('offline'); };
    assert.equal(await load(), 'saved');
    assert.equal(reads, 2);
});

test('同じ版の同時取得は一度にまとめ、別の版と失敗後の再試行は分ける', async () => {
    const sw = loadServiceWorker();
    sw.caches = fakeCaches(new Map());
    let downloads = 0;
    sw.fetch = async url => {
        downloads++;
        return new Response(url.includes(COMMIT) ? 'first' : 'second');
    };
    const load = (version, path = 'main.js') =>
        sw.matchVersionResponse(new URL(path, sw.registration.scope), false, version);
    const reads = Array.from({ length: 10 }, () => load(COMMIT).then(r => r.response.text()));
    reads.push(load('b'.repeat(40)).then(r => r.response.text()));
    assert.deepEqual(await Promise.all(reads), [...Array(10).fill('first'), 'second']);
    assert.equal(downloads, 2);

    sw.fetch = async () => new Response('', { status: 503 });
    assert.equal(await load(COMMIT, 'lazy.js'), null);
    sw.fetch = async () => new Response('retry');
    assert.equal(await (await load(COMMIT, 'lazy.js')).response.text(), 'retry');
});

test('複数タブが起動用ファイルを同時に保存しても照合と取得は一度だけ', async () => {
    const sw = loadServiceWorker();
    const assets = ['https://client.test/startup.js', 'https://client.test/sw.js'];
    let matches = 0;
    let downloads = 0;
    let writes = 0;
    let stored;
    sw.caches.open = async () => ({
        async match() { matches++; return stored; },
        async put(key, value) { writes++; stored = value; },
    });
    sw.fetch = async () => {
        downloads++;
        return { ok: true, type: 'basic', headers: new Headers() };
    };
    await Promise.all(Array.from({ length: 5 }, () => sw.cacheStartupAssets(assets)));
    assert.deepEqual([matches, downloads, writes], [1, 1, 1]);
    await sw.cacheStartupAssets(assets);
    assert.deepEqual([matches, downloads, writes], [2, 1, 1]);
});
