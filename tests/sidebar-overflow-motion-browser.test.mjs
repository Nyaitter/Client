import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const engines=['chromium','webkit'];
for(const engine of engines) for(const mobile of [true,false]) for(const reducedMotion of ['no-preference','reduce']){
    test(`${engine} ${mobile?'drawer':'desktop'} More ${reducedMotion} opens/closes toward anchor and supports reversal`,{
        timeout:90000,
        skip:!process.env.NYAITTER_BROWSER_DEPS||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH),
    },async t=>{
        const c=await openClient({engine,mobile,width:mobile?390:1280,height:mobile?844:800,reducedMotion,
            theme:mobile?'dark':'light',posts:makePosts(5)});
        t.after(c.close);
        const {page}=c;
        await page.locator('#timeline .post').first().waitFor();
        if(mobile){
            await page.locator('#page-header > #account-button').click();
            await page.locator('#mobile-sidebar-overlay .mobile-sidebar-panel').waitFor();
            await page.locator('#mobile-sidebar-overlay .mobile-sidebar-panel').evaluate(async el=>{
                await Promise.allSettled(el.getAnimations().map(animation=>animation.finished));
            });
        }
        const scope=mobile?'#mobile-sidebar-overlay':'#left-nav';
        const selector=mobile?'#mobile-nav-overflow-panel':'#nav-overflow-panel';
        const toggle=page.locator(scope+' .nav-overflow-toggle');
        const panel=page.locator(selector);
        await toggle.waitFor();
        // Wait for the startup layout's deferred menu assembly to settle,
        // including a resize/recommendation refresh of desktop navigation.
        await page.evaluate(scope=>new Promise((resolve,reject)=>{
            const menu=document.querySelector(scope+' .nav-overflow-toggle').closest('nav')||document.querySelector(scope);
            let timer,deadline;
            const cleanup=()=>{observer.disconnect();clearTimeout(timer);clearTimeout(deadline);};
            const finish=()=>{cleanup();resolve();};
            const observer=new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(finish,300);});
            observer.observe(menu,{childList:true,subtree:true});
            timer=setTimeout(finish,300);
            deadline=setTimeout(()=>{cleanup();reject(new Error('Sidebar startup did not settle'));},2500);
        }),scope);
        await toggle.focus();
        // Pause only More's actual WAAPI effect on creation. A software
        // renderer can skip frames while the test protocol is scheduling a
        // sample. Seek deterministic painted poses rather than sleeping.
        await page.evaluate(()=>{
            window._moreFocusTrace=[];
            for(const type of ['focusin','focusout','keydown','pointerdown'])document.addEventListener(type,e=>{
                window._moreFocusTrace.push({type,key:e.key,target:e.target?.className,active:document.activeElement?.className,
                    related:e.relatedTarget?.className});
            },true);
            const original=Element.prototype.animate;
            Element.prototype.animate=function(...args){
                const a=original.apply(this,args);
                if(this.classList.contains('nav-overflow-panel')){
                    a.pause();a.currentTime=0;
                    this._testMoreMotion=a;
                }
                return a;
            };
        });
        await toggle.press('Enter');
        await panel.waitFor({state:'visible'});
        const measure=ms=>panel.evaluate((el,ms)=>{
            const a=el._testMoreMotion;
            if(a && a.playState!=='idle' && ms!==null)a.currentTime=ms;
            const s=getComputedStyle(el),r=el.getBoundingClientRect();
            const owner=document.querySelector('[aria-controls="'+el.id+'"]');
            const t=owner.getBoundingClientRect(),[ox,oy]=s.transformOrigin.split(' ').map(parseFloat);
            return {animations:a&&a.playState!=='idle'?1:0,opacity:Number(s.opacity),transform:s.transform,
                rect:r.toJSON(),viewport:{width:innerWidth,height:innerHeight},origin:{x:ox,y:oy},
                trigger:t.toJSON(),expanded:owner.getAttribute('aria-expanded'),inert:el.inert,
                hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
                focusInside:el.contains(document.activeElement),triggerFocused:owner===document.activeElement};
        },ms);
        if(reducedMotion==='reduce'){
            const opened=await measure(null);
            assert.equal(opened.animations,0);assert.equal(opened.opacity,1);
            assert.ok(opened.focusInside&&opened.hit);
            await page.keyboard.press('Escape');
            await panel.waitFor({state:'hidden'});
            assert.equal(await toggle.getAttribute('aria-expanded'),'false');
            assert.ok(await toggle.evaluate(b=>b===document.activeElement),JSON.stringify(await page.evaluate(()=>window._moreFocusTrace)));
            if(!mobile){
                await toggle.evaluate(b=>window._beforeMoreResize=b);
                await page.setViewportSize({width:1280,height:760});
                await page.waitForFunction(()=>document.querySelector('#left-nav .nav-overflow-toggle')!==window._beforeMoreResize);
                assert.ok(await toggle.evaluate(b=>b===document.activeElement), 'focus remains on the reconstructed More toggle '+JSON.stringify(await page.evaluate(()=>window._moreFocusTrace)));
            }
            return;
        }
        const start=await measure(0),mid=await measure(64),nearEnd=await measure(179);
        assert.equal(start.animations,1);assert.equal(start.opacity,0);
        assert.ok(mid.opacity>0&&mid.opacity<1&&nearEnd.opacity>.99,JSON.stringify({start,mid,nearEnd}));
        assert.ok(nearEnd.rect.width>start.rect.width+5);
        assert.ok(mid.focusInside&&nearEnd.hit);
        const anchorX=nearEnd.rect.x+nearEnd.origin.x,anchorY=nearEnd.rect.y+nearEnd.origin.y;
        assert.ok(anchorX>=nearEnd.trigger.left-5&&anchorX<=nearEnd.trigger.right+5);
        assert.ok(Math.abs(anchorY-nearEnd.trigger.top)<20||Math.abs(anchorY-nearEnd.trigger.bottom)<20||
            anchorY>=nearEnd.trigger.top&&anchorY<=nearEnd.trigger.bottom, JSON.stringify(nearEnd));
        for(const frame of [start,mid,nearEnd]){
            assert.ok(frame.rect.top>=0&&frame.rect.left>=0&&frame.rect.right<=frame.viewport.width+1&&frame.rect.bottom<=frame.viewport.height+1,JSON.stringify(frame));
        }
        // Escape during entry. Restore focus immediately, but keep the
        // visual frame until its exit finishes.
        await measure(55);
        const beforeClose=await measure(null);
        await page.keyboard.press('Escape');
        const closeStart=await measure(0),closeMid=await measure(65);
        assert.equal(closeStart.expanded,'false');
        assert.ok(closeStart.inert&&closeStart.triggerFocused&&!closeStart.hit,JSON.stringify({closeStart,focus:await page.evaluate(()=>window._moreFocusTrace)}));
        assert.ok(Math.abs(closeStart.opacity-beforeClose.opacity)<.01);
        assert.ok(Math.abs(closeStart.rect.width-beforeClose.rect.width)<.5);
        assert.ok(closeMid.opacity<closeStart.opacity&&closeMid.opacity>0);
        // Reverse the close without remounting or flashing.
        await page.keyboard.press('Enter');
        const reopened=await measure(0);
        assert.equal(reopened.expanded,'true');
        assert.ok(!reopened.inert&&reopened.focusInside);
        assert.ok(Math.abs(reopened.opacity-closeMid.opacity)<.01);
        assert.ok(Math.abs(reopened.rect.width-closeMid.rect.width)<.5);
        await panel.evaluate(el=>{el._testMoreMotion.finish();});
        await page.waitForFunction(s=>document.querySelector(s)._testMoreMotion.playState==='idle',selector);
        const final=await measure(null);
        assert.equal(final.opacity,1);
        assert.equal(final.transform,'none');
        // Outside click also exits, with noninteractive fading panel.
        await page.evaluate(s=>{
            const target=document.querySelector(s).parentElement;
            target.dispatchEvent(new MouseEvent('click',{bubbles:true}));
        },mobile?'#mobile-sidebar-overlay .mobile-sidebar-logo':'#left-nav .nav-logo-img');
        assert.equal(await toggle.getAttribute('aria-expanded'),'false');
        const closing=await measure(70);
        assert.ok(closing.opacity>0&&closing.opacity<1&&closing.inert);
        await panel.evaluate(el=>{el._testMoreMotion.finish();});
        await panel.waitFor({state:'hidden'});
        assert.equal(await panel.evaluate(el=>el.classList.contains('nav-overflow-panel-detached')),false);
        t.diagnostic(JSON.stringify({start:start.rect,mid:mid.rect,end:final.rect,closeStart:closeStart.opacity,reopen:reopened.opacity}));
        assert.deepEqual(c.errors,[]);
    });
}
