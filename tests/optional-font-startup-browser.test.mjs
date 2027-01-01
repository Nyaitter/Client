import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePosts, openClient } from './support/client-harness.mjs';

for (const engine of ['chromium', 'webkit']) {
    test(`${engine}: font network failure cannot gate the first readable screen`, async () => {
        const fontRequests = [];
        const posts = makePosts(2);
        const client = await openClient({
            engine, posts,
            onExternalRoute: async ({ route, url }) => {
                if (url.hostname !== 'fonts.googleapis.com') return false;
                // A stylesheet is allowed to fail, but it must not be critical.
                // Inspect the app at the request's actual interception point.
                const page = route.request().frame().page();
                const state = await page.evaluate(() => ({
                    hidden: document.querySelector('#loading-overlay')?.classList.contains('hidden'),
                    ready: document.documentElement.dataset.guestAccess === 'ready',
                    rendered: Boolean(document.querySelector('.timeline-skeleton, #timeline > .post')),
                    fontStyles: document.querySelectorAll('head > link[href*="fonts.googleapis.com/css2"]').length,
                }));
                fontRequests.push(state);
                await route.abort('failed');
                return true;
            },
        });
        try {
            const { page } = client;
            await page.locator('#timeline > .post').first().waitFor({ state: 'visible' });
            await page.waitForFunction(() => !document.getElementById('deferred-font-styles')
                && document.querySelector('head > link[href*="fonts.googleapis.com/css2"]'));
            // The external route is recorded asynchronously; wait for interception.
            for (let i = 0; i < 100 && !fontRequests.length; i++) {
                await new Promise(resolve => setTimeout(resolve, 25));
            }
            assert.deepEqual(fontRequests, [{ hidden: true, ready: true, rendered: true, fontStyles: 1 }]);
            const geometry = await page.evaluate(() => {
                const img = document.createElement('img');
                img.className = 'emojione';
                document.body.append(img);
                const style = getComputedStyle(img);
                const result = { minWidth: style.minWidth, minHeight: style.minHeight,
                    font: getComputedStyle(document.body).fontFamily };
                img.remove();
                return result;
            });
            assert.equal(geometry.minWidth, '20px');
            assert.equal(geometry.minHeight, '20px');
            assert.match(geometry.font, /Noto Sans JP/);
            assert.deepEqual(client.errors, []);
            // Later route operations use the existing link, not another request.
            await page.evaluate(() => { location.hash = '#settings'; });
            await page.waitForFunction(() => document.body.dataset.activeScreen === 'settings-screen');
            assert.equal(fontRequests.length, 1);
        } finally {
            await client.close();
        }
    });
}
