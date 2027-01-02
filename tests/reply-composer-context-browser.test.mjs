import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir } from 'node:fs/promises';
import { openClient, openNewPostComposer, dispatchPostClick, postRoutes } from './support/client-harness.mjs';

const source = {
    id: 101, userid: 534, author: { id: 534, name: '返信元の投稿者', handle_id: 'source' },
    created_at: '2027-01-01T00:00:00Z',
    content: '返信元の本文です。\n**太字の文章**',
    reply_count: 1, can_reply: true,
};
const masked = {
    ...source, id: 102, userid: 535, author: { ...source.author, id: 535, handle_id:'masked', name: 'クッション付き' },
    content: '限定テスト本文', private: true, mask: true, mask_reason: '表示を確認する',
    attachments: [
        {id: 5, type: 'file', key: 'fixture-secret/file.txt', name: 'context-file.txt'},
        {id: 6, type: 'image', key: 'fixture-secret/image.svg', name: 'context-image.svg', width:640,height:360,mask:true},
    ],
};
const long = {
    ...source, id: 103, userid: 536,
    author: { ...source.author, id: 536, handle_id:'long', name: '非常に長いユーザー名'.repeat(10), badges: [
        {id: 'role:verified', type: 'role'}, {id: 'role:admin', type: 'role'},
    ]},
    content: Array.from({length: 38}, (_, i) => `長い返信元の本文 ${i}  0123456789abcdefghijklmnopqrstuvwxyz`).join('\n'),
};
const repost = {
    id: 104, userid: 17, author: {id: 17, name:'Viewer'}, content: '',
    created_at: source.created_at, repost_to: source.id, reposted_post: source,
};
const grouped = {
    ...source, id: 105, group_id: 'fixture-group', group: {id: 'fixture-group', name: '返信先グループ'},
    private: true, content:'グループ内の返信元',
};
const posts = [source, masked, long, repost, grouped];

async function composeReply(page, postId, where='#timeline') {
    const post = page.locator(`${where} .post[data-post-id="${postId}"]`).first();
    const button = post.locator(':scope > .post-main > .post-actions .reply-button');
    await button.scrollIntoViewIfNeeded();
    if (page.viewportSize().width <= 544) await button.tap();
    else await button.click();
    const modal = page.locator('#post-modal:not(.hidden)');
    await modal.locator('#post-content').waitFor();
    return modal;
}

async function waitReference(modal) {
    const reference = modal.locator('.post-reply-reference:not([aria-busy])');
    await reference.waitFor();
    return reference;
}

async function changeViewport(page, height, top=0) {
    await page.evaluate(({height,top}) => {
        Object.defineProperty(visualViewport,'height',{configurable:true,value:height});
        Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:top});
        visualViewport.dispatchEvent(new Event('resize'));
    }, {height,top});
    await page.waitForFunction(({height,top}) => {
        const r=document.querySelector('#post-modal').getBoundingClientRect();
        return Math.abs(r.height-height)<1 && Math.abs(r.y-top)<1;
    },{height,top});
    await page.evaluate(() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
}

async function layout(modal) {
    return modal.evaluate(m => {
        const rect=e=>e.getBoundingClientRect().toJSON();
        const q=s=>m.querySelector(s);
        const ref=q('.post-reply-reference'), body=q('.post-compose-body'), input=q('#post-content');
        const parentAvatar=q('.post-reply-reference > .post > .user-icon-link > .user-icon');
        const ownAvatar=q('.post-account-selector');
        const submit=q('#post-submit-button');
        const pseudo=getComputedStyle(ref,'::after');
        return {modal:rect(m),ref:rect(ref),body:rect(body),editor:rect(input),parentAvatar:rect(parentAvatar),
            ownAvatar:rect(ownAvatar),submit:rect(submit),scrollHeight:body.scrollHeight,clientHeight:body.clientHeight,
            referenceScrollHeight:q('.post-reply-reference > .post > .post-main > .post-body').scrollHeight,
            referenceClientHeight:q('.post-reply-reference > .post > .post-main > .post-body').clientHeight,
            line: {content:pseudo.content,width:pseudo.width,background:pseudo.backgroundColor},
            focus:document.activeElement.id, documentOverflow:document.documentElement.scrollWidth>innerWidth+1,
            bodyOverflow:body.scrollWidth>body.clientWidth+1,
            submitHit:submit.contains(document.elementFromPoint(rect(submit).x+rect(submit).width/2,rect(submit).y+rect(submit).height/2)),
        };
    });
}

async function screenshot(page,name) {
    if (!process.env.NYAITTER_REPLY_SCREENSHOTS) return;
    await mkdir(process.env.NYAITTER_REPLY_SCREENSHOTS,{recursive:true});
    await page.screenshot({path:`${process.env.NYAITTER_REPLY_SCREENSHOTS}/${name}.png`});
}

for (const engine of ['chromium','webkit']) {
    const skip = !process.env.NYAITTER_BROWSER_DEPS || (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH);
    test(`Reply context uses real timeline source and keyboard-safe thread layout in ${engine}`,{skip}, async t=>{
        const requests=[],submitted=[];
        const routes=postRoutes(new Map(posts.map(p=>[String(p.id),p])));
        const {page,errors,close}=await openClient({engine,width:390,height:844,theme:engine==='webkit'?'dark':'light',posts,onApi:async args=>{
            const {api,route,json}=args;
            requests.push({api,method:route.request().method()});
            if(api==='/posts' && route.request().method()==='POST') {
                const value=route.request().postDataJSON();submitted.push(value);
                await json({post:{...source,id:120,userid:17,author:{id:17,name:'Viewer'},content:value.content,reply_to:source.id}});
                return true;
            }
            return routes(args);
        }});
        t.after(close);
        const modal=await composeReply(page,source.id);
        const reference=await waitReference(modal);
        await modal.locator('.markdown-preview-button').waitFor();
        assert.equal(await reference.locator('.post-author-name').textContent(), source.author.name);
        assert.equal(await reference.locator('.post-author-id').textContent(),'@source#0534');
        const authorIdBox=await reference.locator('.post-author-id').boundingBox();
        assert.ok(authorIdBox.height>7 && authorIdBox.width>20,'identifier must be actually visible');
        assert.ok(await reference.locator('.post-time').textContent());
        assert.match(await reference.locator('.post-content').textContent(),/返信元の本文です/);
        assert.equal(await reference.locator('.post-content strong').textContent(),'太字の文章');
        assert.equal(await reference.locator('.post-actions,.post-menu-btn').count(),0);
        assert.match(await modal.locator('#reply-info').textContent(),/@返信元の投稿者/);
        assert.equal(requests.filter(r=>r.api==='/posts/101').length,0);
        let m=await layout(modal);
        t.diagnostic(JSON.stringify({step:'initial',...m}));
        assert.ok(m.parentAvatar.y<m.ownAvatar.y && Math.abs(m.parentAvatar.x-m.ownAvatar.x)<1);
        assert.notEqual(m.line.content,'none');
        assert.equal(m.focus,'post-content');
        assert.ok(m.editor.top>=m.body.top-1 && m.editor.bottom<=m.body.bottom+1 && m.submitHit);
        assert.ok(!m.documentOverflow&&!m.bodyOverflow);
        await screenshot(page,`${engine}-short-normal`);
        for (const [height,top] of [[470,0],[300,65],[844,0]]) {
            await changeViewport(page,height,top);
            m=await layout(modal);
            t.diagnostic(JSON.stringify({step:'keyboard',height,top,...m}));
            assert.ok(m.submit.bottom<=m.modal.bottom && m.submitHit);
            assert.ok(m.editor.bottom<=m.body.bottom+1 && m.editor.top>=m.body.top-1);
            assert.equal(m.focus,'post-content');
            assert.ok(!m.documentOverflow&&!m.bodyOverflow);
            await screenshot(page,`${engine}-short-${height}`);
        }
        await modal.locator('.modal-close-btn').tap();
        await modal.waitFor({state:'hidden'});

        // A pure repost stores the original as its action target; the reply
        // must preview that original, not the account that reposted it.
        const repostModal=await composeReply(page,repost.id);
        const rt=await waitReference(repostModal);
        assert.equal(await rt.locator('.post-author-name').textContent(), source.author.name);
        assert.match(await rt.locator('.post-content').textContent(),/返信元の本文です/);
        await repostModal.locator('.modal-close-btn').tap();
        await repostModal.waitFor({state:'hidden'});

        // Long parent context is scrollable within the visible editor.
        const lm=await composeReply(page,long.id);
        await waitReference(lm);
        await lm.locator('.markdown-preview-button').waitFor();
        for (const [height,top] of [[844,0],[470,0],[280,40]]) {
            await changeViewport(page,height,top);
            const l=await layout(lm);
            t.diagnostic(JSON.stringify({step:'long',height,top,...l}));
            assert.ok(l.referenceScrollHeight>l.referenceClientHeight);
            assert.ok(l.submitHit && l.submit.bottom<=l.modal.bottom);
            assert.ok(!l.documentOverflow&&!l.bodyOverflow);
            assert.ok(l.editor.top>=l.body.top-1 && l.editor.top+Math.min(48,l.editor.height)<=l.body.bottom+1,JSON.stringify(l));
            // Even in the smallest viewport the editor is reachable.
            await lm.locator('#post-content').scrollIntoViewIfNeeded();
            await lm.locator('#post-content').fill('長文への返信');
            assert.equal(await lm.locator('#post-content').evaluate(e=>e.value??e.innerText),'長文への返信');
            await screenshot(page,`${engine}-long-${height}`);
        }
        await lm.locator('.modal-close-btn').tap();
        await lm.waitFor({state:'hidden'});
        await page.evaluate(()=>{Object.defineProperty(visualViewport,'height',{configurable:true,value:844});Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:0});visualViewport.dispatchEvent(new Event('resize'));});
        const ordinary=await openNewPostComposer(page);
        assert.equal(await ordinary.locator('.post-reply-reference,.post-reply-entry').count(),0);
        assert.equal(await ordinary.locator('#reply-info').isVisible(),false);
        await ordinary.locator('.modal-close-btn').tap();
        await ordinary.waitFor({state:'hidden'});
        const finalModal=await composeReply(page,source.id);
        await waitReference(finalModal);
        await finalModal.locator('#post-content').fill('返信の内容');
        await finalModal.locator('#post-submit-button').tap();
        await finalModal.waitFor({state:'hidden'});
        assert.equal(submitted.length,1);
        assert.equal(String(submitted[0].reply_to),String(source.id),JSON.stringify(submitted[0]));
        assert.equal(submitted[0].content,'返信の内容');
        assert.deepEqual(errors,[]);
    });

    test(`Reply previews preserve content warning, group and detail entry in ${engine}`,{skip},async t=>{
        const submitted=[],requests=[];
        const routes=postRoutes(new Map(posts.map(p=>[String(p.id),p])));
        const {page,errors,close}=await openClient({engine,mobile:false,width:1280,height:760,theme:engine==='chromium'?'dark':'light',posts,onApi:async args=>{
            const {api,route,json}=args;
            requests.push(api);
            if(api==='/uploads/file' && args.url.searchParams.get('file_id')==='fixture-secret/image.svg') {
                await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#648f8a"/></svg>'});
                return true;
            }
            if(api==='/groups/fixture-group') {
                await json({group:{...grouped.group,membership:{status:'active',role_id:1},roles:[],owner_id:999}});
                return true;
            }
            if(api==='/posts'&&route.request().method()==='POST') {
                const value=route.request().postDataJSON();submitted.push(value);
                await json({post:{...grouped,id:121,userid:17,author:{id:17,name:'Viewer'},content:value.content}});
                return true;
            }
            return routes(args);
        }});
        t.after(close);
        const modal=await composeReply(page,masked.id);
        const reference=await waitReference(modal);
        assert.equal(await reference.locator('.post-content').isVisible(),false);
        assert.equal(await modal.locator('.post-lock-button.active').count(),1);
        assert.equal(await reference.locator('.attachment-download-link').isVisible(),false);
        await screenshot(page,`${engine}-masked`);
        await reference.locator('.post-mask-alert').click();
        assert.equal(await reference.locator('.post-content').isVisible(),true);
        assert.equal(await reference.locator('.attachment-download-link').isVisible(),true);
        const media=reference.locator('.attachment-item-masked');
        await media.locator('.attachment-mask-reveal').waitFor();
        assert.equal(await media.locator('img').getAttribute('aria-hidden'),'true');
        await media.locator('.attachment-mask-reveal').click();
        const image=reference.locator('.attachment-image');
        await page.waitForFunction(()=>document.querySelector('#post-modal .post-reply-reference .attachment-image')?.naturalWidth===640);
        assert.equal(await image.getAttribute('aria-hidden'),null);
        await screenshot(page,`${engine}-attachment-revealed`);
        await modal.locator('.modal-close-btn').click();
        await modal.waitFor({state:'hidden'});
        // Detail route's actual reply button renders the same component.
        await dispatchPostClick(page,grouped.id);
        await page.locator('#post-detail-content .post-detail-main').waitFor();
        const gm=await composeReply(page,grouped.id,'#post-detail-content');
        const gr=await waitReference(gm);
        assert.equal(await gr.locator('.post-content').textContent(),grouped.content);
        assert.equal(await gr.locator('.group-post-indicator').count(),1);
        assert.equal(await gm.locator('.post-lock-button').isVisible(),false);
        assert.equal(await gm.locator('.post-group-button').isDisabled(),true);
        await screenshot(page,`${engine}-group-detail`);
        await gm.locator('#post-content').fill('グループへの返信');
        await gm.locator('#post-submit-button').click();
        await gm.waitFor({state:'hidden'});
        assert.equal(String(submitted[0].reply_to),String(grouped.id),JSON.stringify(submitted[0]));
        assert.equal(submitted[0].group_id,'fixture-group');
        assert.equal(Boolean(submitted[0].lock),false);
        assert.equal(requests.filter(r=>r==='/posts/105').length,0);
        assert.deepEqual(errors,[]);
    });
    test(`Incomplete or unavailable source never replaces a newer composer in ${engine}`,{skip},async t=>{
        let resolveDelayed;
        const delayed=new Promise(resolve=>resolveDelayed=resolve);
        t.after(resolveDelayed);
        let completeGets=0, missingGets=0;
        const {page,errors,close}=await openClient({engine,posts:[source,masked],onApi:async({api,route,json})=>{
            if(api==='/posts/101'){
                completeGets++;
                await delayed;
                await json({post:source});
                return true;
            }
            if(api==='/posts/102'){
                missingGets++;
                await route.fulfill({status:404,json:{error:'not_found'}});
                return true;
            }
            return false;
        }});
        t.after(close);
        // Simulate an older/incomplete action source but keep the real UI click,
        // SDK response, spinner, focus, and modal lifecycle.
        const strip=async id=>{
            const btn=page.locator(`#timeline .post[data-post-id="${id}"] .reply-button`);
            await btn.evaluate(e=>delete e._nyaitterPost);
        };
        await strip(source.id);
        const modal=await composeReply(page,source.id);
        await modal.locator('.post-reply-reference[aria-busy="true"] .spinner').waitFor();
        assert.equal(await modal.locator('#post-submit-button').isDisabled(),true);
        await modal.locator('#post-content').fill('後から開く入力は別');
        await modal.locator('.modal-close-btn').click();
        await modal.waitFor({state:'hidden'});

        const next=await openNewPostComposer(page);
        await next.locator('#post-content').fill('元投稿がない新規入力');
        resolveDelayed();
        await page.waitForTimeout(350);
        assert.equal(completeGets,1);
        assert.equal(await next.locator('.post-reply-reference').count(),0);
        assert.equal(await next.locator('#post-content').evaluate(e=>e.value??e.innerText),'元投稿がない新規入力');
        await next.locator('.modal-close-btn').click();
        await next.waitFor({state:'hidden'});

        await strip(source.id);
        const recovered=await composeReply(page,source.id);
        const recoveredRef=await waitReference(recovered);
        assert.equal(completeGets,2);
        assert.match(await recoveredRef.locator('.post-content').textContent(),/返信元の本文です/);
        assert.equal(await recovered.locator('#post-submit-button').isDisabled(),false);
        await recovered.locator('.modal-close-btn').click();
        await recovered.waitFor({state:'hidden'});

        await strip(masked.id);
        const unavailable=await composeReply(page,masked.id);
        const ref=await waitReference(unavailable);
        assert.equal(missingGets,1);
        assert.equal(await ref.locator('.unknown-post').count(),1);
        assert.equal(await ref.locator('.post-content').count(),0);
        assert.equal(await unavailable.locator('#post-submit-button').isDisabled(),true);
        assert.ok(!(await unavailable.locator('#reply-info').textContent()).includes(masked.author.name));
        await screenshot(page,`${engine}-unavailable`);
        await unavailable.locator('.modal-close-btn').click();
        await unavailable.waitFor({state:'hidden'});
        assert.deepEqual(errors,[]);
    });

}
