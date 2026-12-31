import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, openNewPostComposer, makePosts } from './support/client-harness.mjs';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const editorValue = editor => editor.evaluate(el => (el.value ?? el.textContent ?? '').trim());
const getLayout = modal => modal.locator('.post-form').evaluate(form => {
    const rect = sel => form.querySelector(sel).getBoundingClientRect().toJSON();
    return { editor: rect('.markdown-textarea-editor'),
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
            && keyboard.toolbar.bottom<=keyboard.viewport.bottom+1 && keyboard.toolbar.top>keyboard.tray.bottom,
        JSON.stringify(keyboard));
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
