import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

const engine = process.env.NYAITTER_TEST_ENGINE || 'chromium';
const rowFor = (page, id) => page.locator(`.notification-item[data-notification-id="${id}"]`);
const timeout = { timeout: 90000 };

async function readReveal(row) {
    return row.evaluate(el => {
        const bg = action => {
            const layer = el.querySelector(`.notification-swipe-bg-${action}`);
            const style = getComputedStyle(layer);
            const bounds = el.getBoundingClientRect();
            const icon = layer.querySelector('svg').getBoundingClientRect();
            // Make sure the expected icon actually sits in the revealed part
            // of the row, not merely that the correct layer is opaque.
            return { opacity: style.opacity, color: style.backgroundColor, iconX: icon.left + icon.width / 2 - bounds.left, width: bounds.width };
        };
        return {
            swiping: el.classList.contains('notification-swiping'),
            transform: el.querySelector('.notification-item-main').style.transform,
            read: bg('read'), delete: bg('delete'),
        };
    });
}

async function swipe({ client, cdp, row, dx, cancel = false }) {
    const box = await row.locator('.notification-item-main').boundingBox();
    assert.ok(box);
    const fromX = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 1 }],
    });
    if (cdp) await touch('touchStart', fromX);
    else {
        await client.page.mouse.move(fromX, y);
        await client.page.mouse.down();
    }
    for (let i = 1; i <= 10; i++) {
        const x = fromX + dx * i / 10;
        if (cdp) await touch('touchMove', x);
        else await client.page.mouse.move(x, y);
        await client.page.waitForTimeout(12);
    }
    const during = await readReveal(row);
    if (cdp) await touch(cancel ? 'touchCancel' : 'touchEnd', fromX + dx);
    else {
        assert.equal(cancel, false);
        await client.page.mouse.up();
    }
    await client.page.waitForTimeout(400);
    return during;
}

function assertRightDelete(reveal) {
    assert.equal(reveal.swiping, true);
    assert.match(reveal.transform, /^translateX\([0-9]/);
    assert.equal(reveal.delete.opacity, '1');
    assert.equal(reveal.read.opacity, '0');
    assert.ok(reveal.delete.iconX >= 0 && reveal.delete.iconX < 72, 'trash icon is revealed on the left');
    assert.notEqual(reveal.delete.color, reveal.read.color, 'the delete danger background is distinct');
}
function assertLeftRead(reveal) {
    assert.equal(reveal.swiping, true);
    assert.match(reveal.transform, /^translateX\(-/);
    assert.equal(reveal.read.opacity, '1');
    assert.equal(reveal.delete.opacity, '0');
    assert.ok(reveal.read.iconX > reveal.read.width - 72 && reveal.read.iconX <= reveal.read.width, 'check icon is revealed on the right');
    assert.notEqual(reveal.delete.color, reveal.read.color);
}
function assertSettled(reveal) {
    assert.equal(reveal.swiping, false);
    assert.equal(reveal.transform, '');
    assert.equal(reveal.read.opacity, '0');
    assert.equal(reveal.delete.opacity, '0');
}

for (const input of engine === 'chromium' ? ['touch', 'mouse'] : ['mouse']) {
    test(`notifications screen: ${input} left marks read and right deletes, with matching revealed backgrounds`, timeout, async (t) => {
        const ids = [71, 72, 73, 74];
        const notifications = ids.map(id => ({ id, type: 'admin_notice', message: `Notification ${id}`, clicked: false, read: false }));
        const mutations = [];
        const client = await openClient({
            engine, initialHash: '#notifications', reducedMotion: 'no-preference',
            onApi: async ({ api, route, json }) => {
                if (api === '/notifications') {
                    await json({ notifications, has_more: false, notification_unread_count: notifications.length });
                    return true;
                }
                const match = /^\/notifications\/(\d+)(\/clicked)?$/.exec(api);
                if (!match) return false;
                mutations.push([route.request().method(), Number(match[1]), Boolean(match[2])]);
                await json({ notification_unread_count: 0 });
                return true;
            },
        });
        t.after(client.close);
        const { page, context } = client;
        const cdp = input === 'touch' ? await context.newCDPSession(page) : null;
        const first = rowFor(page, 71);
        await first.waitFor();
        const second = rowFor(page, 72);
        const third = rowFor(page, 73);
        const fourth = rowFor(page, 74);
        assert.equal(await first.getAttribute('data-notification-clicked'), 'false');

        // Small horizontal gesture must show/settle in the right direction,
        // but never commit a read or delete.
        assertRightDelete(await swipe({ client, cdp, row: third, dx: 40 }));
        assertSettled(await readReveal(third));
        assert.deepEqual(mutations, []);
        assert.equal(await third.getAttribute('data-notification-clicked'), 'false');

        if (cdp) {
            // A native touch cancel also must not commit even beyond threshold.
            assertLeftRead(await swipe({ client, cdp, row: fourth, dx: -120, cancel: true }));
            assertSettled(await readReveal(fourth));
            assert.deepEqual(mutations, []);
        }

        assertLeftRead(await swipe({ client, cdp, row: first, dx: -120 }));
        await page.waitForFunction(() => document.querySelector('.notification-item[data-notification-id="71"]')?.dataset.notificationClicked === 'true');
        assertSettled(await readReveal(first));
        assert.deepEqual(mutations, [['PUT', 71, true]]);
        assert.equal(await first.count(), 1, 'left swipe retains the read row');

        assertRightDelete(await swipe({ client, cdp, row: second, dx: 120 }));
        await second.waitFor({ state: 'detached' });
        assert.deepEqual(mutations, [['PUT', 71, true], ['DELETE', 72, false]]);
        assert.equal(await third.count(), 1);
        assert.equal(await third.getAttribute('data-notification-clicked'), 'false');
        assert.equal(await page.evaluate(() => location.hash), '#notifications');
        assert.deepEqual(client.errors, []);
    });
}
