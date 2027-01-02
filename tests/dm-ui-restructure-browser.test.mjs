import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];
const photo = 'https://fixture.example.test/portrait.svg';
const portrait = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 640"><rect width="400" height="640" fill="#a0ddd5"/><circle cx="200" cy="200" r="140" fill="#fff"/><path d="M65 420L200 290 335 420Z" fill="#469d96"/></svg>';
const messages = [
    { id:'received', userid:534, content:'今日の打ち合わせ、よろしくお願いします。', reactions:[{emoji:'_smile_',users:[17]}] },
    { id:'received-next', userid:534, content:'資料はここにあります。' },
    { id:'own', userid:17, content:'ありがとうございます！' },
    { id:'image', userid:17, content:'画像を確認してね。', attachments:[{id:'img1',name:'long-file-name-portrait-image-preview.svg',type:'image/svg+xml',size:4321,url:photo}] },
].map((m,i)=>({...m,type:'user',created_at:new Date(Date.UTC(2027,0,2,6,0,i)).toISOString()}));

async function setup(engine, { width, height, mobile, theme }) {
    const peers = Array.from({length:30},(_,i)=>({id:534+i,name:i===0?'友達とメッセージをやり取りする長い名前':'会話 '+(i+1)}));
    const rooms = peers.map((p,i)=>({id:'room'+i,member:[17,p.id],host_id:17,is_accepted:true,
        unread_count:i%2, latest_message:{id:'preview'+i,type:'user',userid:p.id,content:'楽しい会話のプレビューです '+i,created_at:'2027-01-02T06:00:00Z'},
        post:i===0?messages:[...messages.map(m=>({...m,userid:m.userid===17?17:p.id}))]}));
    const c = await openClient({engine,width,height,mobile,theme,initialHash:'#dm',reducedMotion:'no-preference',
        onApi: async ({api,route,json,url})=>{
            if(api==='/uploads/file'&&url.searchParams.get('file_id')==='img1') return route.fulfill({contentType:'image/svg+xml',body:portrait}),true;
            if(api==='/dm') return json({dm:rooms,members:peers}),true;
            if(api==='/dm/keys/material') return route.fulfill({status:410,json:{}}),true;
            if(api.startsWith('/calls/dm/')) return json({active:false}),true;
            if(/^\/dm\/room\d+\/read$/.test(api)) return json({unread_count:0}),true;
            const room=rooms.find(r=>api==='/dm/'+r.id);
            if(room)return json({dm:[room],members:peers}),true;
            if(api==='/users/batch') return json({users:peers}),true;
            return false;
        }
    });
    await c.page.locator('.mcs-thread-item[data-dm-id="room0"]').waitFor();
    await c.page.locator('#dm-screen.screen-enter').waitFor({state:'detached'});
    return c;
}

async function assertSurface(menu, trigger) {
    await menu.waitFor();
    await menu.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
    const bounds = await menu.evaluate(el=>{
        const r=el.getBoundingClientRect(),v=window.visualViewport;
        return {x:r.left,y:r.top,right:r.right,bottom:r.bottom,w:v.width,h:v.height,offsetX:v.offsetLeft,offsetY:v.offsetTop,
            shared:el.classList.contains('nui-menu-surface'),motion:getComputedStyle(el).transitionProperty};
    });
    const source = await trigger.boundingBox();
    assert.ok(bounds.shared);
    assert.match(bounds.motion,/opacity/);
    assert.match(bounds.motion,/transform/);
    assert.ok(bounds.x>=bounds.offsetX-1 && bounds.right<=bounds.offsetX+bounds.w+1, JSON.stringify(bounds));
    assert.ok(bounds.y>=bounds.offsetY-1 && bounds.bottom<=bounds.offsetY+bounds.h+1, JSON.stringify(bounds));
    // When there is room on either side, a visible gap gives the trigger its intact outline.
    if (source.y>bounds.bottom-bounds.y+8 || source.y+source.height+(bounds.bottom-bounds.y)+8<bounds.h)
        assert.ok(bounds.bottom<=source.y-2 || bounds.y>=source.y+source.height+2, JSON.stringify({bounds,source}));
}

for(const engine of engines) {
    for(const profile of [
        {width:390,height:844,mobile:true,theme:'light',label:'mobile'},
        {width:820,height:760,mobile:true,theme:'dark',label:'tablet'},
        {width:1280,height:760,mobile:false,theme:'dark',label:'desktop'},
    ]) test(`${engine} ${profile.label}: list/filter/context, message menu, composer and back`,{timeout:90000},async t=>{
        const c=await setup(engine,profile);t.after(c.close);
        const {page}=c;
        const shots=process.env.NYAITTER_DM_TEST_SCREENSHOTS;
        const screenshot=async suffix=>{if(shots)await page.screenshot({path:`${shots}/${engine}-${profile.label}-${suffix}.png`});};
        const filter=page.locator('[data-msg-action="toggle-filter"]');
        await filter.click();
        const filterMenu=page.locator('.mcs-msg-filtermenu:visible');
        await assertSurface(filterMenu,filter);
        await screenshot('filter');
        await filterMenu.locator('[data-msg-filter="unread"]').click();
        await filterMenu.waitFor({state:'hidden'});
        assert.equal(await page.locator('.mcs-thread-item[data-dm-id="room0"]').count(),0);
        await filter.click();await filterMenu.locator('[data-msg-filter="all"]').click();await filterMenu.waitFor({state:'hidden'});
        const row=page.locator('.mcs-thread-item[data-dm-id="room0"]');
        const context=row.locator('[data-msg-room-menu]');
        await context.click();const roomMenu=page.locator('.mcs-msg-roommenu:visible');
        await assertSurface(roomMenu,context);
        await screenshot('room-menu');
        await page.keyboard.press('Escape');await roomMenu.waitFor({state:'hidden'});
        assert.equal(await context.getAttribute('aria-expanded'),'false');
        await row.click({button:'right'});await assertSurface(roomMenu,context);
        await roomMenu.locator('[data-room-action="open"]').click();
        await page.locator('.mcs-msg-thread[data-dm-id="room0"]').waitFor();
        await page.locator('#dm-screen.screen-enter').waitFor({state:'detached'});
        const received=page.locator('[data-msg-id="received"]');
        const own=page.locator('[data-msg-id="own"]');
        await received.waitFor();await own.waitFor();
        const media=page.locator('[data-msg-id="image"] .mcs-msg-att-image img');
        await page.waitForFunction(()=>{const img=document.querySelector('[data-msg-id="image"] .mcs-msg-att-image img');return img?.complete&&img.naturalWidth>0;});
        const dimensions=await media.evaluate(img=>({w:img.clientWidth,h:img.clientHeight,nw:img.naturalWidth,nh:img.naturalHeight}));
        assert.ok(dimensions.nw>0&&dimensions.nh>0&&dimensions.w>=64&&dimensions.h>=100,JSON.stringify(dimensions));
        await screenshot('thread');
        for(const msg of [received,own]) {
            const button=msg.locator('.mcs-msg-more');
            const geometry=await button.evaluate(el=>{
                const r=el.getBoundingClientRect(),row=el.closest('.mcs-msg-row').getBoundingClientRect();
                const bubble=el.closest('.mcs-msg-row').querySelector('.mcs-msg-bubble').getBoundingClientRect();
                const visible=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
                return {contained:r.left>=row.left-1&&r.right<=row.right+1&&r.top>=row.top-1&&r.bottom<=row.bottom+1, target:el.contains(visible), centers:Math.abs(r.y+r.height/2-(bubble.y+bubble.height/2)),height:r.height};
            });
            assert.equal(geometry.contained,true,JSON.stringify(geometry));
            assert.ok(geometry.centers<1.5,JSON.stringify(geometry));
            assert.ok(geometry.height>=42);
            await button.click();
            const menu=page.locator('.mcs-msg-menu:visible');
            await assertSurface(menu,button);await screenshot(msg===received?'received-menu':'own-menu');
            await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
        }
        const input=page.locator('.mcs-msg-composer textarea[data-role="input"]');
        if(engine==='webkit' && profile.mobile) assert.ok(await input.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=16));
        await input.fill('下書き\n入力欄は二行になってもボタンが見える。');
        if(profile.mobile) await page.setViewportSize({width:320,height:420});
        await pause(250);
        const layout=await page.evaluate(()=>{
            const bounds=el=>el.getBoundingClientRect();
            const r=bounds(document.querySelector('.mcs-msg-composer'));
            const send=bounds(document.querySelector('.mcs-msg-send'));
            const attach=bounds(document.querySelector('.mcs-msg-attach-btn'));
            return {overflow:document.documentElement.scrollWidth>innerWidth+1, composer:r.bottom<=innerHeight+1,
                buttons:send.left>=r.left&&send.right<=r.right+1&&attach.left>=r.left&&attach.right<=send.left};
        });
        assert.deepEqual(layout,{overflow:false,composer:true,buttons:true});
        await screenshot('composer');
        // Return through the actual page header, retaining the original list node.
        await page.evaluate(()=>{window.__listBefore=document.querySelector('.mcs-thread-list');});
        await page.locator('[data-msg-action="back"]').click();
        await page.locator('.mcs-msg-app[data-view="list"]').waitFor();
        assert.equal(await page.evaluate(()=>window.__listBefore===document.querySelector('.mcs-thread-list')),true);
        assert.deepEqual(c.errors,[]);
    });
}
