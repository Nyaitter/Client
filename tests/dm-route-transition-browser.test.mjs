import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function setup(engine, {mobile = true, reducedMotion = 'no-preference'} = {}) {
    const peers = [{id: 534,name:'Alice'}, {id: 535,name:'Bob'}];
    const rooms = peers.map((peer,i) => ({id:`room${i+1}`,member:[17,peer.id],is_accepted:true,
        unread_count:0,latest_message:{id:`preview${i}`,type:'user',userid:peer.id,content:`preview ${i}`,
            created_at: '2027-01-01T00:00:00Z'},post:[{id:`message${i}`,type:'user',userid:peer.id,
            content:`Message ${i}`,created_at:'2027-01-01T00:00:00Z'}]}));
    const gates=[], conversations=[];
    const c = await openClient({engine,mobile,reducedMotion,initialHash:'#dm',
        onApi: async ({api,route,json}) => {
            if (api==='/dm/keys/material') {
                const gate=gates.find(g=>!g.claimed);
                if (gate) {gate.claimed=true; await gate.promise;}
                await route.fulfill(gate?.response || {status:410,json:{}});return true;
            }
            if(api==='/dm') {await json({dm:rooms,members:peers});return true;}
            const room=rooms.find(r=>api===`/dm/${r.id}`);
            if(room){conversations.push(room.id);await json({dm:[room],members:peers});return true;}
            if(api.startsWith('/calls/dm/')){await json({active:false});return true;}
            if(/^\/dm\/room\d\/read$/.test(api)){await json({unread_count:0});return true;}
            return false;
        },
    });
    const page=c.page;
    await page.locator('.mcs-thread-item[data-dm-id="room1"]').waitFor();
    await page.locator('#dm-screen.screen-enter').waitFor({state:'detached'});
    const room = id=>page.locator(`.mcs-thread-item[data-dm-id="${id}"]`);
    const holdKey = response=>{
        let release;
        const promise=new Promise(resolve=>{release=resolve;});
        const gate={claimed:false,promise,release,response};gates.push(gate);return gate;
    };
    const waitClaim = async gate=>{
        for(let i=0;i<250&&!gate.claimed;i++)await pause(20);
        assert.ok(gate.claimed,'room route actually requests key state');
    };
    const sample = async ()=>page.evaluate(()=>{
        const screen=document.querySelector('#dm-screen');
        const app=screen.querySelector('.mcs-msg-app');
        const s=getComputedStyle(screen);
        return {view:app?.dataset.view,thread:app?.querySelector('.mcs-msg-thread')?.dataset.dmId??null,
            animation:s.animationName,opacity:Number(s.opacity),transform:s.transform,
            width:screen.getBoundingClientRect().width,layoutWidth:screen.offsetWidth};
    });
    const begin = async()=>page.evaluate(()=>{
        window.__dmMotionFrames=[];window.__dmMotionStarts=[];window.__dmMotionStop=false;
        const screen=document.querySelector('#dm-screen');
        if(window.__dmMotionListener)screen.removeEventListener('animationstart',window.__dmMotionListener);
        window.__dmMotionListener=e=>{
            if(e.target===screen)window.__dmMotionStarts.push({animation:e.animationName,
                view:screen.querySelector('.mcs-msg-app')?.dataset.view,
                thread:screen.querySelector('.mcs-msg-thread')?.dataset.dmId??null});
        };
        screen.addEventListener('animationstart',window.__dmMotionListener);
        function tick(){
            if(window.__dmMotionStop)return;
            const app=screen.querySelector('.mcs-msg-app');const s=getComputedStyle(screen);
            window.__dmMotionFrames.push({view:app?.dataset.view,thread:app?.querySelector('.mcs-msg-thread')?.dataset.dmId??null,
                animation:s.animationName,opacity:Number(s.opacity),transform:s.transform});
            requestAnimationFrame(tick);
        }tick();
    });
    const end=async()=>page.evaluate(()=>{window.__dmMotionStop=true;return {frames:window.__dmMotionFrames,starts:window.__dmMotionStarts};});
    return {...c,room,holdKey,waitClaim,sample,begin,end,conversations};
}
const stable=f=>f.transform==='none'&&f.opacity===1&&f.animation==='none';
for (const engine of ['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])]) {
    test(`${engine}: mobile room opens once, only the destination zooms after key check`, {timeout:90000}, async t=>{
        const c=await setup(engine);t.after(c.close);
        const gate=c.holdKey();t.after(gate.release);
        await c.begin();
        await c.room('room1').tap();await c.waitClaim(gate);
        // Keep the real SDK request pending longer than a complete zoom.
        await pause(480);
        const before=await c.sample();
        assert.equal(before.view,'list');assert.equal(before.thread,null);
        gate.release();
        await c.page.locator('.mcs-msg-thread[data-dm-id="room1"]').waitFor();
        await c.page.locator('#dm-screen.screen-enter').waitFor({state:'detached'});
        const motion=await c.end();
        const wrong=motion.frames.filter(f=>f.view==='list'&&!stable(f));
        assert.equal(wrong.length,0,`outgoing list animated: ${JSON.stringify(wrong.slice(0,4))}`);
        const entered=motion.frames.filter(f=>f.view==='thread'&&f.thread==='room1'&&!stable(f));
        assert.ok(entered.length>1,`destination did not animate: ${JSON.stringify(motion.starts)}`);
        assert.deepEqual(motion.starts,[{animation:'modern-screen-zoom',view:'thread',thread:'room1'}]);
        assert.ok(entered.some(f=>f.opacity<.99&&f.transform!=='none'));
        assert.ok(stable(await c.sample()));
        assert.equal(await c.page.locator('.mcs-msg-thread [data-msg-id="message0"]').textContent().then(s=>s.includes('Message 0')),true);
        assert.deepEqual(c.errors,[]);
    });
    test(`${engine}: mobile back and superseding room choice never animate stale content`,{timeout:90000},async t=>{
        const c=await setup(engine);t.after(c.close);
        const a=c.holdKey(),b=c.holdKey();t.after(a.release);t.after(b.release);
        await c.begin();
        await c.room('room1').tap();await c.waitClaim(a);
        await c.room('room2').tap();await c.waitClaim(b);await pause(350);
        b.release();
        await c.page.locator('.mcs-msg-thread[data-dm-id="room2"]').waitFor();
        a.release();await pause(500);
        const opened=await c.end();
        assert.equal(opened.frames.filter(f=>f.view==='list'&&!stable(f)).length,0);
        assert.equal(opened.frames.some(f=>f.thread==='room1'),false);
        assert.deepEqual(opened.starts,[{animation:'modern-screen-zoom',view:'thread',thread:'room2'}]);
        const back=c.holdKey();t.after(back.release);
        // Back uses the same shared route animation on the returned list.
        await c.begin();
        await c.page.locator('.mcs-msg-back:visible').tap();await c.waitClaim(back);
        await pause(480);back.release();
        await c.room('room2').waitFor();
        await pause(450);
        const returned=await c.end();
        assert.equal(returned.frames.filter(f=>f.view==='thread'&&!stable(f)).length,0);
        assert.equal((await c.sample()).view,'list');
        // Leaving a held selection must not let its old response animate or mount.
        const stale=c.holdKey();t.after(stale.release);
        await c.room('room1').tap();await c.waitClaim(stale);
        await c.page.evaluate(()=>location.hash='#settings');
        await c.page.locator('#settings-screen:not(.hidden)').waitFor();
        stale.release();
        // The outgoing DM screen may legitimately remain visible during the
        // shared peer push; wait for its actual exit, not an arbitrary 300ms.
        await c.page.locator('#dm-screen.hidden').waitFor({state:'attached',timeout:1500});
        await pause(220);
        assert.equal(await c.page.evaluate(()=>document.body.dataset.activeScreen),'settings-screen');
        assert.equal(await c.page.locator('#dm-screen:not(.hidden)').count(),0);
        assert.equal(await c.page.locator('.mcs-msg-thread[data-dm-id="room1"]').count(),0);
        assert.deepEqual(c.errors,[]);
    });
    test(`${engine}: delayed key setup and unlock show only the key UI, never room content`, {timeout:90000}, async t=>{
        for (const [mode,material] of [['setup',{configured:false}],['unlock',{configured:true,proved:true,version:1}]]) {
            const c=await setup(engine);t.after(c.close);
            const gate=c.holdKey({status:200,json:material});t.after(gate.release);
            await c.begin();await c.room('room1').tap();await c.waitClaim(gate);
            await pause(480);assert.equal((await c.sample()).view,'list');
            gate.release();await c.page.locator('.dm-key-code').waitFor();
            await c.page.locator('#dm-screen.screen-enter').waitFor({state:'detached'});
            const motion=await c.end();
            assert.equal(motion.frames.filter(f=>f.view==='list'&&!stable(f)).length,0);
            assert.equal(motion.frames.some(f=>f.thread!==null),false);
            assert.equal(motion.starts.length,1);
            assert.equal(motion.starts[0].animation,'modern-screen-zoom');
            assert.equal(motion.starts[0].thread,null);
            assert.equal(await c.page.locator('.dm-key-code-reset').isVisible(),mode==='unlock');
            assert.equal(await c.page.locator('.dm-key-code-input').count(),1);
            assert.deepEqual(c.conversations,[]);
            assert.deepEqual(c.errors,[]);
            await c.close();
        }
    });
    test(`${engine}: desktop split selection retains list; reduced-motion mobile stays unanimated`, {timeout:90000}, async t=>{
        for(const mobile of [false,true]) {
            const c=await setup(engine,{mobile,reducedMotion:mobile?'reduce':'no-preference'});t.after(c.close);
            const gate=c.holdKey();t.after(gate.release);
            if(!mobile)await c.page.evaluate(()=>{window.__originalDmList=document.querySelector('.mcs-msg-listpane');});
            await c.begin();
            if(mobile) await c.room('room1').tap();else await c.room('room1').click();
            await c.waitClaim(gate);await pause(350);gate.release();
            await c.page.locator('.mcs-msg-thread[data-dm-id="room1"]').waitFor();await pause(450);
            const motion=await c.end();
            assert.equal(motion.frames.some(f=>!stable(f)),false);
            assert.deepEqual(motion.starts,[]);
            if(!mobile)assert.ok(await c.page.evaluate(()=>window.__originalDmList===document.querySelector('.mcs-msg-listpane')));
            assert.deepEqual(c.errors,[]);
            await c.close();
        }
    });
}
