import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const webkitPath = process.env.NYAITTER_WEBKIT_PATH;
const origin = 'http://nyaitter-presence-fixture.invalid';
const root = new URL('../', import.meta.url);
const long = 60001;
const registryBaseline = process.env.NYAITTER_PRESENCE_BASELINE;
const baseline = registryBaseline
    ? execFileSync('git', ['show', registryBaseline + ':js/modules/rankAvatarRuntime.js'], { cwd: root, encoding: 'utf8' })
    : null;
const html = `<!doctype html><html lang="ja"><meta charset="utf-8">
<link rel="stylesheet" href="/css/rankAvatar.css">
<style>
 body {margin:10px;}
 #pinned {width:32px;height:32px;margin:0 0 25px 140px}
 #scroller {width:250px;height:88px;overflow:auto}
 .row {height:44px;display:flex;align-items:center}
 img {display:block;width:32px;height:32px;flex:none}
</style>
<div id="pinned"></div><section id="scroller"></section>
<script type="module" src="/fixture.mjs"></script>`;
const script = `
const { setCurrentUser } = await import('/js/state.js');
const currentTime = Date.now;
let advance = 0, refresh, account = 801;
const interval = window.setInterval.bind(window);
window.setInterval = (callback, ms, ...args) => {
    if (ms === 60000) { refresh = callback; return 1; }
    return interval(callback, ms, ...args);
};
Date.now = () => currentTime() + advance;
const requests = [];
function switchAccount(next) {
    account = next;
    globalThis.NyaitterClientInstance = {
        users: { async getPresence(ids) {
            const callAccount = next;
            requests.push({ account: callAccount, ids: [...ids] });
            return { presence: Object.fromEntries(ids.map(id => [
                id, { state: 'online', text: 'fixture-' + callAccount + '-' + id },
            ])) };
        } },
    };
    setCurrentUser({ id: next });
}
switchAccount(account);
const { registerRankAvatar } = await import('/js/modules/rankAvatarRuntime.js');
function avatar(parent,id) {
    const image = document.createElement('img');
    image.src = '/icon.svg';
    parent.append(image);
    registerRankAvatar(image, { id, display_ranks: {} });
}
avatar(document.querySelector('#pinned'),301);
for (let i=301;i<=316;i++) {
    const row=document.createElement('div');
    row.className='row';
    row.id='row-'+i;
    document.querySelector('#scroller').append(row);
    avatar(row,i);
}
window.fixture = {
    requests,
    select(y) { document.querySelector('#scroller').scrollTop=y; },
    tick(ms) { advance+=ms; refresh?.(); },
    switchAccount,
    open(selector) {
        document.querySelector(selector+' .presence-dot').dispatchEvent(
            new PointerEvent('pointerdown',{pointerType:'touch',bubbles:true})
        );
    },
};
`;

for (const engine of ['Chromium', 'WPE WebKit']) test(engine + ' refreshes only viewport presence without replacing avatar UI',
    { skip: !deps || (engine === 'WPE WebKit' && !webkitPath), timeout: 90_000 }, async t => {
    const { chromium, webkit } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = engine === 'Chromium'
        ? await chromium.launch({ executablePath: process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium',
            args: ['--no-sandbox','--disable-dev-shm-usage'] })
        : await webkit.launch({ executablePath: webkitPath, headless: true });
    t.after(() => browser.close());

    const run = async (old) => {
        const page = await browser.newPage({ viewport: { width: 390, height: 720 }, hasTouch: true, reducedMotion: 'reduce' });
        page.setDefaultTimeout(10_000);
        const issues = [];
        page.on('pageerror', error => issues.push(error.message));
        try {
            await page.route('**/*', async route => {
                const url = new URL(route.request().url());
                if (url.origin !== origin) return route.abort();
                if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body:html });
                if (url.pathname === '/fixture.mjs') return route.fulfill({ contentType: 'text/javascript', body:script });
                if (url.pathname === '/icon.svg') return route.fulfill({ contentType: 'image/svg+xml',
                    body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15" fill="#abc"/></svg>' });
                if (!/^\/(?:js|css)\/[a-zA-Z0-9_./-]+\.(?:js|css)$/.test(url.pathname))
                    return route.fulfill({ status: 404 });
                const body = old && url.pathname === '/js/modules/rankAvatarRuntime.js'
                    ? baseline : await readFile(new URL(url.pathname.slice(1), root));
                return route.fulfill({ contentType: url.pathname.endsWith('.css')?'text/css':'text/javascript', body });
            });
            await page.goto(origin);
            const wait = (f,arg=null) => page.waitForFunction(f,arg,{polling:25,timeout:10_000});
            const getRequests = () => page.evaluate(() => window.fixture.requests);
            const waitDot = id => wait(id => document.querySelector('#row-'+id+' .presence-dot'),id);
            const flushAfter = async (act) => {
                const before=(await getRequests()).length;
                await act();
                await wait(n=>window.fixture.requests.length>n,before);
                const requests=(await getRequests()).slice(before);
                assert.equal(requests.length,1);
                return requests[0];
            };
            const settle = () => page.evaluate(() => new Promise(resolve =>
                requestAnimationFrame(() => requestAnimationFrame(resolve))));
            await waitDot(302);
            await wait(() => Boolean(document.querySelector('#pinned .presence-dot')));
            assert.deepEqual((await getRequests()).flatMap(r=>r.ids).sort(),[301,302]);
            await page.evaluate(() => document.querySelector('#pinned img').setAttribute('data-rank-trust', 'T'));
            await wait(() => document.querySelector('#pinned .presence-ring-hit')?.getAttribute('aria-label').includes('Trusted'));
            await page.evaluate(() => document.querySelector('#pinned img').removeAttribute('data-rank-trust'));
            await wait(() => !document.querySelector('#pinned .presence-ring-hit'));
            await page.evaluate(()=>window.fixture.open('#pinned'));
            await wait(() => Boolean(document.querySelector('#pinned .presence-indicator.expanded')));

            for(let i=1;i<=5;i++){
                await page.evaluate(y=>window.fixture.select(y),i*88);
                await waitDot(302+i*2);
            }
            assert.equal(await page.locator('.row').count(),16,'scroll away retains the old rows');
            assert.equal(await page.locator('#pinned .presence-indicator.expanded').count(),1);
            assert.equal(await page.locator('#row-302 .presence-dot').count(),1,'scroll does not rebuild presence UI');
            const initial=(await getRequests()).length;
            await page.evaluate(()=>window.fixture.select(0));
            await settle();
            await page.waitForTimeout(80);
            assert.equal((await getRequests()).length,initial,'retained rows use the existing TTL on return');
            await page.evaluate(()=>window.fixture.select(440));
            await settle();

            const minute=await flushAfter(()=>page.evaluate(ms=>window.fixture.tick(ms),long));
            const ids=minute.ids.sort((a,b)=>a-b);
            const expected=old?Array.from({length:12},(_,i)=>301+i):[301,311,312];
            assert.deepEqual(ids,expected);
            t.diagnostic((old?'baseline':'candidate')+' periodic refresh: '+ids.length+' IDs '+ids.join(','));

            if(!old){
                const changed=await flushAfter(()=>page.evaluate(()=>window.fixture.switchAccount(802)));
                assert.equal(changed.account,802);
                assert.deepEqual(changed.ids.sort((a,b)=>a-b),[301,311,312]);
                assert.equal(await page.locator('#row-302 .presence-dot').count(),0,'offscreen state from the old account is removed');
                const returned=await flushAfter(()=>page.evaluate(()=>window.fixture.select(0)));
                assert.equal(returned.account,802);
                assert.deepEqual(returned.ids,[302],'same visible ID remains subscribed; only stale returning ID is requested');
                await waitDot(302);
                await page.evaluate(()=>window.fixture.open('#row-302'));
                await wait(() => document.querySelector('#row-302 .presence-indicator-text')?.textContent.includes('fixture-802-302'));

                await page.evaluate(()=>document.querySelector('#scroller').hidden=true);
                await settle();
                const hidden=await flushAfter(()=>page.evaluate(ms=>window.fixture.tick(ms),long));
                assert.deepEqual(hidden.ids,[301],'a hidden retained screen no longer polls its avatars');
                await page.evaluate(()=>document.querySelector('#pinned').remove());
                await settle();
                const before=(await getRequests()).length;
                await page.evaluate(ms=>window.fixture.tick(ms),long);
                await page.waitForTimeout(120);
                assert.equal((await getRequests()).length,before,'no visible avatar means no refresh request');
            }
            assert.deepEqual(issues,[]);
        } finally { await page.close(); }
    };
    if (baseline) await run(true);
    await run(false);
});
