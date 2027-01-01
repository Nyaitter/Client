import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const deps=process.env.NYAITTER_BROWSER_DEPS;
const engines=['chromium', ...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])];
const themes=['dark','light'];

async function fixture(t, engine, theme, {mobile,width}){
    const c=await openClient({engine,theme,mobile,width,height:844,posts:makePosts(3),reducedMotion:'no-preference',
        accountSettings:{color_theme:'custom',custom_colors:{dark_background_color:'#000000',dark_surface_color:'#1c1d21',light_background_color:'#ffffff',light_surface_color:'#ffffff',primary_color:'#84d7c7'}}});
    t.after(c.close);
    await c.page.locator('#timeline .post').first().waitFor();
    const nav=c.page.locator('#nav-menu-top > a.nav-item[href="#notifications"]');
    await nav.waitFor();
    return {...c,nav};
}

async function sample(nav) {
    return nav.evaluate(el=>{
       const cs=getComputedStyle(el);
       const ctx=document.createElement('canvas').getContext('2d');ctx.canvas.width=ctx.canvas.height=1;
       ctx.clearRect(0,0,1,1);ctx.fillStyle=cs.backgroundColor;ctx.fillRect(0,0,1,1);
       const color=Array.from(ctx.getImageData(0,0,1,1).data);
       const html=document.documentElement;
       return {rgba:color,css:cs.backgroundColor,radius:cs.borderRadius,focus:el.matches(':focus-visible'),
         hovered:el.matches(':hover'),pressed:el.matches(':active'),active:el.classList.contains('active'),
         current:document.querySelector('#nav-menu-top > a.nav-item.active')?.getAttribute('href'),
         pointerFine:matchMedia('(pointer:fine)').matches, hoverCapable:matchMedia('(hover:hover)').matches,
         theme:html.dataset.theme};
    });
}

for(const engine of engines) for(const theme of themes) {
    test(`${engine} ${theme} narrow dock fine mouse hover and press never display solid tile; desktop sidebar keeps hover`,{skip:!deps,timeout:45000},async t=>{
        const c=await fixture(t,engine,theme,{mobile:false,width:390});
        assert.equal((await sample(c.nav)).current,'#');
        await c.nav.hover();
        await c.page.waitForTimeout(320);
        const hover=await sample(c.nav);
        const box=await c.nav.boundingBox();
        await c.page.mouse.down();
        await c.page.waitForTimeout(230);
        const press=await sample(c.nav);
        // Move outside first, so release doesn't select a page.
        await c.page.mouse.move(box.x,box.y-65);
        await c.page.mouse.up();
        t.diagnostic(JSON.stringify({engine,theme,hover,press}));
        assert.ok(hover.hovered&&hover.pointerFine&&hover.hoverCapable,'actual fine-pointer hover');
        assert.ok(press.pressed,'actual mouse press before route activation');
        assert.equal(hover.current,'#');assert.equal(press.current,'#');
        assert.equal(hover.active,false);assert.equal(press.active,false);
        assert.ok(hover.rgba[3]<64,'fine-pointer hover should be translucent or clear');
        assert.ok(press.rgba[3]<64,'pressed item should not have an opaque tile');
        assert.equal(hover.radius,'9999px','hover uses the shared glass pill shape');
        await c.page.setViewportSize({width:1280,height:844});
        await c.nav.hover();
        await c.nav.evaluate(async el => {
            const settle = async () => {
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                await Promise.allSettled(el.getAnimations().filter(animation =>
                    animation.transitionProperty === 'background-color').map(animation => animation.finished));
            };
            let timer;
            try {
                await Promise.race([settle(), new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error('Desktop hover did not settle')), 2500);
                })]);
            } finally { clearTimeout(timer); }
        });
        const desktop=await sample(c.nav);
        t.diagnostic(JSON.stringify({desktop}));
        assert.ok(desktop.hovered&&desktop.rgba[3]>=200,'desktop sidebar retains existing hover feedback');
        assert.deepEqual(c.errors,[]);
    });
}

for(const theme of themes) {
    test(`Chromium ${theme} real touch down and sticky hover before route keep the glass tile clear`,{skip:!deps,timeout:45000},async t=>{
        const c=await fixture(t,'chromium',theme,{mobile:true,width:390});
        const box=await c.nav.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
        const cdp=await c.context.newCDPSession(c.page);
        t.after(()=>cdp.detach().catch(()=>{}));
        // Pause only navigation for a fixture observation. The real touch
        // lifecycle still drives the browser's :active/:hover pseudo-states.
        await c.page.evaluate(()=>{
            window.__navTouchEvents=[];
            const target=document.querySelector('#nav-menu-top > a[href="#notifications"]');
            for(const type of ['touchstart','touchend'])target.addEventListener(type,event=>{window.__navTouchEvents.push([event.type,event.isTrusted]);},{passive:true});
            window.__holdNavClick = event=>{
               if(!event.target.closest('#nav-menu-top > a[href="#notifications"]'))return;
               event.preventDefault();event.stopImmediatePropagation();
            };
            document.addEventListener('click',window.__holdNavClick,true);
        });
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        await c.page.waitForTimeout(260);
        const down=await sample(c.nav);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await c.page.waitForTimeout(320);
        const sticky=await sample(c.nav);
        t.diagnostic(JSON.stringify({theme,down,sticky}));
        assert.equal(down.pointerFine,false);assert.equal(sticky.hoverCapable,false);
        assert.equal(down.current,'#');assert.equal(sticky.current,'#');
        assert.equal(down.active,false);assert.equal(sticky.active,false);
        assert.deepEqual(await c.page.evaluate(()=>window.__navTouchEvents),[['touchstart',true],['touchend',true]],'actual trusted touch lifecycle');
        assert.ok(down.pressed||sticky.hovered, 'actual touch pseudo-states observed');
        assert.equal(down.rgba[3],0,'touch press must not paint a separate rectangle');
        assert.equal(sticky.rgba[3],0,'retained touch hover must not paint a separate rectangle');
        await c.page.evaluate(()=>document.removeEventListener('click',window.__holdNavClick,true));
        await c.nav.tap();
        await c.page.waitForFunction(()=>location.hash==='#notifications'
            && document.querySelector('#nav-menu-top > a.nav-item.active')?.getAttribute('href')==='#notifications');
        const active=await sample(c.nav);
        assert.equal(active.current,'#notifications');
        assert.equal(active.rgba[3],0);
        assert.deepEqual(c.errors,[]);
    });
}

if(engines.includes('webkit')) for(const theme of themes) {
    test(`WebKit ${theme} trusted touchscreen tap before route has no sticky tile`,{skip:!deps,timeout:45000},async t=>{
        const c=await fixture(t,'webkit',theme,{mobile:true,width:390});
        await c.page.evaluate(()=>{
            const target=document.querySelector('#nav-menu-top > a[href="#notifications"]');
            window.__mobileTapEvents=[];
            for(const type of ['touchstart','touchend'])target.addEventListener(type,event=>{
                const cs=getComputedStyle(target);
                window.__mobileTapEvents.push({type:event.type,trusted:event.isTrusted,background:cs.backgroundColor});
            },{passive:true});
            window.__holdNavClick=event=>{
                if(!event.target.closest('#nav-menu-top > a[href="#notifications"]'))return;
                event.preventDefault();event.stopImmediatePropagation();
            };
            document.addEventListener('click',window.__holdNavClick,true);
        });
        await c.nav.tap();
        await c.page.waitForTimeout(350);
        const events=await c.page.evaluate(()=>window.__mobileTapEvents);
        const sticky=await sample(c.nav);
        t.diagnostic(JSON.stringify({theme,events,sticky}));
        assert.deepEqual(events.map(event=>[event.type,event.trusted]),[['touchstart',true],['touchend',true]]);
        assert.equal(sticky.pointerFine,false);assert.equal(sticky.hoverCapable,false);
        assert.equal(sticky.current,'#');assert.equal(sticky.active,false);assert.equal(sticky.rgba[3],0);
        await c.page.evaluate(()=>document.removeEventListener('click',window.__holdNavClick,true));
        await c.nav.tap();
        await c.page.waitForFunction(()=>location.hash==='#notifications'
            && document.querySelector('#nav-menu-top > a.nav-item.active')?.getAttribute('href')==='#notifications');
        assert.equal((await sample(c.nav)).rgba[3],0);
        assert.deepEqual(c.errors,[]);
    });
}
