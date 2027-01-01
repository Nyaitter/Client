import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

const rowKey = (key) => ({foryou:100,following:300,announce:500})[key];
const tabSelector = key => `.timeline-tab-button[data-tab="${key}"]`;
const rowSelector = id => `#timeline > .post[data-post-id="${id}"]`;
function fixture() {
    const posts = {
        foryou: makePosts(38,{startId:100}),
        following: makePosts(24,{startId:300}),
        announce: makePosts(2,{startId:500}),
    };
    // Distinct content heights exercise real row anchors, not equal-height mocks.
    for (const [key, rows] of Object.entries(posts)) {
        rows.forEach((post,i)=>{post.content = `${key} / ${post.id} `+ ('異なる長さの本文。\n'.repeat(i % 4)); post.author.display_ranks={trust:'T'};});
    }
    const calls = [];
    const onApi = async ({api,url,json}) => {
        if (api !== '/posts/page' && api !== '/posts/recommended/head') return false;
        const key = api.endsWith('/head') || url.searchParams.get('mode')==='recommended'
            ? 'foryou' : url.searchParams.get('tab') || 'following';
        calls.push(key);
        // Cold load slower than transition. Warm changes must not wait or refetch.
        if (key === 'announce') await new Promise(r=>setTimeout(r,450));
        return json({posts:posts[key] || [],has_more:false,context:{users:[posts.foryou[0].author]}}),true;
    };
    return {posts,calls,onApi};
}
async function waitTab(page,key) {
    await page.waitForFunction(key=>document.querySelector('.timeline-tab-button.active')?.dataset.tab===key,key);
    await page.locator(rowSelector(rowKey(key))).waitFor({state:'attached'});
    await page.waitForFunction(()=>!document.querySelector('.home-tab-motion-layer,.modern-tab-scroll-strip,.modern-tab-swipe-peek'));
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
}
async function select(page,key) {
    await page.locator(tabSelector(key)).evaluate(el=>el.click());
}
async function anchor(page,id,top) {
    await page.evaluate(({id,top})=>{
        const row=document.querySelector(`#timeline > .post[data-post-id="${id}"]`);
        window.scrollTo({top:scrollY+row.getBoundingClientRect().top-top,behavior:'instant'});
    },{id,top});
    await page.waitForFunction(({id,top})=>Math.abs(document.querySelector(`#timeline > .post[data-post-id="${id}"]`).getBoundingClientRect().top-top)<=3,{id,top});
    // Wait for the actual debounced scroll save, not a fixed guessed duration.
    await page.waitForFunction(id=>Object.values(JSON.parse(sessionStorage.getItem('nyaitter_scroll_anchors')||'{}')).some(a=>a.id===String(id) || String(Number(id)-1)===a.id),id);
    return page.evaluate(id=>{
        const row = document.querySelector(`#timeline > .post[data-post-id="${id}"]`);
        return {id:String(id),top:row.getBoundingClientRect().top,y:scrollY};
    },id);
}



for(const engine of ['chromium','webkit'])test(engine+' visual-only Home tab copies do not enroll live rank observers',async()=>{
 const f=fixture(),c=await openClient({engine,reducedMotion:'no-preference',onApi:f.onApi,posts:f.posts.foryou,accountSettings:{show_ranks:true,home_tabs:['foryou','following','announce']}});
 try{
 await waitTab(c.page,'foryou');await anchor(c.page,110,118);
 await c.page.locator(rowSelector(110)+' .rank-avatar-layer').waitFor({state:'attached'});
 await select(c.page,'following');await waitTab(c.page,'following');await anchor(c.page,306,125);
 await c.page.locator(rowSelector(306)+' .rank-avatar-layer').waitFor({state:'attached'});
 const result=await c.page.evaluate(async()=>{
  const original=IntersectionObserver.prototype.observe;
  let copies=0, live=0, snapshots=0, decoratedCopies=0, nestedOverlay=0;
  IntersectionObserver.prototype.observe=function(target){
    if(target.matches?.('img[data-rank-avatar]')){
      if(target.closest('.home-tab-motion-layer'))copies++;else if(target.closest('#timeline'))live++;
    }
    return original.call(this,target);
  };
  try{
    document.querySelector('.timeline-tab-button[data-tab="foryou"]').click();
    // The runtime schedules observation in its mutation callback, before
    // settle removes the temporary crop. Capture that exact task boundary.
    await Promise.resolve();await Promise.resolve();
    const layer=document.querySelector('.home-tab-motion-layer');
    snapshots=layer?.querySelectorAll('img[data-rank-avatar]').length||0;
    decoratedCopies=layer?.querySelectorAll('.rank-avatar-layer').length||0;
    await new Promise(requestAnimationFrame);
    nestedOverlay=layer?.querySelectorAll('.rank-avatar-layer .rank-avatar-layer').length||0;
    return {copies,live,snapshots,decoratedCopies,nestedOverlay};
  }finally{IntersectionObserver.prototype.observe=original;}
 });
 assert.ok(result.snapshots>0,'fixture includes decorative copies of author avatars');
 assert.ok(result.decoratedCopies>0,'existing rank/presence decorations remain in visual copy');
 assert.equal(result.nestedOverlay,0,'visual copies must not receive additional rank overlays');
 assert.equal(result.copies,0,'cloned avatars must not be registered with live rank/presence tracking');
 await waitTab(c.page,'foryou');
 assert.equal(await c.page.locator('#timeline img[data-rank-avatar]').count(),f.posts.foryou.length);
 assert.ok(result.live>0,'reattached real post avatars should still be tracked');
 console.log(engine,JSON.stringify(result));
 }finally{await c.close()}
});
