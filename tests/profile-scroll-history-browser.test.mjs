import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const webkitPath = process.env.NYAITTER_WEBKIT_PATH;
const origin = 'http://nyaitter-fixture.invalid';
const shellStyles = (await readFile(new URL('../index.html', import.meta.url),'utf8'))
    .match(/id="shell-styles" href="\.\/(.*?)"/)[1];
const fixture = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/${shellStyles}"><style>.post{min-height:120px} #fixture-home{position:fixed;z-index:10000;top:0;right:0}</style>
<body><div id="loading-overlay" aria-hidden="true" class="hidden"></div><div id="app-root"></div>
<a id="fixture-home" href="#">Home</a>
<script type="module" src="/fixture.mjs"></script>`;
const script = `
globalThis.NyaitterServerStatus = {};
document.documentElement.dataset.guestAccess = 'ready';
const author = id => ({ id,name:'Fixture '+id, handle_id:'user'+id, me:'Profile', visibility:{posts:'public',following:'public',followers:'public'},post_count:30,groups:[] });
const posts = Array.from({length:30},(_,i) => {
    const id = 101 + i%2;
    return {id:i+1,userid:id,userId:id, author:author(id),content:'Fixture post '+i,
      created_at:'2026-01-01T00:00:00Z',attachments:[],reply_count:0,like_count:0,star_count:0,repost_count:0};
});
globalThis.NyaitterClientInstance = {
    users:{ get: async id => {
        await new Promise(resolve => setTimeout(resolve, 50));
        return {user:author(Number(id))};
    }, getBatch:async ids=>({users:ids.map(author)}),getGroups:async()=>({groups:[],has_more:false}),
        getRecommended:async()=>({users:[]}) },
    posts:{getPage:async()=>({posts,has_more:false,context:{users:[author(101),author(102)]}})}
};
const {setupGlobalEventListeners}=await import('/js/events.js');
const {router}=await import('/js/router.js');
setupGlobalEventListeners();
await router();
globalThis.fixtureReady=true;
`;

for (const engine of ['Chromium','WPE WebKit']) test(engine + ' fresh profile starts at top; history restores its own entry',
    {skip: !deps || (engine === 'WPE WebKit' && !webkitPath), timeout:120_000}, async t => {
    const {chromium,webkit}=await import(pathToFileURL(join(deps,'playwright-core/index.mjs')));
    const browser=engine==='Chromium'
        ? await chromium.launch({executablePath:process.env.NYAITTER_CHROMIUM_PATH||'/usr/bin/chromium',
            args:['--no-sandbox','--disable-dev-shm-usage']})
        : await webkit.launch({executablePath:webkitPath});
    t.after(()=>browser.close());
    for(const width of [320,390,1280]) {

        const page=await browser.newPage({viewport:{width,height:780},reducedMotion:'reduce'});
        page.setDefaultTimeout(15000);
        await page.route('**/*',async route=>{
            const url=new URL(route.request().url());
            if(url.origin!==origin)return route.abort();
            if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:fixture});
            if(url.pathname==='/fixture.mjs')return route.fulfill({contentType:'text/javascript',body:script});
            if(/^\/css\/[a-zA-Z0-9.]+\.min\.css$/.test(url.pathname))
                return route.fulfill({contentType:'text/css',body:await readFile(new URL('..'+url.pathname,import.meta.url))});
            if(!/^\/(?:js|vendor)\/[a-zA-Z0-9_./-]+\.js$/.test(url.pathname))return route.fulfill({status:404,body:''});
            return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('..'+url.pathname,import.meta.url))});
        });
        await page.goto(origin);
        await page.waitForFunction(()=>window.fixtureReady);
        const entry=()=>page.evaluate(()=>history.state?.__nyaitterNavSeq);
        const y=()=>page.evaluate(()=>window.scrollY);
        const waitY= async target=>{
            try { await page.waitForFunction(expected=>Math.abs(window.scrollY-expected)<=3,target); }
            catch(err) {
                console.error('viewport',width,'target',target,await page.evaluate(()=>({y:scrollY,entry:history.state?.__nyaitterNavSeq,hash:location.hash,saved:sessionStorage.getItem('nyaitter_scroll_positions')})));
                throw err;
            }
        };
        const scroll=async target=>{
            await page.evaluate(target=>scrollTo({top:target,behavior:'instant'}),target);
            await waitY(target);
            // アプリのデバウンス保存を通す。
            await page.waitForTimeout(150);
        };
        const markProfile = () => page.evaluate(() => {
            window.fixturePreviousPost = document.querySelector('#profile-content .post');
        });
        const profileReady=async id=>{
            await page.waitForFunction(id=>document.body.dataset.activeScreen==='profile-screen'
                && document.querySelector('#profile-header .profile-identity h2')?.textContent.trim()==='Fixture '+id
                && document.querySelectorAll('#profile-content .post').length>=10
                && document.querySelector('#profile-content .post') !== window.fixturePreviousPost,id);
            // ルーターのfinallyと戻り時の描画後の補正が完了してから利用者の操作へ進む。
            await page.waitForTimeout(500);
        };
        const clickAvatar=async (container,id)=>{
            const links=page.locator(container+' .post a[href="#profile/'+id+'"]');
            const index=await links.evaluateAll(els=>els.findIndex(el=>{
                const r=el.getBoundingClientRect();
                const x=r.x+r.width/2,y=r.y+r.height/2;
                return r.width>0 && r.height>0 && r.top>=80 && r.bottom<innerHeight-100
                    && el.contains(document.elementFromPoint(x,y));
            }));
            assert.ok(await links.count()>0, 'profile link in '+container+' at '+width);
            await page.evaluate(() => {
                document.addEventListener('click', () => { window.fixtureDepartureY = scrollY; }, { once:true, capture:true });
            });
            if (index >= 0) {
                const box = await links.nth(index).boundingBox();
                await page.mouse.click(box.x+box.width/2, box.y+box.height/2);
            } else {
                await links.nth(4).click();
            }
            return page.evaluate(()=>window.fixtureDepartureY);
        };
        await page.waitForFunction(()=>document.querySelectorAll('#timeline .post').length>=10);
        await scroll(600);
        await clickAvatar('#timeline',101);
        await profileReady(101);
        await waitY(0);
        const originalEntry=await entry();
        await scroll(800);
        await markProfile();
        await page.locator('#profile-tabs [data-tab="replies"]').evaluate(button => button.click());
        await page.waitForFunction(()=>location.hash==='#profile/101/replies');
        await profileReady(101);
        await waitY(0);
        assert.equal(await entry(),originalEntry);
        await scroll(300);
        await markProfile();
        await page.locator('#profile-tabs [data-tab="posts"]').evaluate(button => button.click());
        await page.waitForFunction(()=>location.hash==='#profile/101');
        await profileReady(101);
        await waitY(800);
        await markProfile();
        const originalY=await clickAvatar('#profile-content',101);
        await page.waitForFunction(old=>history.state?.__nyaitterNavSeq!==old,originalEntry);
        await profileReady(101);
        await waitY(0);
        const repeatedEntry=await entry();
        await scroll(400);
        await page.waitForFunction(key => JSON.parse(sessionStorage.getItem('nyaitter_scroll_positions') || '{}')[key] === 400, 'guest:#profile/101:'+repeatedEntry);
        await markProfile();
        await page.evaluate(()=>history.back());
        await page.waitForFunction(old=>history.state?.__nyaitterNavSeq===old,originalEntry);
        await profileReady(101);
        await waitY(originalY);
        await markProfile();
        await page.evaluate(()=>history.forward());
        await page.waitForFunction(old=>history.state?.__nyaitterNavSeq===old,repeatedEntry);
        await profileReady(101);
        await waitY(400);
        await markProfile();
        const repeatedY = await clickAvatar('#profile-content',102);
        await profileReady(102);
        await waitY(0);
        await markProfile();
        await page.evaluate(()=>history.back());
        await profileReady(101);
        await waitY(repeatedY);
        await page.locator('#fixture-home').click();
        await page.waitForFunction(()=>document.body.dataset.activeScreen==='main-screen'
            && document.querySelectorAll('#timeline .post').length>=10);
        await page.waitForTimeout(500);
        await page.evaluate(() => scrollTo({top:600,behavior:'instant'}));
        await page.waitForTimeout(150);
        await markProfile();
        await clickAvatar('#timeline',101);
        await profileReady(101);
        await waitY(0);
        const scope = await page.evaluate(async () => {
            const { getCurrentUser, setCurrentUser } = await import('/js/state.js');
            const { getScrollRouteKey, getSavedScrollTargetY } = await import('/js/modules/scroll.js');
            const before=getScrollRouteKey();
            const current=getCurrentUser();
            setCurrentUser({id:501,settings:{}});
            const after=getScrollRouteKey(),target=getSavedScrollTargetY();
            setCurrentUser(current);
            return {before,after,target};
        });
        assert.notEqual(scope.before,scope.after);
        assert.equal(scope.target,0);
        await page.close();
    }
});
