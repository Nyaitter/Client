import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

for (const initialWidth of [390, 800]) test(`右欄を表示する幅になってからおすすめを取得し、再表示では再利用する (${initialWidth}px)`, async t => {
    let requests = 0;
    const { page, close } = await openClient({
        width: initialWidth,
        posts: makePosts(2),
        async onApi({ api, json }) {
            if (api !== '/users/recommended') return false;
            requests++;
            await json({ users: [{ id: 34, name: 'Example', handle_id: 'example' }] });
            return true;
        },
    });
    t.after(close);
    await page.locator('#timeline > .post').first().waitFor();
    assert.equal(await page.locator('#right-sidebar').isVisible(), false);
    assert.equal(requests, 0);
    const item = page.locator('#right-sidebar .recommend-user');
    await page.setViewportSize({ width: 1200, height: 800 });
    await item.waitFor();
    assert.equal(requests, 1);
    await page.setViewportSize({ width: initialWidth, height: 800 });
    await item.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1200, height: 800 });
    await item.waitFor();
    assert.equal(requests, 1);
});
