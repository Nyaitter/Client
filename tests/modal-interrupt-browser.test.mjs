import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

for(const engine of ['chromium','webkit']) for(const startsReduced of [false,true]) test(engine+' modal interruption; initially reduced='+startsReduced,{skip:!process.env.NYAITTER_BROWSER_DEPS,timeout:45000}, async t=>{
    const pw=await import(pathToFileURL(join(process.env.NYAITTER_BROWSER_DEPS,'node_modules/playwright/index.mjs')));
    const browser=await pw[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME_PATH,args:['--no-sandbox']}:{executablePath:process.env.NYAITTER_WEBKIT_PATH});
    t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:startsReduced?'reduce':'no-preference'});
    await page.route('**/*', async r=>{
        const url=new URL(r.request().url());
        if(url.pathname.endsWith('/modalAnimate.js'))return r.fulfill({contentType:'text/javascript',body:await readFile(new URL('../js/modules/modalAnimate.js',import.meta.url),'utf8')});
        return r.fulfill({contentType:'text/html',body:`<style>body{margin:0}button{position:absolute;left:12px;top:30px;width:48px;height:44px}.modal-overlay{position:fixed;inset:0;display:grid;place-items:center;background:rgba(8,12,16,.4);backdrop-filter:blur(8px) saturate(125%)}.modal-overlay.hidden:not(.modal-animate-leave){display:none}.modal-content{width:300px;height:400px;background:white;border-radius:16px}</style><button id="triggerElement">Open</button><div class="modal-overlay nui-modal-backdrop hidden" id="overlay"><div class="modal-content"></div></div><script type="module">import {setModalAnimateEnabled} from './modalAnimate.js';const animate=Element.prototype.animate;Element.prototype.animate=function(...args){const animation=animate.apply(this,args);animation.pause();animation.currentTime=0;return animation};setModalAnimateEnabled(true);triggerElement.onclick=()=>overlay.classList.remove('hidden');window.ready=true;</script>`});
    });
    await page.goto('http://fixture.test/');
    await page.waitForFunction(()=>window.ready);
    if(startsReduced){
    await page.locator('#triggerElement').click();
    assert.equal(await page.locator('.modal-content').evaluate(el=>el.getAnimations().length),0);
    await page.evaluate(()=>overlay.classList.add('hidden'));
    await page.emulateMedia({reducedMotion:'no-preference'});
    }
    await page.locator('#triggerElement').click();
    const result=await page.evaluate(async()=>{
        const tick=()=>new Promise(requestAnimationFrame);
        const content=overlay.firstElementChild;
        const box=el=>{const {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height]};
        const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
        const seek=async ms=>{
            const animations=[...content.getAnimations(),...overlay.getAnimations()];
            if(!content.getAnimations().length)throw Error('No modal motion');
            for(const a of animations){a.pause();await a.ready;a.currentTime=ms}
            const style=getComputedStyle(overlay);
            ctx.clearRect(0,0,1,1);ctx.fillStyle=style.backgroundColor;ctx.fillRect(0,0,1,1);
            return {box:box(content),alpha:ctx.getImageData(0,0,1,1).data[3]/255,
                blur:Number(/blur\(([-+\d.eE]+)px\)/.exec(style.backdropFilter)?.[1]||0)};
        };
        await tick();
        const beforeExit=await seek(50);
        overlay.classList.add('hidden');await Promise.resolve();await tick();
        const exitStart=await seek(0);
        const exitEnd=await seek(299);
        const beforeReopen=await seek(55);
        overlay.classList.remove('hidden');await Promise.resolve();await tick();
        const reopenStart=await seek(0);
        return {origin:box(triggerElement),beforeExit,exitStart,exitEnd,beforeReopen,reopenStart};
    });
    const within=(a,b,label)=>assert.ok(Math.max(...a.map((v,i)=>Math.abs(v-b[i])))<2,label+': '+JSON.stringify({a,b}));
    within(result.exitStart.box,result.beforeExit.box,'close starts where open was interrupted');
    within(result.exitEnd.box,result.origin,'close returns to actual trigger bounds');
    within(result.reopenStart.box,result.beforeReopen.box,'reopen continues from visible closing pose');
    for(const [a,b] of [[result.beforeExit,result.exitStart],[result.beforeReopen,result.reopenStart]]){
        assert.ok(Math.abs(a.alpha-b.alpha)<.015,'backdrop dim continuous at reversal: '+JSON.stringify([a,b]));
        assert.ok(Math.abs(a.blur-b.blur)<.2,'glass blur continuous at reversal: '+JSON.stringify([a,b]));
    }
    assert.ok(result.beforeExit.blur>0 && result.beforeExit.blur<8,'opening blur interpolates');
    assert.ok(result.exitEnd.blur<.2 && result.exitEnd.alpha<.015,'backdrop ends transparent: '+JSON.stringify(result.exitEnd));
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>document.querySelector('.modal-content').getAnimations().length===0);
    assert.equal(await page.locator('#overlay').isVisible(),true);
});
