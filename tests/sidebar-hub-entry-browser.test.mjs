import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { ICONS } from '../js/icons.js';
import { openClient, makePosts } from './support/client-harness.mjs';

test('NyaitterHub uses the original historical icon geometry', () => {
    assert.equal(createHash('sha256').update(ICONS.hub).digest('hex'), '92c6ffb113b0b61c5a863793f550e59e50cb02d9321b3c352e753ba1579e656e');
});

const posts = makePosts(3, { startId: 100 });

for (const [label, mobile] of [['mobile', true], ['pc', false]]) {
    test(`NyaitterHub is available from the More menu and highlights when open (${label})`, { timeout: 60000 }, async (t) => {
        const client = await openClient({ mobile, posts });
        t.after(client.close);
        const { page, errors } = client;
        await page.locator('#timeline > .post').first().waitFor();
        await page.waitForTimeout(250);

        let panel;
        if (mobile) {
            await page.locator('#page-header > #account-button').evaluate((button) => button.click());
            await page.locator('#mobile-sidebar-overlay .nav-overflow-toggle').click();
            panel = page.locator('#mobile-nav-overflow-panel');
        } else {
            await page.locator('#left-nav .nav-overflow-toggle').click();
            panel = page.locator('#nav-overflow-panel');
        }
        await panel.waitFor({ state: 'visible' });
        const hubLink = panel.locator('a.nav-item[href="#hub"]');
        await hubLink.waitFor({ state: 'visible' });
        assert.equal((await hubLink.textContent()).trim(), 'NyaitterHub');
        assert.equal(await hubLink.locator('svg').count(), 1);
        const matches = await hubLink.locator('svg').evaluate((svg, expected) => {
            const template = document.createElement('template');
            template.innerHTML = expected;
            return svg.isEqualNode(template.content.firstElementChild);
        }, ICONS.hub);
        assert.equal(matches, true, 'navigation renders the restored icon, not a substitute');
        await hubLink.click();
        await page.waitForFunction(() => window.location.hash === '#hub');
        await page.locator('#hub-screen').waitFor({ state: 'visible' });
        assert.equal(await page.locator('#hub-screen').isVisible(), true);

        if (mobile) {
            await page.locator('#page-header > #account-button').evaluate((button) => button.click());
            await page.locator('#mobile-sidebar-overlay .nav-overflow-toggle').click();
            await page.locator('#mobile-nav-overflow-panel').waitFor({ state: 'visible' });
            const active = page.locator('#mobile-nav-overflow-panel a.nav-item[href="#hub"]');
            assert.equal(await active.getAttribute('class').then((value) => value.includes('active')), true);
            assert.equal(await active.getAttribute('aria-current'), 'page');
        } else {
            const active = page.locator('#left-nav a.nav-item[href="#hub"].active');
            await active.waitFor({ state: 'attached' });
            assert.equal(await active.getAttribute('aria-current'), 'page');
        }
        assert.deepEqual(errors, []);
    });
}
