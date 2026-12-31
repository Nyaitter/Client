import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('アクセスログをページごとにまとめて追加し、日本時間と行順を維持する', async t => {
    const client = await openClient();
    t.after(client.close);
    const { page } = client;
    await page.evaluate(async () => {
        const { showAdminLogsScreen } = await import('/js/screens/adminScreen.js');
        const logs = Array.from({ length: 30 }, (_, i) => ({
            scratch_id: 'row-' + i, nyaitter_id: String(i), masked_ip_uuid: 'masked',
            log_time: i === 1 ? 'invalid' : '2026-01-01T15:04:05Z',
        }));
        globalThis.NyaitterClientInstance.users.getLogs = async ({ offset }) => ({ logs: offset ? [] : logs });
        const content = document.getElementById('admin-logs-content');
        window.logBatches = [];
        new MutationObserver(records => {
            for (const record of records) {
                if (record.addedNodes[0]?.classList.contains('widget-item')) window.logBatches.push(record.addedNodes.length);
            }
        }).observe(content, { childList: true });
        await showAdminLogsScreen();
    });
    const rows = page.locator('#admin-logs-content .widget-item');
    await rows.nth(29).waitFor({ state: 'attached' });
    const result = await rows.evaluateAll(items => ({
        labels: items.map(item => item.firstElementChild.textContent),
        dates: items.slice(0, 2).map(item => item.children[1].textContent),
        expected: ['2026-01-01T15:04:05Z', 'invalid'].map(value =>
            new Date(value).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })),
        batches: window.logBatches,
    }));
    assert.deepEqual(result.labels, Array.from({ length: 30 }, (_, i) => 'SCID: row-' + i + ' (#' + i + ')'));
    assert.deepEqual(result.dates, result.expected);
    assert.deepEqual(result.batches, [30]);
});
