import { getCurrentUser, getAllUsersCache, getDmUnreadCounts } from '../state.js';
import { getUserDisplayId } from '../utils/helpers.js';
import { cacheUser, deleteScreenDataCache, getDmCacheKey } from './cache.js';
import { getScreenDataCache, setScreenDataCache } from './auxiliaryCaches.js';
import { t } from './i18n.js';
import { dmUnreadRevision, refreshUnreadTotal, unreadTotal } from './dmUnread.js';
import { updateNavAndSidebars } from './sidebar.js';

function getAcceptedDmMemberIds(dm) {
    let accepted = dm?.accepted ?? dm?.unread?._accepted;
    if (typeof accepted === 'string') {
        try {
            accepted = JSON.parse(accepted);
        } catch (_) {
            accepted = null;
        }
    }
    if (!Array.isArray(accepted)) return null;
    return accepted
        .map((member) => member && typeof member === 'object'
            ? (member.id ?? member.user_id ?? member.userId)
            : member)
        .map(Number)
        .filter((id) => Number.isInteger(id) && id >= 0);
}

export function isDmPending(dm) {
    const currentUserId = getCurrentUser()?.id;
    if (typeof dm?.is_accepted === 'boolean') return !dm.is_accepted;
    const accepted = getAcceptedDmMemberIds(dm);
    if (accepted && currentUserId != null) {
        return !accepted.includes(Number(currentUserId));
    }
    return Boolean(dm?.is_pending);
}

export function describeDmRoom(dm) {
    const members = Array.isArray(dm.member) ? dm.member : [];
    const otherMemberIds = members.map(Number).filter((id) => id !== Number(getCurrentUser().id));
    const otherUsers = otherMemberIds.map((id) => getAllUsersCache().get(id)).filter(Boolean);

    let title = dm.title;
    let subtitle = '';

    if (otherUsers.length === 1) {
        const otherUser = otherUsers[0];
        if (!title) title = otherUser.name || t('dm.user_number', { id: otherUser.id });
        subtitle = getUserDisplayId(otherUser);
    } else if (otherUsers.length > 1) {
        if (!title) {
            title = otherUsers.map((u) => u.name || `#${u.id}`).join(', ');
        }
        subtitle = t('dm.members', { count: members.length });
    } else {
        if (!title) title = t('dm.only_self');
        subtitle = t('dm.private_memo');
    }
    return { title, subtitle, otherUsers };
}

// 2タブで1つの一覧を共有する。offset は生の行数、表示・集計は重複を除いた部屋単位。
export function createDmInbox(keyState, isCurrent) {
    const cacheKey = getDmCacheKey('list');
    const pageSize = 50;
    const counts = getDmUnreadCounts();
    const initialRevision = dmUnreadRevision();
    const initialTotal = unreadTotal();
    const rooms = new Map();
    let offset = 0;
    let requestCount = 0;
    let hasMore = true;
    let allCountsKnown = true;

    async function loadNextPage() {
        const first = offset === 0;
        // 証明済みの一覧だけを復元する。
        const cached = first && keyState === 'ready' ? getScreenDataCache(cacheKey) : null;
        const restored = cached?.proved === true && Array.isArray(cached.payload?.dm);
        const data = restored ? cached.payload : await globalThis.NyaitterClientInstance.dm.list({ limit: pageSize, offset });
        if (!isCurrent()) return null;
        if (!Array.isArray(data?.dm) || data.dm.some((room) => room?.id == null || !String(room.id) || String(room.id).length > 128)) {
            throw new Error('Invalid DM list');
        }
        for (const member of data.members || []) cacheUser(member);
        const fresh = [];
        for (const room of data.dm) {
            const id = String(room.id);
            if (rooms.has(id)) continue;
            rooms.set(id, room);
            if (initialRevision === dmUnreadRevision() || !counts.has(id)) counts.set(id, Number(room.unread_count || 0));
            if (room.unread_count == null) allCountsKnown = false;
            if (isDmPending(room)) requestCount++;
            fresh.push(room);
        }
        hasMore = data.dm.length >= pageSize;
        offset += data.dm.length;
        if (first && !restored && keyState === 'ready') setScreenDataCache(cacheKey, { proved: true, payload: data });
        // 全件を新しく取得できた場合だけ一覧から総数を確定する。
        if (restored) allCountsKnown = false;
        if (!hasMore && allCountsKnown && initialRevision === dmUnreadRevision() && unreadTotal() === initialTotal) {
            for (const id of counts.keys()) {
                if (!rooms.has(id)) counts.delete(id);
            }
            getCurrentUser().unreadDmTotal = [...rooms.keys()].reduce((sum, id) => sum + counts.get(id), 0);
            void updateNavAndSidebars();
        } else if (first && initialTotal == null) {
            void refreshUnreadTotal(isCurrent);
        }
        return { first, fresh, requestCount };
    }

    return {
        loadNextPage,
        get rooms() { return [...rooms.values()]; },
        get hasMore() { return hasMore; },
        invalidate: () => deleteScreenDataCache(cacheKey),
    };
}
