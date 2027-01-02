import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {join,extname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {test} from 'node:test';
const ROOT=fileURLToPath(new URL('../',import.meta.url));
const VERSION='a'.repeat(40), REPO='fixture/client';
const sourceHtml=readFileSync(join(ROOT,'index.html'),'utf8');
const HTTP_CSP="default-src 'self'; script-src 'self' https:; style-src 'self' 'unsafe-inline' https:; connect-src 'self' https:; img-src 'self' data: https:;";
const shellHref=sourceHtml.match(/id="shell-styles" href="\.\/([^"]+)"/)[1];
const moduleHref=sourceHtml.match(/id="boot-module" src="\.\/([^"]+)"/)[1];
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};
async function serve(t){
    let unavailable=false,shellMissing=false,codeMissing=false,offline503=false,bootFailures=0,retryScenario=false;
    const requests=[];let origin;
    const server=createServer((req,res)=>{
        const u=new URL(req.url,'http://localhost');const f=u.pathname.replace(/^\/app\//,'');
        requests.push({url:u.pathname,method:req.method});
        const write=(body,status=200,type='text/plain')=>res.writeHead(status,{'Content-Type':type,'Cache-Control':status===200&&type==='text/html'&&f!=='seed'?'public, max-age=0':'no-store',...(type==='text/html'?{'Content-Security-Policy':HTTP_CSP}:{})}).end(body);
        if(unavailable){
            if(offline503)return write('Synthetic Server unavailable',503);
            return req.socket.destroy();
        }
        if(u.pathname.startsWith('/cdn/'))return write('Synthetic CDN unavailable',503);
        if(f==='seed')return write(sourceHtml.replace(/<script type="module" id="boot-module"[^>]*><\/script>/,''),200,'text/html');
        if(f===''||f==='index.html')return write(sourceHtml,200,'text/html');
        if(f===shellHref&&shellMissing)return write('missing shell',404);
        if(f===moduleHref && bootFailures>0){bootFailures--;return write('temporary code unavailable',503);}
        if(codeMissing&&(/^(?:dist\/|boot-globals\.|client-version-entry\.js)/.test(f)))return write('missing code',404);
        if(f==='sw.js')return write(readFileSync(join(ROOT,'sw.js'),'utf8').replace("'https://cdn.nyaitter.jp'",JSON.stringify(origin+'/cdn')),200,'text/javascript');
        if(f==='manifest.json')return write(JSON.stringify({client_nap:REPO,api_url:origin+'/app/fixture-api/'}),200,'application/json');
        if(f.startsWith('fixture-api/')){
            const api=f.slice('fixture-api/'.length);
            const payloads={
                status:{client_limits:{},client_config:{}},
                'auth/me':{user:null},
                'auth/providers':{providers:[],guestBrowsingAllowed:true},
                'posts/page':{posts:[],context:{users:[]},has_more:false}
            };
            return write(JSON.stringify(retryScenario?(payloads[api]||{}):{}),200,'application/json');
        }
        if(f==='config.js')return write(readFileSync(join(ROOT,f),'utf8'),200,'text/javascript');
        try{return write(readFileSync(join(ROOT,f)),200,mime[extname(f)]||'application/octet-stream');}
        catch{return write('missing',404);}
    });
    server.listen(0,'127.0.0.1');await once(server,'listening');origin='http://127.0.0.1:'+server.address().port;
    t.after(()=>{server.closeAllConnections();server.close()});
    return {origin,requests,failStartup:(count=1)=>{retryScenario=true;bootFailures=count;},blockCode:()=>{codeMissing=true;shellMissing=true;},blockShell:()=>{shellMissing=true;},offline:(v=true,http503=false)=>{unavailable=v;offline503=http503}};
}
async function browserPage(t,engine,origin,theme){
    const base=process.env.NYAITTER_BROWSER_DEPS;
    const pw=await import(pathToFileURL(join(base,'playwright/index.mjs')));
    const b=await pw[engine].launch(engine==='chromium'?{executablePath:process.env.NYAITTER_CHROMIUM_PATH||process.env.CHROME_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{executablePath:process.env.NYAITTER_WEBKIT_PATH});t.after(()=>b.close());
    const page=await b.newPage({serviceWorkers:'allow',viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:theme,locale:'ja-JP'});
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    return page;
}
async function assertRecovery(page,selector,theme){
    const button=page.locator(selector);await button.waitFor({state:'visible',timeout:20000});
    const v=await button.evaluate(a=>{const c=getComputedStyle(a),s=getComputedStyle(a.closest('#loading-overlay,main,#mainjs-error-dialog'));return {width:a.getBoundingClientRect().width,height:a.getBoundingClientRect().height,decoration:c.textDecorationLine,color:c.color,border:c.borderTopStyle,radius:parseFloat(c.borderTopLeftRadius),surface:s.backgroundColor,scroll:document.documentElement.scrollWidth,widthDoc:innerWidth,scheme:document.documentElement.dataset.theme};});
    assert.equal(v.surface,theme==='dark'?'rgb(28, 29, 33)':'rgb(255, 255, 255)',JSON.stringify(v));
    assert.ok(v.width>=44&&v.height>=44&&v.radius>=20&&v.border==='solid',JSON.stringify(v));
    assert.equal(v.decoration,'none',JSON.stringify(v));assert.equal(v.scroll,v.widthDoc);
    return button;
}
for(const engine of ['chromium','webkit'])for(const theme of ['light','dark'])test(engine+' '+theme+' offline installed worker: root/fixed cached index and missing-index recovery',{timeout:130000},async t=>{
    const srv=await serve(t),page=await browserPage(t,engine,srv.origin,theme);
    const seed=srv.origin+'/app/seed';
    await page.goto(seed);
    await page.evaluate(async()=>{
        await navigator.serviceWorker.register('/app/sw.js');
        await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    // Set opposite OS/app selection: the independent, CSP-approved preflight must recover the chosen preference.
    const chosen=theme==='light'?'dark':'light';
    await page.waitForFunction(()=>typeof window.nuiBootTheme==='function');
    await page.evaluate(theme=>{window.nuiBootTheme('light');window.nuiBootTheme('dark');window.nuiBootTheme('auto');window.nuiBootTheme(theme)},chosen);
    await page.waitForFunction(async theme=>(await (await caches.open('nyaitter-boot-theme')).match('https://version.record/theme'))?.text().then(value=>value===theme),chosen);
    srv.offline(true);const url=srv.origin+'/app/#post/100';
    const cached=await page.goto(url,{waitUntil:'domcontentloaded'});
    assert.equal(cached.status(),200);assert.equal((await cached.allHeaders())['content-security-policy'],HTTP_CSP);assert.equal(await page.locator('#loading-overlay').isVisible(),true);
    await page.locator('.boot-wait-link').evaluate(el=>{for(const a of el.getAnimations())a.finish()});
    await assertRecovery(page,'.boot-wait-link',chosen);
    if(process.env.NYAITTER_BOOT_EVIDENCE_DIR)await page.screenshot({path:join(process.env.NYAITTER_BOOT_EVIDENCE_DIR,engine+'-'+chosen+'-cached.png')});
    assert.equal(await page.locator('#app-root').innerText(),'');
    // Actual version record format, no network, same html already cached for the fixed commit.
    await page.evaluate(async ({version,repo,html,csp})=>{
        const record=await caches.open('nyaitter-version-record');
        await record.put('https://version.record/selected',new Response(version,{headers:{'X-Nyaitter-Client-Source':repo}}));
        const cache=await caches.open('client-version:'+repo+':'+version);
        await cache.put('index.html',new Response(html,{headers:{'Content-Type':'text/html','Content-Security-Policy':csp}}));
    },{version:VERSION,repo:REPO,html:sourceHtml,csp:HTTP_CSP});
    assert.equal((await page.reload({waitUntil:'domcontentloaded'})).status(),200);
    assert.equal(await page.locator('#client-version-bridge').getAttribute('data-commit'),VERSION);
    await page.locator('.boot-wait-link').evaluate(el=>{for(const a of el.getAnimations())a.finish()});
    await assertRecovery(page,'.boot-wait-link',chosen);
    // Evicted pinned document: never substitute another version; a styled 503 navigation instead.
    await page.evaluate(async({version,repo})=>caches.delete('client-version:'+repo+':'+version),{version:VERSION,repo:REPO});
    assert.equal((await page.reload({waitUntil:'domcontentloaded'})).status(),503);
    await assertRecovery(page,'body.boot-offline a',chosen);
    if(process.env.NYAITTER_BOOT_EVIDENCE_DIR)await page.screenshot({path:join(process.env.NYAITTER_BOOT_EVIDENCE_DIR,engine+'-'+chosen+'-fixed-missing.png')});
    assert.equal(await page.locator('h1').innerText(),'接続できませんでした');
    // No pin and no static index: root offline cold navigation, including a real HTTP 503.
    await page.evaluate(async()=>{await caches.delete('nyaitter-version-record');const staticCache=await caches.open('nyaitter-client-static-v1');await staticCache.delete(new URL('/app/index.html',location.href));localStorage.removeItem('nyaitter-boot-theme');await caches.delete('nyaitter-boot-theme')});
    srv.offline(true,true);
    assert.equal((await page.reload({waitUntil:'domcontentloaded'})).status(),503);
    const retry=await assertRecovery(page,'body.boot-offline a',theme);
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),retry.click()]);
    assert.equal(page.url(),url,'retry preserves detail URL');
    await assertRecovery(page,'body.boot-offline a',theme);
});
for(const engine of ['chromium','webkit'])test(engine+' bare HTML fallback keeps recovery controls usable before any script or shell loads',{timeout:45000},async t=>{
    const srv=await serve(t),page=await browserPage(t,engine,srv.origin,'dark');srv.blockCode();
    await page.goto(srv.origin+'/app/#profile/17',{waitUntil:'domcontentloaded'});
    const spinner=page.locator('#loading-overlay .spinner');assert.ok(await spinner.isVisible());
    await page.locator('.boot-wait-link').evaluate(el=>{for(const a of el.getAnimations())a.finish()});
    await assertRecovery(page,'.boot-wait-link','dark');
    assert.equal(await page.locator('#app-root').innerText(),'');
    assert.equal(await page.locator('#mainjs-error-dialog').isVisible(),false);
});
for(const engine of ['chromium','webkit'])test(engine+' only shell missing: keep boot retry/error modal instead of showing bare app',{timeout:45000},async t=>{
    const srv=await serve(t),page=await browserPage(t,engine,srv.origin,'dark');
    srv.blockShell();
    await page.goto(srv.origin+'/app/#profile/17',{waitUntil:'domcontentloaded'});
    await assertRecovery(page,'#boot-retry-btn','dark');
    assert.equal(await page.locator('#app-root').isVisible(),false);
    assert.equal(await page.locator('#loading-overlay').getAttribute('data-failed'),'true');
    await page.locator('#boot-error-details').click();
    await page.locator('#mainjs-error-dialog').waitFor({state:'visible'});
    const shape=await page.locator('#mainjs-error-close').boundingBox();
    assert.ok(shape.width>=44&&shape.height>=44);
    await assertRecovery(page,'#mainjs-error-reload','dark');
    if(process.env.NYAITTER_BOOT_EVIDENCE_DIR)await page.screenshot({path:join(process.env.NYAITTER_BOOT_EVIDENCE_DIR,engine+'-shell-error.png')});
    await page.locator('#mainjs-error-close').click();
    await page.locator('#mainjs-error-dialog').waitFor({state:'hidden'});
});

for(const engine of ['chromium','webkit'])test(engine+' one transient startup asset error recovers normally; persistent failure stops after one retry',{timeout:60000},async t=>{
    const srv=await serve(t),page=await browserPage(t,engine,srv.origin,'light');
    srv.failStartup(1);
    await page.goto(srv.origin+'/app/',{waitUntil:'commit'});
    await page.waitForFunction(()=>document.querySelector('#loading-overlay')?.classList.contains('hidden'),null,{timeout:20000});
    assert.equal(srv.requests.filter(r=>r.url==='/app/'+moduleHref).length,2);
    assert.equal(await page.locator('#boot-retry-btn').isVisible(),false);
    // New tab has a fresh session guard; a persistent failure gets exactly two attempts.
    const other=await browserPage(t,engine,srv.origin,'light');
    await other.addInitScript(()=>{try{localStorage.setItem('nyaitter-boot-accent','#87dcd1')}catch{}});
    srv.failStartup(5);
    const prior=srv.requests.filter(r=>r.url==='/app/').length;
    await other.goto(srv.origin+'/app/',{waitUntil:'commit'});
    await other.locator('#boot-retry-btn').waitFor({state:'visible',timeout:20000});
    assert.equal(await other.locator('#loading-overlay').getAttribute('data-failed'),'true');
    await other.waitForTimeout(300);
    assert.equal(srv.requests.filter(r=>r.url==='/app/').length-prior,2,'one reload, regardless of browser-internal resource retries');
    assert.equal(await other.locator('#boot-retry-btn').evaluate(b=>getComputedStyle(b).backgroundColor),'rgb(135, 220, 209)');
    const color=await other.locator('#boot-error-details').evaluate(b=>getComputedStyle(b).backgroundColor);
    assert.equal(color,'rgb(135, 220, 209)');
});
