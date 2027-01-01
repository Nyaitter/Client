import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const engines=['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];
// API's accepted type contract, verified against Server 8dcf22e, before pagination.
const types = ['post','reply','repost','mention','like','star','follow','dm_invite','dm_removed',
    'dm_host_transfer','dm_call','group_call','stage_invite','group_invite','group_join_request',
    'group_announcement','admin_notice','scheduled_post','auto_moderation','login_approval',
    'dm_key_code_setup','dm_key_code_reset','account_recovery','moderation_assignment',
    'moderation_action_taken','moderation_no_action','moderation_action','appeal_approved',
    'appeal_rejected','verification_approved','verification_rejected','poll_ended',
    'badge_earned','community_note','note_rate'];
const peer={id:534,name:'Friend'};
const sample = [
    {id:1,type:'scheduled_post',message:'予約投稿を公開しました。'},
    {id:2,type:'badge_earned',badge_id:'reward:first_post',badge_name:'_Poster_',target:{kind:'route',value:'#settings/profile/badges?badge=reward%3Afirst_post'}},
    {id:3,type:'like',from:peer,message:'Like'},
    {id:4,type:'star',from:peer,message:'Bookmark'},
    {id:5,type:'dm_invite',from:peer,message:'DM invite'},
    {id:6,type:'follow',from:peer,message:'Follow'},
    {id:7,type:'poll_ended',message:'投票が終了しました。'},
    {id:8,type:'admin_notice',message:'Notice'},
].map(n=>({...n,created_at:'2026-12-28T00:00:00Z',read:true,clicked:true}));

function assertIcon(svg,{filled=false}={}) {
    return svg.evaluate((element,filled)=>{
        const style=getComputedStyle(element), shape=element.querySelector('rect,path,circle');
        const s=getComputedStyle(shape);
        return { fill:style.fill, shapeFill:s.fill, stroke:s.stroke, color:style.color,
            filled:element.getAttribute('data-filled')==='true', width:element.getBoundingClientRect().width,
            height:element.getBoundingClientRect().height, fillMatchesColor:s.fill===style.color,
            strokeMatchesColor:s.stroke===style.color, wantFilled:filled };
    },filled).then(m=>{
        assert.ok(m.width>0&&Math.abs(m.width-m.height)<1,JSON.stringify(m));
        assert.equal(m.filled,filled,JSON.stringify(m));
        if(filled) assert.ok(m.fillMatchesColor,JSON.stringify(m));
        else {
            assert.equal(m.fill,'none',JSON.stringify(m));
            assert.equal(m.shapeFill,'none',JSON.stringify(m));
            assert.ok(m.strokeMatchesColor,JSON.stringify(m));
        }
        return m;
    });
}

for(const engine of engines){
    test(engine+' notification icons respect their shared fill/stroke design', {timeout:60000},async t=>{
        const c=await openClient({engine,mobile:true,initialHash:'#notifications',
            onApi:async({api,json})=>{
                if(api==='/notifications'){await json({notifications:sample,has_more:false});return true;}
                return false;
            }});
        t.after(c.close);
        const {page}=c;
        const schedule=page.locator('.notification-item[data-notification-id="1"] [data-type="scheduled_post"] svg');
        await schedule.waitFor();
        if(process.env.NOTIF_ICON_SCREENSHOT_DIR){
            await page.locator('.notification-item[data-notification-id="1"]').screenshot({
                path:process.env.NOTIF_ICON_SCREENSHOT_DIR+'/'+engine+'-scheduled.png',
                animations:'disabled',scale:'css'});
        }
        const cal=await assertIcon(schedule);
        t.diagnostic('calendar '+JSON.stringify(cal));
        assert.ok(await schedule.locator('rect').count()>0);
        for(const [id,type] of [[2,'badge_earned'],[3,'like'],[4,'star']]){
            await assertIcon(page.locator('.notification-item[data-notification-id="'+id+'"] [data-type="'+type+'"] svg'),{filled:true});
        }
        await assertIcon(page.locator('.notification-item[data-notification-id="5"] [data-type="dm_invite"] svg'));
        assert.deepEqual(c.errors,[]);
    });

    test(engine+' notification filter sends exact supported taxonomy to list API', {timeout:90000},async t=>{
        const requests=[];
        let unionPaged=false;
        const c=await openClient({engine,mobile:true,width:320,height:740,initialHash:'#notifications',
            onApi:async({api,url,route,json})=>{
                if(api==='/users/search'){await json({users:[peer]});return true;}
                if(api!=='/notifications') return false;
                const selected=(url.searchParams.get('types')||'').split(',').filter(Boolean);
                const actors=(url.searchParams.get('from_user_ids')||'').split(',').filter(Boolean);
                const cursor=url.searchParams.get('cursor');
                requests.push({selected,actors,cursor});
                if(selected.some(type=>!types.includes(type))){
                    await route.fulfill({status:400,json:{error:'Invalid notification type'}});return true;
                }
                let result=sample.filter(n=>!selected.length||selected.includes(n.type)).filter(n=>!actors.length||actors.includes(String(n.from?.id)));
                if(selected.length===2&&selected.includes('badge_earned')&&selected.includes('scheduled_post')){
                    if(!cursor){unionPaged=true; await json({notifications:result.slice(0,1),has_more:true,next_cursor:'fixture-next'});return true;}
                    assert.equal(cursor,'fixture-next');
                    result=result.slice(1);
                }
                await json({notifications:result,has_more:false});
                return true;
            }});
        t.after(c.close);
        const {page}=c, button=page.locator('#notification-filter-btn'), modal=page.locator('.notification-filter-overlay');
        await page.locator('.notification-item[data-notification-id="1"]').waitFor();
        const open=async()=>{await button.click();await modal.waitFor();};
        const input=id=>modal.locator('.notification-filter-type input[value="'+id+'"]');
        const apply=async()=>{await modal.locator('[data-nf-apply]').click();await modal.waitFor({state:'hidden'});};
        const ids=()=>page.locator('.notification-item').evaluateAll(rows=>rows.map(r=>Number(r.dataset.notificationId)).sort((a,b)=>a-b));
        await open();
        assert.equal(await input('quote').count(),0);
        assert.equal(await input('reward').count(),1);
        const categories=['like','reply','repost','mention','follow','star','post','dm','group','reward',
            'poll','scheduled','admin','account','moderation','verification','community_note'];
        assert.deepEqual(await modal.locator('.notification-filter-type input').evaluateAll(rows=>rows.map(r=>r.value)),categories);
        const overflow=await modal.locator('.notification-filter-modal').evaluate(el=>{
            const r=el.getBoundingClientRect(), body=el.querySelector('.notification-filter-body');
            return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1&&body.scrollWidth<=body.clientWidth+1;
        });
        assert.equal(overflow,true);
        await input('reward').check();
        let count=requests.length;
        await apply();
        await page.waitForFunction(()=>document.querySelectorAll('.notification-item').length===1&&document.querySelector('[data-notification-id="2"]'));
        assert.deepEqual(requests.slice(count).at(-1).selected,['badge_earned']);
        assert.deepEqual(await ids(),[2]);
        assert.match(await page.locator('[data-notification-id="2"] .notification-message').textContent(),/_Poster_/);
        await open();
        assert.equal(await input('reward').isChecked(),true);
        await input('scheduled').check();
        count=requests.length;await apply();
        await page.locator('.notification-item[data-notification-id="1"]').waitFor();
        await page.locator('.notification-item[data-notification-id="2"]').waitFor();
        assert.equal(unionPaged,true);
        assert.deepEqual(await ids(),[1,2]);
        const unionCalls=requests.slice(count);
        assert.ok(unionCalls.some(r=>r.cursor==='fixture-next'));
        for(const r of unionCalls) assert.deepEqual(new Set(r.selected),new Set(['badge_earned','scheduled_post']));
        await open();
        await modal.locator('[data-nf-clear]').click();
        for(const category of categories) await input(category).check();
        count=requests.length;await apply();
        await page.locator('.notification-item[data-notification-id="8"]').waitFor();
        assert.deepEqual(new Set(requests.slice(count).at(-1).selected),new Set(types));
        assert.equal(requests.slice(count).at(-1).selected.length,types.length);
        await open();
        await modal.locator('[data-nf-clear]').click();
        await input('reward').check(); await input('follow').check();
        await modal.locator('[data-nf-user-input]').fill('Friend');
        await modal.locator('[data-invite-user="534"]').click();
        count=requests.length;await apply();
        await page.waitForFunction(()=>document.querySelectorAll('.notification-item').length===1&&document.querySelector('[data-notification-id="6"]'));
        assert.deepEqual(new Set(requests.slice(count).at(-1).selected),new Set(['badge_earned','follow']));
        assert.deepEqual(requests.slice(count).at(-1).actors,['534']);
        await open();
        await modal.locator('[data-nf-clear]').click();
        count=requests.length;await apply();
        await page.locator('.notification-item[data-notification-id="8"]').waitFor();
        assert.deepEqual(requests.slice(count).at(-1).selected,[]);
        assert.deepEqual(requests.slice(count).at(-1).actors,[]);
        assert.deepEqual(await ids(),sample.map(n=>n.id));
        assert.deepEqual(c.errors,[]);
    });
}
