import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

const ROOT = new URL('..', import.meta.url).pathname;
const swSource = await readFile(join(ROOT, 'sw.js'), 'utf8');

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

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

async function matchStored(sw, cache, relative, cacheName) {
    sw.__cache = cache;
    sw.__cacheName = cacheName;
    sw.__relative = relative;
    return vm.runInNewContext(
        "matchStoredVersionFile(__cache, __cacheName, 'nyantorusabu/Client', 'version-1', __relative)",
        sw,
    );
}

test('版キャッシュ内の翻訳 JSON がマニフェストのハッシュと違えば配信しない', async () => {
    const sw = loadServiceWorker();
    const newPack = '{"post.note_reasons_positive":"参考になった点"}';
    const oldPack = '{"post.note_rate_with_reason":"この理由で評価"}';
    const manifest = JSON.stringify({ files: { 'langs/ja.json': sha256(newPack) } });
    const cache = fakeVersionCache({ 'version-manifest.json': manifest, 'langs/ja.json': oldPack });
    const response = await matchStored(sw, cache, 'langs/ja.json', 'nap-page:nyantorusabu/client:version-1');
    assert.equal(response, null);
});

test('版キャッシュ内の翻訳 JSON がマニフェストのハッシュと一致すれば配信する', async () => {
    const sw = loadServiceWorker();
    const newPack = '{"post.note_reasons_positive":"参考になった点"}';
    const manifest = JSON.stringify({ files: { 'langs/ja.json': sha256(newPack) } });
    const cache = fakeVersionCache({ 'version-manifest.json': manifest, 'langs/ja.json': newPack });
    const response = await matchStored(sw, cache, 'langs/ja.json', 'nap-page:nyantorusabu/client:version-1');
    assert.ok(response);
    assert.equal(await response.text(), newPack);
});

test('JS の照合と、画像など対象外ファイルの扱いは変わらない', async () => {
    const sw = loadServiceWorker();
    const newJs = 'export const value = 2;';
    const oldJs = 'export const value = 1;';
    const manifest = JSON.stringify({ files: { 'js/modules/postActions.js': sha256(newJs) } });
    const badCache = fakeVersionCache({ 'version-manifest.json': manifest, 'js/modules/postActions.js': oldJs });
    assert.equal(await matchStored(sw, badCache, 'js/modules/postActions.js', 'nap-page:nyantorusabu/client:version-1'), null);
    const goodCache = fakeVersionCache({ 'version-manifest.json': manifest, 'js/modules/postActions.js': newJs, 'favicon.png': 'png' });
    const ok = await matchStored(sw, goodCache, 'js/modules/postActions.js', 'nap-page:nyantorusabu/client:version-1');
    assert.equal(await ok.text(), newJs);
    const image = await matchStored(sw, goodCache, 'favicon.png', 'nap-page:nyantorusabu/client:version-1');
    assert.equal(await image.text(), 'png');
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
