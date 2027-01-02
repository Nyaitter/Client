import { getCurrentUser, getDmUnreadCounts } from '../state.js';
import { setDmUnreadTotal } from './navUnreadCounts.js';

const changes = new EventTarget();
let revision = 0;
export const dmUnreadRevision = () => revision;

export function applyThreadRead(targetDmId, nextCount) {
    const counts = getDmUnreadCounts();
    const previous = Number(counts.get(String(targetDmId)) || 0);
    counts.set(String(targetDmId), nextCount);
    const user = getCurrentUser();
    if (user) {
        setDmUnreadTotal(user, Math.max(0, Number(unreadTotal() || 0) - previous + nextCount));
    }
}

// 一覧の unread_total はそのページ分、詳細の値は1室分。全体数には代入しない。
export function unreadTotal() {
    const user = getCurrentUser();
    return user?.unreadDmTotal ?? user?.dm_unread_count;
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

// dm_id は変更のきっかけ。イベントの unread_count は常に全体数。
export function applyDmUnreadEvent(event) {
    const total = Number(event.unread_count);
    if (!Number.isSafeInteger(total) || total < 0) return false;
    revision++;
    const changed = setDmUnreadTotal(getCurrentUser(), total);
    const counts = getDmUnreadCounts();
    if (event.dm_id == null) counts.clear();
    else counts.delete(String(event.dm_id));
    changes.dispatchEvent(new Event('change'));
    return changed;
}

// 部屋別の件数は一覧の表示中だけ照会する。同時に届いた更新は1回にまとめる。
export function watchDmRoomCounts({ signal, isCurrent, initial = false }, render) {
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
    if (initial) void refresh();
}
