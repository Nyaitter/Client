import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

function gate() {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    return { pending, release };
}

async function expectLoading(status) {
    const spinner = status.locator('.spinner');
    await spinner.waitFor({ state: 'visible' });
    assert.deepEqual(await spinner.evaluate(el => {
        const r = el.getBoundingClientRect();
        const parent = el.parentElement.getBoundingClientRect();
        const css = getComputedStyle(el);
        const label = el.nextElementSibling;
        return [css.borderRadius, r.width > 0 && Math.abs(r.height - r.width) < 1,
            Math.abs(r.left + r.width / 2 - parent.left - parent.width / 2) < 2,
            el.getAttribute('aria-hidden'), label?.textContent,
            label?.getBoundingClientRect().width <= 1, label?.getBoundingClientRect().height <= 1];
    }), ['50%', true, true, 'true', '読み込み中', true, true]);
}

const folderId = '295011c9-9126-4efb-a2ea-92546f31d1bc';

for (const engine of ['chromium', 'webkit']) {
    for (const width of [320, 390, 1280]) test(`Collection loading uses only a circular indicator, preserves retry and navigation: ${engine} ${width}`, {
        skip: engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH,
        timeout: 90000,
    }, async t => {
        const analytics = gate();
        const bookmarked = gate();
        let analyticsRequests = 0;
        let folderRequests = 0;
        const client = await openClient({ engine, mobile: width < 600, width, initialHash: '#analytics',
            onApi: async ({ api, json, route }) => {
                if (api === '/analytics/overview') {
                    analyticsRequests++;
                    if (analyticsRequests === 1) {
                        await analytics.pending;
                        await route.fulfill({ status: 500, json: { error: 'Fixture failure' } });
                    } else await json({ totals: { impressions: 280 }, daily: [], top_posts: [] });
                    return true;
                }
                if (api === '/bookmark-folders') {
                    await json({ folders: [{ id: folderId, name: 'Reading' }], unfiled: { id: 'unfiled' }, next_cursor: null });
                    return true;
                }
                if (api === `/bookmark-folders/${folderId}/posts`) {
                    folderRequests++;
                    await bookmarked.pending;
                    await json({ posts: [], next_cursor: null });
                    return true;
                }
                return false;
            },
        });
        t.after(async () => { analytics.release(); bookmarked.release(); await client.close(); });
        const { page, errors } = client;
        const screen = page.locator('#analytics-screen');
        const status = screen.locator(':scope > [role="status"]');
        await expectLoading(status);
        analytics.release();
        const retry = screen.locator('.collection-actions > button');
        await retry.waitFor({ state: 'visible' });
        assert.equal(await status.locator('.spinner').count(), 0);
        assert.ok((await status.textContent()).length > 0);
        if (width < 600) await retry.tap(); else await retry.click();
        await screen.getByText('280', { exact: true }).waitFor();
        assert.equal(await status.textContent(), '');
        assert.equal(analyticsRequests, 2);
        await page.evaluate(() => { location.hash = '#bookmarks'; });
        const stars = page.locator('#stars-screen');
        const tab = stars.getByRole('tab', { name: 'Reading' });
        await tab.waitFor();
        if (width < 600) await tab.tap(); else await tab.click();
        const folderStatus = stars.locator('#stars-content > [role="status"]');
        await expectLoading(folderStatus);
        bookmarked.release();
        await folderStatus.locator('.spinner').waitFor({ state: 'detached' });
        assert.equal(await folderStatus.textContent(), '');
        assert.equal(folderRequests, 1);
        assert.equal(await stars.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
        assert.deepEqual(errors, []);
    });
}
