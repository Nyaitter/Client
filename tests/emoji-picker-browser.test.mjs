import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

test('絵文字パネルは選択が変わったタブだけを更新する', { timeout: 45000 }, async t => {
    const client = await openClient({ mobile: false, posts: makePosts(1) });
    t.after(client.close);
    const { page } = client;
    const trigger = page.locator('#main-screen .emoji-pic-button').first();
    await page.locator('#timeline .post').first().waitFor();
    await trigger.click();
    const panel = page.locator('#main-screen .emoji-panel-body');
    await panel.waitFor();
    const result = await panel.evaluate(body => {
        const picker = body.closest('.emoji-panel');
        const observer = new MutationObserver(() => {});
        observer.observe(picker, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
        const scroll = () => body.dispatchEvent(new Event('scroll'));
        const selected = () => picker.querySelector('[aria-selected="true"]').dataset.pickerTab;
        for (let i = 0; i < 100; i++) scroll();
        const same = observer.takeRecords().length;
        body.scrollTop = body.scrollHeight;
        scroll();
        const bottom = selected();
        body.scrollTop = 0;
        scroll();
        const changed = observer.takeRecords().length;
        observer.disconnect();
        return { same, changed, bottom, top: selected() };
    });
    assert.deepEqual(result, { same: 0, changed: 4, bottom: 'nxemoji', top: 'nemoji' });
});
