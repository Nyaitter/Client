import { getCurrentUser } from '../state.js';

let notificationUnreadRevision = 0;
let dmUnreadTotalRevision = 0;

// セッション確認や設定の保存でも利用者オブジェクトは置き換わる。
if (typeof document !== 'undefined') document.addEventListener('current-user-change', () => {
    notificationUnreadRevision++;
    dmUnreadTotalRevision++;
});

export function getNavUnreadRevisions() {
    return { notification: notificationUnreadRevision, dm: dmUnreadTotalRevision };
}

export function setNotificationUnreadCount(user, count) {
    if (!user || user !== getCurrentUser()) return false;
    const changed = Number(user.notification_unread_count || 0) !== count;
    user.notification_unread_count = count;
    notificationUnreadRevision++;
    return changed;
}

export function setDmUnreadTotal(user, count) {
    if (!user || user !== getCurrentUser()) return false;
    const changed = Number(user.unreadDmTotal ?? user.dm_unread_count ?? 0) !== count;
    user.unreadDmTotal = count;
    dmUnreadTotalRevision++;
    return changed;
}
