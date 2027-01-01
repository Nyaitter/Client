import assert from 'node:assert/strict';
import {test} from 'node:test';
import {makePosts,openClient,postRoutes} from './support/client-harness.mjs';

const deps=process.env.NYAITTER_BROWSER_DEPS;
const group={id:'292f30c2-7fd3-4ef5-a155-660fa5fa56b2',name:'Nyaitter Developer Notice',icon_data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4X84ARwzEcQBwAhdhprid9AAAAABJRU5ErkJggg=='};
const badges=[{id:'role:admin',type:'role'},{id:'role:verified',type:'role'},{id:'role:contributor',type:'role'}];

for(const engine of ['chromium','webkit']) for(const width of [320,390,1280]) {
    test('Group label yields to author while retaining icon and link '+width+'px '+engine,{
        skip:!deps||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH),
    },async t=>{
        const posts=makePosts(3);
        posts.forEach((post,i)=>{
            post.author={id:81+i,name:i===2?'短い名':'長いユーザー名のテスト'.repeat(3),handle_id:'author-'+(81+i),badges};
            post.userid=post.author.id;
            if(i!==1)Object.assign(post,{group_id:group.id,group:i===2?{...group,icon_data:null}:group});
        });
        const client=await openClient({engine,width,mobile:width<545,theme:'dark',posts,
            onApi:postRoutes(new Map(posts.map(post=>[String(post.id),post])))});
        t.after(client.close);
        const {page}=client;
        const header=id=>page.locator('#timeline .post[data-post-id="'+id+'"] .post-header').first();
        const longHeader=header(posts[0].id);
        await longHeader.waitFor();
        const inspect=el=>{
            const rect=selector=>el.querySelector(selector)?.getBoundingClientRect().toJSON();
            return {header:el.getBoundingClientRect().toJSON(),block:rect('.post-author-block'),name:rect('.post-author-name'),
                badge:rect('.user-badges'),time:rect('.post-time'),menu:rect('.post-menu-btn'),group:rect('a.group-post-indicator'),
                icon:rect('.post-group-menu-icon'),label:rect('.group-post-label')};
        };
        await longHeader.locator('img.post-group-menu-icon').evaluate(el=>el.decode());
        const long=await longHeader.evaluate(inspect);
        const plain=await header(posts[1].id).evaluate(inspect);
        const short=await header(posts[2].id).evaluate(inspect);
        assert.ok(short.icon.width>=12&&short.icon.height>=12,JSON.stringify(short));
        assert.ok(long.icon.width>=12&&long.icon.height>=12,JSON.stringify(long));
        assert.ok(long.icon.left>=long.group.left&&long.icon.right<=long.group.right+1,JSON.stringify(long));
        assert.ok(long.group.right<=long.header.right+1,JSON.stringify(long));
        assert.ok(long.group.left>=long.time.right-1,JSON.stringify(long));
        assert.ok(long.menu.left>=long.group.right-1,JSON.stringify(long));
        assert.ok(long.badge.right<=long.block.right+1,JSON.stringify(long));
        assert.ok(long.name.width>=plain.name.width-long.group.width-10,JSON.stringify({long,plain}));
        if(width<545)assert.ok(long.label.width<1,JSON.stringify(long));
        else assert.ok(short.label.width>=20,JSON.stringify(short));
        const link=longHeader.locator('a.group-post-indicator');
        assert.equal(await link.getAttribute('aria-label'),group.name);
        assert.equal(await link.getAttribute('href'),'#group/'+group.id);
        await link.focus();
        assert.equal(await link.evaluate(el=>document.activeElement===el),true);
        await link.click();
        assert.equal(await page.evaluate(()=>location.hash),'#group/'+group.id);
    });
}
