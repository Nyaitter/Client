import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const deps = process.env.NYAITTER_BROWSER_DEPS;
const asset = readFileSync(new URL('fixtures/video-preview.webm', import.meta.url));
const portrait = readFileSync(new URL('fixtures/video-portrait.webm', import.meta.url));
const me = { id: 17, name: 'Viewer', handle_id: 'viewer', settings: { theme: 'light', large_post_display: 'clamp' } };
const photo = { id: 'picture', type: 'image', name: '画像', key: 'fixture-photo', width: 320, height: 180 };
const attach = (id, mask = false) => ({ id, type: 'video', name: '動画', key: 'fixture-video', mask });
const post = (id, content, attachments = []) => ({ id, userid: 17, author: me, content, attachments, created_at: '2026-12-28T00:00:00Z' });
const posts = [
    post(100, '末尾の動画', [attach('v1')]),
    post(101, '本文内の動画 [attach=v2 /]', [attach('v2')]),
    post(102, 'マスクされた動画', [attach('v3', true)]),
    post(103, '画像ギャラリー', [photo, { ...photo, id: 'second', key: 'fixture-photo2' }]),
    post(104, '普通の投稿'),
];
const mime = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp' };

async function startFixture(t) {
    let mediaRequests = 0;
    const server = createServer((req,res) => {
        const u = new URL(req.url, 'http://127.0.0.1');
        const path = u.pathname;
        const json = (value, code=200) => {res.writeHead(code, {'Content-Type':'application/json'});res.end(JSON.stringify(value));};
        if (path.startsWith('/server/')) {
            const api = path.slice('/server'.length);
            if (api === '/auth/me') return json({user:me});
            if (api === '/auth/providers') return json({providers:[],guestBrowsingAllowed:true});
            if (api === '/auth/accounts') return json({accounts:[{user:me}]});
            if (api === '/status') return json({client_limits:{},client_config:{}});
            if (api === '/posts/page') return json({posts,has_more:false,context:{users:[me]}});
            if (api === '/users') return json({users:[me]});
            if (api === '/uploads/file') {
                const id=u.searchParams.get('file_id');
                if (id?.startsWith('fixture-photo')) {
                    res.writeHead(200, {'Content-Type':'image/svg+xml'});
                    return res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="${id.endsWith('2')?'#72a2d1':'#74bfac'}"/></svg>`);
                }
                if (id === 'fixture-video' || id === 'fixture-video-portrait') {
                    const media = id === 'fixture-video' ? asset : portrait;
                    mediaRequests++;
                    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
                    const from=range?Number(range[1]):0;
                    const to=range&&range[2]?Math.min(Number(range[2]),media.length-1):media.length-1;
                    if (from>to) {res.writeHead(416,{'Content-Range':`bytes */${media.length}`});return res.end();}
                    res.writeHead(range?206:200, {'Content-Type':'video/webm','Accept-Ranges':'bytes','Content-Length':to-from+1,
                        ...(range?{'Content-Range':`bytes ${from}-${to}/${media.length}`}:{})});
                    return res.end(req.method==='HEAD'?undefined:media.subarray(from,to+1));
                }
                return json({},404);
            }
            if (api === '/dm/keys/material') return json({},410);
            if (api === '/dm') return json({dm:[],members:[me]});
            if (api === '/dm/demo') return json({dm:[{id:'demo',member:[17,18],is_accepted:true,post:[{id:'901',type:'user',userid:18,content:'DM動画添付',created_at:'2026-12-28T00:00:00Z',attachments:[{id:'fixture-video-portrait',type:'video',name:'動画添付'}]}]}],members:[me,{id:18,name:'Friend',handle_id:'friend'}]});
            if (api === '/notifications') return json({notifications:[],unread_count:0});
            if (api === '/lists' || api === '/lists/subscriptions') return json({lists:[],next_cursor:null});
            if (api.includes('/groups')) return json({groups:[],invites:[],home_tab_limit:5});
            if (api === '/bookmark-folders') return json({folders:[],next_cursor:null});
            return json({});
        }
        if (path === '/manifest.json') return json({...JSON.parse(readFileSync(join(root,'manifest.json'),'utf8')),api_url:'/server'});
        const file = join(root, path==='/'?'index.html':path.slice(1));
        if (!file.startsWith(root)||!existsSync(file)){res.writeHead(404);return res.end();}
        res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});
        return res.end(readFileSync(file));
    });
    server.listen(0,'127.0.0.1');await once(server,'listening');
    t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
    return {origin:`http://127.0.0.1:${server.address().port}`,requests:()=>mediaRequests};
}

async function loadBrowser() {
    for (const entry of ['playwright-core/index.mjs','node_modules/playwright-core/index.mjs','node_modules/playwright/index.mjs']) {
        try { return await import(pathToFileURL(join(deps,entry))); } catch {}
    }
    throw new Error('Playwright required for video browser regression');
}
async function emitSwipe(locator, dx, dy) {
    return locator.evaluate((el, [dx,dy]) => {
        let prevented=false;
        const make=(type,x,y,changed=false)=>{
            const e=new Event(type,{bubbles:true,cancelable:true});
            const touch={identifier:1,clientX:x,clientY:y};
            Object.defineProperties(e,{touches:{value:changed?[]:[touch]},changedTouches:{value:changed?[touch]:[]}});
            el.dispatchEvent(e);if(type==='touchmove')prevented=e.defaultPrevented;
        };
        make('touchstart',110,200);make('touchmove',110+dx,200+dy);make('touchend',110+dx,200+dy,true);
        return prevented;
    },[dx,dy]);
}

for(const [label,mobile,engine] of [['Chromium mobile',true,'chromium'],['Chromium desktop',false,'chromium'],['WPE WebKit mobile',true,'webkit']]){
    test(`${label}: native video gestures, same-node enlargement and image preview regression`,{skip:!deps||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH),timeout:90000},async t=>{
        const fixture=await startFixture(t);
        const pw=await loadBrowser();
        const browser=engine==='webkit'?await pw.webkit.launch({executablePath:process.env.NYAITTER_WEBKIT_PATH}):await pw.chromium.launch({executablePath:process.env.NYAITTER_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
        t.after(()=>browser.close());
        const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:720},isMobile:mobile,hasTouch:mobile,locale:'ja',reducedMotion:'reduce'});
        t.after(()=>ctx.close());
        let realtime;
        await ctx.routeWebSocket(/\/realtime/,(socket)=>{
            realtime = event => socket.send(JSON.stringify(event));
            socket.onMessage(raw=>{try{if(JSON.parse(String(raw)).type==='ping')socket.send(JSON.stringify({type:'pong'}));}catch{}});
        });
        const page=await ctx.newPage();page.setDefaultTimeout(12000);
        const errors=[];page.on('pageerror',e=>errors.push(e.message));
        await page.goto(fixture.origin);
        const first=page.locator('.post[data-post-id="100"]');
        const inline=first.locator('video');
        await inline.waitFor({state:'visible'});
        await page.waitForFunction(()=>{const v=document.querySelector('.post[data-post-id="100"] video');return v&&v.readyState>=1&&v.duration>8});
        const key=await page.evaluate(()=>location.hash);
        assert.equal(await inline.evaluate(v=>v.controls),true);
        if(mobile){
            await page.evaluate(()=>window.scrollTo(0,0));
            assert.equal(await emitSwipe(inline,-160,0),false);
            assert.equal(await emitSwipe(inline,0,150),false);
            assert.equal(await page.evaluate(()=>location.hash),key);
            assert.equal(await page.locator('#pull-to-refresh-indicator').evaluate(el=>el.classList.contains('is-pulling')),false);
        }
        // Store the exact node and select the native play button with a real pointer.
        await inline.evaluate(v=>{window.originalVideo=v;v.muted=true;v.playbackRate=1.25;});
        const box=await inline.boundingBox();
        assert.ok(box.width>=100&&box.height>=60);
        if(engine==='chromium'){
            const click = (x,y)=>mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y);
            await page.mouse.move(box.x+25,box.y+box.height-48);
            await click(box.x+24,box.y+box.height-48);
            await page.waitForFunction(()=>!window.originalVideo.paused,null,{timeout:5000});
            await click(box.x+24,box.y+box.height-48);
            await page.waitForFunction(()=>window.originalVideo.paused,null,{timeout:5000});
            await click(box.x+box.width*.55,box.y+box.height-22);
            await page.waitForFunction(()=>window.originalVideo.currentTime>3&&window.originalVideo.currentTime<9,null,{timeout:5000});
        }
        await inline.evaluate(v=>v.currentTime=3);
        await page.waitForFunction(()=>Math.abs(window.originalVideo.currentTime-3)<.2);
        const videoCount=await page.locator('video').count();
        const enlarge=first.locator('.attachment-video-enlarge');
        await enlarge.click();
        const overlay=page.locator('#image-preview-modal[data-media-kind="video"]');
        const player=overlay.locator('video');
        await overlay.waitFor({state:'visible'});
        assert.equal(await player.evaluate(v=>v===window.originalVideo),true);
        assert.equal(await player.evaluate(v=>v.playbackRate),1.25);
        assert.equal(await player.evaluate(v=>v.muted),true);
        assert.equal(await player.evaluate(v=>v.paused),true);
        assert.equal(await player.evaluate(v=>v.getAttribute('src').includes('fixture-video')),true);
        const geo=await player.evaluate(v=>{const r=v.getBoundingClientRect(),c=document.querySelector('#image-preview-modal .modal-close-btn').getBoundingClientRect();return {inside:r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1,closeSeparate:r.top>=c.bottom-1}});
        assert.equal(geo.inside,true);
        assert.equal(geo.closeSeparate,true);
        await player.evaluate(v=>v.currentTime=6);
        await page.waitForFunction(()=>Math.abs(window.originalVideo.currentTime-6)<.2);
        await overlay.locator('.modal-close-btn').click();
        await overlay.waitFor({state:'hidden'});
        assert.equal(await inline.evaluate(v=>v===window.originalVideo),true);
        assert.ok(Math.abs(await inline.evaluate(v=>v.currentTime)-6)<.3);
        assert.equal(await inline.evaluate(v=>v.paused),true);
        assert.equal(await inline.evaluate(v=>v.playbackRate),1.25);
        assert.equal(await page.evaluate(()=>document.activeElement?.classList.contains('attachment-video-enlarge')),true);
        assert.equal(await page.evaluate(()=>location.hash),key);
        assert.equal(await page.locator('video').count(),videoCount,'viewing does not create another decoder or duplicate video element');
        // A playing video should continue playing through reparenting in both directions.
        await inline.evaluate(v=>v.play());
        await enlarge.click();
        await overlay.waitFor({state:'visible'});
        await page.waitForFunction(()=>!window.originalVideo.paused,null,{timeout:5000});
        await page.goBack();
        await overlay.waitFor({state:'hidden'});
        await page.waitForFunction(()=>!window.originalVideo.paused,null,{timeout:5000});
        await inline.evaluate(v=>v.pause());
        assert.equal(await inline.evaluate(v=>v===window.originalVideo),true);
        // Masked video is not exposed to native keyboard/mouse controls before reveal.
        const masked=page.locator('.post[data-post-id="102"] .attachment-item-video');
        await masked.waitFor();
        assert.equal(await masked.locator('video').evaluate(v=>v.controls),false);
        assert.equal(await masked.locator('.attachment-video-enlarge').isHidden(),true);
        await masked.locator('.attachment-mask-reveal').click();
        assert.equal(await masked.locator('video').evaluate(v=>v.controls),true);
        await masked.locator('.attachment-video-enlarge').click();
        await overlay.waitFor({state:'visible'});
        await page.keyboard.press('Escape');
        await overlay.waitFor({state:'hidden'});
        const image=page.locator('.post[data-post-id="103"] img.attachment-image').first();
        await image.click();
        const imageOverlay=page.locator('#image-preview-modal');
        await imageOverlay.waitFor({state:'visible'});
        assert.equal(await imageOverlay.getAttribute('data-media-kind'),null);
        await imageOverlay.locator('.image-modal-next-btn').click();
        await page.keyboard.press('Escape');
        await imageOverlay.waitFor({state:'hidden'});
        // The cached timeline's original element is restored paused on route change.
        await enlarge.click();
        await overlay.waitFor({state:'visible'});
        await page.evaluate(()=>{location.hash='#notifications';});
        await overlay.waitFor({state:'hidden'});
        assert.equal(await page.evaluate(()=>window.originalVideo.paused),true);
        await page.evaluate(()=>{location.hash='#';});
        await inline.waitFor({state:'visible'});
        assert.equal(await inline.evaluate(v=>v.controls),true);
        assert.equal(await inline.evaluate(v=>v.getAttribute('src').includes('fixture-video')),true);
        // DM videos share the same viewer (including encrypted/blob-backed URLs
        // in the normal message renderer), not their own player implementation.
        await page.evaluate(()=>{location.hash='#dm/demo';});
        const dm=page.locator('.mcs-msg-thread [data-kind="video"]');
        await dm.waitFor({state:'visible'});
        const load=dm.locator('[data-msg-action="load-media"]');
        if(await load.isVisible())await load.click();
        const dmVideo=dm.locator('video');
        await dmVideo.waitFor({state:'visible'});
        await dmVideo.evaluate(v=>window.dmVideo=v);
        await page.waitForFunction(()=>window.dmVideo.readyState>=1&&window.dmVideo.videoHeight>window.dmVideo.videoWidth);
        const inlineHeight=(await dmVideo.boundingBox()).height;
        await dmVideo.evaluate(v=>v.currentTime=3);
        await page.waitForFunction(()=>Math.abs(window.dmVideo.currentTime-3)<.2);
        await dm.locator('[data-msg-action="open-video"]').click();
        await overlay.waitFor({state:'visible'});
        assert.equal(await player.evaluate(v=>v===window.dmVideo),true);
        const size=await player.evaluate(v=>{
            const r=v.getBoundingClientRect(), f=v.parentElement.getBoundingClientRect();
            return {h:r.height,w:r.width,max:Math.min(f.height,f.width*v.videoHeight/v.videoWidth),ratio:v.videoWidth/v.videoHeight};
        });
        assert.ok(size.h>inlineHeight*1.2,JSON.stringify({size,inlineHeight}));
        assert.ok(size.h>=size.max*.94,JSON.stringify(size));
        assert.ok(Math.abs(size.w/size.h-size.ratio)<.02,JSON.stringify(size));
        const updated={id:'901',type:'user',userid:18,content:'DM動画添付を編集',edited_at:'2026-12-28T00:01:00Z',created_at:'2026-12-28T00:00:00Z',attachments:[{id:'fixture-video-portrait',type:'video',name:'動画添付'}]};
        realtime({type:'dm_message_edited',dm_id:'demo',message:updated});
        await page.getByText(updated.content,{exact:true}).waitFor({state:'attached'});
        assert.equal(await overlay.isVisible(),true,'edit must not close the preview');
        assert.equal(await player.evaluate(v=>v===window.dmVideo),true);
        assert.ok(Math.abs(await player.evaluate(v=>v.currentTime)-3)<.3);
        await overlay.locator('.modal-close-btn').click();
        await overlay.waitFor({state:'hidden'});
        assert.equal(await dmVideo.evaluate(v=>v===window.dmVideo),true);
        await dm.locator('[data-msg-action="open-video"]').click();
        await overlay.waitFor({state:'visible'});
        // The underlying thread may virtualize the old message as new messages
        // arrive. The viewer remains owned by the message, not its DOM row.
        for(let i=0;i<60;i++) realtime({type:'dm_message',dm_id:'demo',message:{
            id:String(1000+i),type:'user',userid:18,content:'新規メッセージ '+i,
            created_at:new Date(Date.parse(updated.created_at)+60000*(i+1)).toISOString(),attachments:[]
        }});
        await page.getByText('新規メッセージ 59',{exact:true}).waitFor({state:'attached'});
        await dm.waitFor({state:'detached'});
        assert.equal(await overlay.isVisible(),true,'virtualized source must not close the preview');
        assert.equal(await player.evaluate(v=>v===window.dmVideo),true);
        realtime({type:'dm_message_deleted',dm_id:'demo',message_id:'901'});
        await overlay.waitFor({state:'hidden'});
        assert.equal(await page.evaluate(()=>window.dmVideo.isConnected),false);
        assert.deepEqual(errors,[]);
    });
}
