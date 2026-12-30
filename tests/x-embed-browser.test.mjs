import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const bridge = 'https://cdn.example.test';
const bridgeUrl = bridge + '/example/client/latest/x-embed/';
function options(posts, calls, accountSettings = {}) {
    return {
        posts, accountSettings,
        manifestOverrides:{x_embed_bridge_url:bridgeUrl},
        transformAsset(file,body){
            return file==='index.html'
                ? body.toString().replace(/frame-src ([^;"]+)/, (all)=>all+' '+bridgeUrl) : body;
        },
        async onExternalRoute({route,url}) {
            if(url.href!==bridgeUrl)return false;
            calls.push(url.href);
            await route.fulfill({contentType:'text/html',body:`<!doctype html><script>
                window.addEventListener('message',e=>{
                    const d=e.data;
                    if(d?.type==='nyaitter:x-embed:init') {
                        document.body.textContent='X widget '+d.id;
                        e.source.postMessage({type:'nyaitter:x-embed:ready',nonce:d.nonce,height:240},e.origin);
                    }
                });
            </script>`});
            return true;
        },
        async onApi({api,url,json}){
            if(api!=='/url-cards')return false;
            const target=url.searchParams.get('url');
            await json({card:{type:'link',title:'X fallback',url:target,hostname:'x.com'}});
            return true;
        },
    };
}
for(const mobile of [false,true])test('X status attaches lazily as a distinct-origin shadow widget '+mobile,async t=>{
    const calls=[];
    const posts=makePosts(16).map((p,i)=>({...p,community_notes:[],content:'X reference '+i+'\nhttps://x.com/jack/status/'+(20+i),translation_noop_language:'en'}));
    const c=await openClient({mobile,...options(posts,calls)});
    t.after(c.close);
    const first=c.page.locator('#timeline > .post[data-post-id="100"] .post-embed-x');
    const last=c.page.locator('#timeline > .post[data-post-id="115"] .post-embed-x');
    await first.waitFor({state:'attached'});await last.waitFor({state:'attached'});
    await c.page.waitForFunction(()=>document.querySelector('#timeline > .post[data-post-id="100"] .post-embed-x')?.shadowRoot?.querySelector('iframe')?.style.opacity==='1');
    assert.equal(await first.evaluate(e=>e.shadowRoot.querySelector('iframe').style.height),'240px');
    assert.equal(await first.evaluate(e=>e.querySelector('a').href),'https://x.com/jack/status/20');
    assert.ok(await last.evaluate(e=>e.getBoundingClientRect().top>innerHeight+160));
    assert.equal(await last.evaluate(e=>e.shadowRoot?.querySelector('iframe')||null),null);
    const before=calls.length;assert.ok(before<16);
    await last.scrollIntoViewIfNeeded();
    await c.page.waitForFunction(()=>document.querySelector('#timeline > .post[data-post-id="115"] .post-embed-x')?.shadowRoot?.querySelector('iframe')?.style.opacity==='1');
    assert.ok(await last.evaluate(e=>e.getBoundingClientRect().width<=innerWidth));
    assert.ok(calls.length>before);
    assert.ok(calls.every(url=>url===bridgeUrl));
    assert.deepEqual(c.errors,[]);
});

test('data saver uses existing X card, not bridge',async t=>{
    const calls=[];
    const p={...makePosts(1)[0],content:'https://x.com/jack/status/20'};
    const c=await openClient({mobile:false,...options([p],calls,{data_saver:true})});
    t.after(c.close);
    await c.page.locator('#timeline .url-card').waitFor({state:'attached'});
    assert.equal(await c.page.locator('#timeline .post-embed-x').count(),0);
    assert.deepEqual(calls,[]);
});
