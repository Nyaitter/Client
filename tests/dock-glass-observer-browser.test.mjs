import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

for(const engine of ['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])]) test(engine+' glass only watches its dock, not unrelated timeline descendants',{timeout:60000},async t=>{
    const c=await openClient({engine,mobile:true,width:360,height:726,posts:makePosts(20),reducedMotion:'no-preference'});
    t.after(c.close);
    const {page}=c;
    await page.locator('#timeline .post').first().waitFor();
    const result=await page.evaluate(async()=>{
        const nav=document.getElementById('left-nav'),map=nav.dataset.modernGlass||null;
        const supported=CSS.supports('backdrop-filter','url(#probe)')&&!CSS.supports('-webkit-backdrop-filter','url(#probe)');
        const original=Element.prototype.querySelectorAll;
        let scans=0;
        Element.prototype.querySelectorAll=function(selector,...args){
            if(selector==='#left-nav')scans++;
            return original.call(this,selector,...args);
        };
        const added=[];
        try{
            const timeline=document.getElementById('timeline'),fragment=document.createDocumentFragment();
            for(let i=0;i<500;i++){
                const el=document.createElement('div');el.hidden=true;
                const child=document.createElement('span');el.append(child);
                added.push(el);fragment.append(el);
            }
            timeline.append(fragment);
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            return {scans,supported,map,mapAfter:nav.dataset.modernGlass||null,backdrop:getComputedStyle(nav).backdropFilter||getComputedStyle(nav).webkitBackdropFilter};
        }finally{
            for(const el of added)el.remove();
            Element.prototype.querySelectorAll=original;
        }
    });
    t.diagnostic(JSON.stringify(result));
    assert.equal(result.scans,0,'non-dock subtree mutations must not trigger a dock search');
    assert.equal(result.mapAfter,result.map);
    assert.equal(Boolean(result.map),result.supported,'first mounted dock has its expected refraction/fallback');
    if(result.supported){
        // Move the intact real dock under a new ancestor; then replace it
        // with a new shell node and restore the original. A narrow watcher
        // must follow ancestry and dispose the old SVG filter.
        await page.evaluate(()=>{
            const nav=document.getElementById('left-nav'),parent=nav.parentElement;
            const wrapper=document.createElement('div');
            window.__glassOriginal={nav,parent,after:nav.nextSibling,wrapper};
            parent.insertBefore(wrapper,nav);wrapper.append(nav);
        });
        await page.waitForFunction(()=>!!document.getElementById('left-nav')?.dataset.modernGlass);
        await page.evaluate(()=>{
            const {nav,wrapper}=window.__glassOriginal;
            const clone=nav.cloneNode(true);
            delete clone.dataset.modernGlass;delete clone.dataset.modernGlassSize;
            clone.style.backdropFilter='';clone.style.webkitBackdropFilter='';
            window.__oldGlassId=nav.dataset.modernGlass;
            nav.replaceWith(clone);window.__glassClone=clone;
        });
        await page.waitForFunction(()=>!!window.__glassClone.dataset.modernGlass&&!document.getElementById(window.__oldGlassId));
        await page.evaluate(()=>{
            const {nav,parent,after,wrapper}=window.__glassOriginal;
            window.__cloneGlassId=window.__glassClone.dataset.modernGlass;
            parent.insertBefore(nav,after);wrapper.remove();
        });
        await page.waitForFunction(()=>!!document.getElementById('left-nav').dataset.modernGlass&&!document.getElementById(window.__cloneGlassId));
        if(engine==='chromium'){
            const cdp=await c.context.newCDPSession(page);
            try{
                await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
                await page.waitForFunction(()=>!document.getElementById('left-nav').dataset.modernGlass&&!document.documentElement.hasAttribute('data-modern-glass-refraction'));
                await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'no-preference'}]});
                await page.waitForFunction(()=>!!document.getElementById('left-nav').dataset.modernGlass&&document.documentElement.hasAttribute('data-modern-glass-refraction'));
            }finally{await cdp.detach();}
        }
    }
    const navHit=await page.locator('#nav-menu-top > a[href="#explore"]').evaluate(a=>{
        const r=a.getBoundingClientRect();
        return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('a.nav-item')===a;
    });
    assert.equal(navHit,true);
    await page.locator('#nav-menu-top > a[href="#explore"]').tap();
    await page.locator('#explore-screen:not(.hidden)').waitFor();
    assert.deepEqual(c.errors,[]);
});
