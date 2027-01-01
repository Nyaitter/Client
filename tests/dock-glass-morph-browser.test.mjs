import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];
const themes = ['dark', 'light'];

async function swipeUp(c, engine) {
    const {page}=c;
    const nav=await page.locator('#left-nav').boundingBox(),x=nav.x+nav.width/2,y=nav.y+nav.height/2;
    if(engine==='chromium'){
        const cdp=await c.context.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        for(let i=1;i<=4;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-22*i}]});await page.waitForTimeout(12);}
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await cdp.detach();
    } else {
        // WebKit WPE has no CDP touch injection. Dispatch the same touch
        // lifecycle into the actual application's gesture handlers.
        await page.evaluate(async({x,y})=>{
            const target=document.elementFromPoint(x,y),touch=(y)=>({identifier:7,clientX:x,clientY:y,target});
            const send=(type,touches,changed)=>{
                const ev=new Event(type,{bubbles:true,cancelable:true});
                Object.defineProperties(ev,{touches:{value:touches},changedTouches:{value:changed}});
                target.dispatchEvent(ev);
            };
            const first=touch(y);send('touchstart',[first],[first]);
            for(let i=1;i<=4;i++){const p=touch(y-22*i);send('touchmove',[p],[p]);await new Promise(r=>setTimeout(r,12));}
            send('touchend',[],[touch(y-88)]);
        },{x,y});
    }
}

async function sample(page) {
    const metrics=await page.evaluate(()=>{
        const nav=document.querySelector('#left-nav'),cs=getComputedStyle(nav),r=nav.getBoundingClientRect();
        const active=nav.querySelector('#nav-menu-top a.active'),indicator=nav.querySelector('.nav-active-indicator');
        const scales=[...document.querySelectorAll(`#${nav.dataset.modernGlass||'nonexistent'} feDisplacementMap`)].map(el=>Number(el.getAttribute('scale')));
        // Convert computed colour spaces (including oklab WAAPI interpolation)
        // to actual RGBA components instead of relying on string formatting.
        const ctx=document.createElement('canvas').getContext('2d');
        ctx.canvas.width=ctx.canvas.height=1;
        ctx.clearRect(0,0,1,1);ctx.fillStyle=cs.backgroundColor;ctx.fillRect(0,0,1,1);
        return {height:r.height,bottom:r.bottom,
            alpha:ctx.getImageData(0,0,1,1).data[3]/255,
            backdrop:cs.backdropFilter||cs.webkitBackdropFilter,
            map:nav.dataset.modernGlass||null,scales,
            indicatorBg:indicator?getComputedStyle(indicator).backgroundColor:null,
            active:active?.getAttribute('href'),activeBg:active?getComputedStyle(active).backgroundColor:null,
            indicatorRect:indicator?.getBoundingClientRect().toJSON(),activeRect:active?.getBoundingClientRect().toJSON()};
    });
    // Bottom band is on the same high-contrast fixture for the entire morph.
    // Use a broad sample near the lower edge to ignore antialiased glyphs.
    const clip={x:78,y:Math.round(metrics.bottom)-9,width:224,height:3};
    const png=await page.screenshot({clip,animations:'allow'});
    const pixels=await page.evaluate(async(data)=>{
        const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
        const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
        const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
        const bytes=ctx.getImageData(0,0,img.width,img.height).data;
        let luma=0;for(let i=0;i<bytes.length;i+=4)luma+=(bytes[i]*.2126+bytes[i+1]*.7152+bytes[i+2]*.0722);
        return luma/(bytes.length/4);
    },png.toString('base64'));
    return {...metrics,luma:pixels};
}

async function captureMorph(c, action, duration) {
    const {page}=c;
    await page.evaluate(()=>{window.__dockTestAnimation=null;});
    await action();
    await page.waitForFunction(()=>window.__dockTestAnimation);
    const samples=[];
    for(const ms of [0,16,34,85,150,duration-50,duration-16,duration-2]) {
        await page.evaluate(async ms=>{
            window.__dockTestAnimation.currentTime=ms;
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        },ms);
        samples.push({ms,...await sample(page)});
    }
    await page.evaluate(()=>window.__dockTestAnimation.finish());
    await page.waitForFunction(()=>!document.documentElement.classList.contains('modern-dock-composer-animating'));
    for(let i=0;i<3;i++){
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
        samples.push({ms:duration+i*16,...await sample(page)});
    }
    return samples;
}

for(const engine of engines)for(const theme of themes){
    test(`${engine} ${theme}: painted Quick Post glass is continuous across actual animation endpoints and nav still selects`,{skip:!deps,timeout:90000},async t=>{
        const dark=theme==='dark';
        const c=await openClient({engine,theme,mobile:true,width:390,height:844,posts:makePosts(3),reducedMotion:'no-preference',
            transformAsset(file,body){
                // Gesture handlers are intentionally loaded after the first paint.
                // Wait for the real dock binding rather than an arbitrary sleep.
                if(!/^boot-globals\..+\.js$/.test(file))return body;
                return Buffer.concat([Buffer.from(`(() => {
                    const add=EventTarget.prototype.addEventListener;
                    EventTarget.prototype.addEventListener=function(type,...args){
                        const result=add.call(this,type,...args);
                        if(this.id==='left-nav'&&type==='touchmove')window.__dockGestureBound=true;
                        return result;
                    };
                })();\n`),body]);
            },
            accountSettings:{color_theme:'custom',custom_colors:{
                dark_background_color:'#000000',dark_surface_color:'#1c1d21',light_background_color:'#ffffff',
                light_surface_color:'#ffffff',primary_color:'#84d7c7'}}});
        t.after(c.close);
        const {page}=c;
        await page.locator('#timeline .post').first().waitFor();
        await page.waitForFunction(()=>window.__dockGestureBound===true);
        await page.evaluate(dark=>{
            const backdrop=document.createElement('div');
            backdrop.style.cssText=`position:fixed;bottom:0;left:64px;right:64px;height:360px;z-index:20;pointer-events:none;background:${dark?'#ffffff':'#000000'}`;
            document.body.append(backdrop);
            const original=Element.prototype.animate;
            Element.prototype.animate=function(keyframes,options){
                const animation=original.call(this,keyframes,options);
                if(this.id==='left-nav'&&Array.isArray(keyframes)&&keyframes[0]?.height){
                    animation.pause();animation.currentTime=0;window.__dockTestAnimation=animation;
                }
                return animation;
            };
        },dark);
        await page.waitForTimeout(200);
        const rest=await sample(page);
        const opened=await captureMorph(c,()=>swipeUp(c,engine),300);
        const closed=await captureMorph(c,()=>page.locator('.modern-dock-composer .modal-close-btn').tap(),280);
        t.diagnostic(JSON.stringify({engine,theme,rest:{alpha:rest.alpha,luma:rest.luma,map:rest.map},open:opened.map(({ms,alpha,luma,map,scales,backdrop})=>({ms,alpha,luma,map,scales,backdrop})),close:closed.map(({ms,alpha,luma,map,scales,backdrop})=>({ms,alpha,luma,map,scales,backdrop}))}));
        assert.ok(opened.at(-1).height > rest.height+40,'quick editor expanded');
        assert.ok(Math.abs(closed.at(-1).height-rest.height)<1,'dock height restored');
        if(rest.backdrop && rest.backdrop!=='none')assert.ok([...opened,...closed].every(f=>f.backdrop&&f.backdrop!=='none'),'backdrop must never be disabled during the morph');
        for(const [frames,from,to,name] of [[opened,rest,opened.at(-1),'open'],[closed,opened.at(-1),rest,'close']]){
            assert.ok(Math.abs(frames[0].alpha-from.alpha)<=.02,`${name}: colour jumped at first frame`);
            assert.ok(Math.abs(frames.at(-1).alpha-to.alpha)<=.02,`${name}: colour did not restore`);
            assert.ok(Math.abs(frames.at(-4).alpha-frames.at(-1).alpha)<=.02,`${name}: tint jumped at finish`);
            assert.ok(Math.abs(frames.at(-4).luma-frames.at(-1).luma)<=15,`${name}: rendered backdrop luminance jumped at finish`);
            const low=Math.min(from.alpha,to.alpha),high=Math.max(from.alpha,to.alpha);
            assert.ok(frames.some(f=>f.alpha>low+.02&&f.alpha<high-.02),`${name}: no intermediate tint`);
            assert.ok(Math.max(...frames.slice(1).map((f,i)=>Math.abs(f.alpha-frames[i].alpha)))<.45,`${name}: alpha jumped between sampled early frames`);
        }
        if(rest.map){
            assert.ok([...opened,...closed].every(f=>f.map===rest.map),'displacement map regenerated while moving');
            assert.ok(opened.at(-1).scales.every(v=>v===0),'fully expanded surface has no distortion');
            assert.deepEqual(closed.at(-1).scales,rest.scales,'collapsed refraction strength restored exactly');
            assert.ok(closed.some(f=>f.scales[0]>0&&f.scales[0]<rest.scales[0]),'refraction strength should ramp back in before completion');
        }
        await page.waitForTimeout(450);
        await page.locator('#nav-menu-top a[href="#notifications"]').tap();
        await page.waitForFunction(()=>location.hash==='#notifications');
        await page.waitForTimeout(700);
        const settled=await sample(page);
        assert.equal(settled.active,'#notifications');
        assert.match(settled.activeBg,/rgba\(0, 0, 0, 0\)|transparent/);
        assert.match(settled.indicatorBg,/rgba\(0, 0, 0, 0\)|transparent/);
        assert.ok(Math.abs(settled.indicatorRect.x-settled.activeRect.x)<2,'pill arrived at actual selected nav item');
        assert.deepEqual(c.errors,[]);
    });
}
