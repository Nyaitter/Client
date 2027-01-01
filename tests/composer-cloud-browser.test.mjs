import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openClient,openNewPostComposer,makePosts} from './support/client-harness.mjs';
const deps=process.env.NYAITTER_BROWSER_DEPS;
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
const textOf=locator=>locator.evaluate(el=>(el.value??el.textContent??'').trim());
async function until(predicate,label){
    for(let i=0;i<150;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,30));}
    assert.ok(predicate(),label);
}
function fixture({pauseFirstPrepare=false, opaqueWebKitUploadBody=false}={}){
    let revision=0,state={full:null,quick:null,manual:[]};
    const files=new Map(),requests=[],submitted=[],fileRequests=[];
    let uploadCounter=0,releaseFirst,nextRead=null;
    const firstGate=new Promise(resolve=>{releaseFirst=resolve;});
    async function onApi({api,url,route,json}){
        const method=route.request().method();
        if(api==='/post-drafts'){
            requests.push(method);
            if(method==='GET'){
                const payload=JSON.parse(JSON.stringify({revision,state})),gate=nextRead;
                if(gate){nextRead=null;gate.started.resolve();await gate.release.promise;}
                await json(payload);
            }
            else{
                const body=route.request().postDataJSON();
                if(body.base_revision!==revision)await route.fulfill({status:409,json:{error:'draft_revision_conflict',revision,state}});
                else{state=body.state;revision++;await json({revision,state});}
            }
            return true;
        }
        if(api==='/uploads/prepare'){
            const key='attachments/17/fixture-'+(++uploadCounter)+'.gif';
            if(pauseFirstPrepare&&uploadCounter===1){await firstGate;try{await json({id:key,key});}catch(_){}return true;}
            await json({id:key,key});return true;
        }
        if(api.startsWith('/uploads/')&&method==='PUT'){
            const key=decodeURIComponent(api.slice('/uploads/'.length));
            const bytes=route.request().postDataBuffer(),contentType=route.request().headers()["content-type"];
            fileRequests.push({method,key,length:bytes?.length??null,contentType});
            // WPE's intercepted raw request does not expose its body to
            // Playwright. The fixture server stores the known test image
            // for that one exact upload; the UI test still checks its bytes
            // before upload and after actual page reload.
            assert.equal(contentType,'image/gif');
            if(bytes)assert.deepEqual(bytes,gif);
            else assert.ok(opaqueWebKitUploadBody,'unexpected absent upload body');
            files.set(key,bytes||gif);
            await json({id:key,key,contentType:'image/gif',size:gif.length});return true;
        }
        if(api==='/post-drafts/attachment'||api==='/uploads/download'){
            const key=url.searchParams.get('file_id');
            const bytes=files.get(key);
            fileRequests.push({method,key,length:bytes?.length??null});
            await route.fulfill(bytes?{status:200,contentType:'image/gif',body:bytes}:{status:404,json:{}});
            return true;
        }
        if(api==='/posts'&&method==='POST'){
            const body=route.request().postDataJSON();submitted.push(body);
            await json({post:{id:999,userid:17,author:{id:17,name:'Viewer'},content:body.content,
                attachments:body.attachments||[],created_at:new Date().toISOString()},success:true,queued:false});
            return true;
        }
        return false;
    }
    return {onApi,requests,submitted,fileRequests,getState:()=>state,uploadCount:()=>uploadCounter,releaseFirst,
        pauseNextDraftGet(){const gate={started:Promise.withResolvers(),release:Promise.withResolvers()};nextRead=gate;return gate;},
        prependManual(draft){state={...state,manual:[draft,...state.manual]};revision++;},
    };
}

for(const engine of ['chromium','webkit'])test('Cloud provisional automatically restores old device draft + file after actual reload ('+engine+')',{
    skip:!deps||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH)
},async t=>{
    const f=fixture({opaqueWebKitUploadBody:engine==='webkit'});
    const {page,close,errors}=await openClient({engine,posts:makePosts(2),initialHash:'#settings',onApi:f.onApi});
    t.after(close);
    await page.evaluate(()=>localStorage.setItem('nyaitter-composer-draft:17',JSON.stringify({
        content:'Historical device draft',files:[],polls:[]
    })));
    let modal=await openNewPostComposer(page);
    await page.waitForFunction(()=> (document.querySelector('#post-modal #post-content')?.value??
        document.querySelector('#post-modal #post-content')?.textContent??'').trim()==='Historical device draft');
    await until(()=>f.getState().full?.content==='Historical device draft','legacy draft not migrated');
    await modal.locator('#post-content').fill('てすと');
    await modal.locator('#file-input').setInputFiles({name:'fixture.gif',mimeType:'image/gif',buffer:gif});
    await modal.locator('.file-preview-item img').waitFor();
    assert.deepEqual(await modal.locator('#file-input').evaluate(async el=>Array.from(new Uint8Array(await el.files[0].arrayBuffer()))),Array.from(gif));
    await modal.locator('.post-lock-button').click();
    await until(()=>f.getState().full?.content==='てすと'&&f.getState().full?.files?.length===1&&f.getState().full?.settings?.lock===true,
        'cloud working record not synchronized with attachment and settings');
    const metadata=f.getState().full.files[0];
    assert.ok(metadata.id&&metadata.key);
    assert.equal(f.uploadCount(),1);
    await modal.locator('.modal-close-btn').click();await modal.waitFor({state:'hidden'});
    await page.reload();
    modal=await openNewPostComposer(page);
    await page.waitForFunction(()=> (document.querySelector('#post-modal #post-content')?.value??
        document.querySelector('#post-modal #post-content')?.textContent??'').trim()==='てすと');
    try { await modal.locator('.file-preview-item img').waitFor(); }
    catch(error){
        t.diagnostic(JSON.stringify({state:f.getState(),requests:f.requests,fileRequests:f.fileRequests,errors,
            tray:await modal.locator('.file-preview-container').evaluate(el=>({html:el.innerHTML,count:el.children.length})),
            input:await modal.locator('#file-input').evaluate(el=>Array.from(el.files||[],x=>({name:x.name,size:x.size}))),
            alerts:await page.locator('body').innerText().catch(()=>null)}).slice(0,3000));throw error;
    }
    assert.equal(await modal.locator('#file-input').evaluate(el=>el.files[0].name),'fixture.gif');
    assert.deepEqual(await modal.locator('#file-input').evaluate(async el=>Array.from(new Uint8Array(await el.files[0].arrayBuffer()))),Array.from(gif));
    assert.equal(await modal.locator('.file-preview-item').getAttribute('data-attach-id'),metadata.id);
    assert.equal(await modal.locator('.post-lock-button').evaluate(el=>el.classList.contains('active')),true);
    assert.equal(f.uploadCount(),1,'reopen uploaded existing attachment again');
    // Send successful direct fixture (queue-specific result tested separately).
    await modal.locator('#post-submit-button').click();await modal.waitFor({state:'hidden'});
    await until(()=>f.getState().full===null,'exact successful draft was not cleared');
    assert.equal(f.submitted.length,1);
    assert.equal(f.submitted[0].attachments[0].key,metadata.key);
    modal=await openNewPostComposer(page);
    assert.equal(await textOf(modal.locator('#post-content')),'');
    assert.deepEqual(errors,[]);
});

async function swipe(page,x,y,dy=-90){
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for(let i=1;i<=6;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+dy*i/6}]});
        await page.waitForTimeout(16);}
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await cdp.detach();
}
test('Quick inherited content moves into full and old full provisional becomes manual once',{skip:!deps},async t=>{
    const f=fixture();
    const {page,close,errors}=await openClient({posts:makePosts(2),initialHash:'#home',onApi:f.onApi});
    t.after(close);
    let modal=await openNewPostComposer(page);
    await modal.locator('#post-content').fill('Existing full provisional');
    await until(()=>f.getState().full?.content==='Existing full provisional','full did not sync');
    await modal.locator('.modal-close-btn').click();await modal.waitFor({state:'hidden'});
    const nav=await page.locator('#left-nav').boundingBox();
    await swipe(page,nav.x+nav.width/2,nav.y+nav.height/2);
    const quick=page.locator('.modern-dock-composer');
    await quick.locator('#post-content').waitFor();
    const qe=quick.locator('#post-content');
    assert.equal(await textOf(qe),'');
    await qe.fill('Inherited quick content');
    await until(()=>f.getState().quick?.content==='Inherited quick content','quick did not sync');
    await qe.evaluate(el=>{window.__quickIdentity=el;if(el instanceof HTMLTextAreaElement)el.setSelectionRange(el.value.length,el.value.length);else getSelection().collapse(el,el.childNodes.length);});
    const rect=await qe.boundingBox();
    await swipe(page,rect.x+rect.width*.8,rect.y+rect.height*.7);
    modal=page.locator('#post-modal:not(.hidden)');
    await modal.locator('#post-content').waitFor();
    assert.equal(await textOf(modal.locator('#post-content')),'Inherited quick content');
    assert.equal(await modal.locator('#post-content').evaluate(el=>el===window.__quickIdentity),true);
    await until(()=>f.getState().full?.content==='Inherited quick content'&&f.getState().quick===null&&
        f.getState().manual.some(item=>item.content==='Existing full provisional'),'promotion CAS did not complete');
    assert.equal(f.getState().manual.filter(item=>item.content==='Existing full provisional').length,1);
    assert.deepEqual(errors,[]);
});

test('Pending raw image survives actual page reload before cloud upload, then staging is removed only after CAS',{skip:!deps},async t=>{
    const f=fixture({pauseFirstPrepare:true});
    const {page,close}=await openClient({posts:makePosts(2),initialHash:'#settings',onApi:f.onApi});
    t.after(()=>{f.releaseFirst();return close();});
    let modal=await openNewPostComposer(page);
    await modal.locator('#post-content').fill('Pending upload survives');
    await modal.locator('#file-input').setInputFiles({name:'fixture.gif',mimeType:'image/gif',buffer:gif});
    await until(()=>f.uploadCount()===1,'upload prepare not entered');
    const stageId=await page.waitForFunction(async()=>{
        const cache=JSON.parse(localStorage.getItem('nyaitter-draft-sync:17:17')||'null');
        const id=cache?.pending?.full?.draft?.files?.[0]?.pendingId;
        if(!id)return false;
        return await new Promise(resolve=>{
            const req=indexedDB.open('nyaitter-pending-draft-files',1);
            req.onerror=()=>resolve(false);
            req.onsuccess=()=>{
                const db=req.result;
                const tx=db.transaction('files'),get=tx.objectStore('files').get(id);
                get.onsuccess=()=>{resolve(get.result instanceof Blob&&get.result.size>0?id:false);db.close();};
                get.onerror=()=>{resolve(false);db.close();};
            };
        });
    }).then(handle=>handle.jsonValue());
    assert.ok(stageId);
    assert.equal(f.getState().full?.files?.length||0,0,'pending key leaked to cloud metadata');
    await page.reload();
    f.releaseFirst();
    modal=await openNewPostComposer(page);
    await modal.locator('.file-preview-item img').waitFor();
    assert.equal(await textOf(modal.locator('#post-content')),'Pending upload survives');
    assert.equal(await modal.locator('#file-input').evaluate(el=>el.files[0].name),'fixture.gif');
    await until(()=>f.getState().full?.content==='Pending upload survives'&&f.getState().full?.files?.length===1,
        'pending upload did not resume and CAS');
    assert.ok(f.getState().full.files[0].key);
    assert.equal('pendingId' in f.getState().full.files[0],false);
    await page.waitForFunction(async id=>{
        return await new Promise(resolve=>{
            const req=indexedDB.open('nyaitter-pending-draft-files',1);
            req.onerror=()=>resolve(false);
            req.onsuccess=()=>{
                const db=req.result;const tx=db.transaction('files'),get=tx.objectStore('files').get(id);
                get.onsuccess=()=>{resolve(get.result===undefined);db.close();};
                get.onerror=()=>{resolve(false);db.close();};
            };
        });
    },stageId);
});


for(const engine of ['chromium','webkit'])test('Reopening draft list during an older GET shows the new remote draft without a third open ('+engine+')',{
    skip:!deps||(engine==='webkit'&&!process.env.NYAITTER_WEBKIT_PATH),timeout:60000
},async t=>{
    const f=fixture();
    const {page,close,errors}=await openClient({engine,mobile:false,posts:makePosts(2),initialHash:'#settings',onApi:f.onApi});
    t.after(close);
    const modal=await openNewPostComposer(page);
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('nyaitter-draft-sync:17:17')||'null')?.revision===0);
    const gate=f.pauseNextDraftGet();t.after(()=>gate.release.resolve());
    const submit=modal.locator('#post-submit-button'),menu=modal.locator('.post-drafts-menu');
    await submit.press('Shift+F10');await menu.waitFor();await gate.started.promise;
    assert.equal(await menu.locator('.post-drafts-menu-empty').count(),1);
    await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
    f.prependManual({id:'elsewhere',savedAt:Date.now(),content:'Remote newer draft',files:[],polls:[]});
    await submit.press('Shift+F10');await menu.waitFor();
    gate.release.resolve();
    // The reopened, still-visible menu must hydrate from a GET which starts
    // after the older in-flight snapshot, without another user interaction.
    await menu.getByText('Remote newer draft',{exact:true}).waitFor({timeout:5000});
    assert.deepEqual(f.requests.filter(method=>method==='PUT'),[]);
    await menu.getByText('Remote newer draft',{exact:true}).click();
    assert.equal(await textOf(modal.locator('#post-content')),'Remote newer draft');
    assert.deepEqual(errors,[]);
});
