import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, openNewPostComposer, makePosts } from './support/client-harness.mjs';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const editorValue = editor => editor.evaluate(el => (el.value ?? el.textContent ?? '').trim());
const getLayout = modal => modal.locator('.post-form').evaluate(form => {
    const rect = sel => form.querySelector(sel).getBoundingClientRect().toJSON();
    const body = form.querySelector('.post-compose-body');
    return { editor: rect('.markdown-textarea-editor'), body: body.getBoundingClientRect().toJSON(),
        scrollHeight: body.scrollHeight, clientHeight: body.clientHeight,
        tray: rect('.file-preview-container'), toolbar: rect('.post-form-actions'),
        viewport: document.getElementById('post-modal').getBoundingClientRect().toJSON() };
});

for (const engine of ['chromium','webkit']) {
    test('Composer keeps the attachment tray adjacent to text, including keyboard ('+engine+')',{
        skip: !deps || (engine==='webkit' && !process.env.NYAITTER_WEBKIT_PATH),
    }, async t => {
        const posts=makePosts(2);
        const submitted=[];
        const {page,close,errors}=await openClient({
            engine, posts, initialHash:'#settings',
            onApi: ({api,route,json})=>{
                if(api!=='/posts'||route.request().method()!=='POST')return false;
                const value=route.request().postDataJSON(); submitted.push(value);
                json({post:{id:799, userid:17, author:posts[0].author,content:value.content,attachments:[],
                    created_at:posts[0].created_at},success:true,queued:false});
                return true;
            },
        });
        t.after(close);
        let modal=await openNewPostComposer(page);
        await modal.locator('.markdown-preview-button').waitFor();
        let editor=modal.locator('#post-content');
        const file=modal.locator('#file-input');
        await file.setInputFiles({name:'fixture.gif',mimeType:'image/gif',buffer:gif});
        const image=modal.locator('.file-preview-container .file-preview-item img');
        await image.waitFor();
        assert.equal(await image.count(),1);
        assert.ok(await image.evaluate(el => el.getBoundingClientRect().width > 200),
            'single attachment should use the available body width');
        await editor.fill('てすと');
        await modal.locator('.post-lock-button').click();
        const layout=await getLayout(modal);
        assert.ok(layout.tray.top>=layout.editor.bottom-1 && layout.tray.top<=layout.editor.bottom+20,
            JSON.stringify(layout));
        assert.ok(layout.tray.top<250 && layout.toolbar.top>layout.tray.bottom+100,JSON.stringify(layout));

        // Android keyboard simulation: the published viewport listener uses VisualViewport.
        await page.evaluate(()=>{
            Object.defineProperty(visualViewport,'height',{configurable:true,value:470});
            Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:0});
            visualViewport.dispatchEvent(new Event('resize'));
        });
        await page.waitForFunction(()=>Math.abs(document.querySelector('#post-modal').getBoundingClientRect().height-470)<1);
        const keyboard=await getLayout(modal);
        assert.ok(keyboard.tray.top<250 && keyboard.tray.top>=keyboard.editor.bottom-1
            && keyboard.toolbar.bottom<=keyboard.viewport.bottom+1 && keyboard.toolbar.top>=keyboard.body.bottom-1,
        JSON.stringify(keyboard));
        assert.ok(await image.evaluate(el => el.getBoundingClientRect().height > 140));
        // Large attachments stay in the body scroll area instead of pushing the toolbar.
        await editor.fill(Array.from({length:24},(_,i)=>'long line '+i).join('\n'));
        await page.waitForFunction(()=>{const body=document.querySelector('#post-modal .post-compose-body'); return body.scrollHeight>body.clientHeight+100;});
        await modal.locator('.post-compose-body').evaluate(el=>el.scrollTop=el.scrollHeight);
        const scrolled=await getLayout(modal);
        assert.ok(scrolled.tray.bottom<=scrolled.body.bottom+1, JSON.stringify(scrolled));
        assert.equal(scrolled.toolbar.top,keyboard.toolbar.top);
        await editor.fill('てすと');
        await page.evaluate(()=>{
            delete visualViewport.height; delete visualViewport.offsetTop;
            visualViewport.dispatchEvent(new Event('resize'));
        });
        assert.equal(await editorValue(editor),'てすと');
        assert.equal(await modal.locator('#file-input').evaluate(el=>el.files[0]?.name),'fixture.gif');
        assert.equal(await modal.locator('.post-lock-button').evaluate(el=>el.classList.contains('active')),true);
        assert.equal(submitted.length,0);

        // Remove test attachment and exercise existing manual draft save/apply.
        await modal.locator('.file-preview-item').click();
        await page.locator('.attach-settings-remove').click();
        await modal.locator('.file-preview-item').waitFor({state:'detached'});
        const submit=modal.locator('#post-submit-button');
        await submit.press('Shift+F10');
        await page.waitForFunction(()=>!(document.querySelector('#post-modal #post-content')?.value??document.querySelector('#post-modal #post-content')?.textContent??'').trim());
        await submit.press('Shift+F10');
        await modal.locator('.post-drafts-menu-item').filter({hasText:'てすと'}).click();
        await page.waitForFunction(()=>(document.querySelector('#post-modal #post-content')?.value??document.querySelector('#post-modal #post-content')?.textContent??'').trim()==='てすと');
        await submit.click();
        await modal.waitFor({state:'hidden'});
        assert.equal(submitted.length,1);
        assert.equal(submitted[0].content,'てすと');
        modal=await openNewPostComposer(page);
        assert.equal(await editorValue(modal.locator('#post-content')),'');
        assert.equal(await modal.locator('#file-input').evaluate(el=>el.files.length),0);
        assert.equal(await modal.locator('.post-lock-button').evaluate(el=>el.classList.contains('active')),false);
        assert.deepEqual(errors,[]);
    });
}
test('Delayed thumbnail reads cannot duplicate or reorder a rerendered attachment tray', {skip:!deps}, async t=>{
    const {page,close}=await openClient({initialHash:'#settings',posts:makePosts(2)});
    t.after(close);
    const modal=await openNewPostComposer(page);
    await modal.locator('.markdown-preview-button').waitFor();
    await page.evaluate(()=>{
        window.__delayedReads=0;
        const read=FileReader.prototype.readAsDataURL;
        FileReader.prototype.readAsDataURL=function(file){
            const original=this.onload;
            if (original && file?.type==='image/gif') {
                window.__delayedReads++;
                this.onload=()=>setTimeout(()=>original.call(this,{target:this}),1000);
            }
            return read.call(this,file);
        };
    });
    const input=modal.locator('#file-input');
    await input.setInputFiles({name:'first.gif',mimeType:'image/gif',buffer:gif});
    await page.waitForFunction(()=>document.querySelector('#post-modal #file-input')?.files?.length===1 &&
        window.__delayedReads>=1);
    await input.setInputFiles({name:'second.gif',mimeType:'image/gif',buffer:gif});
    await page.waitForFunction(()=>document.querySelector('#post-modal #file-input')?.files?.length===2);
    await page.waitForTimeout(1250);
    const names=await modal.locator('.file-preview-item img').evaluateAll(nodes=>nodes.map(node=>node.alt));
    assert.deepEqual(names,['first.gif','second.gif']);
    assert.equal(await modal.locator('.file-preview-item').count(),2);
});

for (const engine of ['chromium','webkit']) {
    test('Responsive media previews fill one or two columns without toolbar overlap ('+engine+')', {
        skip: !deps || (engine==='webkit' && !process.env.NYAITTER_WEBKIT_PATH),
    }, async t => {
        const {page,close,errors}=await openClient({engine,width:320,height:720,initialHash:'#settings',posts:makePosts(2)});
        t.after(close);
        const modal=await openNewPostComposer(page);
        await modal.locator('.markdown-preview-button').waitFor();
        const png=async(width,height)=>Buffer.from(await page.evaluate(({width,height})=>{
            const canvas=document.createElement('canvas');
            canvas.width=width; canvas.height=height;
            const ctx=canvas.getContext('2d');
            ctx.fillStyle='#75d7c8';ctx.fillRect(0,0,width,height);
            ctx.fillStyle='#34495e';ctx.fillRect(width/5,height/4,width*3/5,height/2);
            return canvas.toDataURL('image/png').split(',')[1];
        },{width,height}),'base64');
        const input=modal.locator('#file-input');
        await input.setInputFiles({name:'portrait.png',mimeType:'image/png',buffer:await png(480,960)});
        const images=modal.locator('.file-preview-item img');
        await images.first().waitFor();
        await page.waitForFunction(()=>document.querySelector('#post-modal .file-preview-item img')?.naturalWidth>0);
        const first=await images.first().boundingBox();
        const layout=await getLayout(modal);
        assert.ok(first.width>220 && first.height>200 && first.height<=321, JSON.stringify(first));
        assert.ok(Math.abs(first.width-layout.tray.width)<1, JSON.stringify(layout));
        await input.setInputFiles({name:'landscape.png',mimeType:'image/png',buffer:await png(960,480)});
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('#post-modal .file-preview-item img')).filter(el=>el.naturalWidth>0).length===2);
        const rects=await images.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
        assert.ok(rects[0].right<=rects[1].left && rects.every(r=>r.width>95 && r.right<=layout.tray.right+1),
            JSON.stringify(rects));
        assert.ok(Math.abs(rects[0].width-rects[1].width)<1, JSON.stringify(rects));
        assert.ok(Math.abs(rects[0].height-rects[1].height)<1
            && Math.abs(rects[0].top-rects[1].top)<1, JSON.stringify(rects));
        if (process.env.NYAITTER_ATTACHMENT_SCREENSHOT && engine==='chromium')
            await page.screenshot({path:process.env.NYAITTER_ATTACHMENT_SCREENSHOT});
        assert.deepEqual(errors,[]);
    });
}

test('Touch panning an attachment scrolls the body; long press still reorders', {skip:!deps}, async t=>{
    const {page,context,close}=await openClient({initialHash:'#settings',posts:makePosts(2)});
    t.after(close);
    const modal=await openNewPostComposer(page);
    await modal.locator('.markdown-preview-button').waitFor();
    const editor=modal.locator('#post-content');
    const input=modal.locator('#file-input');
    await input.setInputFiles([
        {name:'one.gif',mimeType:'image/gif',buffer:gif},
        {name:'two.gif',mimeType:'image/gif',buffer:gif},
    ]);
    const items=modal.locator('.file-preview-item img');
    await page.waitForFunction(()=>document.querySelectorAll('#post-modal .file-preview-item img').length===2);
    const cdp=await context.newCDPSession(page);
    const touch=async(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:Math.round(x),y:Math.round(y),id:1}]});
    await editor.fill(Array.from({length:30},(_,i)=>'line '+i).join('\n'));
    const body=modal.locator('.post-compose-body');
    await body.evaluate(el=>el.scrollTop=el.scrollHeight);
    const before=await body.evaluate(el=>el.scrollTop);
    const pic=await items.first().boundingBox(), vp=await body.boundingBox();
    const x=pic.x+pic.width/2, y=Math.max(vp.y+10,pic.y+30);
    await touch('touchStart',x,y);
    for(let i=1;i<=6;i++) { await touch('touchMove',x,y+i*14); await page.waitForTimeout(20); }
    await touch('touchEnd');
    await page.waitForFunction(old=>document.querySelector('#post-modal .post-compose-body').scrollTop<old-30,before);
    await editor.fill('test');
    await body.evaluate(el=>el.scrollTop=0);
    await page.waitForFunction(()=>document.querySelector('#post-modal .post-compose-body').scrollTop===0);
    const a=await items.first().boundingBox(),b=await items.nth(1).boundingBox();
    const start={x:a.x+a.width/2,y:a.y+a.height/2}, end={x:b.x+b.width*.8,y:b.y+b.height/2};
    await touch('touchStart', start.x,start.y);
    await page.waitForTimeout(430);
    await page.locator('body > .attach-drag-ghost').waitFor();
    const ghost=await page.locator('body > .attach-drag-ghost img').boundingBox();
    assert.ok(Math.abs(ghost.width-a.width)<1 && Math.abs(ghost.height-a.height)<1, JSON.stringify(ghost));
    await touch('touchMove',(start.x+end.x)/2,(start.y+end.y)/2);
    await touch('touchMove',end.x,end.y);
    await touch('touchEnd');
    await page.waitForFunction(()=>document.querySelector('#post-modal .file-preview-item img')?.alt==='two.gif');
});
