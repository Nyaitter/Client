import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const peer = { id: 534, name: 'Friend' };
const message = { id:'target', type:'user', userid:534, content:'報告対象 <img src=x>', created_at:'2027-01-02T00:00:00Z' };
const room = { id:'demo', member:[17,534], is_accepted:true, unread_count:0, post:[message] };
const v = 'a'.repeat(64);
const row = (id, opts={}) => ({ id, userid:534, type:'user', version:v, content:id, target:false, ...opts });
const context = { target_id:'target', authors:[peer], messages:[
    row('previous',{content:'直前の会話'}), row('target',{target:true,content:message.content})
] };
const engines = ['chromium', ...(process.env.NYAITTER_WEBKIT_PATH ? ['webkit'] : [])];

for (const engine of engines) test(engine+' DM report opens from real message menu, explicit consent, exact payload, old evidence safe', {timeout:90000}, async t => {
    const sent = []; let previewContext = context;
    const client = await openClient({
        engine, mobile:true, source:true, initialHash:'#dm/demo',
        onApi: async ({api,route,json}) => {
            if (api === '/dm/keys/material') return route.fulfill({status:410,json:{}}),true;
            if (api === '/dm/demo') return json({dm:[room],members:[peer]}),true;
            if (api === '/dm') return json({dm:[room],members:[peer]}),true;
            if (api === '/reports/dm-message-context') return json(previewContext),true;
            if (api === '/reports' && route.request().method()==='POST') {
                sent.push(route.request().postDataJSON()); return json({success:true,report:{id:5}}),true;
            }
            return false;
        }
    });
    t.after(client.close);
    const {page}=client;
    await page.locator('[data-msg-id="target"] .mcs-msg-more').first().click();
    await page.locator('.report-dm-message-btn').click();
    const modal=page.locator('#report-modal');
    await modal.waitFor({state:'visible'});
    const target=modal.locator('#report-dm-evidence .is-target');
    await target.waitFor();
    assert.match(await target.textContent(), /報告対象 <img src=x>/);
    assert.equal(await target.locator('img').count(),0);
    assert.match(await modal.locator('#report-dm-evidence').textContent(), /直前の会話/);
    const submit=modal.locator('button[type="submit"]');
    assert.equal(await submit.isDisabled(),true);
    await modal.locator('#report-description').fill('reason');
    assert.equal(await submit.isDisabled(),true);
    assert.equal(sent.length,0);
    await modal.locator('#report-dm-evidence input').check();
    assert.equal(await submit.isDisabled(),false);
    await submit.click();
    await page.waitForFunction(()=>document.querySelector('#report-modal')?.classList.contains('hidden'));
    assert.equal(sent.length,1);
    assert.deepEqual(sent[0],{target_kind:'dm_message',target_id:'demo:target',description:'reason',
        dm_message_evidence:{confirmed:true,messages:[{id:'previous',version:v,plaintext:null},{id:'target',version:v,plaintext:null}]}});
    assert.equal(await page.locator('#report-dm-evidence').count(),0);
    // Confirm exact E2E handling via the actual module, not a second UI path.
    const result=await page.evaluate(async ({v})=>{
        const { prepareDmReportEvidence }=await import('/js/modules/dmReportEvidence.js');
        const client=globalThis.NyaitterClientInstance;
        const original=client.request;
        client.request=async()=>({target_id:'target',authors:[],messages:[
            {id:'old',version:v,encrypted:true,e2e:{v:2},target:false},
            {id:'target',version:v,encrypted:true,e2e:{v:2},target:true}
        ]});
        try{
            return await prepareDmReportEvidence(client,'demo:target',{decrypt:async(_,m)=>m.id==='target'?'decoded target':null});
        }finally{client.request=original;}
    },{v});
    assert.equal(result.targetReadable,true);
    assert.deepEqual(result.submission.messages,[{id:'old',version:v,plaintext:null},{id:'target',version:v,plaintext:'decoded target'}]);
    assert.equal(result.rows[0].source,'unavailable');
    assert.equal(result.rows[1].source,'reporter');
    // Historical review must not stringify historic ciphertext or unrelated records.
    await page.evaluate(async()=>{
        globalThis.NyaitterClientInstance.reports.get=async()=>({report:{
            id:5,status:'resolved',target_kind:'dm_message',target_snapshot:{
                subjectUser:{id:534,name:'Friend'},message:{id:'target',e2e:{data:'SENSITIVE_CIPHER'}},
                dm:{recentMessages:[{content:'UNRELATED_FUTURE'}]}
            }
        }});
        const {showAdminReportDetailScreen}=await import('/js/screens/adminScreen.js');
        await showAdminReportDetailScreen(5,()=>{});
    });
    const host=page.locator('#admin-reports-content');
    await host.locator('.dm-report-evidence-row').waitFor({state:'attached'});
    const content=await host.textContent();
    assert.doesNotMatch(content,/SENSITIVE_CIPHER|UNRELATED_FUTURE/);
    assert.match(content,/以前の報告には/);
    assert.deepEqual(client.errors,[]);
});

for (const engine of engines) test(engine+' encrypted target unavailable blocks real report submission', {timeout:90000},async t=>{
    const client=await openClient({
        engine, mobile:true, source:true, initialHash:'#dm/demo',
        onApi: async ({api,route,json})=>{
            if(api==='/dm/keys/material')return route.fulfill({status:410,json:{}}),true;
            if(api==='/dm/demo'||api==='/dm')return json({dm:[room],members:[peer]}),true;
            if(api==='/reports/dm-message-context')return json({target_id:'target',authors:[peer],
                messages:[row('target',{target:true,encrypted:true,content:null})]}),true;
            if(api==='/reports'&&route.request().method()==='POST')assert.fail('must not submit');
            return false;
        }
    });
    t.after(client.close);
    const {page}=client;
    await page.locator('[data-msg-id="target"] .mcs-msg-more').first().click();
    await page.locator('.report-dm-message-btn').click();
    await page.locator('#report-dm-evidence .is-target').waitFor();
    assert.equal(await page.locator('#report-dm-evidence input').isDisabled(),true);
    assert.equal(await page.locator('#report-form button[type="submit"]').isDisabled(),true);
    assert.match(await page.locator('#report-modal-error').textContent(),/提出できません/);
    assert.deepEqual(client.errors,[]);
});

for(const engine of engines)test(engine+' real AES-GCM E2E preview decrypts wrapped conversation key; only reviewed text submitted', {timeout:90000},async t=>{
    let fixtureContext=null;
    const sent=[];
    const client=await openClient({
        engine,mobile:true,source:true,initialHash:'#dm/demo',
        onApi:async({api,route,json})=>{
            if(api==='/dm/keys/material')return route.fulfill({status:410,json:{}}),true;
            if(api==='/dm/demo'||api==='/dm')return json({dm:[room],members:[peer]}),true;
            if(api==='/reports/dm-message-context')return json(fixtureContext),true;
            if(api==='/reports'&&route.request().method()==='POST'){
                sent.push(route.request().postDataJSON());return json({success:true,report:{id:12}}),true;
            }
            return false;
        }
    });
    t.after(client.close);
    const {page}=client;
    await page.locator('[data-msg-id="target"] .mcs-msg-more').first().waitFor();
    fixtureContext=await page.evaluate(async ({v})=>{
        const {setupDmKeyCode,dmE2EBytesToBase64url:b64,dmE2EBase64urlToBytes:bytes,dmE2EEncryptContent}=await import('/js/modules/dmCrypto.js');
        const api=globalThis.NyaitterClientInstance.dm;
        let material;
        api.issueKeyAnswer=async()=>({answer:b64(crypto.getRandomValues(new Uint8Array(32)))});
        api.setupKey=async value=>{material=value;return{version:1}};
        await setupDmKeyCode(17,'123456');
        // Generate an independent ECDH wrapping identity, wrap the shared
        // conversation key for the reporter's actual generated public key.
        const wrapper=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveKey','deriveBits']);
        const recipient=await crypto.subtle.importKey('spki',bytes(material.public_key).buffer,{name:'ECDH',namedCurve:'P-256'},true,[]);
        const wrapKey=await crypto.subtle.deriveKey({name:'ECDH',public:recipient},wrapper.privateKey,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
        const raw=crypto.getRandomValues(new Uint8Array(32));
        const conversationKey=await crypto.subtle.importKey('raw',raw,{name:'AES-GCM',length:256},true,['encrypt','decrypt']);
        const iv=crypto.getRandomValues(new Uint8Array(12));
        const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},wrapKey,raw));
        const packed=new Uint8Array(iv.length+encrypted.length);packed.set(iv);packed.set(encrypted,iv.length);
        const entry={wrapper_public_key:b64(new Uint8Array(await crypto.subtle.exportKey('spki',wrapper.publicKey))),wrapped_key:b64(packed)};
        api.getConversationKey=async(dm,version)=>{if(dm!=='demo'||version!==1)throw new Error('not available');return entry;};
        const previous=await dmE2EEncryptContent('demo','先行メッセージ actual',[],{version:1,key:conversationKey});
        const target=await dmE2EEncryptContent('demo','復号済み <b>target</b>',[],{version:1,key:conversationKey});
        return{target_id:'target',authors:[{id:534,name:'Friend'}],messages:[
            {id:'prior',version:v,userid:534,type:'user',target:false,encrypted:true,e2e:previous},
            {id:'target',version:v,userid:534,type:'user',target:true,encrypted:true,e2e:target},
        ]};
    },{v});
    await page.locator('[data-msg-id="target"] .mcs-msg-more').first().click();
    await page.locator('.report-dm-message-btn').click();
    const preview=page.locator('#report-dm-evidence');
    await preview.locator('.is-target').waitFor();
    assert.match(await preview.textContent(),/先行メッセージ actual/);
    assert.match(await preview.textContent(),/復号済み <b>target<\/b>/);
    assert.equal(await preview.locator('b').count(),0);
    assert.doesNotMatch(await preview.textContent(),/署名未検証|真正性未検証/);
    assert.equal(sent.length,0);
    await preview.locator('input').check();
    await page.locator('#report-form button[type="submit"]').click();
    await page.waitForFunction(()=>document.querySelector('#report-modal')?.classList.contains('hidden'));
    assert.equal(sent.length,1);
    assert.deepEqual(sent[0].dm_message_evidence,{confirmed:true,messages:[
        {id:'prior',version:v,plaintext:'先行メッセージ actual'}, {id:'target',version:v,plaintext:'復号済み <b>target</b>'}
    ]});
    assert.doesNotMatch(JSON.stringify(sent[0]),/wrapped_key|wrapper_public_key|e2e|private_key/);
    assert.deepEqual(client.errors,[]);
});
