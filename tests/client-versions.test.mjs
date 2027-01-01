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

test('manual selected commit survives version cache eviction without silently selecting main; reload at most once', async t=>{
    const {restoreManualVersion,readVersionRecord}=await import('../client-version-policy.js');
    const state=globalThis[Symbol.for('nyaitter.client-version-policy')];
    const oldState={...state};
    const globals={};
    const storage = () => {
        const m=new Map();return {getItem:key=>m.get(key)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};
    };
    const install=(k,v)=>{globals[k]=Object.getOwnPropertyDescriptor(globalThis,k);Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true});};
    t.after(()=>{for(const [k,d] of Object.entries(globals))d?Object.defineProperty(globalThis,k,d):delete globalThis[k];Object.assign(state,oldState);});
    let reloads=0, unavailable=true;
    const selected=sha('f'), dist='dist/'+'d'.repeat(16), main='dist/'+'e'.repeat(16);
    const calls=[];const records=new Map();
    install('localStorage',storage());install('sessionStorage',storage());
    localStorage.setItem('nyaitter-always-latest','0');localStorage.setItem('nyaitter-current-version',selected);
    install('NyaitterClientConfig',{clientNap:'fixture/manual',apiEndpoint:'https://manual.test/server'});
    install('caches',{open:async name=>{if(!records.has(name))records.set(name,new Map());const map=records.get(name);return {match:async k=>map.get(k)?.clone(),put:async(k,v)=>map.set(k,v.clone())};}});
    const win={};win.top=win;install('window',win);
    install('location',{search:'',hash:'',reload(){reloads++}});
    install('navigator',{onLine:true,serviceWorker:{controller:{},getRegistration:async()=>({scope:'https://manual.test/'})}});
    install('document',{baseURI:'https://manual.test/',visibilityState:'visible',body:{dataset:{}},activeElement:null,querySelector:()=>null,querySelectorAll:()=>[],getElementById:id=>id==='boot-module'?{getAttribute:()=> './'+main+'/startup.js'}:null});
    install('fetch',async url=>{
        calls.push(String(url));
        assert.match(String(url),new RegExp(selected));
        if(unavailable)return new Response('missing',{status:503});
        return String(url).endsWith('/index.html')?new Response('<script id="boot-module" src="./'+dist+'/startup.js"></script>'):Response.json({client_nap:'fixture/manual',api_url:'/server'});
    });
    state.reloading=false;
    assert.equal(await restoreManualVersion(),false);
    assert.equal(localStorage.getItem('nyaitter-current-version'),selected);assert.equal(await readVersionRecord(),'');assert.equal(reloads,0);
    unavailable=false;
    navigator.serviceWorker.controller=null;
    assert.equal(await restoreManualVersion(),false);
    assert.equal(await readVersionRecord(),selected);assert.equal(reloads,0);
    navigator.serviceWorker.controller={};
    assert.equal(await restoreManualVersion(),true);assert.equal(await readVersionRecord(),selected);assert.equal(reloads,1);
    state.reloading=false; // simulate a new document that still sees main
    records.delete('nyaitter-version-record');
    assert.equal(await restoreManualVersion(),false);
    assert.equal(await readVersionRecord(),selected);assert.equal(reloads,1);
    // A different tab selects another version while this tab's validation is pending.
    state.reloading=false;
    const stale=sha('8'), newer=sha('9');
    localStorage.setItem('nyaitter-current-version',stale);
    records.delete('nyaitter-version-record');
    let release;
    const pending=new Promise(r=>{release=r});
    let started;const fetching=new Promise(r=>{started=r});
    globalThis.fetch=async url=>{
        started(); await pending;
        return String(url).endsWith('/index.html')?new Response('<script id="boot-module" src="./'+dist+'/startup.js"></script>'):Response.json({client_nap:'fixture/manual',api_url:'/server'});
    };
    const restoring=restoreManualVersion();await fetching;
    localStorage.setItem('nyaitter-current-version',newer);
    await (await caches.open('nyaitter-version-record')).put('https://version.record/selected',new Response(newer));
    release();assert.equal(await restoring,false);
    assert.equal(await readVersionRecord(),newer);assert.equal(reloads,1);
});

test('prefix-relative deployment endpoint is validated exactly, not as origin root', async t=>{
    const original={fetch:globalThis.fetch,document:globalThis.document,config:globalThis.NyaitterClientConfig};
    t.after(()=>Object.assign(globalThis,{fetch:original.fetch,document:original.document,NyaitterClientConfig:original.config}));
    globalThis.document={baseURI:'https://prefix.test/app/'};
    globalThis.NyaitterClientConfig={clientNap:'fixture/prefix',apiEndpoint:'https://prefix.test/app/server'};
    const dist='dist/'+'7'.repeat(16);
    let api_url='/server';
    globalThis.fetch=async url=>String(url).endsWith('index.html')
        ? new Response('<script id="boot-module" src="./'+dist+'/startup.js"></script>')
        : Response.json({client_nap:'fixture/prefix',api_url});
    assert.equal((await resolveGitVersion({commit:sha('7')})).dist,dist);
    api_url='https://prefix.test/server';
    await assert.rejects(resolveGitVersion({commit:sha('6')}),/Incompatible version endpoint/);
});

test('standalone recovery and bundled PWA share one worker registration promise', async t=>{
    const {ensureClientServiceWorker}=await import('../client-version-policy.js');
    const {ensureClientServiceWorker: second}=await import('../client-version-policy.js?fixture-registration');
    const state=globalThis[Symbol.for('nyaitter.client-version-policy')];
    const old=state.registrationPromise;
    const navigatorBefore=Object.getOwnPropertyDescriptor(globalThis,'navigator');
    const previousWarn=console.warn;
    t.after(()=>{state.registrationPromise=old;Object.defineProperty(globalThis,'navigator',navigatorBefore);console.warn=previousWarn;});
    state.registrationPromise=null;
    const calls=[];
    let fail=true;
    const success={scope:'https://prefix.test/app/'};
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serviceWorker:{register(url,opts){
        calls.push([url,opts.scope]);
        return fail ? Promise.reject(new Error('fixture')) : Promise.resolve(success);
    }}}});
    console.warn=()=>{};
    const first=ensureClientServiceWorker('https://prefix.test/app/');
    assert.equal(first,second('https://prefix.test/app/'));
    assert.equal(await first,null);
    fail=false;
    const pending=ensureClientServiceWorker('https://prefix.test/app/');
    assert.equal(pending,second('https://prefix.test/app/'));
    assert.equal(await pending,success);
    assert.deepEqual(calls,Array(2).fill(['https://prefix.test/app/sw.js','https://prefix.test/app/']));
});

test('raw bridge and bundled policy install the interval and change listener only once', async t=>{
    const state=globalThis[Symbol.for('nyaitter.client-version-policy')];
    const old={...state}, globals=new Map(), counts={};
    const set=(name,value)=>{globals.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});};
    const listen=name=>counts[name]=(counts[name]||0)+1;
    t.after(()=>{
        for(const key of Object.keys(state))if(!(key in old))delete state[key];
        Object.assign(state,old);
        for(const [name,desc] of globals)desc?Object.defineProperty(globalThis,name,desc):delete globalThis[name];
    });
    state.initialized=false;state.bridgeListener=false;
    set('document',{visibilityState:'hidden',getElementById:()=>({hasAttribute:()=>true}),addEventListener:listen});
    const window={addEventListener:listen};window.top=window;
    set('window',window);set('caches',{});
    set('navigator',{serviceWorker:{addEventListener:listen}});
    set('setInterval',()=>{listen('interval');});
    await import('../client-version-policy.js?fixture-listener-first');
    await import('../client-version-policy.js?fixture-listener-second');
    assert.deepEqual(counts,{visibilitychange:1,online:1,pageshow:1,controllerchange:1,interval:1,change:1});
});
