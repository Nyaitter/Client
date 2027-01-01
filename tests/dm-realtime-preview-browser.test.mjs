
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitUntil(check) {
    for (let i = 0; i < 150; i++) {
        if (check()) return;
        await pause(100);
    }
    assert.fail('fixture condition did not become true');
}

async function setup(engine, mode, capability) {
    const peer = { id: 534, name: 'Friend' };
    const room = { id: 'demo', member: [17, 534], is_accepted: true, typing_preview: capability,
        unread_count: 0, post: [{ id: 'sent', type: 'user', userid: 534, content: '普通のメッセージ',
            created_at: new Date(Date.now() - 120000).toISOString() }] };
    const sent = [], reads = [], keys = [];
    let socket;
    const client = await openClient({
        engine, mobile: true, initialHash: '#dm/demo', reducedMotion: 'no-preference',
        accountSettings: { dm_realtime_send: mode },
        onRealtime: ws => { socket = ws; ws.onMessage(raw => {
            if (JSON.parse(String(raw)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
        }); },
        onApi: async ({api,route,json}) => {
            if (api === '/dm/keys/material') return route.fulfill({status:410,json:{}}),true;
            if (api === '/dm/demo/keys') { keys.push(route.request().method()); return json({current_version:1,mine:null}),true; }
            if (api === '/dm' || api === '/dm/demo') return json({ dm: [room], members:[peer] }),true;
            if (api === '/dm/demo/typing') { sent.push(route.request().postDataJSON()); return route.fulfill({status:204}),true; }
            if (api === '/dm/demo/read') { reads.push(route.request().postDataJSON()); return json({unread_count:0}),true; }
            if (api === '/calls/dm/demo') return json({active:false}),true;
            return false;
        },
    });
    await client.page.locator('[data-role="composer"]:visible').waitFor();
    await client.page.locator('[data-role="list"] [data-msg-id="sent"]').waitFor();
    await waitUntil(() => socket);
    return { ...client, sent, reads, keys, socket,
        event: (seq, extra={}) => socket.send(JSON.stringify({type:'dm_typing',dm_id:'demo',user_id:534,
            stream_id:'181258fc-34a9-4572-94d0-9c2ec06f919d',seq,active:true,expires_at:Date.now()+4000,...extra})),
    };
}

async function enter(page,text) {
    await page.locator('[data-role="input"]:visible').click();
    // The native textarea is usable before and after lazy upgrades. Wait for
    // the loader's replacement to settle before editing the actual input.
    await page.waitForFunction(() => !document.querySelector('[data-role="editor"]').classList.contains('is-plain-textarea'));
    await page.locator('[data-role="input"]:visible').fill(text);
}

for (const engine of ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])]) {
    test(engine + ' DM realtime draft uses ordinary bubble, stable trailing SVG, privacy/ordering', {timeout:90000}, async t => {
        const c = await setup(engine,'content','plaintext'); t.after(c.close);
        const {page}=c;
        const preview = page.locator('[data-role="typing-preview"]');
        const row = preview.locator('.mcs-msg-row');
        const text = row.locator('[data-role="typing-text"]');
        const dots = row.locator('svg.mcs-msg-typing-dots');
        assert.equal(await page.locator('[data-role="header-sub"]').textContent(),'#0534');
        c.event(1,{dm_id:'wrong',preview:'NO'}); c.event(1,{user_id:1234,preview:'NO'});
        await pause(180); assert.equal(await row.count(),0);
        c.event(1,{preview:'かな <b>'}); await row.waitFor();
        assert.equal(await text.textContent(),'かな <b>');
        assert.equal(await row.locator('b').count(),0);
        assert.equal(await row.locator('[data-msg-action]').count(),0);
        assert.equal(await row.getAttribute('data-msg-id'),null);
        assert.equal(await dots.locator('circle').count(),3);
        const metrics = await row.evaluate(el=>{
            const plain = document.querySelector('[data-role="list"] [data-msg-id="sent"] .mcs-msg-bubble');
            const bubble=el.querySelector('.mcs-msg-bubble'), body=bubble.querySelector('.mcs-msg-text');
            const s=getComputedStyle(bubble), normal=getComputedStyle(plain);
            const raw=body.querySelector('[data-role="typing-text"]'), svg=body.querySelector('svg');
            const r=raw.getBoundingClientRect(), d=svg.getBoundingClientRect(), b=bubble.getBoundingClientRect();
            const pane=el.closest('.mcs-msg-scroller').getBoundingClientRect();
            window.__typingDots=svg;
            return {opacity:s.opacity,same:['backgroundColor','borderRadius','padding','color'].every(k=>s[k]===normal[k]),
                trailing:raw.nextElementSibling===svg && (d.left>=r.right-1 || d.top>=r.bottom-1),
                visible:b.left>=pane.left-1 && b.right<=pane.right+1,
                animation:getComputedStyle(svg.querySelector('circle')).animationName};
        });
        assert.deepEqual(metrics,{opacity:'0.7',same:true,trailing:true,visible:true,animation:'mcs-msg-typing-pulse'});
        c.event(2,{preview:'日本'}); await page.waitForFunction(()=>document.querySelector('[data-role="typing-text"]')?.textContent==='日本');
        assert.equal(await dots.evaluate(el=>el===window.__typingDots),true);
        assert.equal(await page.locator('[data-role="header-sub"]').textContent(),'#0534');
        const opacityFrames=await dots.evaluate(el=>new Promise(resolve=>{
            const out=[];const tick=()=>{out.push(getComputedStyle(el.querySelector('circle')).opacity);if(out.length<18)requestAnimationFrame(tick);else resolve(out);};tick();
        }));
        assert.ok(new Set(opacityFrames).size>1,'SVG opacity animates, not a static ellipsis');
        await page.emulateMedia({reducedMotion:'reduce'});
        assert.equal(await dots.locator('circle').first().evaluate(el=>getComputedStyle(el).animationName),'none');
        c.event(1,{preview:'stale'}); await pause(120); assert.equal(await text.textContent(),'日本');
        c.event(3,{active:false}); await preview.waitFor({state:'hidden'});
        c.event(2,{preview:'stale'}); await pause(120); assert.equal(await row.count(),0);
        c.event(4); await row.waitFor(); assert.equal(await text.textContent(),'');
        c.event(5,{preview:'送る'});
        c.socket.send(JSON.stringify({type:'dm_message',dm_id:'demo',message:{id:'new',userid:534,type:'user',content:'送る',created_at:new Date().toISOString()}}));
        await page.locator('[data-role="list"] [data-msg-id="new"]').waitFor();
        await preview.waitFor({state:'hidden'});
        c.event(6,{preview:'期限'}); await row.waitFor();
        await preview.waitFor({state:'hidden',timeout:6000});
        // Actual editor and SDK send: content in the already enabled plaintext mode.
        await enter(page,'公開前の入力'); await waitUntil(()=>c.sent.some(p=>p.active&&p.preview==='公開前の入力'));
        await page.locator('[data-role="input"]:visible').blur(); await waitUntil(()=>c.sent.some(p=>!p.active));
        const active=c.sent.filter(p=>p.active); assert.ok(active.every(p=>!p.e2e));
        assert.deepEqual(c.keys,[]);
        c.event(7,{preview:'別画面では消える'}); await row.waitFor();
        await page.evaluate(()=>location.hash='#settings'); await preview.waitFor({state:'detached'});
        assert.deepEqual(c.errors,[]);
    });
    for (const [mode,capability] of [['typing','plaintext'],['none','plaintext'],['content','encrypted']]) {
        test(engine + ' DM sender mode '+mode+'/'+capability, {timeout:60000},async t=>{
            const c=await setup(engine,mode,capability);t.after(c.close);
            await enter(c.page,'送信前の秘密');
            if(mode==='none') { await pause(1700); assert.equal(c.sent.length,0); }
            else {
                await waitUntil(()=>c.sent.some(p=>p.active));
                assert.ok(c.sent.every(p=>!Object.hasOwn(p,'preview')&&!Object.hasOwn(p,'e2e')));
                if(capability==='encrypted') {
                    assert.deepEqual(c.keys,['GET']);
                    c.event(1,{preview:'偽の平文'});await c.page.locator('[data-role="typing-preview"] .mcs-msg-row').waitFor();
                    assert.equal(await c.page.locator('[data-role="typing-text"]').textContent(),'');
                }
                await c.page.locator('[data-role="input"]:visible').blur();
                await waitUntil(()=>c.sent.some(p=>!p.active));
            }
            assert.deepEqual(c.errors,[]);
        });
    }
}
