import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

for (const engine of ['chromium', 'webkit']) {
    test(`Debug export uses the shared circle while preparing its preview (${engine})`, { timeout: 60000 }, async t => {
        const c = await openClient({ engine, posts: makePosts(1) });
        t.after(c.close);
        const { page, errors } = c;
        await page.locator('#timeline > .post[data-post-id="100"]').waitFor();
        // Delay only this fixture's synthetic screenshot conversion. No download or external upload.
        await page.evaluate(() => {
            const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
            Object.defineProperty(HTMLImageElement.prototype, 'src', {
                ...descriptor,
                set(value) {
                    if (String(value).startsWith('data:image/svg+xml;charset=utf-8,')) {
                        window.releaseFixtureScreenshot = () => {
                            Object.defineProperty(HTMLImageElement.prototype, 'src', descriptor);
                            descriptor.set.call(this, value);
                        };
                    } else descriptor.set.call(this, value);
                },
            });
            window.dispatchEvent(new Event('nyaitter:debug-export', { cancelable: true }));
        });
        try {
            await page.waitForFunction(() => typeof window.releaseFixtureScreenshot === 'function');
            const status = page.locator('#debug-export > [role="status"]');
            await status.waitFor();
            assert.equal(await status.locator('.spinner.spinner-compact').count(), 1);
            assert.equal(await status.locator('.spinner').isVisible(), true);
            assert.deepEqual(await status.evaluate(node => {
                const label = node.querySelector('.spinner-label');
                return [label?.textContent, label?.getBoundingClientRect().width <= 1, label?.getBoundingClientRect().height <= 1];
            }), ['読み込み中', true, true]);
            assert.equal(await page.locator('#debug-export a[download]').isVisible(), false);
        } finally {
            await page.evaluate(() => window.releaseFixtureScreenshot?.());
        }
        await page.locator('#debug-export a[download]').waitFor();
        assert.equal(await page.locator('#debug-export > [role="status"] .spinner').count(), 0);
        await page.locator('#debug-export button').click();
        await page.locator('#debug-export').waitFor({ state: 'detached' });
        assert.deepEqual(errors, []);
    });

    for (const theme of ['light', 'dark']) test(`Push settings use the shared circle while checking browser and server configuration (${engine}, ${theme})`, {
        timeout: 60000,
    }, async t => {
        let release, arrived, requests = 0;
        const gate = new Promise(resolve => { release = resolve; });
        const arrival = new Promise(resolve => { arrived = resolve; });
        const c = await openClient({
            engine, theme, posts: makePosts(1),
            onApi: async ({ api, json }) => {
                if (api !== '/push/config') return false;
                requests++;
                arrived();
                await gate;
                await json({ enabled: false });
                return true;
            },
        });
        t.after(c.close);
        t.after(release);
        const { page, errors } = c;
        await page.locator('#timeline > .post[data-post-id="100"]').waitFor();
        await page.evaluate(async () => {
            // The harness blocks real worker installation. Supply only its local registration result.
            if (!('serviceWorker' in navigator)) Object.defineProperty(navigator, 'serviceWorker', { value: { addEventListener() {} } });
            if (!('PushManager' in window)) window.PushManager = class {};
            if (!('Notification' in window)) window.Notification = { permission: 'default' };
            const registration = {
                pushManager: { getSubscription: async () => null, subscribe: async () => { throw new Error('Unexpected subscription'); } },
            };
            Object.defineProperty(navigator.serviceWorker, 'register', { configurable: true, value: async () => registration });
            window.location.hash = '#settings/notifications';
        });
        try {
            await arrival;
            const button = page.locator('#push-notification-action');
            await button.waitFor();
            assert.equal(await button.isDisabled(), true);
            assert.equal(await button.locator('.spinner.spinner-compact').count(), 1);
            assert.equal(await button.locator('.spinner').isVisible(), true);
            assert.equal(await button.innerText(), '');
            assert.equal(await button.getAttribute('aria-busy'), 'true');
            assert.ok(await button.getAttribute('aria-label'));
            assert.deepEqual(await button.locator('.spinner').evaluate(circle => {
                const rect = circle.getBoundingClientRect();
                const parent = circle.parentElement.getBoundingClientRect();
                const css = getComputedStyle(circle);
                return [css.borderRadius, css.borderLeftColor, Math.abs(rect.width - rect.height) < 1,
                    Math.abs(rect.left + rect.width / 2 - parent.left - parent.width / 2) < 2];
            }), ['50%', 'rgb(255, 255, 255)', true, true]);
        } finally {
            release();
        }
        await page.waitForFunction(() => {
            const action = document.getElementById('push-notification-action');
            return action && !action.querySelector('.spinner') && action.textContent.trim() !== '';
        });
        assert.equal(await page.locator('#push-notification-action').getAttribute('aria-busy'), null);
        assert.equal(await page.locator('#push-notification-action').getAttribute('aria-label'), null);
        assert.equal(await page.locator('#push-notification-action').isDisabled(), true);
        assert.equal(requests, 1);
        assert.deepEqual(errors, []);
    });
}
