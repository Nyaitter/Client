import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, openNewPostComposer } from './support/client-harness.mjs';

// The browser's computed style alone can precede the painted frame (notably
// in WebKit). Decode an actual screenshot and count accent pixels outside
// the button's border box, where only the progress outline is painted.
async function paintedRingPixels(page, submit, fraction) {
    await page.waitForFunction(({ fraction }) => {
        const bg = getComputedStyle(document.querySelector('#post-modal #post-submit-button'), '::after').backgroundImage;
        const degrees = Number((fraction * 360).toFixed(6));
        return bg.includes(`${degrees}deg`) || bg.includes(`${fraction}turn`) || bg.includes(`${fraction * 100}%`);
    }, { fraction });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const box = await submit.boundingBox();
    const clip = {
        x: Math.floor(box.x - 4), y: Math.floor(box.y - 4),
        width: Math.ceil(box.width + 8), height: Math.ceil(box.height + 8),
    };
    const png = await page.screenshot({clip});
    return page.evaluate(async ({box,clip,png}) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + png;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image,0,0);
        const {data}=ctx.getImageData(0,0,canvas.width,canvas.height);
        let accent=0;
        for(let y=0;y<canvas.height;y++) for(let x=0;x<canvas.width;x++) {
            const screenX=clip.x+(x+0.5)*clip.width/canvas.width;
            const screenY=clip.y+(y+0.5)*clip.height/canvas.height;
            if(screenX>=box.x && screenX<box.x+box.width && screenY>=box.y && screenY<box.y+box.height) continue;
            const i=4*(y*canvas.width+x);
            // Fixture default accent #ff9900, including anti-aliased edges.
            if(data[i]>210 && data[i+1]>70 && data[i+1]<215 && data[i+2]<160) accent++;
        }
        return accent;
    }, {box,clip,png:png.toString('base64')});
}

for (const engine of ['chromium', 'webkit']) {
    test(`Full mobile composer keeps the progress outline and submits via SDK in ${engine}`, {
        skip: !process.env.NYAITTER_BROWSER_DEPS || (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH),
    }, async (t) => {
        const submitted = [];
        const { page, errors, close } = await openClient({
            engine, width: 320, height: 844, mobile: true,
            posts: [{ id: 9, userid: 17, content: 'Fixture post', author: {id: 17, name: 'Viewer'}, created_at: '2027-01-01T00:00:00Z' }],
            onApi: async ({ api, route, json }) => {
                if (api === '/status') {
                    await json({ client_limits: { input: { post_content_length: {min: 0, max: 1000} } }, client_config: {} });
                    return true;
                }
                if (api === '/posts' && route.request().method() === 'POST') {
                    const body = route.request().postDataJSON();
                    submitted.push(body);
                    await json({post:{id: 800, content: body.content, userid: 17, author:{id:17,name:'Viewer'}, created_at:'2027-01-01T00:00:00Z'}});
                    return true;
                }
                return false;
            },
        });
        t.after(close);
        const modal = await openNewPostComposer(page);
        const editor = modal.locator('#post-content');
        const submit = modal.locator('.post-composer-header #post-submit-button');
        await submit.waitFor();
        await modal.locator('.markdown-preview-button').waitFor();
        await page.evaluate(() => {
            Object.defineProperty(visualViewport, 'height', {configurable: true, value: 470});
            Object.defineProperty(visualViewport, 'offsetTop', {configurable: true, value: 0});
            visualViewport.dispatchEvent(new Event('resize'));
        });
        await page.waitForFunction(() => Math.abs(document.querySelector('#post-modal').getBoundingClientRect().height - 470) < 1);

        const snapshot = () => submit.evaluate(button => {
            const s = getComputedStyle(button);
            const a = getComputedStyle(button, '::after');
            const box = button.getBoundingClientRect();
            const modalBox=button.closest('#post-modal').getBoundingClientRect();
            const hit = document.elementFromPoint(box.x + box.width/2, box.y + box.height/2);
            return {
                progress: Number(button.style.getPropertyValue('--post-limit-progress')),
                label: button.textContent,
                position: s.position, overflow: s.overflow, pseudoContent: a.content,
                ringBackground: a.backgroundImage, ringPointerEvents: a.pointerEvents,
                inset: parseFloat(a.top), ringInsideViewport: box.left-4>=modalBox.left && box.right+4<=modalBox.right && box.top-4>=modalBox.top && box.bottom+4<=modalBox.bottom,
                buttonCenterHits: hit === button || button.contains(hit),
            };
        });
        await editor.fill('あ'.repeat(250));
        await page.waitForFunction(() => Number(document.querySelector('#post-modal #post-submit-button').style.getPropertyValue('--post-limit-progress')) === 0.25);
        const partial = await snapshot();
        assert.equal(partial.progress,0.25);
        assert.equal(partial.position,'relative');
        assert.equal(partial.overflow,'visible');
        assert.notEqual(partial.pseudoContent,'none');
        assert.match(partial.ringBackground,/conic-gradient/);
        assert.equal(partial.ringPointerEvents,'none');
        assert.ok(partial.inset < 0);
        assert.ok(partial.ringInsideViewport && partial.buttonCenterHits, JSON.stringify(partial));
        assert.notEqual(partial.label, '750', 'only the last 10% changes the button label');
        const partialPainted = await paintedRingPixels(page, submit, 0.25);
        assert.ok(partialPainted >= 8, `quarter-progress ring has no painted accent: ${partialPainted}`);

        await editor.fill('あ'.repeat(950));
        await page.waitForFunction(() => document.querySelector('#post-modal #post-submit-button')?.textContent === '50');
        const nearLimit = await snapshot();
        assert.equal(nearLimit.progress,0.95);
        assert.equal(nearLimit.label,'50');
        const nearPainted = await paintedRingPixels(page, submit, 0.95);
        assert.ok(nearPainted > partialPainted * 1.5, `ring did not fill: ${partialPainted} -> ${nearPainted}`);
        t.diagnostic(`accent pixels outside button: ${partialPainted} -> ${nearPainted}`);
        assert.ok(nearLimit.ringInsideViewport && nearLimit.buttonCenterHits, JSON.stringify(nearLimit));

        const value='日本語の投稿テスト';
        await editor.fill(value);
        await page.waitForFunction(progress => Number(document.querySelector('#post-modal #post-submit-button').style.getPropertyValue('--post-limit-progress'))===progress, value.length/1000);
        assert.equal((await snapshot()).label,partial.label);
        await submit.tap();
        await modal.waitFor({state:'hidden'});
        assert.equal(submitted.length,1);
        assert.equal(submitted[0].content,value);
        assert.equal(submitted[0].post_as_user_id,17);
        assert.ok(submitted[0].client_nonce);
        assert.deepEqual(errors,[]);
    });
}
