import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

test('timeline measures a batch of long posts before inserting any expand buttons', { timeout: 45000 }, async (t) => {
    const posts = makePosts(8).map(post => ({ ...post, content: Array.from({ length: 16 },
        (_, i) => `${post.id} / ${i + 1} の行です`).join('\n') }));
    const client = await openClient({
        mobile: true,
        height: 2600,
        posts,
        transformAsset(file, body) {
            if (file !== 'index.html') return body;
            return Buffer.from(body.toString().replace('<head>',  `<head><script>(() => {
                window.__clampPasses = [];
                let pass;
                const raf = window.requestAnimationFrame;
                window.requestAnimationFrame = function (callback) {
                    return raf.call(this, (time) => {
                        pass = [];
                        try { callback(time); }
                        finally {
                            if (pass.length) window.__clampPasses.push(pass);
                            pass = null;
                        }
                    });
                };
                const getComputedStyle = window.getComputedStyle;
                window.getComputedStyle = function (element, ...args) {
                    if (element.matches?.('[data-post-size-target="clamp"]')) pass?.push('measure');
                    return getComputedStyle.call(this, element, ...args);
                };
                const after = Element.prototype.after;
                Element.prototype.after = function (...nodes) {
                    if (nodes.some(node => node.matches?.('.post-clamp-toggle'))) pass?.push('apply');
                    return after.apply(this, nodes);
                };
            })();</script>`));
        },
    });
    t.after(client.close);
    const { page, errors } = client;
    await page.waitForFunction(() => document.querySelectorAll('#timeline .post-clamp-toggle.is-visible').length === 8);
    const passes = await page.evaluate(() => window.__clampPasses
        .filter(pass => pass.includes('apply') && pass.includes('measure')));
    assert.ok(passes.some(pass => pass.filter(step => step === 'apply').length > 1), 'fixture exercises a batch');
    for (const pass of passes) {
        assert.ok(pass.lastIndexOf('measure') < pass.indexOf('apply'), pass.join(', '));
    }
    const first = page.locator('#timeline .post-clamp-toggle').first();
    await first.click();
    assert.equal(await first.getAttribute('aria-expanded'), 'true');
    await first.click();
    assert.equal(await first.getAttribute('aria-expanded'), 'false');
    assert.deepEqual(errors, []);
});
