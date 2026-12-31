// Pure conversation model for MCS Message.
// No DOM, no storage, no network: every function here is deterministic so it
// can be unit tested under Node.

import { normalizeReactions } from './reactions.js';
import { formatNyaitterId } from '../../../utils/userIds.js';

export const GROUP_INTERVAL_MS = 5 * 60 * 1000;
export const MESSAGE_PAGE_SIZE = 30;
export const MAX_MESSAGE_LENGTH = 2000;

export const messageKey = (message) => {
    if (!message || typeof message !== 'object') return '';
    if (message.id != null && message.id !== '') return String(message.id);
    if (message._tempId != null) return String(message._tempId);
    if (message._requestId != null) return `pending:${message._requestId}`;
    return '';
};

export function toTimestamp(value) {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return value < 1e12 ? value * 1000 : value;
    }
    const text = String(value || '').trim();
    if (!text) return 0;
    if (/^\d+$/.test(text)) {
        const numeric = Number(text);
        // 秒単位のタイムスタンプも受け付ける。
        return numeric < 1e12 ? numeric * 1000 : numeric;
    }

    const parsed = Date.parse(text);
    return Number.isFinite(parsed) ? parsed : 0;
}

export function messageTimestamp(message) {
    return toTimestamp(message?.created_at ?? message?.createdAt ?? message?.time ?? message?._createdAt);
}

export function sortMessages(messages) {
    return (messages || [])
        .map((message, index) => ({ message, index }))
        .sort((a, b) => {
            const diff = messageTimestamp(a.message) - messageTimestamp(b.message);
            if (diff !== 0) return diff;
            const aKey = messageKey(a.message);
            const bKey = messageKey(b.message);
            if (aKey === bKey) return a.index - b.index;
            // 同じ時刻なら既存順を保ち、仮メッセージは末尾に置く。
            const aPending = a.message?._optimistic ? 1 : 0;
            const bPending = b.message?._optimistic ? 1 : 0;
            if (aPending !== bPending) return aPending - bPending;
            return a.index - b.index;
        })
        .map((entry) => entry.message);
}

export function dayKey(value) {
    const ts = toTimestamp(value);
    if (!ts) return '';
    const date = new Date(ts);
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

const isSystemMessage = (message) => message?.type === 'system';

// 連続投稿のグルーピング（送信者が同じ・5分以内・日付をまたがない・返信は先頭）。
export function computeGroups(messages, { intervalMs = GROUP_INTERVAL_MS } = {}) {
    const list = Array.isArray(messages) ? messages : [];
    const flags = new Array(list.length);
    const breakBetween = (earlier, later) => {
        if (!earlier || !later) return true;
        if (isSystemMessage(earlier) || isSystemMessage(later)) return true;
        if (Number(earlier.userid) !== Number(later.userid)) return true;
        if (later.reply_to) return true;
        if (dayKey(messageTimestamp(earlier)) !== dayKey(messageTimestamp(later))) return true;
        const gap = messageTimestamp(later) - messageTimestamp(earlier);
        return gap < 0 || gap > intervalMs;
    };
    for (let index = 0; index < list.length; index += 1) {
        const message = list[index];
        const previous = list[index - 1];
        const next = list[index + 1];
        const isDayStart = index === 0
            || dayKey(messageTimestamp(previous)) !== dayKey(messageTimestamp(message));
        const isGroupStart = isSystemMessage(message) ? true : breakBetween(previous, message);
        const isGroupEnd = isSystemMessage(message) ? true : breakBetween(message, next);
        flags[index] = {
            isDayStart,
            isGroupStart,
            isGroupEnd,
            isSystem: isSystemMessage(message),
            showAvatar: !isSystemMessage(message) && isGroupStart,
            showName: !isSystemMessage(message) && isGroupStart,
        };
    }
    return flags;
}

export function normalizeSearchText(value) {
    return String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function isPendingDm(dm, currentUserId = null) {
    if (!dm || typeof dm !== 'object') return false;
    if (typeof dm.is_accepted === 'boolean') return !dm.is_accepted;
    let accepted = dm.accepted ?? dm.unread?._accepted;
    if (typeof accepted === 'string') {
        try {
            accepted = JSON.parse(accepted);
        } catch (_) {
            accepted = null;
        }
    }
    if (Array.isArray(accepted)) {
        const ids = accepted
            .map((member) => (member && typeof member === 'object'
                ? (member.id ?? member.user_id ?? member.userId)
                : member))
            .map(Number)
            .filter((id) => Number.isInteger(id) && id >= 0);
        if (currentUserId != null) return !ids.includes(Number(currentUserId));
    }
    return Boolean(dm.is_pending);
}

export function dmMemberIds(dm) {
    const members = Array.isArray(dm?.member) ? dm.member : [];
    return members.map(Number).filter((id) => Number.isInteger(id) && id >= 0);
}

export function threadIdentity(dm, { currentUserId = null, getUser = () => null } = {}) {
    const memberIds = dmMemberIds(dm);
    const otherIds = memberIds.filter((id) => Number(id) !== Number(currentUserId));
    const otherUsers = otherIds.map((id) => getUser(id)).filter(Boolean);
    let title = dm?.title || '';
    // kind: single = 1:1 / group = 複数人 / self = 自分のみ / unknown = メンバー不明
    let kind = 'unknown';
    if (otherIds.length === 1) {
        kind = 'single';
        if (!title) title = otherUsers[0]?.name || formatNyaitterId({ id: otherIds[0] });
    } else if (otherIds.length > 1) {
        kind = 'group';
        if (!title) title = otherIds.map((id) => getUser(id)?.name || formatNyaitterId({ id })).join(', ');
    } else if (memberIds.length === 1 && Number(memberIds[0]) === Number(currentUserId)) {
        kind = 'self';
    }
    return { title, kind, otherUsers, otherIds, memberIds, memberCount: memberIds.length };
}

export function normalizePreviewText(content, getUser = null) {
    let text = String(content ?? '').replace(/\s+/g, ' ').trim();
    if (getUser && typeof text === 'string') {
        text = text.replace(/@(\d+)/g, (match, id) => {
            const user = getUser(Number(id));
            return user?.name ? `@${user.name}` : match;
        });
    }
    return text;
}

export const THREAD_FILTERS = Object.freeze(['all', 'unread', 'direct', 'group', 'requests']);

export function normalizeThreadFilter(value) {
    if (value === 'inbox') return 'all';
    return THREAD_FILTERS.includes(value) ? value : 'all';
}

// スレッド一覧のフィルタ（表示フィルタ + 検索語）。検索語は複数語の AND。
// tab は旧タブ（inbox / requests）からの呼び出し互換。
export function filterThreads(threads, { query = '', filter = null, tab = null, pendingPredicate = null } = {}) {
    const mode = normalizeThreadFilter(filter ?? tab);
    const isPending = pendingPredicate || ((thread) => Boolean(thread?.pending));
    const tokens = normalizeSearchText(query).split(' ').filter(Boolean);
    return (threads || []).filter((thread) => {
        const pending = Boolean(isPending(thread));
        if (mode === 'requests') {
            if (!pending) return false;
        } else if (mode === 'unread') {
            if (Math.max(0, Number(thread?.unread || 0)) < 1) return false;
        } else if (mode === 'direct') {
            if (pending || thread?.kind !== 'single') return false;
        } else if (mode === 'group') {
            if (pending || thread?.kind !== 'group') return false;
        } else if (pending) {
            return false;
        }
        if (tokens.length === 0) return true;
        const haystack = normalizeSearchText([
            thread?.title,
            thread?.subtitle,
            thread?.preview,
            thread?.handle,
        ].filter(Boolean).join(' '));
        return tokens.every((token) => haystack.includes(token));
    });
}

export function searchMessages(messages, getPlaintext, query) {
    const needle = normalizeSearchText(query);
    if (!needle) return [];
    const matches = [];
    const list = Array.isArray(messages) ? messages : [];
    for (let index = 0; index < list.length; index += 1) {
        const message = list[index];
        if (!message || message.type === 'system' || message.deleted || message.deleted_at) continue;
        let text;
        try {
            text = typeof getPlaintext === 'function'
                ? getPlaintext(message)
                : (message.content || message.message || '');
        } catch (_) {
            continue;
        }
        if (!text) continue;
        try {
            if (normalizeSearchText(text).includes(needle)) matches.push(messageKey(message));
        } catch (_) {}
    }
    return matches;
}

// ---- normalized conversation state ---------------------------------------

export function createConversationState() {
    return { items: [], hasMore: false, loaded: false };
}

export function mergeWindow(state, posts, { hasMore = false } = {}) {
    const base = state || createConversationState();
    const map = new Map();
    for (const message of posts || []) {
        const key = messageKey(message);
        if (key) map.set(key, { ...message });
    }
    // 確定していない楽観メッセージは窓の内容に含まれないので残す。
    for (const message of base.items || []) {
        const key = messageKey(message);
        if (key && message._optimistic && !map.has(key)) map.set(key, message);
    }
    return {
        items: sortMessages([...map.values()]),
        hasMore: Boolean(hasMore),
        loaded: true,
    };
}

export function prependOlder(state, olderPosts) {
    const base = state || createConversationState();
    const seen = new Set(base.items.map(messageKey));
    const added = [];
    for (const message of olderPosts || []) {
        const key = messageKey(message);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        added.push({ ...message });
    }
    if (added.length === 0) return { state: base, added: 0 };
    return { state: { ...base, items: sortMessages([...added, ...base.items]) }, added: added.length };
}

function valuesEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (a == null || b == null) return false;
    if (typeof a !== typeof b) return false;
    if (typeof a !== 'object') return false;
    try {
        return JSON.stringify(a) === JSON.stringify(b);
    } catch (_) {
        return false;
    }
}

function messagesEqual(a, b) {
    if (!a || !b) return false;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
        if (!valuesEqual(a[key], b[key])) return false;
    }
    return true;
}

export function upsertMessage(state, message) {
    const base = state || createConversationState();
    const key = messageKey(message);
    if (!key) return { state: base, changed: false, added: false };
    let index = base.items.findIndex((item) => messageKey(item) === key);
    if (index < 0 && message.request_id) {
        index = base.items.findIndex((item) => item._requestId && item._requestId === message.request_id);
    }
    if (index >= 0) {
        const previous = base.items[index];
        const merged = { ...previous, ...message };
        if (previous._optimistic || previous._status || message._optimistic) {
            merged._optimistic = false;
            merged._status = 'sent';
        } else {
            delete merged._optimistic;
            delete merged._status;
        }
        if (previous && previous._plaintext != null && message.edited_at === previous.edited_at) {
            merged._plaintext = previous._plaintext;
        } else {
            delete merged._plaintext;
        }
        // 同じ内容の再配信（重複イベント）では状態を変えない。
        if (messagesEqual(previous, merged)) {
            return { state: base, changed: false, added: false };
        }
        const items = base.items.slice();
        items[index] = merged;
        return { state: { ...base, items: sortMessages(items) }, changed: true, added: false };
    }
    return {
        state: { ...base, items: sortMessages([...base.items, { ...message }]) },
        changed: true,
        added: true,
    };
}

// リアルタイムイベントを会話状態へ反映する純粋関数。
// 重複・壊れた・未知のイベントは状態を変えず "ignored" / "duplicate" を返す。
export function applyRealtimeToState(state, event, { meId = null } = {}) {
    const base = state || createConversationState();
    if (!event || typeof event !== 'object') return { state: base, action: 'ignored' };
    if (event.type === 'dm_message') {
        const message = event.message;
        const key = message && typeof message === 'object' ? messageKey(message) : '';
        if (!key) return { state: base, action: 'ignored' };
        const result = upsertMessage(base, message);
        if (!result.changed) return { state: base, action: 'duplicate', key };
        return {
            state: result.state,
            action: result.added ? 'added' : 'updated',
            key,
            message,
        };
    }
    if (event.type === 'dm_message_edited') {
        const message = event.message;
        const key = message && typeof message === 'object' ? messageKey(message) : '';
        if (!key) return { state: base, action: 'ignored' };
        if (!base.items.some((item) => messageKey(item) === key)) {
            return { state: base, action: 'ignored', key };
        }
        const result = upsertMessage(base, message);
        if (!result.changed) return { state: base, action: 'duplicate', key };
        return { state: result.state, action: 'updated', key, message };
    }
    if (event.type === 'dm_message_reaction') {
        const messageId = event.message_id != null ? String(event.message_id) : '';
        if (!messageId) return { state: base, action: 'ignored' };
        return applyReactionUpdate(base, messageId, event.reactions);
    }
    if (event.type === 'dm_read') {
        if (event.reader_id == null || !Number.isFinite(Number(event.reader_id))) {
            return { state: base, action: 'ignored' };
        }
        if (meId != null && Number(event.reader_id) === Number(meId)) {
            return { state: base, action: 'ignored' };
        }
        const cursor = event.message_id == null
            ? base.items.length - 1
            : base.items.findIndex((item) => messageKey(item) === String(event.message_id));
        let changed = false;
        const items = base.items.map((item, index) => {
            if (index <= cursor && !item._optimistic && item.type !== 'system'
                && Number(item.userid) === Number(meId) && Number(item.read_count || 0) < 1) {
                changed = true;
                return { ...item, read_count: 1 };
            }
            return item;
        });
        if (!changed) return { state: base, action: 'duplicate' };
        return { state: { ...base, items }, action: 'read' };
    }
    return { state: base, action: 'ignored' };
}

// リアクションだけを差し替え、本文や平文キャッシュには触れない。
export function applyReactionUpdate(state, messageId, reactions, version) {
    const base = state || createConversationState();
    const key = String(messageId);
    const index = base.items.findIndex((item) => messageKey(item) === key);
    if (!key || index < 0) return { state: base, action: 'ignored', key };
    const normalized = normalizeReactions(reactions);
    const previous = base.items[index];
    const nextVersion = Number(version);
    const previousVersion = Number(previous.reaction_version || 0);
    if (Number.isFinite(nextVersion) && nextVersion < previousVersion) {
        return { state: base, action: 'ignored', key };
    }
    if (valuesEqual(normalizeReactions(previous.reactions), normalized) && !(nextVersion > previousVersion)) {
        return { state: base, action: 'duplicate', key, reactions: normalized };
    }
    const items = base.items.slice();
    items[index] = {
        ...previous,
        reactions: normalized,
        ...(Number.isFinite(nextVersion) ? { reaction_version: nextVersion } : {}),
    };
    return { state: { ...base, items }, action: 'updated', key, reactions: normalized };
}

export function removeMessage(state, messageId) {
    const base = state || createConversationState();
    const key = String(messageId);
    const items = base.items.filter((item) => messageKey(item) !== key);
    if (items.length === base.items.length) return { state: base, changed: false };
    return { state: { ...base, items }, changed: true };
}

export function addOptimistic(state, message) {
    const base = state || createConversationState();
    const entry = { ...message, _optimistic: true, _status: message._status || 'pending' };
    const key = messageKey(entry);
    const items = base.items.filter((item) => messageKey(item) !== key);
    items.push(entry);
    return { state: { ...base, items: sortMessages(items) }, key };
}

export function confirmOptimistic(state, tempId, serverMessage) {
    const base = state || createConversationState();
    const tempKey = String(tempId);
    const withoutTemp = base.items.filter((item) => messageKey(item) !== tempKey);
    const serverKey = messageKey(serverMessage);
    const existing = withoutTemp.findIndex((item) => messageKey(item) === serverKey);
    const nextItem = { ...serverMessage };
    if (existing >= 0) {
        const saved = withoutTemp[existing];
        withoutTemp[existing] = { ...nextItem, ...saved };
        if (saved.edited_at && saved.edited_at !== nextItem.edited_at && saved._plaintext == null) {
            delete withoutTemp[existing]._plaintext;
        }
    } else {
        withoutTemp.push(nextItem);
    }
    return { state: { ...base, items: sortMessages(withoutTemp) }, key: serverKey };
}

export function setMessagePlaintext(state, key, text) {
    const base = state || createConversationState();
    const index = base.items.findIndex((item) => messageKey(item) === String(key));
    if (index < 0) return base;
    const items = base.items.slice();
    items[index] = { ...items[index], _plaintext: text };
    return { ...base, items };
}

// ---- virtual window -------------------------------------------------------

export function extendMessageOffsets(offsets, count, heightOf) {
    for (let index = offsets.length - 1; index < count; index += 1) {
        offsets[index + 1] = offsets[index] + heightOf(index);
    }
}

function offsetIndex(offsets, target, includeEqual) {
    let low = 0;
    let high = offsets.length - 1;
    while (low < high) {
        const mid = (low + high) >> 1;
        if (offsets[mid] < target || (includeEqual && offsets[mid] === target)) low = mid + 1;
        else high = mid;
    }
    return low;
}

export function computeVirtualWindow(offsets, { viewportHeight = 600, scrollTop = 0, overscan = 6 } = {}) {
    const total = offsets.length - 1;
    if (total === 0) return { start: 0, end: 0, firstVisible: 0, topPad: 0, bottomPad: 0, totalHeight: 0 };
    const viewTop = Math.max(0, Number(scrollTop) || 0);
    const viewBottom = viewTop + Math.max(1, Number(viewportHeight) || 1);
    const firstVisible = viewTop >= offsets[total] ? total : offsetIndex(offsets, viewTop, true) - 1;
    const lastVisible = Math.max(Math.min(total, firstVisible + 1), offsetIndex(offsets, viewBottom, false));
    const start = Math.max(0, firstVisible - overscan);
    const end = Math.min(total, lastVisible + overscan);
    return {
        start,
        end,
        firstVisible,
        topPad: offsets[start],
        bottomPad: offsets[total] - offsets[end],
        totalHeight: offsets[total],
    };
}

export function estimateMessageHeight(message, flags = null) {
    if (!message) return 60;
    if (message.type === 'system') return 44;
    const text = String(message._plaintext ?? message.content ?? message.message ?? '');
    const lines = Math.max(1, Math.ceil(text.length / 46));
    const attachments = Array.isArray(message.attachments) ? message.attachments.length : 0;
    const reply = message.reply_to ? 40 : 0;
    const showHeader = !flags || flags.isGroupStart !== false;
    const grouped = showHeader ? 26 : 0;
    return 18 + grouped + reply + lines * 22 + attachments * 120;
}

// ---- thread view helpers --------------------------------------------------

export function threadListSignature(thread) {
    return [
        thread?.key,
        thread?.title,
        thread?.subtitle,
        thread?.preview,
        thread?.timeText,
        thread?.unread,
        thread?.pending ? 1 : 0,
        thread?.kind || '',
        thread?.pinned ? 1 : 0,
        thread?.showRequestTag ? 1 : 0,
        thread?.typingText,
        thread?.active ? 1 : 0,
        JSON.stringify(thread?.avatar || null),
    ].join('\u0001');
}

export function mergeThreadUpdate(threads, dmId, patch) {
    const key = String(dmId);
    const list = Array.isArray(threads) ? threads : [];
    let found = false;
    const next = list.map((thread) => {
        if (String(thread.id) !== key) return thread;
        found = true;
        return { ...thread, ...patch };
    });
    return { threads: found ? next : list, found };
}
