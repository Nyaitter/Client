import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient,makePosts} from './support/client-harness.mjs';

async function gestureDriver(c,engine){
    if(engine==='chromium'){
        const cdp=await c.context.newCDPSession(c.page);
        return {
            async start(selector){const r=await c.page.locator(selector).boundingBox();this.x=Math.round(r.x+r.width/2);this.y=Math.round(r.y+Math.min(12,r.height/2));await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:this.x,y:this.y,id:7}]});},
            async move(dx,dy){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:this.x+dx,y:this.y+dy,id:7}]});},
            async end(cancel=false){await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});},
            async close(){await cdp.detach().catch(()=>{})}
        };
    }
    let selector;
    return {
        async start(s){selector=s;await c.page.evaluate(s=>{const target=document.querySelector(s),r=target.getBoundingClientRect();window._sheetDriver={target,x:Math.round(r.x+r.width/2),y:Math.round(r.y+Math.min(12,r.height/2))};},s);await this.fire('touchstart',0,0);},
        async fire(type,dx,dy){await c.page.evaluate(({type,dx,dy})=>{const {target,x,y}=window._sheetDriver;const point={identifier:7,clientX:x+dx,clientY:y+dy,target};const e=new Event(type,{bubbles:true,cancelable:true});
            Object.defineProperties(e,{touches:{value:type==='touchend'||type==='touchcancel'?[]:[point]},changedTouches:{value:[point]}});target.dispatchEvent(e);},{type,dx,dy});},
        async move(dx,dy){this.dx=dx;this.dy=dy;await this.fire('touchmove',dx,dy)},
        async end(cancel=false){await this.fire(cancel?'touchcancel':'touchend',this.dx||0,this.dy||0)},
        async close(){}
    };
}

for(const engine of ['chromium','webkit']) for(const reducedMotion of ['no-preference','reduce'])test(engine+' whole quick sheet drags to dismiss without PTR and preserves canceled edit ('+reducedMotion+')',{
    skip:!process.env.NYAITTER_BROWSER_DEPS||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH),timeout:90000,
},async t=>{
    let requestCount=0;
    const c=await openClient({engine,width:390,height:844,mobile:true,reducedMotion,posts:makePosts(4),
        onApi:({api})=>{if(api==='/posts/page'||api==='/posts/recommended/head')requestCount++;return false},
        transformAsset(file,body){
            if(!/^boot-globals\..+\.js$/.test(file))return body;
            return Buffer.concat([Buffer.from(`(()=>{const add=EventTarget.prototype.addEventListener;
                EventTarget.prototype.addEventListener=function(type,...args){if(this.id==='left-nav'&&type==='touchmove')window.__sheetGestureReady=true;return add.call(this,type,...args)};})();`),body]);
        }});
    t.after(c.close);
    const page=c.page;await page.locator('#timeline .post').first().waitFor();
    await page.waitForFunction(()=>window.__sheetGestureReady);
    const driver=await gestureDriver(c,engine);t.after(driver.close);
    const selector='.modern-dock-composer #post-content';
    const nav=page.locator('#left-nav'),quick=page.locator('.modern-dock-composer'),input=page.locator(selector);
    const pose=()=>nav.evaluate(el=>{const r=el.getBoundingClientRect(),host=el.querySelector('.modern-dock-composer'),items=el.querySelector('#nav-menu-top');return {height:r.height,top:r.top,bottom:r.bottom,composer:host?Number(getComputedStyle(host).opacity):0,items:Number(getComputedStyle(items).opacity),pull:document.querySelector('#pull-to-refresh-indicator').classList.contains('is-pulling'),focus:document.activeElement?.id};});
    const swipe=async(s,dx,dy,cancel=false)=>{await driver.start(s);for(let i=1;i<=4;i++)await driver.move(Math.round(dx*i/4),Math.round(dy*i/4));await driver.end(cancel)};
    await page.evaluate(()=>scrollTo(0,0));
    const rest=await pose();
    await swipe('#nav-menu-top a[href="#"]',0,-100);
    await quick.waitFor();
    await quick.locator('.markdown-decoration-button').waitFor();
    await page.waitForFunction(()=>!document.documentElement.classList.contains('modern-dock-composer-animating'));
    const expanded=await pose();
    // Record the actual WAAPI handoff keyframes to distinguish a clean
    // release from an implicit jump back to the open layout.
    await nav.evaluate(el=>{
        const animate=el.animate.bind(el);
        window._sheetMotionStarts=[];
        el.animate=(frames,opts)=>{
            if(Array.isArray(frames)&&frames[0]?.height)window._sheetMotionStarts.push({
                height:parseFloat(frames[0].height),radius:parseFloat(frames[0].borderRadius),
                composer:Number(el.querySelector('.modern-dock-composer')?.style.getPropertyValue('--dock-composer-from')),
                items:Number(el.style.getPropertyValue('--dock-items-from')),
            });
            return animate(frames,opts);
        };
    });
    assert.ok(expanded.height>rest.height+30);
    await input.evaluate(el=>{el.blur();window._sheetEditor=el;});
    const originalRequests=requestCount;
    assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('pull-to-refresh-enabled')),false);
    await driver.start('#timeline > .post:first-child .post-content');
    // An open sheet owns refresh gestures, even on its background.
    await driver.move(0,70);assert.equal((await pose()).pull,false);await driver.end();
    assert.equal(requestCount,originalRequests);
    // Whole sheet input body: a short slow downward movement is a cancellable
    // interactive closing pose, not a translated sheet or PTR operation.
    await driver.start(selector);
    await driver.move(0,25);
    await driver.move(0,52);
    const mid=await pose();
    assert.equal(mid.pull,false);
    if(reducedMotion==='no-preference'){
        assert.ok(mid.height<expanded.height-20,'downsweep must shrink actual dock height: '+JSON.stringify({rest,expanded,mid}));
        assert.ok(Math.abs(mid.bottom-expanded.bottom)<1,'sheet remains anchored to dock edge');
        assert.ok(mid.items>0&&mid.items<1);
    }
    await driver.end(true);
    if(reducedMotion==='no-preference'){
        await page.waitForFunction(()=>window._sheetMotionStarts.length>0);
        const start=await page.evaluate(()=>window._sheetMotionStarts.at(-1));
        assert.ok(Math.abs(start.height-mid.height)<1,'cancel starts at measured live height');
        assert.ok(Math.abs(start.composer-mid.composer)<.02&&Math.abs(start.items-mid.items)<.02);
    }
    await page.waitForFunction(()=>!document.documentElement.classList.contains('modern-dock-composer-animating'));
    assert.ok(await quick.isVisible());assert.ok(Math.abs((await pose()).height-expanded.height)<1);
    assert.equal(await input.evaluate(el=>el===window._sheetEditor&&document.activeElement!==el),true);
    // Actual text selection and controls must not be swallowed.
    await input.fill('Retained draft');
    await input.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(r)});
    await swipe(selector,0,95);assert.ok(await quick.isVisible());
    await input.evaluate(el=>{getSelection().collapse(el,el.childNodes.length);el.blur()});
    await swipe(selector,65,4);assert.ok(await quick.isVisible());
    await swipe('.modern-dock-composer .attachment-button',0,90);assert.ok(await quick.isVisible());
    // A nested editor scrolled away from its top keeps the gesture.
    await input.fill(Array.from({length:40},(_,i)=>'line '+i).join('\n'));
    const wrapper=quick.locator('.markdown-textarea-editor');
    await wrapper.evaluate(el=>{el.scrollTop=100;});
    await page.waitForFunction(()=>document.querySelector('.modern-dock-composer .markdown-textarea-editor').scrollTop>20);
    await swipe(selector,0,90);
    assert.ok(await quick.isVisible(),'inner scroll owns downward gesture');
    await input.fill('Retained draft');await wrapper.evaluate(el=>{el.scrollTop=0;});
    // Simulate keyboard-obscured visual viewport, using the real resize
    // listeners and layout viewport. The sheet must keep its lower edge
    // anchored and retain focus across a canceled drag.
    await input.focus();
    await page.evaluate(()=>{
        const vp=window.visualViewport;
        Object.defineProperty(vp,'height',{configurable:true,get:()=>550});
        vp.dispatchEvent(new Event('resize'));
    });
    await page.waitForFunction(()=>document.querySelector('#left-nav').getBoundingClientRect().bottom<560);
    const keyboardOpen=await pose();
    await driver.start(selector);await driver.move(0,35);
    const keyboardMid=await pose();
    assert.ok(Math.abs(keyboardOpen.bottom-keyboardMid.bottom)<1,'follow keyboard edge');
    await driver.end(true);
    await page.waitForFunction(()=>!document.documentElement.classList.contains('modern-dock-composer-animating'));
    assert.equal(await input.evaluate(el=>document.activeElement===el),true,'canceled drag retains existing keyboard intent');
    await page.evaluate(()=>{
        const vp=window.visualViewport;delete vp.height;vp.dispatchEvent(new Event('resize'));
        document.activeElement.blur();
    });
    await page.waitForFunction(()=>document.querySelector('#left-nav').getBoundingClientRect().bottom>800);
    // Dismiss from the body before reaching full collapse. The remaining
    // timed motion must start exactly at the tracked release pose.
    await page.evaluate(()=>{window._sheetMotionStarts=[]});
    await driver.start(selector);
    await driver.move(0,28);await driver.move(0,62);
    const release=await pose();
    await driver.end();
    if(reducedMotion==='no-preference'){
        await page.waitForFunction(()=>window._sheetMotionStarts.length>0);
        const start=await page.evaluate(()=>window._sheetMotionStarts.at(-1));
        assert.ok(Math.abs(start.height-release.height)<1,'close starts at measured live height');
        assert.ok(Math.abs(start.composer-release.composer)<.02&&Math.abs(start.items-release.items)<.02);
    }
    await quick.waitFor({state:'hidden'});
    assert.equal(requestCount,originalRequests);
    assert.ok(Math.abs((await pose()).height-rest.height)<1);
    assert.equal((await pose()).pull,false);
    await page.waitForFunction(()=>document.documentElement.classList.contains('pull-to-refresh-enabled'));
    await swipe('#nav-menu-top a[href="#"]',0,-100);await quick.waitFor();
    await page.waitForFunction(()=>document.querySelector('.modern-dock-composer #post-content')?.textContent?.includes('Retained draft'));
    assert.equal(await input.evaluate(el=>document.activeElement===el),true);
    assert.deepEqual(c.errors,[]);
});
