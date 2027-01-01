import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const selected = 'a'.repeat(40), oldDist = 'dist/' + 'a'.repeat(16), newDist = 'dist/' + 'b'.repeat(16);
const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps';
const fixtureConfig = "self.NyaitterClientConfig={ready:Promise.resolve(),apiUrl:()=>'/fixture-api/',userFileEndpoint:'',clientNap:'fixture/client'};if(typeof window!=='undefined'){const original=window.fetch.bind(window);window.fetch=(input,opts)=>{const u=new URL(input instanceof Request?input.url:String(input),location.href);const target=new URL(location.origin);target.hostname='localhost';if(u.origin==='https://api.github.com')return original(new URL('/fixture-git'+u.search,target),opts);if(u.origin==='https://cdn.nyaitter.jp'&&u.pathname.startsWith('/fixture/client/'))return original(new URL('/fixture-cdn'+u.pathname,target),opts);return original(input,opts);};}";
const html = dist => `<!doctype html><html><head><meta charset="utf-8"><script src="./config.js"></script><script type="module" id="boot-module" src="./${dist}/startup.js"></script></head><body><button data-action="history-back" id="fixture-back">Back</button><div id="app-root"></div><div id="loading-overlay" hidden></div></body></html>`;
const startup = dist => `document.body.dataset.running = '${dist}'; window.fixtureArrival = location.href;
  globalThis.NyaitterServerStatus = {};
  document.documentElement.dataset.guestAccess = 'ready';
  const author = {id:10, name:'Fixture author', groups:[]};
  const posts = {
    getThread:async id=>({post:{id:Number(id),userId:10,userid:10,author,content:'Fixture '+id,created_at:'2026-01-01T00:00:00Z'},replies:[],ancestors:[]}),
    getPage:async()=>({posts:[],has_more:false}),getActivity:async()=>({}),
    getReplies:async()=>({replies:[],has_more:false}),getRelated:async()=>({posts:[],has_more:false})
  };
  globalThis.NyaitterClientInstance = {users:{getBatch:async () => ({users:[author]})}, posts,
    request:async(method,path,{query,signal}={})=>{
      if(signal?.aborted)throw new DOMException('Aborted','AbortError');
      const match=path.match(/^\\/posts\\/(\\d+)\\/(thread|activity|replies|related)$/);
      if(method!=='GET'||!match)throw new Error('Unexpected fixture request '+method+' '+path);
      const fn={thread:posts.getThread,activity:posts.getActivity,replies:posts.getReplies,related:posts.getRelated}[match[2]];
      return fn(match[1],query);
    }
  };
  const source = new URL(location.origin);source.hostname='localhost';
  const {setupGlobalEventListeners}=await import(new URL('/js/events.js',source));
  const {router}=await import(new URL('/js/router.js',source));
  setupGlobalEventListeners(); await router();`;

async function serve(t) {
  let available = false, probes = 0;
  const server = createServer(async (req,res) => {
    const url = new URL(req.url,'http://localhost'), p=url.pathname;
    let body, type = 'text/javascript';
    if(p==='/outside') {body='<a href="/client/?post=42">Open post</a>';type='text/html';}
    else if(p==='/guard/') {body=`<!doctype html><script id="boot-module" type="application/json" src="./${oldDist}/startup.js"></script><body></body>`;type='text/html';}
    else if(p==='/guard/index.html' && url.searchParams.has('nyaitter_latest_probe')) {probes++;body=html(newDist);type='text/html';}
    else if(p==='/client/' || p==='/client/index.html') {
      if(url.searchParams.has('nyaitter_latest_probe')) probes++;
      body=html(newDist);type='text/html';
    } else if(p==='/client/sw.js') body=await readFile(new URL('sw.js', root));
    else if(p==='/client/config.js') body=fixtureConfig;
    else if(p==='/fixture-git') {type='application/json';body=JSON.stringify(available?[{sha:'b'.repeat(40),commit:{committer:{date:'2026-12-30'},message:'new'}}]:[]);}
    else if(p.startsWith('/fixture-cdn/')) {
      if(p.endsWith('/manifest.json')) {type='application/json';body=JSON.stringify({client_nap:'fixture/client',api_url:'/fixture-api/'});}
      else {type='text/html';body=html(newDist);}
    }
    else if(p==='/client/dm-key-code-store.js'||p==='/client/vendor/nyaitter.js/dist/nyaitter.js') body='';
    else if(p==='/client/client-version-policy.js'||p==='/client-version-policy.js') body=await readFile(new URL('client-version-policy.js',root));
    else if(p===`/client/${newDist}/startup.js`) body=startup(newDist);
    else if(/^\/(js|vendor|css)\/[\w./-]+\.(js|css)$/.test(p)) {
      try {body=await readFile(new URL('.'+p,root));type=extname(p)==='.css'?'text/css':'text/javascript';}
      catch {return res.writeHead(404).end();}
    } else return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}).end(body);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  return {get available(){return available;},base:`http://127.0.0.1:${server.address().port}`,release:()=>{available=true;},get probes(){return probes;}};
}

for(const name of ['chromium','webkit']) test(`${name}: a legacy post link updates in place; Back returns to its source`,{timeout:90000},async t=>{
  const fixture=await serve(t);
  const pw=await import(pathToFileURL(join(deps,'node_modules/playwright/index.mjs')));
  const executablePath=name==='chromium'?(process.env.CHROME_PATH||'/usr/bin/google-chrome'):process.env.NYAITTER_WEBKIT_PATH;
  const browser=await pw[name].launch({executablePath,...(name==='chromium'?{args:['--no-sandbox','--disable-dev-shm-usage']}:{})});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'allow'});
  await page.route('https://api.github.com/repos/fixture/client/commits*',route=>route.fulfill({json:fixture.available?[{sha:'b'.repeat(40),commit:{committer:{date:'2026-12-30'},message:'new'}}]:[],headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}}));
  await page.route('https://cdn.nyaitter.jp/fixture/client/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/manifest.json'))return route.fulfill({json:{client_nap:'fixture/client',api_url:'/fixture-api/'},headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}});
    return route.fulfill({body:html(newDist),contentType:'text/html',headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}});
  });

  page.setDefaultTimeout(12000);
  await page.goto(fixture.base+'/outside');
  await page.evaluate(async ({selected,oldDist,html,startup,fixtureConfig})=>{
    localStorage.setItem('nyaitter-always-latest','1');
    const cache=await caches.open(`client-version:fixture/client:${selected}`);
    await cache.put('/client/index.html',new Response(html,{headers:{'Content-Type':'text/html'}}));
    await cache.put('/client/config.js',new Response(fixtureConfig,{headers:{'Content-Type':'text/javascript'}}));
    await cache.put('/client/'+oldDist+'/startup.js',new Response(startup,{headers:{'Content-Type':'text/javascript'}}));
    await (await caches.open('nyaitter-version-record')).put('https://version.record/selected',new Response(selected));
    const registration=await navigator.serviceWorker.register('/client/sw.js');
    if(!registration.active || registration.active.state!=='activated')await new Promise(resolve=>{
      const sw=registration.installing || registration.waiting || registration.active;
      sw.addEventListener('statechange',()=>{if(sw.state==='activated')resolve();});
    });
  },{selected,oldDist,html:html(oldDist),startup:startup(oldDist),fixtureConfig});
  await page.getByText('Open post').click();
  await page.waitForFunction(oldDist=>document.body.dataset.running===oldDist && document.querySelector('.post-detail-main')?.textContent.includes('Fixture 42'),oldDist);
  assert.ok(await page.evaluate(()=>!!navigator.serviceWorker.controller));
  assert.equal(new URL(await page.evaluate(()=>window.fixtureArrival)).hash,'#post/42','the unbundled bridge normalizes before the pinned startup');
  const before=await page.evaluate(()=>({length:history.length,state:history.state}));
  fixture.release();
  await page.evaluate(()=>{void import('./client-version-policy.js').then(m=>m.checkForLatest(undefined,{explicit:true}));});
  await page.waitForFunction(newDist=>document.body.dataset.running===newDist && document.querySelector('.post-detail-main')?.textContent.includes('Fixture 42'),newDist,{timeout:8000}).catch(err=>{
    throw new Error(`No updated post; probes=${fixture.probes}; URL=${page.url()}`,{cause:err});
  });
  assert.equal(fixture.probes,1);
  assert.equal(new URL(page.url()).search,'','the post route consumes its own parameter');
  assert.equal(new URL(page.url()).hash,'#post/42');
  assert.deepEqual(await page.evaluate(()=>({length:history.length,state:history.state})),before);
  await page.waitForLoadState('load');
  await page.locator('#fixture-back').click();
  await page.waitForFunction(()=>location.pathname==='/outside' && document.querySelector('a')?.textContent==='Open post');

  // The same safe route and history semantics must hold without the injected legacy bridge.
  await page.getByText('Open post').click();
  await page.waitForFunction(()=>document.querySelector('.post-detail-main')?.textContent.includes('Fixture 42'));
  assert.equal(new URL(page.url()).search,'');
  assert.equal(new URL(page.url()).hash,'#post/42');
  await page.waitForLoadState('load');
  await page.locator('#fixture-back').click();
  await page.waitForFunction(()=>location.pathname==='/outside' && document.querySelector('a')?.textContent==='Open post');

  // Negative controls exercise the shared policy with actual DOM, History and CacheStorage.
  await page.goto(fixture.base+'/guard/');
  for (const [url,guard] of [
    ['?post=42&code=x%2By&state=s#post/42','query'], ['?post=42&lang=ja#post/42','query'], ['?post=42&post=43#post/42','query'],
    ['?post=invalid#post/42','query'], ['?code=xx&state=zz','query'],
    ['?post=42#oauth/authorize','auth'], ['#nyaitter-auth?app=1','auth'], ['#auth/authorize','auth'],
    ['#login-approval/s','auth'], ['#account-recovery/s','auth'], ['#link-request?request_id=42','auth'], ['?post=42#post/42','manual'], ['?post=42#post/42','draft'],
    ['?post=42#post/42','modal'], ['?post=42#post/42','call'],
  ]) {
    const result=await page.evaluate(async ({url,guard,selected,newDist})=>{
      history.replaceState({marker:'guard'},'', '/guard/'+url);
      const original=location.href;
      document.body.replaceChildren();
      globalThis.NyaitterClientConfig={ready:Promise.resolve(),clientNap:'fixture/client'};
      const policy=await import('/client-version-policy.js');
      if(guard==='draft'){const el=document.createElement('textarea');el.value='unsent';document.body.append(el);}
      if(guard==='modal'){const el=document.createElement('div');el.textContent='open';el.setAttribute('aria-modal','true');document.body.append(el);}
      if(guard==='call'){const el=document.createElement('div');el.className='call-floating-bar';document.body.append(el);}
      await policy.selectManualVersion(selected);
      policy.writeAlwaysLatest(guard!=='manual');
      policy.consumeLegacyPostQuery();
      const updated=await policy.checkForLatest([{commit:'b'.repeat(40),dist:newDist,branch:'main'}]);
      return {updated,record:await policy.readVersionRecord(),same:original===location.href,state:history.state};
    },{url,guard,selected,newDist});
    assert.equal(result.updated,false,guard);
    assert.equal(result.record,selected,guard);
    assert.deepEqual(result.state,{marker:'guard'},guard);
    if(guard==='query'||guard==='auth') assert.equal(result.same,true,url);
    assert.equal(fixture.probes,1,guard+' must not probe');
  }
});
