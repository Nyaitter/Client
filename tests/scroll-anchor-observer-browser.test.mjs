import assert from 'node:assert/strict';
import {test} from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

for(const engine of ['chromium','webkit']) test(engine+' scroll-anchor size updates are frame-coalesced, synchronous initial correction, user movement cancels', {
    skip:!process.env.NYAITTER_BROWSER_DEPS||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH),timeout:60000,
},async t=>{
    const pw=await import(pathToFileURL(join(process.env.NYAITTER_BROWSER_DEPS,'node_modules/playwright/index.mjs')));
    const browser=await pw[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME_PATH,args:['--no-sandbox']}:{executablePath:process.env.NYAITTER_WEBKIT_PATH});
    t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',async route=>{
        if(new URL(route.request().url()).pathname.endsWith('/scrollAnchor.js'))
            return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('../js/modules/scrollAnchor.js',import.meta.url),'utf8')});
        return route.fulfill({contentType:'text/html',body:`<style>body{margin:0} .post{height:124.5px}</style><div id="timeline">${Array.from({length:25},(_,i)=>'<div class="post" data-post-id="'+i+'">Post '+i+'</div>').join('')}</div>`});
    });
    await page.goto('http://fixture.test/');
    const values = await page.evaluate(async()=>{
        const module=await import('/js/modules/scrollAnchor.js');
        const timeline=document.getElementById('timeline');
        const anchor=timeline.querySelectorAll(':scope > .post')[8];
        const spacer=document.createElement('div');
        spacer.style.height='0px';
        const raf=()=>new Promise(resolve=>requestAnimationFrame(resolve));
        const frames=async n=>{for(let i=0;i<n;i++)await raf();};
        scrollTo(0,module.getLayoutTop(anchor)-60);
        await frames(3);
        const target=anchor.getBoundingClientRect().top, anchorTop=module.getAnchorViewportTop(anchor);
        const root=document.scrollingElement;
        const nativeBefore=root.style.getPropertyValue('overflow-anchor');
        const originalRO=window.ResizeObserver, originalBy=window.scrollBy;
        let inObserver=false, syncObserverWrites=0, allWrites=0, releases=0, adjusts=0;
        window.ResizeObserver=class extends originalRO{
            constructor(callback){ super((entries,observer)=>{inObserver=true;try{return callback(entries,observer);}finally{inObserver=false;}}); }
        };
        window.scrollBy=function(...args){allWrites++;if(inObserver)syncObserverWrites++;return originalBy.apply(this,args);};
        try{
            // Initial insertion is immediately corrected, before returning
            // to the event loop; later size changes use a single frame.
            timeline.prepend(spacer);
            spacer.style.height='80px';
            module.startScrollAnchorSession(anchor,anchorTop,{watch:[timeline,spacer],timeoutMs:5000,onAdjust:()=>adjusts++,onRelease:()=>releases++});
            const immediate=anchor.getBoundingClientRect().top;
            for(const height of [90,126,142,180]){
                spacer.style.height=height+'px';
                await frames(4);
            }
            const afterGrowth=anchor.getBoundingClientRect().top;
            const activeBeforeUser=module.isScrollAnchorSessionActive();
            scrollBy(0,85);await frames(3);
            const userY=scrollY,activeAfterUser=module.isScrollAnchorSessionActive(),adjustsAfterUser=adjusts;
            const nativeAfterUser=root.style.getPropertyValue('overflow-anchor');
            spacer.style.height='217px';await frames(4);
            const afterUserGrowth=scrollY,adjustsAfterGrowth=adjusts;
            // Explicit teardown also invalidates an already queued callback.
            module.startScrollAnchorSession(anchor,module.getAnchorViewportTop(anchor),{watch:[spacer],timeoutMs:5000});
            spacer.style.height='263px';
            await raf();
            module.stopScrollAnchorSession();
            const stoppedY=scrollY,stoppedWrites=allWrites;await frames(4);
            return {target,immediate,afterGrowth,activeBeforeUser,activeAfterUser,userY,afterUserGrowth,stoppedY,finalY:scrollY,stoppedWrites,finalWrites:allWrites,syncObserverWrites,releases,adjusts,adjustsAfterUser,adjustsAfterGrowth,nativeBefore,nativeAfterUser,nativeAfterStop:root.style.getPropertyValue('overflow-anchor')};
        }finally{
            module.stopScrollAnchorSession();window.ResizeObserver=originalRO;window.scrollBy=originalBy;
            spacer.remove();
        }
    });
    t.diagnostic(JSON.stringify(values));
    assert.ok(Math.abs(values.immediate-values.target)<=3,'initial correction must be synchronous');
    assert.ok(Math.abs(values.afterGrowth-values.target)<=3,'later height changes keep the original anchor');
    assert.equal(values.syncObserverWrites,0,'observer callbacks must not synchronously write scroll/layout');
    assert.ok(values.adjusts>=2&&values.activeBeforeUser);
    assert.equal(values.activeAfterUser,false);
    assert.equal(values.releases,1);
    assert.equal(values.adjustsAfterUser,values.adjustsAfterGrowth,'no app correction after the user moves; native anchoring may resume');
    assert.equal(values.nativeAfterUser,values.nativeBefore,'native anchoring restored after user release');
    assert.equal(values.nativeAfterStop,values.nativeBefore,'native anchoring restored after explicit stop');
    assert.equal(values.finalWrites,values.stoppedWrites,'queued frame cannot write scroll after explicit stop');
    assert.deepEqual(errors,[]);
});
