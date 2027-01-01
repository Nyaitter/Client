import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient,openNewPostComposer,makePosts} from './support/client-harness.mjs';

for(const engine of ['chromium','webkit']) for(const mobile of [true,false]) test(engine+' composer tools preserve dismissed editor focus and text selection ('+(mobile?'mobile':'desktop')+')',{
    skip:!process.env.NYAITTER_BROWSER_DEPS||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH),timeout:90000,
},async t=>{
    const c=await openClient({engine,mobile,width:mobile?390:1280,height:844,posts:makePosts(4)});
    t.after(c.close);
    const page=c.page;await page.locator('#timeline .post').first().waitFor();
    const modal=await openNewPostComposer(page);
    const input=modal.locator('#post-content');
    const deco=modal.locator('.markdown-decoration-button');
    await deco.waitFor();
    await input.fill('alpha beta gamma');
    await input.evaluate(el=>{
        const range=document.createRange();
        const iter=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        const n=iter.nextNode();range.setStart(n,6);range.setEnd(n,10);
        const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
    });
    // A dismissed software keyboard must not reappear when previewing a decoration.
    await page.evaluate(()=>{document.activeElement.blur();window._focusEvents=[];document.addEventListener('focusin',e=>window._focusEvents.push(e.target.id||e.target.className));});
    if(mobile)await deco.tap();else await deco.focus().then(()=>page.keyboard.press('Enter'));
    const panel=page.locator('.markdown-syntax-panel:not([hidden])');
    await panel.waitFor();
    const bold=panel.locator('[data-syntax="bold"]');
    if(mobile) {
        const r=await bold.boundingBox();
        await bold.evaluate(el=>el.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch',bubbles:true,cancelable:true})));
        await page.waitForTimeout(500);
        await bold.evaluate(el=>el.dispatchEvent(new PointerEvent('pointerup',{pointerType:'touch',bubbles:true,cancelable:true})));
    } else {
        await bold.hover();await page.waitForTimeout(100);
        await panel.locator('.markdown-syntax-tab[data-tab="text"]').hover();
    }
    assert.equal(await input.evaluate(e=>document.activeElement===e),false);
    assert.equal(await page.evaluate(()=>window._focusEvents.includes('post-content')),false,'decoration preview must not focus editor');
    assert.match(await input.evaluate(e=>e.innerText),/alpha beta gamma/);
    if(mobile)await panel.locator('.markdown-syntax-tab[data-tab="text"]').tap();
    if(mobile)await bold.tap();
    else {await bold.focus();await page.keyboard.press('Enter');}
    await panel.waitFor({state:'hidden'});
    assert.equal(await input.evaluate(e=>document.activeElement===e),false);
    assert.match(await input.evaluate(e=>e.innerText),/alpha \*\*beta\*\* gamma/);
    if(!mobile)assert.equal(await deco.evaluate(e=>document.activeElement===e),true);
    const preview=modal.locator('.markdown-preview-button');
    await preview.click();await preview.click();
    assert.equal(await input.evaluate(e=>document.activeElement===e),false,'preview toggle must not focus');
    const lock=modal.locator('.post-lock-button');
    await lock.click();
    assert.equal(await input.evaluate(e=>document.activeElement===e),false);
    assert.equal(await page.evaluate(()=>window._focusEvents.includes('post-content')),false);
    await input.click();
    assert.equal(await input.evaluate(e=>document.activeElement===e),true,'direct editing still acquires focus');
});

for(const engine of ['chromium','webkit']) test(engine+' quick post focuses on opening gesture but never during draft/tool completion or keyboard-dismissed promotion',{
    skip:!process.env.NYAITTER_BROWSER_DEPS||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH),timeout:90000,
},async t=>{
    const c=await openClient({engine,mobile:true,width:390,height:844,posts:makePosts(4),
        transformAsset(file,body) {
            if(!/^boot-globals\..+\.js$/.test(file)) return body;
            return Buffer.concat([Buffer.from(`(() => {
                const add=EventTarget.prototype.addEventListener;
                EventTarget.prototype.addEventListener=function(type,...args){
                    if(this.id==='left-nav'&&type==='pointerdown'&&args[1]?.capture)window.__focusDockWarm=true;
                    return add.call(this,type,...args);
                };
            })();`),body]);
        }});

    t.after(c.close);
    const {page,context}=c;
    await page.locator('#timeline .post').first().waitFor();
    // This assertion is the warm-controller synchronous focus contract.
    // The eager-listener cold path has its own browser tests.
    await page.waitForFunction(()=>window.__focusDockWarm===true);
    // Real Chromium input is sent through CDP. WPE lacks that interface, so
    // the same registered touch listeners are exercised with touch events.
    const swipe=async (selector, { modalHistoryInterruption = false } = {})=>{
        if(engine==='chromium'){
            const rect=await page.locator(selector).boundingBox();
            const x=Math.round(rect.x+rect.width/2),y=Math.round(rect.y+rect.height*.5);
            const cdp=await context.newCDPSession(page);
            try {
                await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:7}]});
                for(let i=1;i<=4;i++) {
                    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*25,id:7}]});
                    if(i===1 && modalHistoryInterruption)
                        await page.evaluate(async()=>{await window._modalBackReady; await window._releaseModalBack();});
                }
                await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
            } finally {await cdp.detach();}
        } else {
            await page.evaluate(async ({selector,modalHistoryInterruption})=>{
                const host=document.querySelector(selector),r=host.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
                const fire=(type,dy)=>{
                    const touch={identifier:7,clientX:x,clientY:y+dy,target:host};
                    const event=new Event(type,{bubbles:true,cancelable:true});
                    Object.defineProperties(event,{touches:{value:type==='touchend'?[]:[touch]},changedTouches:{value:[touch]}});
                    host.dispatchEvent(event);
                };
                fire('touchstart',0);fire('touchmove',-35);
                if(modalHistoryInterruption) {await window._modalBackReady; await window._releaseModalBack();}
                fire('touchmove',-100);fire('touchend',-100);
            },{selector,modalHistoryInterruption});
        }
    };
    await page.evaluate(()=>{
        window._quickFocus=[];
        document.addEventListener('focusin',event=>{
            if(event.target.id==='post-content')window._quickFocus.push({focused:event.target.id,activation:navigator.userActivation?.isActive,visible:!!event.target.getClientRects().length});
        });
        document.querySelector('#left-nav').addEventListener('touchend',()=>{
            window._quickSyncFocus=document.activeElement?.id;
            if (window._quickStartedComposition || window._quickSyncFocus!=='post-content')return;
            window._quickStartedComposition=true;
            const input=document.activeElement;
            input.dispatchEvent(new CompositionEvent('compositionstart',{data:''}));
            input.textContent='にゃ';
            getSelection().collapse(input,input.childNodes.length);
            input.dispatchEvent(new InputEvent('input',{inputType:'insertCompositionText',data:'にゃ',isComposing:true,bubbles:true}));
        });
    });
    await swipe('#nav-menu-top a[href="#"]');
    const quick=page.locator('.modern-dock-composer');
    await quick.waitFor();
    let input=quick.locator('#post-content');
    await input.waitFor();
    assert.equal(await page.evaluate(()=>window._quickSyncFocus),'post-content','editor is focused in the opening gesture, not a later async callback');
    assert.equal(await input.evaluate(e=>document.activeElement===e),true);
    assert.ok(await page.evaluate(()=>window._quickFocus.at(-1).visible));
    // Let an early native composition finish before the optional rich editor
    // initializes. Dismiss focus while the remaining setup is outstanding.
    assert.equal(await input.evaluate(e=>e.textContent),'にゃ');
    await input.evaluate(e=>{
        e.dispatchEvent(new CompositionEvent('compositionend',{data:'にゃ'}));
        e.blur();
    });
    await quick.locator('.markdown-decoration-button').waitFor();
    await page.waitForTimeout(1600);
    assert.equal(await input.evaluate(e=>document.activeElement===e),false);
    assert.equal(await input.evaluate(e=>e.textContent),'にゃ');
    const focusCount=await page.evaluate(()=>window._quickFocus.length);
    await quick.locator('.markdown-decoration-button').tap();
    const panel=page.locator('.markdown-syntax-panel:not([hidden])');await panel.waitFor();
    await quick.locator('.markdown-decoration-button').tap();await panel.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window._quickFocus.length),focusCount);
    await swipe('.modern-dock-composer-grab');
    const modal=page.locator('#post-modal:not(.hidden)');await modal.waitFor();
    input=modal.locator('#post-content');
    assert.equal(await input.evaluate(e=>document.activeElement===e),false,'promotion while dismissed must not restart keyboard');
    // ModalHistory removes a same-URL entry asynchronously after close.
    // Force the real history traversal to land during the first new swipe,
    // rather than accidentally testing only the after-popstate timing.
    await page.evaluate(()=>{
        const originalBack=history.back;
        const href=location.href;
        window._modalBackReady=new Promise(resolve=>{
            history.back=function(){
                history.back=originalBack;
                window._releaseModalBack=()=>new Promise(done=>{
                    const before=history.state?.nyaitterModalToken;
                    window.addEventListener('popstate',()=>{
                        window._modalBackEvidence={sameHref:location.href===href,before,after:history.state?.nyaitterModalToken,
                            dragging:document.documentElement.classList.contains('modern-dock-dragging')};
                        done();
                    },{once:true});
                    originalBack.call(history);
                });
                resolve();
            };
        });
    });
    await modal.locator('.modal-close-btn').click();
    await modal.waitFor({state:'hidden'});
    await swipe('#nav-menu-top a[href="#"]',{modalHistoryInterruption:true});
    const modalBack=await page.evaluate(()=>window._modalBackEvidence);
    assert.ok(modalBack?.sameHref&&modalBack.before!==modalBack.after&&modalBack.dragging,
        `actual same-screen history cleanup interrupted the accepted swipe: ${JSON.stringify(modalBack)}`);
    await quick.waitFor();
    assert.equal(await quick.locator('#post-content').evaluate(e=>document.activeElement===e),true,'reopening is a fresh writing intent');
    // Reverse during the close morph before the old async close can
    // release the form. Reuse the same connected editor and listeners.
    const reversal=await page.evaluate(()=>{
        const nav=document.querySelector('#left-nav'),old=nav.querySelector('#post-content');
        old.textContent='retained quick text';
        old.dispatchEvent(new Event('input',{bubbles:true}));
        nav.querySelector('.modern-dock-composer .modal-close-btn').click();
        const r=nav.getBoundingClientRect(),x=r.left+r.width/2,y=r.bottom-5;
        for(const [type,dy] of [['touchstart',0],['touchmove',-40],['touchmove',-100],['touchend',-100]]){
            const touch={identifier:9,clientX:x,clientY:y+dy,target:nav};
            const ev=new Event(type,{bubbles:true,cancelable:true});
            Object.defineProperties(ev,{touches:{value:type==='touchend'?[]:[touch]},changedTouches:{value:[touch]}});
            nav.dispatchEvent(ev);
        }
        return {same:nav.querySelector('#post-content')===old,text:old.textContent,focused:document.activeElement===old};
    });
    assert.deepEqual(reversal,{same:true,text:'retained quick text',focused:true});
    await quick.locator('.markdown-decoration-button').waitFor();
    await quick.locator('.modal-close-btn').click();
    await quick.waitFor({state:'hidden'});
    assert.notEqual(await page.evaluate(()=>document.activeElement?.id),'post-content');
    assert.deepEqual(c.errors,[]);
});
