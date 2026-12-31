import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient,makePosts,openNewPostComposer} from './support/client-harness.mjs';

const colors={color_theme:'custom',custom_colors:{primary_color:'#80e0d0',primary_hover_color:'#70cfc0'}};
const read = el => {
    const s = getComputedStyle(el);
    const svg=el.querySelector('svg');
    return {color:s.color, background:s.backgroundColor, filter:s.filter, icon:svg?getComputedStyle(svg).stroke:null};
};

async function assertForegroundPreserved(page, button, expected){
    await button.waitFor({state:'visible'});
    const node=await button.elementHandle();
    await page.mouse.move(0,0);
    await page.waitForFunction(el=>!el.matches(':hover') && (el.getAnimations?.() || []).every(a=>a.playState!=='running'),node,{timeout:5000});
    const before=await button.evaluate(read);
    if(expected)assert.equal(before.color,expected);
    await button.hover();
    await page.waitForFunction(([el,background])=>el.matches(':hover') && getComputedStyle(el).backgroundColor!==background
        && (el.getAnimations?.() || []).every(a=>a.playState!=='running'),[node,before.background],{timeout:5000});
    assert.equal(await button.evaluate(el=>el.matches(':hover')),true);
    const after=await button.evaluate(read);
    assert.equal(after.color,before.color);
    assert.equal(after.icon,before.icon);
    assert.equal(after.filter,'none');
    assert.notEqual(after.background,before.background);
}

for (const engine of ['chromium','webkit']) for (const theme of ['light','dark']) {
    test(`reservation actions preserve foreground during hover (${engine}/${theme})`,{timeout:60000},async t=>{
        const c=await openClient({posts:makePosts(2),engine,theme,accountSettings:colors,width:1280,height:800});
        t.after(c.close);
        const {page,errors}=c;
        await openNewPostComposer(page);
        await page.locator('#post-modal .post-options-button').first().click();
        await page.locator('#post-modal .post-schedule-button').first().click();
        await assertForegroundPreserved(page,page.locator('#post-modal .post-schedule-apply').first(),'rgb(255, 255, 255)');
        await assertForegroundPreserved(page,page.locator('#post-modal .post-schedule-clear').first());
        assert.deepEqual(errors,[]);
    });
    test(`incoming-call actions preserve foreground during hover (${engine}/${theme})`,{timeout:60000},async t=>{
        let receivedSocket;
        const ready=new Promise(resolve=>{receivedSocket=resolve;});
        const c=await openClient({posts:makePosts(2),engine,theme,accountSettings:colors,width:1280,height:800,onRealtime(ws){
            ws.onMessage(raw=>{let msg;try{msg=JSON.parse(String(raw));}catch{return;}
                if(msg.type==='ping')ws.send(JSON.stringify({type:'pong'}));
            });
            receivedSocket(ws);
        }});
        t.after(c.close);
        const {page,errors}=c;
        let timer;
        const socket=await Promise.race([ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('realtime socket not connected')),15000);})]).finally(()=>clearTimeout(timer));
        await page.locator('#timeline .post').first().waitFor();
        socket.send(JSON.stringify({type:'call:ring',kind:'dm',id:'hover-fixture',room:'dm:hover-fixture',from:31,from_name:'Fixture caller',ring_ms:30000}));
        const toast=page.locator('.nyaitter-toast.is-call');
        await toast.waitFor();
        const actions=toast.locator('.nyaitter-toast-action');
        assert.equal(await actions.count(),4);
        await assertForegroundPreserved(page,actions.nth(0));
        await assertForegroundPreserved(page,toast.locator('.nyaitter-toast-action.is-accent'),'rgb(255, 255, 255)');
        await assertForegroundPreserved(page,toast.locator('.nyaitter-toast-action.is-danger'),'rgb(255, 255, 255)');
        assert.deepEqual(errors,[]);
    });
}
