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
        AbortController,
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
    const map = new Map(Object.entries(entries).map(([key, value]) => [key, value instanceof Response ? value : new Response(value)]));
    return {
        match: async key => map.get(key)?.clone(),
        put: async (key, response) => { map.set(key, response.clone()); },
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
    const recorded = await sw.readRecordedVersion();
    assert.equal(recorded, null);
    byName.set('nyaitter-version-record', fakeVersionCache({ 'https://version.record/selected': COMMIT }));
    assert.equal((await sw.readRecordedVersion()).versionId, COMMIT);
    assert.equal((await sw.readRecordedVersion()).source, '');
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

test('slow or offline manifest must not block a cached selected commit', async () => {
    const sw=loadServiceWorker();
    sw.NyaitterClientConfig.ready=new Promise(()=>{});
    sw.NyaitterClientConfig.clientNap='';
    const name=`client-version:nyantorusabu/client:${COMMIT}`;
    const versions=new Map([[name,fakeVersionCache({'index.html':'<html>selected</html>'})]]);
    sw.caches=fakeCaches(versions);
    const result=await sw.matchVersionResponse(new URL('https://client.test/'),true,COMMIT);
    assert.equal(await result?.response.text(),'<html>selected</html>');
});

test('recorded source and client pin stay exact even with an ambiguous cache and blocked config', async () => {
    const sw = loadServiceWorker();
    sw.NyaitterClientConfig.ready = new Promise(() => {});
    sw.NyaitterClientConfig.clientNap = '';
    const source = 'fixture/right';
    sw.caches = fakeCaches(new Map([
        ['nyaitter-version-record', fakeVersionCache({
            'https://version.record/selected': new Response(COMMIT, {headers: {'X-Nyaitter-Client-Source': source}}),
        })],
        [`client-version:fixture/wrong:${COMMIT}`, fakeVersionCache({'index.html': 'wrong source', 'lazy.js': 'wrong source'})],
        [`client-version:${source}:${COMMIT}`, fakeVersionCache({'index.html': 'right source', 'lazy.js': 'right source'})],
    ]));
    let received;
    sw.listeners.get('fetch')({
        request: {method:'GET',mode:'navigate',url:'https://client.test/'},
        resultingClientId:'fixture-client',
        respondWith(promise) {received=promise;},
        waitUntil() {},
    });
    assert.equal(await (await received).text(), 'right source');
    const selected = await sw.readRecordedVersion();
    assert.equal(selected.source, source);
    const pin = await sw.pinnedVersionFor('fixture-client');
    assert.equal(pin.source, source);
    assert.equal(pin.versionId, COMMIT);
    let lazy;
    sw.listeners.get('fetch')({
        request: new Request('https://client.test/lazy.js'), clientId: 'fixture-client',
        respondWith(promise) {lazy=promise;}, waitUntil() {},
    });
    assert.equal(await (await lazy).text(), 'right source');
    const pinResponse = await (await sw.caches.open('nyaitter-version-record')).match('https://version.record/clients');
    assert.deepEqual(await pinResponse.json(), {'fixture-client':COMMIT});
    assert.deepEqual(JSON.parse(pinResponse.headers.get('X-Nyaitter-Client-Pin-Sources')), {'fixture-client':source});
});

test('ambiguous legacy same-commit caches wait for configured source; never choose by enumeration order', async () => {
    const sw = loadServiceWorker();
    let ready;
    sw.NyaitterClientConfig.ready = new Promise(resolve => {ready=resolve;});
    sw.NyaitterClientConfig.clientNap = '';
    sw.caches = fakeCaches(new Map([
        [`client-version:fixture/wrong:${COMMIT}`, fakeVersionCache({'index.html':'wrong'})],
        [`client-version:fixture/right:${COMMIT}`, fakeVersionCache({'index.html':'right'})],
    ]));
    const task = sw.matchVersionResponse(new URL('https://client.test/'), true, COMMIT);
    let settled = false;
    task.then(()=>{settled=true;});
    await new Promise(resolve=>setTimeout(resolve,20));
    assert.equal(settled,false);
    sw.NyaitterClientConfig.clientNap='fixture/right';
    ready();
    assert.equal(await (await task).response.text(),'right');
});

test('selected version fetch failure returns retry page without switching or clearing the record', async () => {
    const sw=loadServiceWorker();
    const source='fixture/right';
    const record=new Response(COMMIT,{headers:{'X-Nyaitter-Client-Source':source}});
    sw.caches=fakeCaches(new Map([
        ['nyaitter-version-record',fakeVersionCache({'https://version.record/selected':record})],
        [`client-version:fixture/wrong:${COMMIT}`,fakeVersionCache({'index.html':'wrong'})],
        ['nyaitter-client-static-v1',fakeVersionCache({'https://client.test/index.html':'unselected'})],
    ]));
    sw.fetch=async url=>{assert.match(String(url), /fixture\/right/);return new Response('not available',{status:503});};
    let received;
    sw.listeners.get('fetch')({
        request:{method:'GET',mode:'navigate',url:'https://client.test/?post=17'},
        resultingClientId:'retry-client',respondWith(p){received=p;},waitUntil(){},
    });
    const response=await received;
    assert.equal(response.status,503);
    assert.match(response.headers.get('Content-Type'),/text\/html/);
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    const html=await response.text();
    assert.match(html,/location\.reload\(\)/);
    assert.doesNotMatch(html,/unselected|wrong\s*<|clear\(|unregister\(/);
    const selected=await sw.readRecordedVersion();
    assert.equal(selected.versionId,COMMIT);
    assert.equal(selected.source,source);
});

test('missing client pin recovers only the committed build requested by a lazy import', async () => {
    const sw = loadServiceWorker();
    const source = 'fixture/right', old = 'a'.repeat(40), newer = 'b'.repeat(40);
    const dist = 'dist/'+'a'.repeat(16);
    const other = 'dist/'+'b'.repeat(16);
    const html = d => '<script id="boot-module" src="./'+d+'/startup.js"></script>';
    sw.caches = fakeCaches(new Map([
        ['nyaitter-version-record',fakeVersionCache({'https://version.record/selected':new Response(newer,{headers:{'X-Nyaitter-Client-Source':source}})})],
        ['client-version:'+source+':'+old,fakeVersionCache({'index.html':html(dist)})],
        ['client-version:'+source+':'+newer,fakeVersionCache({'index.html':html(other)})],
        ['client-version:fixture/wrong:'+old,fakeVersionCache({'index.html':html(dist),'lazy.js':'wrong'})],
    ]));
    const calls=[];
    sw.fetch=async input=>{
        const url=String(input?.url || input);
        calls.push(url);
        if(url.startsWith('https://client.test/')) return Response.json({error:'missing'},{status:404});
        assert.equal(url,'https://cdn.nyaitter.jp/'+source+'/'+old+'/'+dist+'/lazy.js');
        return new Response('exact old build');
    };
    const request = async (file, clientId='') => {
        let result;
        sw.listeners.get('fetch')({request:new Request('https://client.test/'+file),clientId,respondWith(p){result=p;},waitUntil(){}});
        return result;
    };
    const reply=await request(dist+'/lazy.js');
    assert.equal(reply.status,200);assert.equal(await reply.text(),'exact old build');
    assert.equal((await sw.readRecordedVersion()).versionId,newer);
    assert.equal(calls.length,2);
    const missing=await request('dist/'+'c'.repeat(16)+'/lazy.js');
    assert.equal(missing.status,404);
    assert.equal(calls.length,3);
});

test('pinned navigation annotates the single default bridge with the actually served commit', async()=>{
    const sw=loadServiceWorker();
    const source='fixture/right';
    const html='<html><head><script id="client-version-bridge" data-default type="module" src="./client-version-entry.js?v=1234567890abcdef"></script></head></html>';
    sw.caches=fakeCaches(new Map([
        ['nyaitter-version-record',fakeVersionCache({'https://version.record/selected':new Response(COMMIT,{headers:{'X-Nyaitter-Client-Source':source}})})],
        ['client-version:'+source+':'+COMMIT,fakeVersionCache({'index.html':html})]
    ]));
    let response;
    sw.listeners.get('fetch')({request:{method:'GET',mode:'navigate',url:'https://client.test/'},resultingClientId:'client',respondWith(p){response=p;},waitUntil(){}});
    const result=await (await response).text();
    assert.equal((result.match(/id="client-version-bridge"/g)||[]).length,1);
    assert.match(result,new RegExp('data-commit="'+COMMIT+'"'));
    assert.doesNotMatch(result,/data-default|client-version-entry/);
    assert.match(result,/src="\.\/client-version-policy\.js"/);
});


test('standalone entry cache is keyed by its exact build query and never falls back to a different loader or pin', async()=>{
    const sw=loadServiceWorker();
    const a='https://client.test/client-version-entry.js?v=aaaaaaaaaaaaaaaa';
    const b='https://client.test/client-version-entry.js?v=bbbbbbbbbbbbbbbb';
    const map=new Map([[a,new Response('loader-a')]]);
    const key=input=>typeof input==='string'?input:input.url;
    sw.caches=fakeCaches(new Map([
        ['nyaitter-client-static-v1',{match:async k=>map.get(key(k))?.clone(),put:async(k,v)=>map.set(key(k),v.clone())}],
        ['nyaitter-version-record',fakeVersionCache({'https://version.record/selected':new Response(COMMIT)})]
    ]));
    const calls=[];
    sw.fetch=async input=>{calls.push(key(input));throw new Error('offline')};
    function request(url) {
        let response;
        sw.listeners.get('fetch')({request:new Request(url),clientId:'old-pinned-client',respondWith(p){response=p;},waitUntil(){}});
        return response;
    }
    assert.equal(await (await request(a)).text(),'loader-a');
    assert.deepEqual(calls,[]);
    assert.equal((await request(b)).status,503);
    assert.deepEqual(calls,[b]);
    sw.fetch=async input=>{
        calls.push(key(input));
        const response=new Response('loader-b');
        Object.defineProperty(response,'type',{value:'basic'});
        return response;
    };
    await sw.cacheStartupAssets([b]);
    sw.fetch=async()=>{throw new Error('offline after caching')};
    assert.equal(await (await request(b)).text(),'loader-b');
    assert.equal(await (await request(a)).text(),'loader-a');
});
