import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient, makePosts} from './support/client-harness.mjs';

const deps=process.env.NYAITTER_BROWSER_DEPS;
const engines=['chromium',...(process.env.NYAITTER_WEBKIT_PATH?['webkit']:[])];
const allKeys=['home','explore','notifications','likes','stars','lists','analytics','ranking','dm','profile','settings','spaces','groups','hub','admin_reports'];
const allowed=allKeys.filter(key=>key!=='admin_reports');
const pcBar=['home','explore','notifications','dm','profile','settings'];
const mobileBar=['home','explore','dm','notifications','settings'];
const zones=bar=>({bar:[...bar],more:allKeys.filter(key=>!bar.includes(key))});
const initialMenu=()=>({pc:zones(pcBar),mobile:zones(mobileBar)});
const hrefs={home:'#',explore:'#explore',notifications:'#notifications',dm:'#dm',settings:'#settings',profile:'#profile/17',likes:'#likes',stars:'#bookmarks',lists:'#lists',analytics:'#analytics',ranking:'#ranking',spaces:'#stages',groups:'#groups',hub:'#hub',admin_reports:'#admin/reports'};

async function fixture(t,engine,mobile,{normalizeSettings=null}={}){
    const badges=[{id:'role:verified',type:'role',title:'Verified'},{id:'reward:first_post',type:'reward',title:'Poster'}];
    let user={id:17,name:'Viewer',handle_id:'viewer',me:'Fixture',badges:[badges[0]],available_badges:badges,
        default_badges:[badges[0].id],settings:{theme:mobile?'light':'dark',side_menu:initialMenu(),home_tabs:['foryou','following']}};
    const saved=[], submittedSettings=[];
    let gate=null;
    const c=await openClient({engine,mobile,width:mobile?390:1280,height:mobile?844:900,posts:makePosts(3),initialHash:'#settings',
        onApi:async({api,json,route})=>{
            if(api==='/auth/me'){await json({user});return true;}
            if(api==='/users/me'&&route.request().method()==='PUT'){
                const body=route.request().postDataJSON();
                const normalization=normalizeSettings?.(body.settings,saved.length) || {};
                user={...user,...body,settings:{...user.settings,...body.settings,...normalization}};
                saved.push(structuredClone(body.settings.side_menu));
                submittedSettings.push(structuredClone(body.settings));
                const submittedUser=structuredClone(user);
                if(gate){
                    const held=gate;gate=null;held.started.resolve();
                    await held.release.promise;
                }
                await json({user:submittedUser});return true;
            }
            return false;
        }});
    t.after(c.close);
    const search=c.page.locator('#settings-search-input');
    await search.waitFor();
    await search.fill('サイドメニュー');
    await c.page.locator('#settings-search-results [data-settings-destination="menu"]').first().click();
    await c.page.locator('[data-settings-panel="menu"]').waitFor();
    return {...c,saved,submittedSettings,user:()=>user,holdSave(){
        gate={started:Promise.withResolvers(),release:Promise.withResolvers()};
        return gate;
    }};
}
function outletList(page,outlet,zone){
    return page.locator(`[data-settings-panel="menu"] #side-menu-${outlet}-${zone} .side-menu-list`);
}
async function keys(list){
    return list.locator(':scope > .side-menu-item').evaluateAll(els=>els.map(el=>el.dataset.itemKey));
}
async function currentZones(page,outlet){
    return {bar:await keys(outletList(page,outlet,'bar')),more:await keys(outletList(page,outlet,'more'))};
}
function expectedVisible(zone){return zone.filter(key=>allowed.includes(key));}
async function selectOutlet(page,outlet){
    const tab=page.locator(`#side-menu-tab-${outlet}`);
    await tab.click();
    assert.equal(await tab.getAttribute('aria-selected'),'true');
    await outletList(page,outlet,'bar').waitFor({state:'visible'});
}
async function dockKeys(page,mobile){
    return page.evaluate(({hrefs,mobile})=>{
        const keyByHref=new Map(Object.entries(hrefs).map(([key,href])=>[href,key]));
        return [...document.querySelectorAll('#nav-menu-top > a.nav-item')]
            .filter(el=>el.getClientRects().length)
            .map(el=>({key:keyByHref.get(el.getAttribute('href')),rect:el.getBoundingClientRect()}))
            .filter(x=>x.key).sort((a,b)=>mobile?a.rect.x-b.rect.x:a.rect.y-b.rect.y).map(x=>x.key);
    },{hrefs,mobile});
}
async function expectSave(c,action,outlet,bar,more){
    const count=c.saved.length;
    const result=c.page.waitForResponse(r=>r.url().includes('/fixture-api/users/me')&&r.request().method()==='PUT');
    await action();
    const r=await result;assert.equal(r.status(),200);
    assert.equal(c.saved.length,count+1);
    const sent=c.saved.at(-1)[outlet];
    assert.deepEqual(expectedVisible(sent.bar),bar);
    assert.deepEqual(expectedVisible(sent.more),more);
    assert.deepEqual(await currentZones(c.page,outlet),{bar,more});
    return c.saved.at(-1);
}

for(const engine of engines)for(const mobile of [true,false]){
    test(`${engine} ${mobile?'mobile':'desktop'}: menu with existing badges populates, saves both outlets and survives back/refresh`,{skip:!deps,timeout:80000},async t=>{
        const c=await fixture(t,engine,mobile),{page}=c;
        const badgePicker=page.locator('#settings-post-badges .side-menu-customizer');
        assert.equal(await badgePicker.count(),1,'actual shared-class profile picker exists');
        const badgeState=()=>badgePicker.locator('.side-menu-zone').evaluateAll(els=>els.map(el=>({zone:el.dataset.zone,hidden:el.hidden,items:[...el.querySelectorAll('.side-menu-item')].map(i=>i.dataset.badgeId)})));
        const originalBadges=await badgeState();
        assert.ok(originalBadges.length===2&&originalBadges.some(z=>z.items.length),'profile fixture populated');
        const tabs=page.locator('[data-settings-panel="menu"] .side-menu-outlet-tabs');
        const layout=await tabs.evaluate(el=>{
            const r=el.getBoundingClientRect(),cs=getComputedStyle(el),buttons=[...el.querySelectorAll('button')].map(b=>({x:b.getBoundingClientRect().x,right:b.getBoundingClientRect().right,width:b.getBoundingClientRect().width,scroll:b.scrollWidth,flex:getComputedStyle(b).flex}));
            return {right:r.right-parseFloat(cs.paddingRight)-parseFloat(cs.borderRightWidth),width:r.width,buttons,wrap:cs.flexWrap,overflow:cs.overflowX};
        });
        t.diagnostic(JSON.stringify({engine,mobile,layout,pc:await currentZones(page,'pc'),dock:await dockKeys(page,mobile),badges:originalBadges}));
        // Full visible width, without sacrificing natural label size.
        assert.ok(Math.abs(layout.buttons.at(-1).right-layout.right)<2,'tab row has no unexplained right-side blank');
        assert.ok(Math.abs(layout.buttons[0].width-layout.buttons[1].width)<3,'two tabs use equal width in normal Japanese labels');
        assert.equal(layout.wrap,'nowrap');assert.equal(layout.overflow,'auto');
        const pcInitial={bar:pcBar,more:expectedVisible(zones(pcBar).more)};
        const mobileInitial={bar:mobileBar,more:expectedVisible(zones(mobileBar).more)};
        assert.deepEqual(await currentZones(page,'pc'),pcInitial);
        if(mobile)assert.deepEqual(await dockKeys(page,true),mobileBar);
        else assert.deepEqual(await dockKeys(page,false),pcBar);
        await selectOutlet(page,'mobile');
        assert.deepEqual(await currentZones(page,'mobile'),mobileInitial);
        assert.deepEqual(await badgeState(),originalBadges,'outlet switching must not hide/rebind badge picker');

        const reordered=[...mobileBar];[reordered[1],reordered[2]]=[reordered[2],reordered[1]];
        await expectSave(c,()=>outletList(page,'mobile','bar').locator('[data-item-key="dm"] [data-action="move-up"]').click(),'mobile',reordered,mobileInitial.more);
        if(mobile)await page.waitForFunction(expected=>{
            const visible=[...document.querySelectorAll('#nav-menu-top > a.nav-item')].filter(el=>el.getClientRects().length).sort((a,b)=>a.getBoundingClientRect().x-b.getBoundingClientRect().x);
            return JSON.stringify(visible.map(el=>el.getAttribute('href')))===JSON.stringify(expected);
        },reordered.map(k=>hrefs[k]));
        const moreWithoutLikes=mobileInitial.more.filter(k=>k!=='likes');
        await expectSave(c,()=>outletList(page,'mobile','more').locator('[data-item-key="likes"] [data-action="to-bar"]').click(),'mobile',[...reordered,'likes'],moreWithoutLikes);
        const movedBack=[...moreWithoutLikes,'likes'];
        await expectSave(c,()=>outletList(page,'mobile','bar').locator('[data-item-key="likes"] [data-action="to-more"]').click(),'mobile',reordered,movedBack);
        await selectOutlet(page,'pc');
        assert.deepEqual(await currentZones(page,'pc'),pcInitial,'other outlet settings unaffected');
        const pcReordered=[...pcBar];[pcReordered[1],pcReordered[2]]=[pcReordered[2],pcReordered[1]];
        await expectSave(c,()=>outletList(page,'pc','bar').locator('[data-item-key="notifications"] [data-action="move-up"]').click(),'pc',pcReordered,pcInitial.more);
        if(!mobile)await page.waitForFunction(expected=>{
            const keys=[...document.querySelectorAll('#nav-menu-top > a.nav-item')].filter(el=>el.getClientRects().length).sort((a,b)=>a.getBoundingClientRect().y-b.getBoundingClientRect().y);
            return JSON.stringify(keys.map(el=>el.getAttribute('href')))===JSON.stringify(expected);
        },pcReordered.map(k=>hrefs[k]));
        await selectOutlet(page,'mobile');
        assert.deepEqual(await currentZones(page,'mobile'),{bar:reordered,more:movedBack});

        // Navigate away using settings back and search, then reload from the
        // real mock server persistence (rather than relying on stale DOM).
        await page.locator('#settings-back-btn').click();
        await page.waitForFunction(()=>location.hash==='#settings');
        await page.locator('#settings-search-input').fill('');
        await page.locator('#settings-search-input').fill('サイドメニュー');
        const result=page.locator('#settings-search-results [data-settings-destination="menu"]').first();
        await result.waitFor();await result.click();
        await page.locator('[data-settings-panel="menu"]').waitFor();
        await selectOutlet(page,'mobile');
        assert.deepEqual(await currentZones(page,'mobile'),{bar:reordered,more:movedBack});
        await page.reload();
        await page.locator('[data-settings-panel="menu"]').waitFor();
        assert.deepEqual(await currentZones(page,'pc'),{bar:pcReordered,more:pcInitial.more});
        await selectOutlet(page,'mobile');
        assert.deepEqual(await currentZones(page,'mobile'),{bar:reordered,more:movedBack});
        assert.deepEqual(await badgeState(),originalBadges);
        assert.deepEqual(c.errors,[]);
    });
}

async function waitSaved(c,count){
    for(let attempt=0;attempt<200&&c.saved.length<count;attempt++)await new Promise(r=>setTimeout(r,30));
    assert.equal(c.saved.length,count,'queued HTTP save reached server');
}

for(const engine of engines) {
    test(`${engine}: rapid menu edits survive a delayed stale response while unrelated normalization is accepted`,{skip:!deps,timeout:60000},async t=>{
        const canonicalHome=['following','foryou','announce'];
        const c=await fixture(t,engine,true,{normalizeSettings:(settings,index)=>index===0?{home_tabs:canonicalHome}:{}});
        const {page}=c;
        await selectOutlet(page,'mobile');
        const hold=c.holdSave();
        t.after(()=>hold.release.resolve());
        await outletList(page,'mobile','bar').locator('[data-item-key="dm"] [data-action="move-up"]').click();
        await hold.started.promise;
        const first=c.saved[0].mobile.bar;
        assert.deepEqual(first,['home','dm','explore','notifications','settings']);
        await outletList(page,'mobile','bar').locator('[data-item-key="notifications"] [data-action="move-up"]').click();
        const expected=['home','dm','notifications','explore','settings'];
        assert.deepEqual(await keys(outletList(page,'mobile','bar')),expected);
        assert.equal(c.saved.length,1);
        hold.release.resolve();
        await waitSaved(c,2);
        t.diagnostic(JSON.stringify({engine,first,expected,second:c.saved[1].mobile.bar,normalizedHome:c.submittedSettings[1].home_tabs}));
        assert.deepEqual(c.saved[1].mobile.bar,expected,'queued PUT contains the second local reorder');
        assert.deepEqual(c.submittedSettings[1].home_tabs,canonicalHome,'untouched server-normalized preference survives response merge');
        await page.reload();
        await page.locator('[data-settings-panel="menu"]').waitFor();
        await selectOutlet(page,'mobile');
        assert.deepEqual(await keys(outletList(page,'mobile','bar')),expected);
        assert.deepEqual(c.user().settings.home_tabs,canonicalHome);
        assert.deepEqual(c.errors,[]);
    });
}

test('common model save queue also preserves a Home tab edit made during a Side Menu write',{skip:!deps,timeout:60000},async t=>{
    const c=await fixture(t,'chromium',true),{page}=c;
    await selectOutlet(page,'mobile');
    const hold=c.holdSave();
    t.after(()=>hold.release.resolve());
    await outletList(page,'mobile','bar').locator('[data-item-key="dm"] [data-action="move-up"]').click();
    await hold.started.promise;
    const search=page.locator('#settings-search-input');
    await search.fill('');
    await search.fill('ホーム');
    await page.locator('#settings-search-results [data-settings-destination="home"]').first().click();
    await page.locator('[data-settings-panel="home"]').waitFor();
    await page.locator('#home-tabs-list [data-tab-key="following"] [data-action="move-up"]').click();
    assert.equal(c.saved.length,1);
    hold.release.resolve();
    await waitSaved(c,2);
    assert.deepEqual(c.submittedSettings[1].home_tabs,['following','foryou']);
    assert.deepEqual(c.saved[1].mobile.bar,['home','dm','explore','notifications','settings']);
    await page.reload();
    await page.locator('[data-settings-panel="home"]').waitFor();
    assert.deepEqual(await page.locator('#home-tabs-list > .home-tab-item:not(.is-hidden)').evaluateAll(els=>els.map(el=>el.dataset.tabKey)),['following','foryou']);
    assert.deepEqual(c.errors,[]);
});
