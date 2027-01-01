import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const OLD = 'a'.repeat(40), NEW = 'b'.repeat(40), MISSING = 'c'.repeat(40);
const source = 'fixture/client';
const dist = commit => 'dist/' + commit.slice(0, 16);
const manifest = JSON.stringify({ client_nap: source, api_url: '/fixture-api/' });
const selectedHtml = commit => `<!doctype html><html><head><script src="./config.js"></script><script type="module" id="boot-module" src="./${dist(commit)}/startup.js"></script></head><body></body></html>`;
const defaultDist = 'dist/'+'d'.repeat(16);
const startingHtml = `<!doctype html><html><head><script>self.NyaitterClientConfig={ready:Promise.resolve(),apiEndpoint:location.origin+'/app/fixture-api/',apiUrl:()=>'/fixture-api/',userFileEndpoint:'',clientNap:'fixture/client'}</script></head><body data-running="unselected"></body></html>`;
const deferredConfig = `(() => { const config={clientNap:'',apiUrl:()=>'/fixture-api/',userFileEndpoint:''};self.NyaitterClientConfig=config;
config.ready=fetch('./manifest.json').then(response=>response.json()).then(value=>{config.clientNap=value.client_nap;}).catch(()=>{});})();`;
const startup = commit => `document.body.dataset.running='${commit}';`;

async function serve(t) {
    const cdnRequests = [], localRequests = [];
    const waiting = new Set();
    let manifestRequests = 0, available = false, blockBootFiles = false, recoverDefault = false, brokenDefault = false, origin;
    const rewriteSource = file => readFileSync(new URL(file, ROOT), 'utf8')
        .replace("'https://cdn.nyaitter.jp'", JSON.stringify(origin+'/cdn'));
    const server = createServer((req, res) => {
        const url = new URL(req.url, 'http://localhost');
        const path = url.pathname;
        localRequests.push(path + url.search);
        const write = (type, body, status=200) => res.writeHead(status, {'Content-Type':type,'Cache-Control':'no-store'}).end(body);
        if (path === '/app/' || path === '/app/index.html') {
            const bridge = '<script id="client-version-bridge" data-default type="module" src="./client-version-entry.js?v=1234567890abcdef"></script>';
            const boot = '<script id="boot-module" type="module" src="./'+defaultDist+'/startup.js"></script>';
            const html = brokenDefault
                ? '<!doctype html><html><head><script defer id="boot-globals" src="./boot-globals.1234567890abcdef.js"></script>'+bridge+boot+'</head><body></body></html>'
                : recoverDefault ? startingHtml.replace('</head>', bridge+boot+'</head>') : startingHtml;
            return write('text/html',html);
        }
        if (path === '/app/'+defaultDist+'/startup.js' && brokenDefault) return write('text/plain','missing default startup',404);
        if (path === '/app/'+defaultDist+'/startup.js') return write('text/javascript',`navigator.serviceWorker.register(new URL('../../sw.js',import.meta.url),{scope:new URL('../../',import.meta.url).href}); import('../../client-version-policy.js?bundled').then(m=>m.startAutomaticVersionChecks());`);
        if (path === '/app/sw.js') return write('text/javascript',rewriteSource('sw.js'));
        if (path === '/app/client-version-entry.js') return write('text/javascript',rewriteSource('client-version-entry.js'));
        if (path === '/app/client-version-policy.js') return write('text/javascript',rewriteSource('client-version-policy.js'));
        if (path === '/app/config.js') return write('text/javascript',brokenDefault ? rewriteSource('config.js') : deferredConfig);
        if (path === '/app/dm-key-code-store.js' || path === '/app/vendor/nyaitter.js/dist/nyaitter.js') return write('text/javascript','');
        if (path === '/app/manifest.json') {
            manifestRequests++;
            if (brokenDefault) return write('application/json',manifest);
            waiting.add(res);
            res.on('close',()=>waiting.delete(res));
            return;
        }
        if (path.startsWith('/cdn/'+source+'/')) {
            const [commit, ...parts] = path.slice(('/cdn/'+source+'/').length).split('/');
            const file = parts.join('/');
            cdnRequests.push({commit,file});
            if (commit === MISSING && !available || commit === NEW && blockBootFiles && ['index.html','manifest.json'].includes(file)) {
                return write('text/plain','unavailable',503);
            }
            if (file === 'index.html') return write('text/html',selectedHtml(commit));
            if (file === 'manifest.json') return write('application/json',manifest);
            if (file === 'config.js') return write('text/javascript',deferredConfig);
            if (file === dist(commit)+'/startup.js') return write('text/javascript',startup(commit));
        }
        return write('text/plain','not found',404);
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    origin='http://127.0.0.1:'+server.address().port;
    t.after(()=>{ for(const res of waiting) res.destroy(); server.closeAllConnections(); server.close(); });
    return {origin, cdnRequests, localRequests, manifestRequests:()=>manifestRequests, pendingManifest:()=>waiting.size,
        blockBoot:()=>{blockBootFiles=true;}, enableMissing:()=>{available=true;}, enableRecovery:()=>{recoverDefault=true;}, breakDefault:()=>{brokenDefault=true;}};
}

async function open(t, engine) {
    const fixture = await serve(t);
    const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps';
    const { [engine]: browserType } = await import(pathToFileURL(join(deps,'node_modules/playwright/index.mjs')));
    const executablePath = engine==='chromium' ? process.env.CHROME_PATH || '/usr/bin/google-chrome' : process.env.NYAITTER_WEBKIT_PATH;
    const browser = await browserType.launch({ executablePath, ...(engine==='chromium'?{args:['--no-sandbox','--disable-dev-shm-usage']}:{}) });
    t.after(()=>browser.close());
    const page = await browser.newPage({serviceWorkers:'allow',viewport:{width:390,height:844},locale:'ja'});
    await page.goto(fixture.origin+'/app/');
    await page.evaluate(()=>{
        localStorage.setItem('nyaitter-always-latest','0');
        localStorage.setItem('fixture-unsent-draft','preserve this');
    });
    const install = () => page.evaluate(async()=>{
        await navigator.serviceWorker.register('/app/sw.js');
        await navigator.serviceWorker.ready;
        if (!navigator.serviceWorker.controller) {
            await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
        }
    });
    return {fixture,page,install};
}

const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];
for (const engine of engines) {
    test(engine + ': fresh and automatic default startup never downloads the raw policy', {timeout:30000}, async t=>{
        const {fixture,page}=await open(t,engine);
        fixture.enableRecovery();
        await page.evaluate(()=>{localStorage.removeItem('nyaitter-always-latest');localStorage.removeItem('nyaitter-current-version');});
        await page.reload({waitUntil:'domcontentloaded',timeout:10000});
        await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{timeout:10000});
        await page.waitForFunction(()=>globalThis[Symbol.for('nyaitter.client-version-policy')]?.initialized===true,{timeout:5000});
        assert.ok(fixture.localRequests.includes('/app/client-version-policy.js?bundled'));
        assert.equal(fixture.localRequests.filter(path=>path==='/app/client-version-policy.js').length,0);
        await page.evaluate(commit=>{localStorage.setItem('nyaitter-always-latest','1');localStorage.setItem('nyaitter-current-version',commit);},OLD);
        await page.reload({waitUntil:'domcontentloaded',timeout:10000});
        await page.waitForFunction(()=>globalThis[Symbol.for('nyaitter.client-version-policy')]?.initialized===true,{timeout:5000});
        assert.equal(fixture.localRequests.filter(path=>path==='/app/client-version-policy.js').length,0);
    });

    test(engine + ': default uncontrolled startup restores evicted manual selection when the service worker claims', {timeout:30000}, async t=>{
        const {fixture,page}=await open(t,engine);
        await page.evaluate(commit=>localStorage.setItem('nyaitter-current-version',commit),OLD);
        fixture.enableRecovery();
        await page.reload({waitUntil:'domcontentloaded',timeout:10000});
        await page.waitForFunction(commit=>document.body?.dataset.running===commit,OLD,{timeout:15000});
        assert.equal(await page.evaluate(()=>localStorage.getItem('nyaitter-current-version')),OLD);
        assert.equal(await page.evaluate(()=>localStorage.getItem('nyaitter-always-latest')),'0');
        assert.equal(await page.evaluate(()=>localStorage.getItem('fixture-unsent-draft')),'preserve this');
        assert.equal(await page.locator('#client-version-bridge').getAttribute('data-commit'),OLD);
        assert.equal(fixture.cdnRequests.filter(r=>r.commit===OLD&&r.file==='index.html').length,1);
        assert.equal(fixture.cdnRequests.filter(r=>r.commit===OLD&&r.file==='manifest.json').length,1);
    });

    test(engine + ': default startup and boot globals both missing still restore the exact selected version', {timeout:30000}, async t=>{
        const {fixture,page}=await open(t,engine);
        await page.evaluate(commit=>localStorage.setItem('nyaitter-current-version',commit),OLD);
        fixture.breakDefault();
        await page.evaluate(()=>location.hash='#post/42');
        await page.reload({waitUntil:'domcontentloaded',timeout:10000});
        await page.waitForFunction(commit=>document.body?.dataset.running===commit,OLD,{timeout:15000}).catch(async error=>{
            throw new Error(JSON.stringify({local:fixture.localRequests,cdn:fixture.cdnRequests,state:await page.evaluate(()=>({
                url:location.href, config:!!globalThis.NyaitterClientConfig, controller:!!navigator.serviceWorker.controller
            }))}),{cause:error});
        });
        assert.equal(await page.evaluate(()=>localStorage.getItem('nyaitter-current-version')),OLD);
        assert.equal(await page.evaluate(()=>localStorage.getItem('fixture-unsent-draft')),'preserve this');
        assert.equal(await page.locator('#client-version-bridge').getAttribute('data-commit'),OLD);
        assert.equal(page.url(),fixture.origin+'/app/#post/42');
        assert.ok(fixture.localRequests.includes('/app/boot-globals.1234567890abcdef.js'));
        assert.ok(fixture.localRequests.includes('/app/'+defaultDist+'/startup.js'));
        assert.ok(fixture.localRequests.includes('/app/config.js'));
        assert.equal(fixture.cdnRequests.filter(r=>r.commit===OLD&&r.file==='index.html').length,1);
        assert.equal(fixture.cdnRequests.filter(r=>r.commit===OLD&&r.file==='manifest.json').length,1);
    });

    test(engine + ': legacy exact cache starts while the worker manifest request is still blocked', {timeout:30000}, async t=>{
        const {fixture,page,install}=await open(t,engine);
        await page.evaluate(async({commit,source,html,manifest,config,startup,dist})=>{
            const cache=await caches.open('client-version:'+source+':'+commit);
            for(const [file,body,type] of [
                ['index.html',html,'text/html'],['manifest.json',manifest,'application/json'],
                ['config.js',config,'text/javascript'],[dist+'/startup.js',startup,'text/javascript'],
            ]) await cache.put(new URL(file,location.href),new Response(body,{headers:{'Content-Type':type}}));
            await (await caches.open('nyaitter-version-record')).put('https://version.record/selected',new Response(commit));
        },{commit:OLD,source,html:selectedHtml(OLD),manifest,config:deferredConfig,startup:startup(OLD),dist:dist(OLD)});
        await install();
        assert.ok(fixture.manifestRequests()>0,'worker attempted independent manifest');
        assert.ok(fixture.pendingManifest()>0,'manifest has not completed');
        const response=await page.reload({waitUntil:'domcontentloaded',timeout:10000});
        assert.equal(response.status(),200);
        await page.waitForFunction(commit=>document.body?.dataset.running===commit,OLD,{timeout:5000});
        assert.equal(fixture.cdnRequests.length,0,'legacy warm cache served all exact files');
        assert.ok(fixture.pendingManifest()>0,'startup did not wait for manifest network');
        assert.equal(await page.evaluate(()=>localStorage.getItem('fixture-unsent-draft')),'preserve this');
    });

    test(engine + ': cold validated selection caches its bootstrap and retries genuinely unavailable exact version', {timeout:30000}, async t=>{
        const {fixture,page,install}=await open(t,engine);
        await install();
        const selected=await page.evaluate(async({commit,source})=>{
            const {resolveGitVersion,selectManualVersion}=await import('./client-version-policy.js');
            const version=await resolveGitVersion({commit});
            await selectManualVersion(commit,version.source);
            const record=await (await caches.open('nyaitter-version-record')).match('https://version.record/selected');
            const cache=await caches.open('client-version:'+source+':'+commit);
            return {id:await record.text(),source:record.headers.get('X-Nyaitter-Client-Source'),
                html:Boolean(await cache.match(new URL('index.html',location.href))),manifest:Boolean(await cache.match(new URL('manifest.json',location.href)))};
        },{commit:NEW,source});
        assert.deepEqual(selected,{id:NEW,source,html:true,manifest:true});
        fixture.blockBoot();
        const response=await page.reload({waitUntil:'domcontentloaded',timeout:10000});
        assert.equal(response.status(),200);
        await page.waitForFunction(commit=>document.body?.dataset.running===commit,NEW,{timeout:5000});
        assert.ok(fixture.pendingManifest()>0,'source header bypassed blocked worker config');
        assert.equal(fixture.cdnRequests.filter(r=>r.commit===NEW&&r.file==='index.html').length,1);
        assert.equal(fixture.cdnRequests.filter(r=>r.commit===NEW&&r.file==='manifest.json').length,1);
        assert.equal(fixture.cdnRequests.filter(r=>r.commit===NEW&&r.file===dist(NEW)+'/startup.js').length,1);

        await page.evaluate(async({commit,source})=>{
            await (await caches.open('nyaitter-version-record')).put('https://version.record/selected',
                new Response(commit,{headers:{'X-Nyaitter-Client-Source':source}}));
        },{commit:MISSING,source});
        const destination=fixture.origin+'/app/?fixture=keep#post/42';
        const unavailable=await page.goto(destination,{waitUntil:'domcontentloaded',timeout:10000});
        assert.equal(unavailable.status(),503);
        const retry=page.getByRole('button',{name:/再試行|Retry/});
        assert.ok(await retry.isVisible());
        assert.equal(await page.evaluate(()=>localStorage.getItem('fixture-unsent-draft')),'preserve this');
        const saved=await page.evaluate(async()=>{
            const record=await (await caches.open('nyaitter-version-record')).match('https://version.record/selected');
            return [await record.text(),record.headers.get('X-Nyaitter-Client-Source')];
        });
        assert.deepEqual(saved,[MISSING,source]);
        fixture.enableMissing();
        await retry.click();
        await page.waitForFunction(commit=>document.body?.dataset.running===commit,MISSING,{timeout:8000});
        assert.equal(page.url(),destination);
        assert.equal(await page.evaluate(()=>localStorage.getItem('fixture-unsent-draft')),'preserve this');
    });
}
