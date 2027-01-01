import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

for (const engine of ['chromium','webkit']) test(engine+' settings palette reveal keeps the newest transition until it settles', {
    skip:!process.env.NYAITTER_BROWSER_DEPS||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH), timeout:45000,
}, async t=>{
    const c=await openClient({engine,mobile:true,width:390,height:844,initialHash:'#settings',theme:'dark',posts:makePosts(1),reducedMotion:'no-preference'});
    t.after(c.close);
    await c.page.locator('#settings-search-input').waitFor();
    const result=await c.page.evaluate(async()=>{
        if(!document.startViewTransition) return {unsupported:true};
        const transitions=[];
        const native=document.startViewTransition.bind(document);
        document.startViewTransition=(...args)=>{const tr=native(...args);transitions.push(tr);tr.ready.catch(()=>{});return tr};
        const selector=document.querySelector('#setting-color-theme');
        const choose=value=>{selector.value=value;selector.dispatchEvent(new Event('change',{bubbles:true}))};
        choose('nyax');
        await transitions[0].ready;
        choose('custom');
        await transitions[1].ready;
        await transitions[0].finished;
        const root=document.documentElement;
        const latestActive=root.classList.contains('modern-vt-root');
        await transitions[1].finished;
        return {latestActive,clean:!root.classList.contains('modern-vt-root'),selected:selector.value,custom:!document.querySelector('#settings-custom-colors').hidden};
    });
    if(result.unsupported){t.skip('native View Transitions API unavailable');return}
    assert.deepEqual(result,{latestActive:true,clean:true,selected:'custom',custom:true});
    await c.page.emulateMedia({reducedMotion:'reduce'});
    const reduced=await c.page.evaluate(()=>{const el=document.querySelector('#setting-color-theme');el.value='nyaitter';el.dispatchEvent(new Event('change',{bubbles:true}));return {active:document.documentElement.classList.contains('modern-vt-root'),custom:!document.querySelector('#settings-custom-colors').hidden}});
    assert.deepEqual(reduced,{active:false,custom:false});
    // Reduced motion must not *create* a transition on an unstyled element:
    // doing so leaves anchored menu geometry stale on WebKit during pinch/IME.
    const widths=[];
    for(const pref of ['reduce','no-preference','reduce']) {
        await c.page.emulateMedia({reducedMotion:pref});
        widths.push(await c.page.evaluate(()=>{
            const el=document.createElement('div');
            Object.assign(el.style,{width:'32px',position:'fixed',height:'1px',pointerEvents:'none'});
            document.body.append(el);
            const before=el.offsetWidth;
            el.style.width='67px';
            const after=el.offsetWidth;
            const transitions=el.getAnimations().filter(a=>a.transitionProperty==='width').length;
            el.remove();
            return [before,after,transitions];
        }));
    }
    assert.deepEqual(widths,[[32,67,0],[32,67,0],[32,67,0]]);
});
