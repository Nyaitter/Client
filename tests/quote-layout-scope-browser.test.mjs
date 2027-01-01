import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient,makePosts,postRoutes} from './support/client-harness.mjs';
import {URL_ATTACH_MODE,urlAttachmentSource} from '../js/utils/urlAttachment.js';
const [parent,first,second,third,urlParent,explicitParent,ancestor] = makePosts(7);
for(const post of [first,second,third]) {
    post.author={id:18,name:'長めのテストユーザー表示名',handle_id:'tester'};
    post.userid=18;
}
const quote=(post,target)=>Object.assign(post,{content:'引用する本文 '+post.id,repost_to:target.id,reposted_post:target});
quote(parent,first);quote(first,second);quote(second,third);
const link=post=>'https://nyaitter.jp/post/'+post.id;
urlParent.content='URLによる引用\n'+link(first);
explicitParent.content=URL_ATTACH_MODE+'明示的な引用カード\n'+urlAttachmentSource(link(first));
quote(ancestor,first);
const posts=[parent,urlParent,explicitParent];
const all=new Map([parent,first,second,third,urlParent,explicitParent,ancestor].map(p=>[String(p.id),p]));
const lookup=postRoutes(all);
const signature=post=>{const h=post.querySelector(':scope > .post-main > .post-header'),a=h.querySelector(':scope > .post-author-block'),c=post.querySelector(':scope > .post-main > .post-body > .post-content'),s=x=>getComputedStyle(x);return {dir:s(a).flexDirection,font:s(c).fontSize,line:s(c).lineHeight,margin:s(c).marginTop,head:s(h).minHeight,avatar:Math.round(parseFloat(s(post.querySelector(':scope > .user-icon-link img')).width)*10)/10,actions:post.querySelectorAll(':scope > .post-main > .post-actions').length,time:post.querySelectorAll(':scope > .post-main > .post-detail-time').length};};
for(const engine of ['chromium','webkit'])for(const theme of ['light','dark'])test(engine+' '+theme+' detail owns its typography, not nested cards', {timeout:90000}, async t=>{
    const c=await openClient({engine,theme,width:390,posts,onApi:async x=>{
        if(/^\/posts\/\d+\/thread$/.test(x.api)){
            const id=x.api.split('/')[2];
            return x.json({post:all.get(id),ancestors:[ancestor],replies:[],list_page:{posts:[],has_more:false},has_more:false}),true;
        }
        if(x.api==='/url-cards'){
            const id=new URL(x.url.searchParams.get('url')).pathname.split('/').at(-1);
            return x.json({card:{type:'nyaitter_post',url:x.url.searchParams.get('url'),post:all.get(id)}}),true;
        }
        return lookup(x);
    }});
    t.after(c.close);const {page}=c;
    const quoted=(root)=>root.locator('.nested-repost-container > .post');
    await page.locator('#timeline > .post[data-post-id="100"]').waitFor();
    const compact=await quoted(page.locator('#timeline > .post[data-post-id="100"]')).first().evaluate(signature);
    for(const post of posts){
        await page.evaluate(id=>location.hash='#post/'+id,post.id);
        const root=page.locator('#post-detail-content .post-detail-main[data-post-id="'+post.id+'"]');
        await root.waitFor();
        await quoted(root).nth(1).waitFor();
        assert.equal(await quoted(root).count(),2,'max two quote levels, including URL attachment mode');
        const main=await root.evaluate(signature);
        assert.ok(main.font!==compact.font&&main.dir==='column'&&main.time===1,JSON.stringify(main));
        const nested=await Promise.all([0,1].map(i=>quoted(root).nth(i).evaluate(signature)));
        for(const row of nested)assert.deepEqual(row,compact);
        const parentQuote=quoted(page.locator('.parent-posts-tree')).first();
        await parentQuote.waitFor();assert.deepEqual(await parentQuote.evaluate(signature),compact);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
        if(process.env.NYAITTER_BOOT_EVIDENCE_DIR)await page.screenshot({path:process.env.NYAITTER_BOOT_EVIDENCE_DIR+'/'+engine+'-'+theme+'-quote-'+post.id+'.png'});
    }
    // A read-only quote rendered inside the detail host uses exactly the same compact structure.
    await page.evaluate(async post=>{
        const {renderPost}=await import('/js/modules/posts.js');
        const card=await renderPost(post,post.author,{detailTimestamp:true,readOnly:true});
        card.classList.add('post-detail-main');document.getElementById('post-detail-content').append(card);
        card.id='synthetic-read-only';
    },parent);
    for(let i=0;i<2;i++)assert.deepEqual(await quoted(page.locator('#synthetic-read-only')).nth(i).evaluate(signature),compact);
    assert.deepEqual(c.errors,[]);
});
