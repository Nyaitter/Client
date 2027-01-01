import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, openNewPostComposer, makePosts } from './support/client-harness.mjs';

const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];

async function changeViewport(page, { height, offsetTop = 0, width = 390, offsetLeft = 0 }) {
    return page.evaluate(metrics => {
        // Android resizes-visual: layout viewport stays the same, while browser
        // keyboard occludes part of the real visual viewport. Preserve the real
        // EventTarget and override only its geometry so actual listeners run.
        const vp = window.visualViewport;
        const before = window.innerHeight;
        for (const [key,value] of Object.entries(metrics)) {
            Object.defineProperty(vp, key, { configurable:true, get:()=>value });
        }
        vp.dispatchEvent(new Event('resize'));
        vp.dispatchEvent(new Event('scroll'));
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve({
            before,after:window.innerHeight,height:vp.height,top:vp.offsetTop,
        }))));
    }, {height,offsetTop,width,offsetLeft});
}
async function metrics(page, panel, anchor, list) {
    return page.evaluate(({panel,anchor,list})=>{
        const p=document.querySelector(panel), a=document.querySelector(anchor), l=p.querySelector(list);
        const rect=el=>el.getBoundingClientRect().toJSON();
        const vp=visualViewport;
        const r=rect(p), ar=rect(a), lr=rect(l);
        return {panel:r,anchor:ar,list:lr,layout:innerHeight,view:{top:vp.offsetTop,left:vp.offsetLeft,width:vp.width,height:vp.height},scroll:l.scrollHeight,client:l.clientHeight,
            focused:document.activeElement?.id,tabHeight:p.firstElementChild.getBoundingClientRect().height,maxHeight:getComputedStyle(p).maxHeight,inlineMax:p.style.maxHeight,inlineHeight:p.style.height,inlineBudget:p.style.getPropertyValue('--anchored-available-height'),computedBudget:getComputedStyle(p).getPropertyValue('--anchored-available-height'),anchorSide:p.style.top,firstHeight:l.querySelector("button")?.offsetHeight};
    },{panel,anchor,list});
}
function checkVisible(info,label) {
    const {panel:p,list:l,view:v,anchor:a}=info;
    assert.ok(p.top>=v.top+6&&p.bottom<=v.top+v.height-6, label+' vertical '+JSON.stringify(info));
    assert.ok(p.left>=v.left+6&&p.right<=v.left+v.width-6, label+' horizontal '+JSON.stringify(info));
    assert.ok(l.height>25 && l.top>=p.top-1 && l.bottom<=p.bottom+1, label+' list must remain usable '+JSON.stringify(info));
    const below=v.top+v.height-a.bottom-8, above=a.top-v.top-8;
    if (below >= p.height+8) assert.ok(p.top>=a.bottom-1,label+' below-first '+JSON.stringify(info));
    if (below < p.height+8 && above >= p.height+8) assert.ok(p.bottom<=a.top+1,label+' above if below insufficient '+JSON.stringify(info));
    if (above > below && above >= info.tabHeight+info.firstHeight+18 && below < p.height)
        assert.ok(p.bottom<=a.top+1,label+' larger available side, not covering trigger '+JSON.stringify(info));
}

for (const engine of engines) {
    test(engine+' composer decoration and emoji panels stay inside the keyboard visual viewport', {timeout:90000},async t=>{
        const c=await openClient({engine,mobile:true,width:390,height:844,posts:makePosts(5),accountSettings:{editor_type:'nyaitter'}});
        t.after(c.close);
        const {page}=c;
        await page.locator('#timeline .post').first().waitFor();
        const modal=await openNewPostComposer(page);
        const input=modal.locator('#post-content');
        await input.fill('装飾テスト');
        const deco=modal.locator('.markdown-decoration-button');
        await deco.waitFor({state:'visible'});
        await input.focus();
        const vv=await changeViewport(page,{height:390});
        assert.equal(vv.before,vv.after,'layout viewport unaffected');
        assert.equal(vv.height,390);
        await deco.click();
        const panel=page.locator('.markdown-syntax-panel:not([hidden])');
        await panel.waitFor();
        const p='.markdown-syntax-panel:not([hidden])',a='#post-modal .markdown-decoration-button',l='.markdown-syntax-list:not([hidden])';
        const initial=await metrics(page,p,a,l);
        t.diagnostic(JSON.stringify({step:'keyboard',...initial}));
        checkVisible(initial,'keyboard/front');
        assert.equal(initial.focused,'post-content');
        // Actual visual viewport pan while keyboard is present and a narrower
        // tab reflow. Panel must track instead of stale click-point placement.
        await changeViewport(page,{height:310,offsetTop:90});
        await panel.waitFor();
        // Reduced motion: changing viewport geometry is not an animation.
        // The real resize/scroll handlers above have already had two frames.
        const resized=await metrics(page,p,a,l);
        t.diagnostic(JSON.stringify({step:'pan',...resized}));
        checkVisible(resized,'keyboard/pan');
        await panel.locator('.markdown-syntax-tab[data-tab="auto"]').click();
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        checkVisible(await metrics(page,p,a,l),'tab switch');
        await panel.locator('.markdown-syntax-tab[data-tab="text"]').click();
        await panel.locator('.markdown-syntax-item').filter({has:page.locator('code')}).first().click();
        await panel.waitFor({state:'hidden'});
        assert.match(await input.evaluate(e=>e.value??e.innerText),/装飾テスト/);
        // Emoji picker also tracks the same visual viewport.
        const emojiButton=modal.locator('.emoji-pic-button');
        await emojiButton.click();
        const picker=modal.locator('#emoji-picker:not(.hidden)');
        await picker.waitFor();
        const ep='#post-modal #emoji-picker:not(.hidden)',ea='#post-modal .emoji-pic-button',el='.emoji-panel-body';
        const firstVisible=await metrics(page,ep,ea,el);
        t.diagnostic(JSON.stringify({step:'emoji first visible',...firstVisible}));
        checkVisible(firstVisible,'emoji first visible');
        await page.waitForTimeout(200);
        const emojiMetrics=await metrics(page,ep,ea,el);
        t.diagnostic(JSON.stringify({step:'emoji',...emojiMetrics}));
        checkVisible(emojiMetrics,'emoji keyboard');
        assert.equal(emojiMetrics.focused,'post-content');
        await changeViewport(page,{height:250,offsetTop:110});
        await page.waitForTimeout(150);
        const smallerEmoji=await metrics(page,ep,ea,el);
        t.diagnostic(JSON.stringify({step:'emoji shrink',...smallerEmoji}));
        checkVisible(smallerEmoji,'emoji resize');
        assert.ok(smallerEmoji.panel.height < emojiMetrics.panel.height,'keyboard must shrink the open picker');
        await changeViewport(page,{height:450,offsetTop:30});
        await page.waitForTimeout(150);
        const largerEmoji=await metrics(page,ep,ea,el);
        t.diagnostic(JSON.stringify({step:'emoji grow',...largerEmoji}));
        checkVisible(largerEmoji,'emoji grow');
        assert.ok(largerEmoji.panel.height > smallerEmoji.panel.height,'picker must grow again as keyboard occlusion recedes');
        await picker.locator('.emoji-panel-item').first().click();
        await picker.waitFor({state:'hidden'});
        // Reopening the same element after another keyboard shift must use
        // the new budget on its first visible frame, not the old 344px height.
        await changeViewport(page,{height:310,offsetTop:90});
        await emojiButton.click();
        await picker.waitFor();
        const reopened=await metrics(page,ep,ea,el);
        t.diagnostic(JSON.stringify({step:'emoji reopened',...reopened}));
        checkVisible(reopened,'emoji reopened first visible');
        assert.ok(reopened.panel.height < largerEmoji.panel.height);
        await picker.locator('.emoji-panel-item').first().click();
        await picker.waitFor({state:'hidden'});
        assert.deepEqual(c.errors,[]);
    });
}

for (const engine of engines) {
    test(engine+' quick composer and desktop composer use the same anchored placement', {timeout:90000},async t=>{
        const c=await openClient({engine,mobile:true,width:390,height:844,posts:makePosts(5),
            transformAsset(file,body){
                if(!/^boot-globals\..+\.js$/.test(file))return body;
                return Buffer.concat([Buffer.from(`(()=>{const add=EventTarget.prototype.addEventListener;
                    EventTarget.prototype.addEventListener=function(type,...args){
                        if(this.id==='left-nav'&&type==='touchmove')window.__viewportDockInputReady=true;
                        return add.call(this,type,...args);
                    };})();`),body]);
            }});
        t.after(c.close);
        const {page}=c;
        await page.locator('#timeline .post').first().waitFor();
        await page.waitForFunction(()=>window.__viewportDockInputReady);
        await page.evaluate(async ()=>{
            const target=document.querySelector('#left-nav .nav-item');
            const r=target.getBoundingClientRect(),x=r.left+r.width*.5,y=r.top+r.height*.5;
            const touch=(x,y)=>({identifier:7,clientX:x,clientY:y,target});
            const send=(type,touches,changed)=>{
                const ev=new Event(type,{bubbles:true,cancelable:true});
                Object.defineProperties(ev,{touches:{value:touches},changedTouches:{value:changed}});
                target.dispatchEvent(ev);
            };
            const first=touch(x,y);send('touchstart',[first],[first]);
            for(let i=1;i<=4;i++){
                const finger=touch(x,y-88*i/4);send('touchmove',[finger],[finger]);
                await new Promise(r=>setTimeout(r,12));
            }
            send('touchend',[],[touch(x,y-88)]);
        });
        const quick=page.locator('.modern-dock-composer');
        await quick.waitFor();
        await quick.locator('#post-content').fill('quick');
        await changeViewport(page,{height:390});
        await page.waitForTimeout(150);
        const p='.markdown-syntax-panel:not([hidden])',a='.modern-dock-composer .markdown-decoration-button',l='.markdown-syntax-list:not([hidden])';
        await page.locator(a).click();
        await page.locator(p).waitFor();
        const info=await metrics(page,p,a,l);
        t.diagnostic(JSON.stringify({step:'quick',...info}));
        checkVisible(info,'quick keyboard');
        await page.locator(a).click();
        await page.locator(p).waitFor({state:'hidden'});
        const ep='.modern-dock-composer #emoji-picker:not(.hidden)',ea='.modern-dock-composer .emoji-pic-button',el='.emoji-panel-body';
        await page.locator(ea).click();
        await page.locator(ep).waitFor();
        await page.waitForTimeout(150);
        checkVisible(await metrics(page,ep,ea,el),'quick emoji keyboard');
        await page.locator(ep+' .emoji-panel-item').first().click();
        await page.locator(ep).waitFor({state:'hidden'});
        assert.deepEqual(c.errors,[]);
        await c.close();

        const d=await openClient({engine,mobile:false,width:1280,height:1220,posts:makePosts(5)});
        t.after(d.close);
        const modal=await openNewPostComposer(d.page);
        await modal.locator('#post-content').fill('desktop');
        const da='#post-modal .markdown-decoration-button';
        await d.page.locator(da).click();
        await d.page.locator(p).waitFor();
        const desktop=await metrics(d.page,p,da,l);
        t.diagnostic(JSON.stringify({step:'desktop',...desktop}));
        checkVisible(desktop,'desktop');
        assert.ok(desktop.panel.top>=desktop.anchor.bottom,'desktop below-first when room is available');
        await d.page.keyboard.press('Escape');
        await d.page.locator(p).waitFor({state:'hidden'});
        assert.deepEqual(d.errors,[]);
    });
}
