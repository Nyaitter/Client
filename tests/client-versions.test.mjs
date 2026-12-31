import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { fetchGitVersions, normalizeGitHistory, resolveGitVersion } from '../client-version-policy.js';

const sha = c => c.repeat(40);
const commit = (c, msg = 'change') => ({sha: sha(c), commit: {committer: {date:'2026-12-31T00:00:00Z'}, message:msg}});

test('Git is the history source; no version catalogue generator', () => {
    assert.equal(existsSync(new URL('../client-versions.json',import.meta.url)),false);
    assert.equal(existsSync(new URL('../tools/record-version.mjs',import.meta.url)),false);
    assert.deepEqual(normalizeGitHistory([commit('a','Title\nBody'),commit('a'),{},commit('b')],'beta').map(x=>[x.commit,x.branch,x.message]),[[sha('a'),'beta','Title'],[sha('b'),'beta','change']]);
});

test('Git history is branch scoped, coalesced, and refresh reads Git again', async t => {
    const previousFetch=globalThis.fetch;
    const previousConfig=globalThis.NyaitterClientConfig;
    t.after(()=>{globalThis.fetch=previousFetch;globalThis.NyaitterClientConfig=previousConfig;});
    globalThis.NyaitterClientConfig={clientNap:'fixture/history',ready:Promise.resolve()};
    const calls=[];
    globalThis.fetch=async (url,opts)=>{
        const u=new URL(url);calls.push(u.href);
        assert.equal(u.origin,'https://api.github.com');
        assert.equal(opts.credentials,'omit');
        assert.equal(u.pathname,'/repos/fixture/history/commits');
        return Response.json([commit(u.searchParams.get('sha')==='beta'?'b':'a')]);
    };
    const [a,b]=await Promise.all([fetchGitVersions('beta'),fetchGitVersions('beta')]);
    assert.deepEqual(a,b);assert.equal(a[0].commit,sha('b'));assert.equal(calls.length,1);
    assert.equal((await fetchGitVersions('main'))[0].commit,sha('a'));
    await fetchGitVersions('beta');assert.equal(calls.length,2);
    await fetchGitVersions('beta',{fresh:true});assert.equal(calls.length,3);
});

test('unavailable branch is empty, invalid source and rate errors are not valid histories', async t => {
    const previousFetch=globalThis.fetch;
    const previousConfig=globalThis.NyaitterClientConfig;
    t.after(()=>{globalThis.fetch=previousFetch;globalThis.NyaitterClientConfig=previousConfig;});
    globalThis.NyaitterClientConfig={clientNap:'fixture/empty'};
    globalThis.fetch=async()=>new Response('',{status:404});
    assert.deepEqual(await fetchGitVersions('dev'),[]);
    globalThis.fetch=async()=>new Response('',{status:403});
    await assert.rejects(fetchGitVersions('main'),/403/);
    globalThis.NyaitterClientConfig={clientNap:'https://evil.invalid'};
    await assert.rejects(fetchGitVersions('main'),/Invalid Git source/);
});

test('a selected Git commit must resolve to a build and the correct deployment manifest', async t => {
    const fetchBefore=globalThis.fetch,configBefore=globalThis.NyaitterClientConfig,docBefore=globalThis.document;
    t.after(()=>{globalThis.fetch=fetchBefore;globalThis.NyaitterClientConfig=configBefore;globalThis.document=docBefore;});
    globalThis.document={baseURI:'https://instance.test/'};
    globalThis.NyaitterClientConfig={clientNap:'fixture/fork',apiEndpoint:'https://instance.test/server'};
    const dist='dist/'+'c'.repeat(16);
    let manifest={client_nap:'fixture/fork',api_url:'/server'};
    const calls=[];
    globalThis.fetch=async url=>{calls.push(String(url));return String(url).endsWith('/index.html')?new Response('<script id="boot-module" src="./'+dist+'/startup.js"></script>'):Response.json(manifest);};
    assert.equal((await resolveGitVersion({commit:sha('c')})).dist,dist);
    assert.equal(calls.length,2);await resolveGitVersion({commit:sha('c')});assert.equal(calls.length,2);
    manifest={client_nap:'fixture/upstream',api_url:'/server'};
    await assert.rejects(resolveGitVersion({commit:sha('d')}),/Incompatible version source/);
    manifest={client_nap:'fixture/fork',api_url:'/wrong'};
    await assert.rejects(resolveGitVersion({commit:sha('e')}),/Incompatible version endpoint/);
});
