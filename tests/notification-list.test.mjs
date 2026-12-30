import assert from 'node:assert/strict';
import { test } from 'node:test';
import { insertNotification } from '../js/utils/notificationList.js';

test('ページとリアルタイムで重複を除き、削除後と別アカウントでは再登録できる', () => {
    const list = [{ id: '2', read: true }];
    assert.equal(insertNotification(list, { id: 1 }), true);
    assert.equal(insertNotification(list, { id: 3 }, { prepend: true }), true);
    assert.equal(insertNotification(list, { id: 2 }, { prepend: true }), false);
    assert.equal(insertNotification(list, { id: 3 }), false);
    assert.deepEqual(list, [{ id: 3 }, { id: '2', read: true }, { id: 1 }]);
    assert.equal(insertNotification(list.slice(1), { id: 3 }), true);
    assert.equal(insertNotification([], { id: 3 }), true);
});

test('既存の通知IDは追加読み込みごとに走査しない', () => {
    let reads = 0;
    const list = Array.from({ length: 1000 }, (_, id) => ({ get id() { reads++; return id; } }));
    for (let id = 1000; id < 1100; id++) insertNotification(list, { id });
    assert.equal(reads, 1000);
});
