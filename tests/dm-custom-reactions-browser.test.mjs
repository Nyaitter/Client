import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitUntil(check) {
    for (let i=0;i<150;i++) {
        if (check()) return;
        await pause(100);
    }
    assert.fail('fixture condition did not become true');
}

const BASE = '_good_';
const SET = '_fixture-set:long_emoji_id_';
const REMOTE = '_another-set:long_emoji_id_';
const set = id => ({id,name:id,emojis:[{id:'long_emoji_id',name:'Fixture emoji',format:'svg'}]});
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="gold"/></svg>';
async function setup(engine, mobile) {
    const peer = {id:534,name:'Friend'};
    const message = (id, uid, content, delta) => ({id,type:'user',userid:uid,content,created_at:new Date(Date.now()-delta).toISOString(),reactions:[],reaction_version:0});
    const room = {id:'demo',member:[17,534],is_accepted:true,unread_count:0,post:[
        { ...message('related',534,'普通のメッセージです',180000), reactions:[{emoji:SET,users:[534,135]}] },
        { ...message('sent',534,'普通のメッセージ',120000), reactions:[{emoji:'👍',users:[17]},{emoji:'😂',users:[534]}] }, message('own',17,'自分のメッセージ',60000)
    ]};
    const requests=[], lookups=[];
    let socket, pendingPocket;
    const client = await openClient({
        engine,mobile, theme:mobile?'light':'dark',initialHash:'#dm/demo',reducedMotion:'no-preference',
        onRealtime: ws => { socket=ws; ws.onMessage(raw=>{if(JSON.parse(String(raw)).type==='ping')ws.send(JSON.stringify({type:'pong'}));}); },
        onApi: async ({api,route,json})=>{
            if(api==='/dm'||api==='/dm/demo') return json({dm:[room],members:[peer]}),true;
            if(api==='/dm/demo/read'||api==='/dm/demo/typing') return json({unread_count:0}),true;
            if(api==='/dm/keys/material') return route.fulfill({status:410,json:{}}),true;
            if(api==='/calls/dm/demo') return json({active:false}),true;
            if(api==='/hub/me/pocket') {
                if(pendingPocket) await pendingPocket;
                return json({set_ids:['fixture-set']}),true;
            }
            if(api==='/hub/emoji-sets/lookup') {
                const {ids}=route.request().postDataJSON();lookups.push(...ids);
                return json({sets:ids.filter(id=>['fixture-set','another-set'].includes(id)).map(set)}),true;
            }
            if(api.startsWith('/hub/emoji-file/')) return route.fulfill({contentType:'image/svg+xml',body:svg}),true;
            const match=/^\/dm\/demo\/messages\/([^/]+)\/reactions$/.exec(api);
            if(match) {
                const method=route.request().method(), emoji=route.request().postDataJSON()?.reaction;
                const msg=room.post.find(x=>x.id===match[1]);
                requests.push({method,emoji,id:msg.id});
                const entry=msg.reactions.find(x=>x.emoji===emoji);
                if(method==='POST'&&!entry) msg.reactions.push({emoji,users:[17]});
                if(method==='DELETE') msg.reactions=msg.reactions.filter(x=>x.emoji!==emoji);
                return json({success:true,reactions:msg.reactions,reaction_version:++msg.reaction_version}),true;
            }
            return false;
        }
    });
    await client.page.locator('[data-role="list"] [data-msg-id="sent"]').waitFor();
    await waitUntil(()=>socket);
    return {...client,requests,lookups,room,socket,holdPocket(promise){pendingPocket=promise;}};
}

for (const engine of ['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])]) {
    for(const mobile of [true,false]) test(engine+' '+(mobile?'mobile light':'desktop dark')+' DM shared menu, actual picker and related custom reaction lifecycle', {timeout:90000},async t=>{
        const c=await setup(engine,mobile);t.after(c.close);
        const {page}=c;
        const row=page.locator('[data-role="list"] [data-msg-id="sent"]');
        const trigger=row.locator('.mcs-msg-more');
        const menu=page.locator('.mcs-msg-menu:visible');
        const open=async()=>{
            await trigger.click();
            await menu.locator('[data-msg-action="reaction-picker"]').waitFor();
            assert.equal(await trigger.getAttribute('aria-expanded'),'true');
        };
        const close=async()=>{
            // Escape makes the old surface non-interactive immediately while motion runs.
            const state=await menu.evaluate(el=>{
                document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
                return {inert:el.inert,hidden:el.hidden,closing:el.classList.contains('is-closing'),aria:el.getAttribute('aria-hidden')};
            });
            assert.deepEqual(state,{inert:true,hidden:false,closing:true,aria:'true'});
            const fade=await menu.evaluate(el=>new Promise(resolve=>{
                const frames=[];const tick=()=>{frames.push(Number(getComputedStyle(el).opacity));if(frames.length<10)requestAnimationFrame(tick);else resolve(frames);};tick();
            }));
            assert.ok(fade.at(0)>fade.at(-1)&&new Set(fade).size>1,'closing has actual intermediate opacity frames');
            await menu.waitFor({state:'hidden'});
            assert.equal(await trigger.getAttribute('aria-expanded'),'false');
        };
        const picker=page.locator('.mcs-msg-menu .emoji-panel');
        const openPicker=async()=>{
            await open();
            await menu.locator('[data-msg-action="reaction-picker"]').click();
            await picker.waitFor();
            assert.equal(await picker.locator('[data-picker-tab="unicode"]').count(),0);
            const bounds=await menu.evaluate(el=>{
                const r=el.getBoundingClientRect(),v=window.visualViewport;
                return [r.left>=(v?.offsetLeft||0)-1,r.top>=(v?.offsetTop||0)-1,r.right<=(v?.width||innerWidth)+(v?.offsetLeft||0)+1,
                    r.bottom<=(v?.height||innerHeight)+(v?.offsetTop||0)+1];
            });
            assert.deepEqual(bounds,[true,true,true,true]);
        };
        const exactChip=emoji=>row.locator('.mcs-msg-reaction[data-emoji='+JSON.stringify(emoji)+']');
        const waitRequest=async(method,emoji)=>{
            await waitUntil(()=>c.requests.some(r=>r.id==='sent'&&r.method===method&&r.emoji===emoji));
        };
        await open();
        const css=await menu.evaluate(el=>({shared:el.classList.contains('nui-menu-surface'),transition:getComputedStyle(el).transitionProperty,actions:[...el.querySelectorAll(':scope > button')].map(b=>b.dataset.msgAction),quick:el.querySelectorAll('.mcs-msg-menu-emoji button').length}));
        assert.equal(css.shared,true);assert.match(css.transition,/opacity/);assert.match(css.transition,/transform/);
        assert.equal(css.quick,6);assert.ok(css.actions.includes('reply')&&css.actions.includes('copy')&&!css.actions.includes('edit'));
        assert.ok(await menu.locator('.mcs-msg-emoji-btn').first().evaluate(el=>el.offsetWidth>=32),'adding the picker does not shrink each quick target');
        const suggestions = await menu.locator('.mcs-msg-emoji-btn[data-emoji]').evaluateAll(all=>all.map(el=>el.dataset.emoji));
        assert.deepEqual(suggestions,[SET,'_good_','_like_','_smile_','_tmt_']);
        assert.equal(await row.locator('.mcs-msg-reaction.is-legacy[data-emoji="😂"]').evaluate(el=>el.tagName),'SPAN');
        const frames=await menu.evaluate(el=>new Promise(resolve=>{
            // Close is measured separately below; this waits for a settled surface.
            const values=[];let n=0;
            const tick=()=>{values.push(Number(getComputedStyle(el).opacity));if(++n<12)requestAnimationFrame(tick);else resolve(values);};tick();
        }));
        assert.ok(frames.at(-1)>0.95);

        await menu.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
        if(process.env.NYAITTER_DM_TEST_SCREENSHOTS) await page.screenshot({path:process.env.NYAITTER_DM_TEST_SCREENSHOTS+'/'+engine+'-'+(mobile?'mobile-light':'desktop-dark')+'-menu.png'});
        await close();
        assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);
        await openPicker();
        if(process.env.NYAITTER_DM_TEST_SCREENSHOTS) await page.screenshot({path:process.env.NYAITTER_DM_TEST_SCREENSHOTS+'/'+engine+'-'+(mobile?'mobile-light':'desktop-dark')+'-picker.png'});
        await close();
        // Legacy local reaction stays removable; someone else's Unicode chip cannot create a new one.
        assert.equal(await exactChip('👍').evaluate(el=>el.tagName),'BUTTON');
        await exactChip('👍').click();await waitRequest('DELETE','👍');await exactChip('👍').waitFor({state:'detached'});
        await exactChip('😂').click();assert.equal(c.requests.filter(r=>r.method==='POST'&&r.emoji==='😂').length,0);
        await openPicker();
        await picker.locator('[data-picker-tab="nemoji"]').click();
        await picker.locator('[data-value="_good_"]').click();
        await waitRequest('POST',BASE);await exactChip(BASE).waitFor();
        assert.equal(await exactChip(BASE).locator('img,svg').count(),1,'built-in token renders an asset, not literal text');
        await menu.waitFor({state:'hidden'});
        await openPicker();
        await picker.locator('[data-picker-tab="set-fixture-set"]').click();
        await picker.locator('[data-value='+JSON.stringify(SET)+']').click();await waitRequest('POST',SET);
        await exactChip(SET).waitFor();assert.equal(await exactChip(SET).locator('img,svg').count(),1);
        await menu.waitFor({state:'hidden'});
        const msg=c.room.post.find(message=>message.id==='sent');
        msg.reactions.push({emoji:REMOTE,users:[534]});msg.reaction_version++;
        c.socket.send(JSON.stringify({type:'dm_message_reaction',dm_id:'demo',message_id:'sent',reaction_version:msg.reaction_version,reactions:msg.reactions}));
        await exactChip(REMOTE).waitFor();await waitUntil(()=>c.lookups.includes('another-set'));
        await exactChip(REMOTE).locator('img,svg').waitFor();
        assert.equal(await exactChip(REMOTE).getAttribute('aria-pressed'),'false');
        await open();await menu.locator('[data-msg-action="reaction-toggle"][data-emoji="_like_"]').click();
        await waitRequest('POST','_like_');await exactChip('_like_').waitFor();await menu.waitFor({state:'hidden'});
        const own=page.locator('[data-role="list"] [data-msg-id="own"] .mcs-msg-more');
        await own.click();await menu.locator('[data-msg-action="edit"]').waitFor();
        assert.equal(await menu.locator('[data-msg-action="delete"]').count(),1);
        await page.emulateMedia({reducedMotion:'reduce'});
        await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
        assert.deepEqual(c.errors,[]);
    });
    test(engine+' picker remains operable in a keyboard-height visual viewport', {timeout:60000},async t=>{
        const c=await setup(engine,true);t.after(c.close);
        const {page}=c;
        // Headless engines do not summon a device keyboard. This real reduced
        // viewport exercises the same geometry and viewport resize events.
        await page.setViewportSize({width:390,height:430});
        const trigger=page.locator('[data-role="list"] [data-msg-id="sent"] .mcs-msg-more');
        await trigger.click();
        await page.locator('.mcs-msg-menu [data-msg-action="reaction-picker"]').click();
        const menu=page.locator('.mcs-msg-menu:visible'), tab=menu.locator('[data-picker-tab="nemoji"]');
        await tab.waitFor(); await tab.click();
        await page.setViewportSize({width:390,height:300});
        await page.waitForFunction(()=>{
            const m=document.querySelector('.mcs-msg-menu.is-visible'), r=m?.getBoundingClientRect(), v=window.visualViewport;
            return r&&r.top>=v.offsetTop-1&&r.bottom<=v.offsetTop+v.height+1;
        });
        assert.equal(await tab.getAttribute('aria-selected'),'true');
        if(process.env.NYAITTER_DM_TEST_SCREENSHOTS) await page.screenshot({path:process.env.NYAITTER_DM_TEST_SCREENSHOTS+'/'+engine+'-short-picker.png'});
        await menu.locator('[data-value="_tmt_"]').click();
        await waitUntil(()=>c.requests.some(r=>r.method==='POST'&&r.emoji==='_tmt_'&&r.id==='sent'));
        assert.deepEqual(c.errors,[]);
    });
    test(engine+' closes an abandoned asynchronous picker without changing any message', {timeout:60000},async t=>{
        const c=await setup(engine,true);t.after(c.close);
        const {page}=c;
        let release; c.holdPocket(new Promise(r=>{release=r;}));
        const trigger=page.locator('[data-role="list"] [data-msg-id="sent"] .mcs-msg-more');
        await trigger.click();const more=page.locator('.mcs-msg-menu [data-msg-action="reaction-picker"]');await more.click();
        await page.keyboard.press('Escape');
        await page.locator('.mcs-msg-menu').waitFor({state:'hidden'});
        release();
        await pause(500);
        assert.equal(await page.locator('.mcs-msg-menu .emoji-panel').count(),0);
        assert.deepEqual(c.requests,[]);
        assert.deepEqual(c.errors,[]);
    });
}
