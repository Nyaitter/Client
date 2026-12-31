import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const OLD='a'.repeat(40), NEW='b'.repeat(40), oldDist='dist/'+'a'.repeat(16), newDist='dist/'+'b'.repeat(16);
const root=new URL('../',import.meta.url);
const config="self.NyaitterClientConfig={ready:Promise.resolve(),apiUrl:()=>'/fixture-api/',userFileEndpoint:'',clientNap:'fixture/client'};";
const html=dist=>`<!doctype html><html><head><script src="./config.js"></script><script type="module" id="boot-module" src="./${dist}/startup.js"></script></head><body><input id="settings-client-always-latest" type="checkbox"><textarea></textarea></body></html>`;
const list=[{sha:NEW,commit:{committer:{date:'2026-12-30'},message:'new'}},{sha:OLD,commit:{committer:{date:'2026-12-29'},message:'old'}}];
for(const mode of ['automatic','manual','enable','offline','mismatch','draft','call','hidden-dialog','saved-settings']){
 test('real SW updates legacy pin: '+mode,{timeout:30000},async t=>{
  let latest=mode==='mismatch'?oldDist:newDist, fail=false;
  const server=createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost'), path=url.pathname;
    let body, type='text/javascript';
    if(path==='/fixture/') {body=html(latest);type='text/html';}
    else if(path==='/fixture/index.html'){body=html(latest);type='text/html';if(fail&&url.searchParams.has('nyaitter_latest_probe'))return res.writeHead(503).end();}
    else if(path==='/fixture/sw.js')body=readFileSync(new URL('sw.js',root));
    else if(path==='/fixture/config.js')body=config;
    else if(path==='/fixture/dm-key-code-store.js'||path==='/fixture/vendor/nyaitter.js/dist/nyaitter.js')body='';
    else if(path==='/fixture/client-version-policy.js')body=readFileSync(new URL('client-version-policy.js',root));
    else if(path.endsWith('/startup.js'))body='document.body.dataset.running="'+(path.includes(newDist)?'new':'old')+'";';
    else return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'}).end(body);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
  const deps=process.env.NYAITTER_BROWSER_DEPS||'/workspace/nyaitter-tasks/browser-deps';
  const {chromium}=await import(pathToFileURL(join(deps,'node_modules','playwright','index.mjs')));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox']});t.after(()=>browser.close());
  const page=await browser.newPage({serviceWorkers:'allow',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await page.route('https://api.github.com/repos/fixture/client/commits*', route=>route.fulfill({json:list,headers:{'Access-Control-Allow-Origin':'*'}}));
  await page.route('https://cdn.nyaitter.jp/fixture/client/**', route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/manifest.json'))return route.fulfill({json:{client_nap:'fixture/client',api_url:'/fixture-api/'},headers:{'Access-Control-Allow-Origin':'*'}});
    return route.fulfill({body:html(path.includes(NEW)?newDist:oldDist),contentType:'text/html',headers:{'Access-Control-Allow-Origin':'*'}});
  });
  const origin='http://127.0.0.1:'+server.address().port;
  await page.goto(origin+'/fixture/');
  await page.evaluate(async ({old,oldHtml,oldDist,mode,config})=>{
    localStorage.setItem('nyaitter-always-latest',['manual','enable'].includes(mode)?'0':'1');
    await (await caches.open('nyaitter-version-record')).put('https://version.record/selected',new Response(old));
    const oldCache=await caches.open('client-version:fixture/client:'+old);
    await oldCache.put('index.html',new Response(oldHtml,{headers:{'Content-Type':'text/html'}}));
    await oldCache.put('config.js',new Response(config,{headers:{'Content-Type':'text/javascript'}}));
    await oldCache.put(oldDist+'/startup.js',new Response('document.body.dataset.running="old";',{headers:{'Content-Type':'text/javascript'}}));
    await navigator.serviceWorker.register('./sw.js');
    await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller)await new Promise(r=>navigator.serviceWorker.addEventListener('controllerchange',r,{once:true}));
  },{old:OLD,config,oldHtml:html(oldDist).replace('<textarea></textarea>',mode==='draft'?'<textarea>unsent draft</textarea>':mode==='call'?'<div class="call-panel"></div>':mode==='hidden-dialog'?'<div hidden aria-modal="true">hidden</div>':mode==='saved-settings'?'<section id="settings-screen"><textarea>Saved profile</textarea></section>':'<textarea></textarea>'),oldDist,mode});
  if(mode==='offline') fail=true;
  await page.reload();
  const expectNew=['automatic','hidden-dialog','saved-settings'].includes(mode);
  await page.waitForFunction(expected=>document.body.dataset.running===expected,expectNew?'new':'old');
  if(mode==='enable'){
    await page.evaluate(()=>{const toggle=document.querySelector('input');toggle.addEventListener('change',()=>localStorage.setItem('nyaitter-always-latest',toggle.checked?'1':'0'));});
    await page.locator('input').check();
    await page.waitForFunction(()=>document.body.dataset.running==='new');
  }else if(!expectNew)await page.waitForTimeout(800);
  if(['draft','call'].includes(mode)){
    assert.equal(await page.locator('body').getAttribute('data-running'),'old');
    await page.evaluate(async()=>{document.querySelector('textarea')?.remove();document.querySelector('.call-panel')?.remove();const {checkForLatest}=await import('./client-version-policy.js');await checkForLatest(undefined,{explicit:true});}).catch(error=>{if(!String(error).includes('Execution context was destroyed'))throw error;});
    await page.waitForFunction(()=>document.body.dataset.running==='new');
  }
  const state=await page.evaluate(async()=>({running:document.body.dataset.running,record:await(await(await caches.open('nyaitter-version-record')).match('https://version.record/selected'))?.text(),oldCache:(await caches.keys()).some(x=>x.includes('client-version:fixture/client:'))}));
  if(expectNew||['enable','draft','call'].includes(mode)){assert.equal(state.running,'new');assert.equal(state.record,undefined);}
  else {assert.equal(state.running,'old');assert.equal(state.record,OLD);}
  assert.equal(state.oldCache,true);
 });
}
