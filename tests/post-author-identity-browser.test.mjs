import assert from 'node:assert/strict';
import {test} from 'node:test';
import {makePosts,openClient,postRoutes} from './support/client-harness.mjs';

const deps=process.env.NYAITTER_BROWSER_DEPS;
const badges=[
    {id:'role:admin',type:'role'},
    {id:'role:verified',type:'role'},
    {id:'role:contributor',type:'role'},
    {id:'reward:first_post',type:'reward'},
    {id:'reward:fixture1',type:'reward',name:'Badge fixture one',title:'Fixture one'},
    {id:'group:fixture',type:'role',scope:'group',group_id:'292f30c2-7fd3-4ef5-a155-660fa5fa56b2',name:'Badge group'},
    {id:'reward:fixture2',type:'reward',name:'Badge fixture two',title:'Fixture last'},
];
const longName='とても長い名前です'.repeat(12);
const shortName='短い名';
const makeAuthor=(id,name)=>({id,name,handle_id:'author-'+id,badges});

async function inspectHeader(header,{detail=false,long=false,expectedName}={}){
    const result=await header.evaluate(el=>{
        const block=el.querySelector('.post-author-block');
        const identity=block.querySelector('.post-author-identity');
        const link=identity.querySelector('.post-author');
        const name=link.querySelector('.post-author-name');
        const strip=identity.querySelector('.user-badges');
        const id=block.querySelector('.post-author-id');
        const rect=node=>node?.getBoundingClientRect().toJSON()||null;
        const stripRect=rect(strip), nameRect=rect(name);
        const menuButton=el.querySelector('.post-menu-btn');
        const transparentHitInset=menuButton?Math.max(0,-parseFloat(getComputedStyle(menuButton,'::after').right)||0):0;
        return {
            header:rect(el),block:rect(block),identity:rect(identity),link:rect(link),name:nameRect,id:rect(id),
            menu:rect(el.querySelector('.post-menu-btn')),
            follow:rect(el.querySelector('.post-detail-follow-button')),
            indicator:rect(el.querySelector('.group-post-indicator')),
            fullText:name.textContent,
            ellipsis:getComputedStyle(name).textOverflow,
            nowrap:getComputedStyle(name).whiteSpace,
            nameScroll:name.scrollWidth,nameClient:name.clientWidth,nameFont:parseFloat(getComputedStyle(name).fontSize),
            strip:stripRect,stripClient:strip.clientWidth,stripScroll:strip.scrollWidth,
            badgeWrap:getComputedStyle(strip).flexWrap,stripOverflow:getComputedStyle(strip).overflowX,
            scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,
            scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,transparentHitInset,
            badgeRects:[...strip.children].map(child=>rect(child)),
            nestedInteractive:link.querySelectorAll('a,button').length,
            labeled:[...strip.children].every(child=>Boolean(child.getAttribute('aria-label')||child.title)),
            idInIdentity:identity.contains(id),
            profileHref:link.getAttribute('href'),
        };
    });
    const message=JSON.stringify(result);
    assert.equal(result.fullText,expectedName);
    assert.match(result.profileHref,/^#profile\//);
    assert.equal(result.nestedInteractive,0,message);
    assert.equal(result.badgeRects.length,badges.length,message);
    assert.ok(result.labeled,message);
    assert.equal(result.idInIdentity,false,message);
    assert.equal(result.ellipsis,'ellipsis');
    assert.equal(result.nowrap,'nowrap');
    if(long)assert.ok(result.nameScroll>result.nameClient+2,message);
    else assert.ok(result.nameClient>0,message);
    const center=rect=>(rect.top+rect.bottom)/2;
    assert.ok(Math.abs(center(result.name)-center(result.strip))<3,message);
    assert.ok(result.badgeRects.every(rect=>Math.abs(center(rect)-center(result.strip))<2),message);
    assert.equal(result.badgeWrap,'nowrap');
    assert.ok(result.strip.left>=result.name.right-1 && result.strip.right<=result.identity.right+1,message);
    assert.ok(result.identity.left>=result.block.left-1&&result.identity.right<=result.block.right+1,message);
    // The existing transparent 12px menu hit-target pseudo-element extends
    // past the visual button. All actual controls below still must fit.
    assert.ok(result.scrollWidth<=result.clientWidth+result.transparentHitInset+2,message);
    for(const control of [result.menu,result.follow,result.indicator].filter(Boolean)) {
        assert.ok(control.left>=result.block.right-1 && control.right<=result.header.right+1,message);
    }
    if(detail) {
        assert.ok(result.id.top>=result.identity.bottom-1 && result.id.width>0,message);
        assert.ok(result.follow?.width>0,message);
    }
    if(result.stripScroll>result.stripClient+1) {
        assert.equal(result.stripOverflow,'auto',message);
        if(long)assert.ok(result.nameClient<=result.nameFont*1.5+3,'Name must shrink first: '+message);
        const last=header.locator('.post-author-identity .user-badges > :last-child');
        await last.scrollIntoViewIfNeeded();
        assert.ok(await last.evaluate(el=>{
            const r=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();
            return r.left>=p.left-1&&r.right<=p.right+1;
        }), 'Last badge must be reachable by scrolling the strip');
    } else {
        assert.ok(result.badgeRects.every(rect=>rect.left>=result.strip.left-1&&rect.right<=result.strip.right+1),message);
    }
    return result;
}

for(const engine of ['chromium','webkit']) for(const width of [320,390,1280]) {
    const theme=(engine==='chromium' ? width===390 : width!==390) ? 'dark' : 'light';
    test('Post author identity stays one line '+width+'px '+theme+' '+engine,{
        skip:!deps||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH),
    },async t=>{
        const posts=makePosts(2);
        for(let i=0;i<posts.length;i++){
            const author=makeAuthor(81+i,i===0?longName:shortName);
            posts[i].author=author;posts[i].userid=author.id;
        }
        const client=await openClient({engine,width,mobile:width<545,theme,posts,
            onApi:postRoutes(new Map(posts.map(post=>[String(post.id),post])))});
        t.after(client.close);
        const {page}=client;
        await page.locator('#timeline .post').first().waitFor();
        const longHeader=page.locator('#timeline .post[data-post-id="'+posts[0].id+'"] .post-header').first();
        await inspectHeader(longHeader,{long:true,expectedName:longName});
        const shortHeader=page.locator('#timeline .post[data-post-id="'+posts[1].id+'"] .post-header').first();
        await inspectHeader(shortHeader,{expectedName:shortName});

        await page.evaluate(id=>{location.hash='#post/'+id;},posts[0].id);
        let detail=page.locator('#post-detail-content .post-detail-main[data-post-id="'+posts[0].id+'"] .post-header').first();
        await detail.waitFor();
        await inspectHeader(detail,{detail:true,long:true,expectedName:longName});
        // The last reward badge remains a real accessible button, independently
        // clickable even if the overflow strip had to scroll on a small device.
        const last=detail.locator('.post-author-identity .user-badges > :last-child');
        assert.equal(await last.evaluate(el=>el.tagName),'BUTTON');
        await last.click();
        await page.locator('.profile-badge-tip[role="tooltip"]').waitFor();
        assert.match(await page.locator('.profile-badge-tip').innerText(),/Fixture last/);
        assert.equal(await last.getAttribute('aria-describedby'),'profile-badge-tip');
        await page.keyboard.press('Escape');

        await page.evaluate(id=>{location.hash='#post/'+id;},posts[1].id);
        detail=page.locator('#post-detail-content .post-detail-main[data-post-id="'+posts[1].id+'"] .post-header').first();
        await detail.waitFor();
        await inspectHeader(detail,{detail:true,expectedName:shortName});
        assert.deepEqual(client.errors,[]);
    });
}
