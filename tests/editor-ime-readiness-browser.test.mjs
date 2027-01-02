import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openClient,makePosts,openNewPostComposer} from './support/client-harness.mjs';

// Point only to the exact locally built dedicated NyaitterIME candidate.
const imeDir=process.env.NYAITTER_IME_TEST_ASSETS;
const files=['dist/nyaitter-ime.min.js','data/nyaitter-ime-core.bin.gz','data/nyaitter-ime-extension.bin.gz','data/nyaitter-ime-orthography.json.gz'];
async function fixture(t,{failFirst=false}={}) {
    const assets=new Map(await Promise.all(files.map(async f=>[f,await readFile(resolve(imeDir,f))])));
    const requests=[];
    let releaseExtension, extensionArrived;
    const gate=new Promise(r=>{releaseExtension=r});
    const arrived=new Promise(r=>{extensionArrived=r});
    const client=await openClient({
        source:true,mobile:true,posts:makePosts(1),
        initialLocalStorage:{'nyaitter-ime-enabled':'true'},
        onExternalRoute:async({route,url})=>{
            const match=url.pathname.match(/\/nyaitterime\/[a-f0-9]+\/(dist\/nyaitter-ime\.min\.js|data\/nyaitter-ime-[a-z.-]+)$/);
            if(!match||!assets.has(match[1]))return false;
            const file=match[1];requests.push(file);
            const firstExtension=file.includes('extension') && requests.filter(f=>f===file).length===1;
            if(firstExtension){extensionArrived();await gate;if(failFirst){await route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},body:''});return true;}}
            await route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':file.endsWith('.js')?'application/javascript':'application/octet-stream'},body:assets.get(file)});
            return true;
        }
    });
    t.after(async()=>{releaseExtension();await client.close();});
    assert.deepEqual(requests,[],'IME must not load at app startup before opening the composer');
    const composer=await openNewPostComposer(client.page);
    const editor=composer.locator('#post-content');
    await editor.focus();
    await client.page.waitForFunction(()=>globalThis.NyaitterIME?.coreReady);
    await client.page.evaluate(async()=>{await globalThis.NyaitterIME.coreReady;});
    await arrived;
    const state=()=>editor.evaluate(async el=>{
        const {getMarkdownEditorValue}=await import('/js/modules/editor.js');
        const c=el._nyaitterImeComposition;
        return {value:getMarkdownEditorValue(el),source:c?.source??null,active:Boolean(c?.active),rt:el.querySelector('.nyaitter-ime-ruby rt')?.textContent??null};
    });
    const insert=async text=>{
        for(const ch of text)await editor.evaluate((el,data)=>el.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data})),ch);
        return state();
    };
    const backspace=()=>editor.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'deleteContentBackward'})));
    const enter=()=>editor.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Enter',code:'Enter'})));
    return {client,editor,state,insert,backspace,enter,releaseExtension,requests};
}
test('enabled composer warms one IME, commits kana if still provisional, and upgrades only a live composition', {skip:!imeDir}, async t=>{
    const {client,editor,state,insert,backspace,enter,releaseExtension,requests}=await fixture(t);
    assert.deepEqual((await insert('neko')).value,'ねこ');
    await enter();assert.equal((await state()).active,false);
    assert.deepEqual((await insert('unnti')).value,'ねこうんち');
    await backspace();assert.equal((await state()).source,'unnt');
    await insert('i');await enter();assert.equal((await state()).value,'ねこうんち');
    assert.deepEqual((await insert('neko')).value,'ねこうんちねこ');
    releaseExtension();
    await client.page.waitForFunction(async()=>Boolean((await import('/js/modules/editorIme.js')).nyaitterIme));
    await client.page.waitForFunction(()=>document.querySelector('#post-content .nyaitter-ime-ruby')?.textContent.includes('猫'));
    const live=await state();
    assert.equal(live.value,'ねこうんち猫','previously committed kana is unchanged');
    assert.equal(live.source,'neko');assert.equal(live.rt,'neko');
    await backspace();await insert('o');
    assert.equal((await state()).value,'ねこうんち猫');
    await enter();assert.equal((await state()).active,false);
    for(const [input,want] of [['unnti','うんち'],['unchiwosita','うんちをした'],['mofumofu','もふもふ'],['nadenade','なでなで'],['sukipi','好きぴ'],['nyaitter','Nyaitter'],['nyaitta-','Nyaitter'],['nyaitterhasukidesu','Nyaitterは好きです'],['atten','Atten'],['sukuraccha-','Scratcher'],['buia-ruchatto','VRChat'],['chappi-','ChatGPT']]){
        await editor.evaluate(async el=>{const {setMarkdownEditorValue}=await import('/js/modules/editor.js');setMarkdownEditorValue(el,'');el.focus();});
        assert.equal((await insert(input)).value,want);
        await enter();assert.equal((await state()).value,want);
    }
    assert.deepEqual(requests.slice().sort(),files.slice().sort());
    assert.deepEqual(client.errors,[]);
});

test('failed full dictionary leaves provisional kana intact and the next composition retries only the failed expansion', {skip:!imeDir}, async t=>{
    const {client,editor,state,insert,enter,releaseExtension,requests}=await fixture(t,{failFirst:true});
    assert.equal((await insert('unnti')).value,'うんち');
    releaseExtension();
    await client.page.waitForFunction(async()=>{try{await globalThis.NyaitterIME.ready;return false;}catch{return true;}});
    await client.page.waitForFunction(()=>!document.querySelector('#post-modal:not(.hidden) .nyaitter-ime-button')?.hasAttribute('aria-busy'));
    assert.equal((await state()).value,'うんち');await enter();
    assert.equal((await state()).value,'うんち');
    await insert('neko');
    await client.page.waitForFunction(async()=>Boolean((await import('/js/modules/editorIme.js')).nyaitterIme));
    await client.page.waitForFunction(()=>document.querySelector('#post-content .nyaitter-ime-ruby')?.textContent.includes('猫'));
    assert.equal((await state()).value,'うんち猫');
    assert.equal(requests.filter(f=>f.includes('extension')).length,2);
    for(const f of files.filter(f=>!f.includes('extension')))assert.equal(requests.filter(x=>x===f).length,1);
    assert.equal(await editor.evaluate(el=>el._nyaitterImeEnabled),true);
    assert.deepEqual(client.errors,[]);
});

test('disabled IME does not request assets on composer focus', async t=>{
    const requests=[];
    const client=await openClient({source:true,mobile:true,posts:makePosts(1),initialLocalStorage:{'nyaitter-ime-enabled':'false'},
        onExternalRoute:async({url})=>{if(url.pathname.includes('/nyaitterime/'))requests.push(url.pathname);return false;}
    });
    t.after(client.close);
    const composer=await openNewPostComposer(client.page);
    const editor=composer.locator('#post-content');
    await editor.focus();
    await client.page.evaluate(()=>new Promise(requestAnimationFrame));
    assert.deepEqual(requests,[]);
    assert.equal(await editor.evaluate(el=>el._nyaitterImeEnabled),false);
});

const legacyDir=process.env.NYAITTER_IME_TEST_LEGACY;
test('legacy complete dictionary remains compatible with staged loader', {skip:!legacyDir}, async t=>{
    const requests=[];
    const client=await openClient({source:true,mobile:true,posts:makePosts(1),initialLocalStorage:{'nyaitter-ime-enabled':'true'},
        onExternalRoute:async({route,url})=>{
            const match=url.pathname.match(/\/nyaitterime\/[a-f0-9]+\/(dist\/nyaitter-ime\.min\.js|data\/nyaitter-ime-core\.bin\.gz)$/);
            if(!match)return false;
            const file=match[1];requests.push(file);
            await route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':file.endsWith('.js')?'application/javascript':'application/octet-stream'},body:await readFile(resolve(legacyDir,file))});
            return true;
        }
    });
    t.after(client.close);
    const composer=await openNewPostComposer(client.page),editor=composer.locator('#post-content');await editor.focus();
    await client.page.waitForFunction(async()=>Boolean((await import('/js/modules/editorIme.js')).nyaitterIme));
    for(const data of 'neko')await editor.evaluate((el,data)=>el.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data})),data);
    assert.equal(await editor.evaluate(async el=>(await import('/js/modules/editor.js')).getMarkdownEditorValue(el)),'猫');
    assert.deepEqual(requests,['dist/nyaitter-ime.min.js','data/nyaitter-ime-core.bin.gz']);
    assert.deepEqual(client.errors,[]);
});

test('built Client loads the published immutable IME and converts in the actual composer', {skip:!imeDir}, async t=>{
    const assets = new Map(await Promise.all(files.map(async f=>[f,await readFile(resolve(imeDir,f))])));
    const requests=[];
    const expectedCommit='dba2b0526c028e34d2d7f1ca867735dbc6dbb207';
    const client=await openClient({source:false,mobile:true,posts:makePosts(1),initialLocalStorage:{'nyaitter-ime-enabled':'true'},
        onExternalRoute:async({route,url})=>{
            const match=url.pathname.match(/\/nyaitterime\/([a-f0-9]+)\/(dist\/nyaitter-ime\.min\.js|data\/nyaitter-ime-[a-z.-]+)$/);
            if(!match||!assets.has(match[2]))return false;
            requests.push([match[1],match[2]]);
            await route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':match[2].endsWith('.js')?'application/javascript':'application/octet-stream'},body:assets.get(match[2])});
            return true;
        },
    });
    t.after(client.close);
    assert.deepEqual(requests,[]);
    const composer=await openNewPostComposer(client.page),editor=composer.locator('#post-content');
    await editor.focus();
    await client.page.waitForFunction(async()=>{if(!globalThis.NyaitterIME?.ready)return false;await globalThis.NyaitterIME.ready;return true;});
    for(const [input,want] of [['unnti','うんち'],['nyaitter','Nyaitter'],['nyaitta-','Nyaitter'],['Nyaitter','Nyaitter'],['atten','Atten'],['sukuraccha-','Scratcher'],['buia-ruchatto','VRChat'],['chappi-','ChatGPT']]){
        await editor.evaluate(el=>{el.focus();document.execCommand('selectAll');document.execCommand('delete');});
        for(const data of input)await editor.evaluate((el,data)=>el.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data})),data);
        await client.page.waitForFunction(want=>document.querySelector('#post-modal:not(.hidden) #post-content')?._nyaitterImeComposition?.converted===want,want);
        await editor.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Enter',code:'Enter'})));
        assert.equal(await editor.evaluate(el=>el.textContent),want);
    }
    assert.deepEqual(requests.map(x=>x[0]),files.map(()=>expectedCommit));
    assert.deepEqual(requests.map(x=>x[1]).sort(),files.slice().sort());
    assert.deepEqual(client.errors,[]);
});
