import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('notification rows preserve aggregate actors and explicit messages', { timeout: 90000 }, async (t) => {
    const notifications = [
        {
            id: 71, type: 'like', actor_count: 4,
            actors: [null, { id: 31, name: 'First' }, { id: 32, name: 'Second' }],
            target_post: { id: 35, content: 'Referenced\n  post' },
        },
        { id: 72, type: 'admin_notice', message: '   Explicit message   ' },
    ];
    const client = await openClient({
        initialHash: '#notifications',
        onApi: async ({ api, json }) => {
            if (api !== '/notifications') return false;
            await json({ notifications, has_more: false });
            return true;
        },
    });
    t.after(client.close);
    const aggregate = client.page.locator('.notification-item[data-notification-id="71"]');
    await aggregate.waitFor();
    assert.deepEqual(await aggregate.locator('.notification-actor-link').evaluateAll(links =>
        links.map(link => [link.getAttribute('href'), link.textContent])), [
        ['#profile/31', '@First'], ['#profile/32', '@Second'],
    ]);
    assert.match(await aggregate.locator('.notification-message').textContent(), /2/);
    assert.equal(await aggregate.locator('.notification-target-post').textContent(), 'Referenced post');
    assert.equal(await client.page.locator('.notification-item[data-notification-id="72"] .notification-message').textContent(), 'Explicit message');
});

test('marking notifications for one post looks up rows together and leaves other rows alone', { timeout: 90000 }, async (t) => {
    const client = await openClient();
    t.after(client.close);
    const result = await client.page.evaluate(async () => {
        const { setCurrentUser } = await import('/js/state.js');
        const { markNotificationsReadForPost } = await import('/js/modules/notifications.js');
        const notices = Array.from({ length: 42 }, (_, index) => ({
            id: index + 1,
            target: { kind: 'post', id: index < 40 ? 35 : index + 1 },
            read: false,
            clicked: false,
        }));
        const user = setCurrentUser({ id: 17, notice: notices, notification_unread_count: 42 });
        const apiCalls = [];
        const api = globalThis.NyaitterClientInstance.notifications;
        const markAsReadByPost = api.markAsReadByPost;
        api.markAsReadByPost = async (postId) => {
            apiCalls.push(postId);
            return { notification_unread_count: 2 };
        };
        const host = document.createElement('div');
        document.body.append(host);
        const createRow = id => {
            const row = document.createElement('div');
            row.className = 'notification-item notification-new';
            row.dataset.notificationId = id;
            row.dataset.notificationClicked = 'false';
            host.append(row);
            return row;
        };
        const rows = notices.filter(notice => notice.id !== 40).map(notice => createRow(notice.id));
        const duplicate = createRow(1);
        let lookups = 0;
        const { querySelector, querySelectorAll } = document;
        document.querySelector = function (selector) {
            if (selector.startsWith('.notification-item[data-notification-id')) lookups++;
            return querySelector.call(this, selector);
        };
        document.querySelectorAll = function (selector) {
            if (selector.startsWith('.notification-item[data-notification-id')) lookups++;
            return querySelectorAll.call(this, selector);
        };
        try {
            const marked = await markNotificationsReadForPost('35');
            const clickedRows = rows.filter(row => row.dataset.notificationClicked === 'true'
                && row.classList.contains('notification-clicked') && !row.classList.contains('notification-new'));
            const bulkLookups = lookups;
            await markNotificationsReadForPost(35);
            const repeatLookups = lookups - bulkLookups;
            await markNotificationsReadForPost(41);
            return {
                marked, bulkLookups, repeatLookups, singleLookups: lookups - bulkLookups - repeatLookups,
                apiCalls, clickedRows: clickedRows.map(row => Number(row.dataset.notificationId)),
                clickedNotices: notices.filter(notice => notice.clicked && notice.read).map(notice => notice.id),
                duplicateClicked: duplicate.dataset.notificationClicked,
                unread: user.notification_unread_count,
            };
        } finally {
            document.querySelector = querySelector;
            document.querySelectorAll = querySelectorAll;
            api.markAsReadByPost = markAsReadByPost;
            host.remove();
        }
    });
    assert.deepEqual(result, {
        marked: true, bulkLookups: 1, repeatLookups: 0, singleLookups: 1,
        apiCalls: [35, 35, 41], clickedRows: Array.from({ length: 39 }, (_, index) => index + 1),
        clickedNotices: Array.from({ length: 41 }, (_, index) => index + 1), duplicateClicked: 'false', unread: 2,
    });
});
