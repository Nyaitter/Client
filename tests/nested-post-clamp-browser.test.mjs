import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const author = { id:17, name:'Fixture', handle_id:'fixture' };
const post = (id, content, extra={}) => ({ id, userid:17, author, content, created_at:'2026-12-30T00:00:00Z', ...extra });
const lines = count => Array.from({length:count},(_,i)=>'Line '+(i+1)).join('\n');
const withQuote = (id, text, quote) => post(id,text,{repost_to:quote.id,reposted_post:quote});
const video = { id:'movie', type:'video', name:'Movie', key:'fixture-video' };
const target = (page,id) => page.locator(`.post[data-post-id="${id}"]`).first();
const body = root => root.locator(':scope > .post-main > .post-body');
const text = root => body(root).locator(':scope > .post-content');
const toggle = root => root.locator(':scope > .post-main > .post-clamp-toggle');
const dimensions = el => el.evaluate(node=>({max:getComputedStyle(node).maxHeight,client:node.clientHeight,scroll:node.scrollHeight,overflow:getComputedStyle(node).overflow}));
const image = { id:'image', type:'image', name:'Image', key:'fixture-image', width:320,height:180 };
const videoBytes=readFileSync(new URL('fixtures/video-preview.webm',import.meta.url));
async function serveMedia({api,url,route}) {
    if(api!=='/uploads/file')return false;
    const id=url.searchParams.get('file_id');
    if(id==='fixture-image'){await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="teal"/></svg>'});return true;}
    if(id!=='fixture-video')return false;
    const range=/^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range||'');
    const from=range?Number(range[1]):0,to=range&&range[2]?Math.min(Number(range[2]),videoBytes.length-1):videoBytes.length-1;
    await route.fulfill({status:range?206:200,body:videoBytes.subarray(from,to+1),headers:{'content-type':'video/webm','accept-ranges':'bytes','content-length':String(to-from+1),...(range?{'content-range':`bytes ${from}-${to}/${videoBytes.length}`}:{})}});
    return true;
}
const fixture = () => [withQuote(100,lines(17),post(101,lines(8))),withQuote(102,'Video quote',post(103,'Video',{attachments:[video]})),withQuote(104,'Image quote',post(105,'',{attachments:[image]}))];

for(const engine of ['chromium','webkit'])test(`nested quote clamp obeys its own limit and toggle; media is not clipped (${engine})`,{timeout:45000,skip:engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH},async t=>{
    const c=await openClient({engine,mobile:true,posts:fixture(),onApi:serveMedia});t.after(c.close);
    const {page,errors}=c;
    const outer=target(page,100),nested=target(page,101);
    await outer.waitFor();
    await nested.scrollIntoViewIfNeeded();
    await toggle(nested).waitFor({state:'visible'});
    await toggle(outer).waitFor({state:'visible'});
    assert.equal((await dimensions(text(outer))).max,'192px');
    const nestedSize=await dimensions(text(nested));
    assert.equal(nestedSize.max,'144px');
    assert.ok(nestedSize.scroll>144 && nestedSize.scroll<192,JSON.stringify(nestedSize));
    assert.equal((await dimensions(body(nested))).max,'none');
    assert.equal(await toggle(nested).getAttribute('aria-expanded'),'false');
    await toggle(outer).click();
    assert.equal(await toggle(outer).getAttribute('aria-expanded'),'true');
    assert.equal((await dimensions(text(nested))).max,'144px');
    await toggle(nested).click();
    assert.equal(await toggle(nested).getAttribute('aria-expanded'),'true');
    assert.equal((await dimensions(text(nested))).max,'none');
    await toggle(outer).click();
    assert.equal(await toggle(outer).getAttribute('aria-expanded'),'false');
    assert.equal(await toggle(nested).getAttribute('aria-expanded'),'true');
    assert.equal((await dimensions(text(nested))).max,'none');
    await toggle(nested).click();
    assert.equal((await dimensions(text(nested))).max,'144px');

    const nestedVideo=target(page,103);
    await nestedVideo.scrollIntoViewIfNeeded();
    const player=nestedVideo.locator('video');
    await player.waitFor({state:'visible'});
    assert.equal(await player.evaluate(v=>v.controls),true);
    assert.equal((await dimensions(body(nestedVideo))).max,'none');
    const control=nestedVideo.locator('.attachment-video-enlarge');
    assert.ok(await control.isVisible());
    assert.ok(await player.evaluate(v=>{const a=v.getBoundingClientRect(),b=v.closest('.post-body').getBoundingClientRect();return a.bottom<=b.bottom+1&&a.top>=b.top-1;}));
    await control.scrollIntoViewIfNeeded();
    assert.equal(await control.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),true);
    const hash=await page.evaluate(()=>location.hash);
    await control.click();
    const modal=page.locator('#image-preview-modal[data-media-kind="video"]');
    await modal.waitFor({state:'visible'});
    await modal.locator('.modal-close-btn').click();
    await modal.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>location.hash),hash);

    const imageQuote=target(page,105);
    await imageQuote.scrollIntoViewIfNeeded();
    assert.equal((await dimensions(body(imageQuote))).max,'none');
    assert.deepEqual(errors,[]);
});

test('shrink mode does not scale the native controls in a quoted video',{timeout:45000},async t=>{
    const c=await openClient({mobile:true,posts:fixture(),accountSettings:{large_post_display:'shrink'},onApi:serveMedia});t.after(c.close);
    const parent=target(c.page,102),nested=target(c.page,103);
    await nested.scrollIntoViewIfNeeded();
    await nested.locator('video').waitFor({state:'visible'});
    assert.equal((await dimensions(body(parent))).max,'none');
    assert.equal((await dimensions(body(nested))).max,'none');
    assert.ok(await nested.locator('video').evaluate(v=>{let x=v;while(x&&x.id!=='timeline'){if(getComputedStyle(x).transform!=='none')return false;x=x.parentElement;}return v.controls;}));
    assert.deepEqual(c.errors,[]);
});


test('late nested URL cards finalize their own clamp independently',{timeout:45000},async t=>{
    const quoted=post(107,lines(8));
    const c=await openClient({mobile:true,posts:[post(106,'https://example.com/quote')],onApi:async({api,json})=>{
        if(api==='/url-cards'){await new Promise(resolve=>setTimeout(resolve,300));await json({card:{type:'nyaitter_post',url:'https://example.com/quote',post_id:107,post:quoted}});return true;}
        return false;
    }});t.after(c.close);
    const child=target(c.page,107);
    await child.scrollIntoViewIfNeeded();
    await toggle(child).waitFor({state:'visible'});
    assert.equal((await dimensions(text(child))).max,'144px');
    await toggle(child).click();
    assert.equal((await dimensions(text(child))).max,'none');
    assert.deepEqual(c.errors,[]);
});
