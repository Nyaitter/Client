import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePosts, openClient } from './support/client-harness.mjs';

test('未読数の更新でメニューのアイコンを作り直さず、ドロワーにも件数を反映する', { timeout: 30000 }, async t => {
    let socket, connected;
    const ready = new Promise(resolve => { connected = resolve; });
    const client = await openClient({ mobile: false, posts: makePosts(3), onRealtime(ws) {
        socket = ws;
        connected();
        ws.onMessage(raw => {
            if (JSON.parse(String(raw)).type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
        });
    } });
    t.after(client.close);
    const { page } = client;
    await page.locator('#timeline > .post').first().waitFor();
    await ready;
    const badge = ':is(#nav-menu-top, #nav-overflow-panel) a[href="#dm"] .notification-badge';
    const send = unread_count => socket.send(JSON.stringify({ type: 'dm_unread_count', unread_count }));
    send(1);
    await page.waitForSelector(badge, { state: 'attached' });
    const icons = await page.locator('#nav-menu-top a.nav-item .nav-item-icon-container svg').elementHandles();
    assert.ok(icons.length > 0);
    await page.locator('#left-nav .nav-overflow-toggle').click();
    const panel = page.locator('#nav-overflow-panel');
    await panel.waitFor({ state: 'visible' });
    send(125);
    await page.waitForFunction(selector => document.querySelector(selector)?.textContent === '99+', badge);
    assert.ok(await page.evaluate(() => document.getElementById('nav-menu-top').dataset.mobileMenuMarkup.includes('99+')));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await panel.count(), 1);
    assert.equal(await panel.isVisible(), true);
    await page.keyboard.press('Escape');
    send(0);
    await page.waitForSelector(badge, { state: 'detached' });
    assert.equal(await page.evaluate(nodes => nodes.filter(node => !node.isConnected).length, icons), 0);
});
