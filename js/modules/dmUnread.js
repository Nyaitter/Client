import { getCurrentUser, getDmUnreadCounts } from '../state.js';
import { getDmCacheKey, deleteScreenDataCache } from './cache.js';
import { updateNavAndSidebars } from './sidebar.js';

const changes = new EventTarget();
let revision = 0;
export const dmUnreadRevision = () => revision;

// 一覧の unread_total はそのページ分、詳細の値は1室分。全体数には代入しない。
export function unreadTotal() {
    const user = getCurrentUser();
    return user?.unreadDmTotal ?? user?.dm_unread_count;
}

export async function refreshUnreadTotal(isCurrent) {
    const before = revision;
    try {
        const result = await globalThis.NyaitterClientInstance.dm.getUnreadCount();
        if (!isCurrent() || before !== revision || !Number.isSafeInteger(result?.unread_count)) return;
        getCurrentUser().unreadDmTotal = Math.max(0, result.unread_count);
        void updateNavAndSidebars();
    } catch (error) {
        if (isCurrent()) console.warn('DM未読数の更新に失敗:', error);
    }
}

// 一覧と詳細で共通の部屋別未読数は、別のアカウントへ引き継がない。
let ownerId = getCurrentUser()?.id;
document.addEventListener('current-user-change', () => {
    const id = getCurrentUser()?.id;
    if (ownerId !== id) {
        revision++;
        getDmUnreadCounts().clear();
    }
    ownerId = id;
});

export function recordDmOpen(dm, { fromCache, refreshing, unreadBefore, pending, startedAt, isCurrent }) {
    const key = String(dm.id);
    const counts = getDmUnreadCounts();
    const previous = counts.get(key);
    const before = previous ?? unreadBefore;
    if (!pending) {
        // 詳細の読み込み中に既読通知が届いた場合は、更新済みの件数を使う。
        if (!fromCache || !refreshing) {
            counts.set(key, 0);
            if (startedAt === revision && previous != null && unreadTotal() != null) {
                getCurrentUser().unreadDmTotal = Math.max(0, unreadTotal() - previous);
            } else if (!fromCache) {
                void refreshUnreadTotal(isCurrent);
            }
        }
        if (fromCache && before > 0) {
            void globalThis.NyaitterClientInstance.dm.markAsRead(dm.id).catch((error) => {
                console.warn('DM既読化バックグラウンド送信失敗:', error);
            });
        }
    }
    deleteScreenDataCache(getDmCacheKey('list'));
    void updateNavAndSidebars();
    return before;
}

// dm_id は変更のきっかけ。イベントの unread_count は常に全体数。
export function applyDmUnreadEvent(event) {
    const total = Number(event.unread_count);
    if (!Number.isSafeInteger(total) || total < 0) return false;
    const changed = total !== unreadTotal();
    revision++;
    getCurrentUser().unreadDmTotal = total;
    const counts = getDmUnreadCounts();
    if (event.dm_id == null) counts.clear();
    else counts.delete(String(event.dm_id));
    changes.dispatchEvent(new Event('change'));
    return changed;
}

// 部屋別の件数は一覧の表示中だけ照会する。同時に届いた更新は1回にまとめる。
export function watchDmRoomCounts({ signal, isCurrent }, render) {
    let pending = false;
    const refresh = async () => {
        if (pending || !isCurrent()) return;
        pending = true;
        await Promise.resolve();
        const startedAt = revision;
        try {
            if (!isCurrent()) return;
            const data = await globalThis.NyaitterClientInstance.dm.getUnreadCounts();
            if (!isCurrent() || startedAt !== revision) return;
            const counts = getDmUnreadCounts();
            const entries = Object.entries(data.unread_by_dm);
            counts.clear();
            for (const [id, count] of entries) counts.set(id, Number(count));
            render(counts);
        } catch (error) {
            if (isCurrent()) console.warn('部屋別の未読数の更新に失敗:', error);
        } finally {
            pending = false;
            if (isCurrent() && startedAt !== revision) void refresh();
        }
    };
    changes.addEventListener('change', refresh, { signal });
}
