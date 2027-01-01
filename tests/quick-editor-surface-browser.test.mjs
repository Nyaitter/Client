import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient,makePosts} from './support/client-harness.mjs';

test('WebKit quick composer surface uses vertical intent without stealing taps, controls or selection', {
    skip:!process.env.NYAITTER_WEBKIT_PATH,timeout:90000,
},async t=>{
    const c=await openClient({engine:'webkit',posts:makePosts(5),width:390,height:844,
        transformAsset(file,body){
            if(!/^boot-globals\..+\.js$/.test(file))return body;
            return Buffer.concat([Buffer.from(`(()=>{const add=EventTarget.prototype.addEventListener;
                EventTarget.prototype.addEventListener=function(type,...args){if(this.id==='left-nav'&&type==='touchmove')window.__quickIntentReady=true;return add.call(this,type,...args)};})();`),body]);
        }});
    t.after(c.close);
    const {page,errors}=c;
    await page.locator('#timeline .post').first().waitFor();
    await page.waitForFunction(()=>window.__quickIntentReady);
    // WPE has no CDP touch-injection endpoint. Dispatch the touch event sequence
    // through the actual event listeners; Android/Chromium uses real CDP input in
    // quickpost-dock-animation-browser.test.mjs.
    const gesture=(selector,dx,dy,{cancel=false,two=false}={})=>page.evaluate(async ({selector,dx,dy,cancel,two})=>{
        const target=document.querySelector(selector);
        const r=target.getBoundingClientRect(),x=r.left+r.width*.5,y=r.top+r.height*.6;
        const touch=(x,y,id=7)=>({identifier:id,clientX:x,clientY:y,target});
        const send=(type,touches,changed)=>{const ev=new Event(type,{bubbles:true,cancelable:true});
            Object.defineProperties(ev,{touches:{value:touches},changedTouches:{value:changed}});
            target.dispatchEvent(ev);
        };
        const first=touch(x,y);
        send('touchstart',[first],[first]);
        for(let i=1;i<=4;i++){
            const finger=touch(x+dx*i/4,y+dy*i/4);
            send('touchmove',two?[finger,touch(x+10,y,8)]:[finger],[finger]);
            await new Promise(r=>setTimeout(r,12));
        }
        send(cancel?'touchcancel':'touchend',[],[touch(x+dx,y+dy)]);
    },{selector,dx,dy,cancel,two});
    await gesture('#left-nav .nav-item',0,-88);
    const quick=page.locator('.modern-dock-composer');
    await quick.waitFor();
    const editor=quick.locator('#post-content');
    await editor.waitFor();
    await editor.fill('Typed draft');
    await editor.evaluate(e=>{window._quickIdentity=e;});
    for(const [selector,dx,dy,options] of [
        ['.modern-dock-composer #post-content',-80,-5,{}],
        ['.modern-dock-composer .attachment-button',0,-90,{}],
        ['.modern-dock-composer #post-content',0,-85,{cancel:true}],
        ['.modern-dock-composer #post-content',0,-85,{two:true}],
        ['.modern-dock-composer #post-content',0,-24,{}],
    ]){
        await gesture(selector,dx,dy,options);
        await page.waitForTimeout(80);
        assert.equal(await page.locator('#post-modal:not(.hidden)').count(),0);
        assert.ok(await quick.isVisible());
    }
    await editor.evaluate(e=>{if(e instanceof HTMLTextAreaElement)e.setSelectionRange(0,2);else { const r=document.createRange();r.selectNodeContents(e);const s=getSelection();s.removeAllRanges();s.addRange(r); }});
    await gesture('.modern-dock-composer #post-content',0,-90);
    assert.equal(await page.locator('#post-modal:not(.hidden)').count(),0);
    await editor.evaluate(e=>{if(e instanceof HTMLTextAreaElement)e.setSelectionRange(e.value.length,e.value.length);
        else getSelection().collapse(e,e.childNodes.length);});
    await gesture('.modern-dock-composer #post-content',0,-90);
    const modal=page.locator('#post-modal:not(.hidden)');
    await modal.waitFor();
    await modal.locator('.post-composer-header > .post-composer-options').waitFor();
    assert.equal(await modal.locator('#post-content').evaluate(e=>e===window._quickIdentity),true);
    assert.match(await modal.locator('#post-content').evaluate(e=>e.value??e.innerText),/Typed draft/);
    assert.equal(await modal.locator('.post-options-button').isVisible(),false);
    assert.equal(await modal.locator('.post-composer-actions > .post-form-submit-row #post-submit-button').count(),1);
    const submit=await modal.locator('#post-submit-button').boundingBox(), tools=await modal.locator('.post-form-tools-row').boundingBox();
    assert.ok(tools.x+tools.width <= submit.x && submit.y >= tools.y && submit.y+submit.height <= tools.y+tools.height,JSON.stringify({submit,tools}));
    assert.deepEqual(errors,[]);
});
