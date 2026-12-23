import { updateRankAvatarUser, syncRankAvatarSession } from './rankAvatarIntegration.js';
import {
    getAllUsersCache,
    getCurrentUser,
    getCurrentTimelineTab,
    getPublicProfileCache,
    getPublicProfileCacheKey,
    getRealtimeChannel,
} from '../state.js';
import { resolveRoute } from '../routeTable.js';
import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import { getUserIconUrl } from '../utils/helpers.js';

export const MAX_USER_CACHE_LIMIT = 5000;
export const MAX_TIMELINE_PAGE_CACHES = 150;
export const MAX_PROFILE_POST_PAGE_CACHES = 150;
export const MAX_AUXILIARY_PAGE_CACHES = 250;
export const MAX_SCREEN_DATA_CACHES = 250;
export const PAGE_CACHE_STORAGE_KEY = 'nyaitter_page_cache';

export const timelinePageCaches = new Map();
export const profilePostPageCaches = new Map();
export const auxiliaryPostPageCaches = new Map();
export const userPageCaches = new Map();
export const screenDataCaches = new Map();
// 索引側と共有する汚れ印。索引本体は cacheIndex.js にある。
export const cacheIndexState = { dirty: true };

// 表示中のポスト要素の索引。反応の反映のたびに文書全体を走査しないため、
// 表示要素の増減を見ている側が登録と解除を行う。索引が無い間は null を返す。
const displayedPostElements = new Map();
const displayedPostElementsByAuthor = new Map();
let displayedPostIndexActive = false;

export function activateDisplayedPostIndex() {
    displayedPostIndexActive = true;
}

// ブロックとミュートで見る投稿者は少し違うため、両方の候補で引けるようにする。
// 実際に当たるかどうかは呼び出し側が要素ごとに確かめる。
function displayedPostAuthorIds(element) {
    const ids = new Set();
    const postAuthorId = Number(element?._nyaitterPost?.userid || element?._nyaitterPost?.userId);
    if (Number.isInteger(postAuthorId) && postAuthorId > 0) ids.add(postAuthorId);
    const shownAuthorId = Number(element?._displayAuthor?.id ?? element?._nyaitterPost?.userid ?? element?._nyaitterPost?.userId);
    if (Number.isInteger(shownAuthorId) && shownAuthorId > 0) ids.add(shownAuthorId);
    return ids;
}

export function registerDisplayedPostElement(element) {
    const postId = Number(element?.dataset?.postId);
    if (!Number.isInteger(postId) || postId <= 0) return;
    let elements = displayedPostElements.get(postId);
    if (!elements) {
        elements = new Set();
        displayedPostElements.set(postId, elements);
    }
    elements.add(element);
    for (const authorId of displayedPostAuthorIds(element)) {
        let authorElements = displayedPostElementsByAuthor.get(authorId);
        if (!authorElements) {
            authorElements = new Set();
            displayedPostElementsByAuthor.set(authorId, authorElements);
        }
        authorElements.add(element);
    }
}

export function unregisterDisplayedPostElement(element) {
    const postId = Number(element?.dataset?.postId);
    const elements = displayedPostElements.get(postId);
    if (elements) {
        elements.delete(element);
        if (elements.size === 0) displayedPostElements.delete(postId);
    }
    for (const authorId of displayedPostAuthorIds(element)) {
        const authorElements = displayedPostElementsByAuthor.get(authorId);
        if (!authorElements) continue;
        authorElements.delete(element);
        if (authorElements.size === 0) displayedPostElementsByAuthor.delete(authorId);
    }
}

export function getDisplayedPostElementsByAuthor(authorId) {
    if (!displayedPostIndexActive) return null;
    const elements = displayedPostElementsByAuthor.get(Number(authorId));
    if (!elements) return [];
    const connected = [];
    for (const element of elements) {
        if (element.isConnected && element.dataset.actionTargetId !== undefined) {
            connected.push(element);
        } else {
            elements.delete(element);
        }
    }
    if (elements.size === 0) displayedPostElementsByAuthor.delete(Number(authorId));
    return connected;
}

export function getDisplayedPostElements(postId) {
    if (!displayedPostIndexActive) return null;
    const elements = displayedPostElements.get(Number(postId));
    if (!elements) return [];
    const connected = [];
    for (const element of elements) {
        if (element.isConnected && Number(element.dataset.postId) === Number(postId)) {
            connected.push(element);
        } else {
            elements.delete(element);
        }
    }
    if (elements.size === 0) displayedPostElements.delete(Number(postId));
    return connected;
}

// リアルタイム挿入の対象は、所属が客観的に決まるストリームだけ。
// おすすめは並び全体を入れ替えず、先頭の新しい分だけを差し込む。
export const pendingRealtimeTimelineUpdates = new Map();
// 保留中のポストの投稿者。ストリーム別はポストIDから引き、おすすめは到着順に積む。
const pendingRealtimeTimelineAuthors = new Map();
let foryouNewArrivalPending = false;
let foryouNewArrivalAuthors = [];

export function timelineStreamForTab(tab) {
    if (tab === 'following') return 'following';
    if (tab === 'all') return 'all';
    if (typeof tab === 'string' && tab.startsWith('group:')) return tab;
    return null;
}

export function timelineSubscribeStreamForTab(tab) {
    if (tab === 'foryou') return 'foryou';
    return timelineStreamForTab(tab);
}

export function markRealtimeForyouNewArrival(authorId = null) {
    foryouNewArrivalPending = true;
    const id = Number(authorId);
    if (Number.isInteger(id) && id > 0) {
        foryouNewArrivalAuthors = [id, ...foryouNewArrivalAuthors.filter((a) => a !== id)].slice(0, 10);
    }
    updateRealtimeTimelineIndicator(getCurrentTimelineTab());
}

export function trimPageCacheMap(cacheMap, limit) {
    while (cacheMap.size > limit) {
        const oldestKey = cacheMap.keys().next().value;
        if (oldestKey === undefined) break;
        cacheMap.delete(oldestKey);
    }
}

export function serializePostPageCache(pageCache) {
    // 永続化は直近 5 ページまで。スクロール復元もその範囲になる。
    return { pages: Array.from(pageCache?.pages?.entries?.() || []).slice(-PERSIST_PAGE_LIMIT) };
}

export function restorePostPageCache(serializedCache) {
    const pages = new Map();
    if (Array.isArray(serializedCache?.pages)) {
        serializedCache.pages.forEach(([pageNumber, payload]) => {
            const normalizedPageNumber = Number(pageNumber);
            if (
                Number.isInteger(normalizedPageNumber) &&
                normalizedPageNumber >= 0 &&
                payload &&
                typeof payload === 'object'
            )
                pages.set(normalizedPageNumber, payload);
        });
    }
    return { pages };
}

let persistScheduled = false;
let persistTimer = null;

const PERSIST_TYPES = ['timeline', 'profile', 'auxiliary', 'user', 'screen'];
const PERSIST_PAGE_LIMIT = 5;
const lastPersistedByType = { timeline: null, profile: null, auxiliary: null, user: null, screen: null };
const dirtyPersistTypes = new Set();
const persistDisabledTypes = new Set();
export const pageCacheType = new WeakMap();

export function isDmScreenCacheKey(key) {
    return typeof key === 'string' && key.split(':')[1] === 'dm';
}

export function flagPersistType(type) {
    if (PERSIST_TYPES.includes(type)) dirtyPersistTypes.add(type);
}

function flagPersistAllTypes() {
    for (const type of PERSIST_TYPES) dirtyPersistTypes.add(type);
}

function persistStorageKey(type) {
    return `${PAGE_CACHE_STORAGE_KEY}:${type}`;
}

function serializePersistType(type) {
    if (type === 'timeline') {
        return Array.from(timelinePageCaches.entries()).map(([pageKey, pageCache]) => [
            pageKey,
            {
                timelines: Array.from(pageCache.timelines.entries()).map(([tab, tabCache]) => [
                    tab,
                    serializePostPageCache(tabCache),
                ]),
            },
        ]);
    }
    if (type === 'profile') {
        return Array.from(profilePostPageCaches.entries()).map(([pageKey, pageCache]) => [
            pageKey,
            serializePostPageCache(pageCache),
        ]);
    }
    if (type === 'auxiliary') {
        return Array.from(auxiliaryPostPageCaches.entries()).map(([pageKey, pageCache]) => [
            pageKey,
            serializePostPageCache(pageCache),
        ]);
    }
    if (type === 'user') {
        return Array.from(userPageCaches.entries()).map(([pageKey, pageCache]) => [
            pageKey,
            serializePostPageCache(pageCache),
        ]);
    }
    return Array.from(screenDataCaches.entries()).filter(
        ([key]) => !isDmScreenCacheKey(key),
    );
}

function doPersistPageCaches() {
    persistScheduled = false;
    try {
        const types = dirtyPersistTypes.size > 0 ? [...dirtyPersistTypes] : PERSIST_TYPES;
        dirtyPersistTypes.clear();
        for (const type of types) {
            if (persistDisabledTypes.has(type)) continue;
            const serialized = JSON.stringify(serializePersistType(type));
            if (serialized === lastPersistedByType[type]) continue;
            try {
                sessionStorage.setItem(persistStorageKey(type), serialized);
                lastPersistedByType[type] = serialized;
            } catch (_) {
                // 容量超過などで書けなくなった種別は、以後この画面では再試行しない。
                persistDisabledTypes.add(type);
            }
        }
        // 旧形式の単一キーが残っていれば移行済みとして削除
        try {
            sessionStorage.removeItem(PAGE_CACHE_STORAGE_KEY);
        } catch (_) {}
        try {
            localStorage.removeItem(PAGE_CACHE_STORAGE_KEY);
        } catch (_) {}
    } catch (_) {
        // Continue using in-memory cache if storage is full or unavailable
    }
}

/**
 * Debounced persistence using requestIdleCallback or setTimeout
 * to eliminate main-thread freezing and memory spikes during scrolling.
 */
export function persistPageCaches() {
    if (persistScheduled) return;
    persistScheduled = true;
    if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => doPersistPageCaches(), { timeout: 1000 });
    } else {
        clearTimeout(persistTimer);
        persistTimer = setTimeout(doPersistPageCaches, 300);
    }
}

export function restorePageCaches() {
    try {
        try {
            localStorage.removeItem(PAGE_CACHE_STORAGE_KEY);
        } catch (_) {}

        let legacy = null;
        try {
            const legacyRaw = sessionStorage.getItem(PAGE_CACHE_STORAGE_KEY);
            if (legacyRaw) legacy = JSON.parse(legacyRaw);
        } catch (_) {}
        if (!legacy || typeof legacy !== 'object') legacy = null;

        const readType = (type, legacyField) => {
            try {
                const raw = sessionStorage.getItem(persistStorageKey(type));
                if (raw) {
                    lastPersistedByType[type] = raw;
                    const value = JSON.parse(raw);
                    if (Array.isArray(value)) return value;
                    return null;
                }
            } catch (_) {}
            return Array.isArray(legacy?.[legacyField]) ? legacy[legacyField] : null;
        };

        const timelineCaches = readType('timeline', 'timelineCaches');
        if (timelineCaches) {
            timelineCaches.forEach(([pageKey, pageCache]) => {
                if (typeof pageKey !== 'string' || !pageCache) return;
                const timelines = new Map();
                if (Array.isArray(pageCache.timelines)) {
                    pageCache.timelines.forEach(([tab, tabCache]) => {
                        if (typeof tab === 'string') {
                            const restored = restorePostPageCache(tabCache);
                            pageCacheType.set(restored, 'timeline');
                            timelines.set(tab, restored);
                        }
                    });
                }
                timelinePageCaches.set(pageKey, { timelines });
            });
            trimPageCacheMap(timelinePageCaches, MAX_TIMELINE_PAGE_CACHES);
        }

        const profileCaches = readType('profile', 'profileCaches');
        if (profileCaches) {
            profileCaches.forEach(([pageKey, pageCache]) => {
                if (typeof pageKey !== 'string') return;
                const restored = restorePostPageCache(pageCache);
                pageCacheType.set(restored, 'profile');
                profilePostPageCaches.set(pageKey, restored);
            });
            trimPageCacheMap(profilePostPageCaches, MAX_PROFILE_POST_PAGE_CACHES);
        }

        const auxiliaryPostCaches = readType('auxiliary', 'auxiliaryPostCaches');
        if (auxiliaryPostCaches) {
            auxiliaryPostCaches.forEach(([pageKey, pageCache]) => {
                if (typeof pageKey !== 'string') return;
                const restored = restorePostPageCache(pageCache);
                pageCacheType.set(restored, 'auxiliary');
                auxiliaryPostPageCaches.set(pageKey, restored);
            });
            trimPageCacheMap(auxiliaryPostPageCaches, MAX_AUXILIARY_PAGE_CACHES);
        }

        const userCaches = readType('user', 'userCaches');
        if (userCaches) {
            userCaches.forEach(([pageKey, pageCache]) => {
                if (typeof pageKey !== 'string') return;
                const restored = restorePostPageCache(pageCache);
                pageCacheType.set(restored, 'user');
                userPageCaches.set(pageKey, restored);
            });
            trimPageCacheMap(userPageCaches, MAX_AUXILIARY_PAGE_CACHES);
        }

        const screenData = readType('screen', 'screenData');
        if (screenData) {
            screenData.forEach(([key, value]) => {
                if (typeof key === 'string' && value && !isDmScreenCacheKey(key)) {
                    screenDataCaches.set(key, value);
                }
            });
            trimPageCacheMap(screenDataCaches, MAX_SCREEN_DATA_CACHES);
        }
    } catch (_) {
        // If restoring fails, keep clean in-memory state
    }
}

export function hasSameUserId(left, right) {
    const leftId = Number(left?.id ?? left);
    const rightId = Number(right?.id ?? right);
    return (
        Number.isInteger(leftId) &&
        Number.isInteger(rightId) &&
        leftId >= 0 &&
        leftId === rightId
    );
}

export function isCurrentUserProfile(user) {
    return hasSameUserId(user, getCurrentUser());
}

export function userIdListIncludes(userList, userId) {
    const targetId = Number(userId?.id ?? userId);
    if (!Number.isInteger(targetId) || targetId < 0) return false;
    return (userList || []).some((item) => hasSameUserId(item, targetId));
}

export function normalizePostId(postId) {
    if (postId === undefined || postId === null) return '';
    return String(postId).trim();
}

export function isPinnedPost(pinId, postId) {
    const normalizedPostId = normalizePostId(postId);
    return Boolean(
        pinId &&
            normalizedPostId &&
            normalizedPostId === normalizePostId(pinId),
    );
}

// ハンドルから引くための索引。ユーザーキャッシュ全体を毎回走査しない。
const handleIdIndex = new Map();

export function indexCachedUserHandle(cachedUser, previousHandleId) {
    const handle = String(cachedUser.handle_id || '').trim().toLowerCase();
    if (previousHandleId === cachedUser.handle_id) {
        if (handle && handleIdIndex.get(handle) !== cachedUser.id) {
            handleIdIndex.set(handle, cachedUser.id);
        }
        return;
    }
    const previous = String(previousHandleId || '').trim().toLowerCase();
    if (previous && handleIdIndex.get(previous) === cachedUser.id) {
        handleIdIndex.delete(previous);
    }
    if (handle) handleIdIndex.set(handle, cachedUser.id);
}

// 閲覧者ごとに違うプロフィール項目。共有のユーザー索引へは入れない。
const VIEWER_DEPENDENT_USER_FIELDS = ['follows_viewer', 'is_muted', 'relationship', 'visibility'];

export function cacheUser(user) {
    const userId = Number(user?.id);
    if (!Number.isInteger(userId) || userId < 0) return null;
    const cache = getAllUsersCache();
    const existing = cache.get(userId) || cache.get(String(userId)) || {};
    const cachedUser = {
        ...existing,
        ...user,
        id: userId,
        admin: user.admin !== undefined ? Boolean(user.admin) : Boolean(existing.admin),
        group_moderator: user.group_moderator !== undefined ? Boolean(user.group_moderator) : Boolean(existing.group_moderator),
        verify: user.verify !== undefined ? Boolean(user.verify) : Boolean(existing.verify),
        group_badges: Array.isArray(user.group_badges) && user.group_badges.length > 0
            ? user.group_badges
            : (existing.group_badges || []),
        post_group_badges: Array.isArray(user.post_group_badges)
            ? user.post_group_badges
            : existing.post_group_badges,
    };
    // 閲覧者ごとに違う項目は共有のユーザー索引へ入れない。別アカウントの
    // 視点の値が残ると、切替後に誤表示になる。
    for (const field of VIEWER_DEPENDENT_USER_FIELDS) delete cachedUser[field];
    cache.set(userId, cachedUser);
    cache.delete(String(userId));
    indexCachedUserHandle(cachedUser, existing.handle_id);
    updateRankAvatarUser(user);
    if (Number(getCurrentUser()?.id) === userId) syncRankAvatarSession();

    // Bounded LRU cache eviction to prevent unbounded memory growth
    if (cache.size > MAX_USER_CACHE_LIMIT) {
        const oldestId = cache.keys().next().value;
        if (oldestId !== undefined) {
            const oldest = cache.get(oldestId);
            cache.delete(oldestId);
            const oldestHandle = String(oldest?.handle_id || '').trim().toLowerCase();
            if (oldestHandle && handleIdIndex.get(oldestHandle) === Number(oldestId)) {
                handleIdIndex.delete(oldestHandle);
            }
        }
    }
    return cachedUser;
}

export function cacheUsers(users) {
    for (const user of users || []) cacheUser(user);
}

export function getCachedUserByHandleId(handleId, userCache = null) {
    const normalized = String(handleId || '').trim().toLowerCase();
    if (!normalized) return null;
    const allUsers = getAllUsersCache();
    if (userCache && userCache !== allUsers) {
        for (const user of userCache.values()) {
            if (user?.handle_id && String(user.handle_id).toLowerCase() === normalized) return user;
        }
    }
    const indexedId = handleIdIndex.get(normalized);
    if (indexedId !== undefined) {
        const user = allUsers.get(indexedId);
        if (user && String(user.handle_id || '').trim().toLowerCase() === normalized) return user;
        handleIdIndex.delete(normalized);
    }
    return null;
}

export function getCachedUser(userId, userCache = null) {
    const normalizedUserId = Number(userId);
    if (!Number.isInteger(normalizedUserId) || normalizedUserId < 0)
        return null;
    return (
        userCache?.get(normalizedUserId) ||
        userCache?.get(String(normalizedUserId)) ||
        getAllUsersCache().get(normalizedUserId) ||
        getAllUsersCache().get(String(normalizedUserId)) ||
        null
    );
}

export function getTimelinePageCacheKey() {
    const userScope = getCurrentUser()?.id ?? 'guest';
    const hash = window.location.hash || '#';
    // メイン画面として描画されるハッシュではホームのキーに寄せる。
    // 生のハッシュで分けると、同じホームでもハッシュが違うだけで
    // 読み込み済みのタブの状態が失われて再取得になる。
    const isMainScreen = hash === '#' || !resolveRoute(hash, getCurrentUser());
    return `${userScope}:${isMainScreen ? '#' : hash}`;
}

export function getTimelinePageCache(tab, { forceRefresh = false } = {}) {
    const pageKey = getTimelinePageCacheKey();
    if (!timelinePageCaches.has(pageKey)) {
        const foryouCache = { pages: new Map() };
        const followingCache = { pages: new Map() };
        pageCacheType.set(foryouCache, 'timeline');
        pageCacheType.set(followingCache, 'timeline');
        timelinePageCaches.set(pageKey, {
            timelines: new Map([
                ['foryou', foryouCache],
                ['following', followingCache],
            ]),
        });
        trimPageCacheMap(timelinePageCaches, MAX_TIMELINE_PAGE_CACHES);
    }
    const tabCaches = timelinePageCaches.get(pageKey).timelines;
    if (forceRefresh || !tabCaches.has(tab)) {
        const tabCache = { pages: new Map() };
        pageCacheType.set(tabCache, 'timeline');
        tabCaches.set(tab, tabCache);
        flagPersistType('timeline');
        persistPageCaches();
    }
    return tabCaches.get(tab);
}

const MAX_CACHED_PAGES_PER_CACHE = 50;

export function savePostPageCache(pageCache, pageNumber, payload) {
    cacheIndexState.dirty = true;
    const knownType = pageCacheType.get(pageCache);
    if (knownType) flagPersistType(knownType);
    pageCache.pages.set(pageNumber, payload);
    // Bound per-cache depth: scroll restoration replays at most 30 pages,
    // so keeping the first 50 pages preserves restore behavior while long
    // scroll sessions no longer grow this map (and the sessionStorage
    // snapshot written by persistPageCaches) without limit.
    if (pageCache.pages.size > MAX_CACHED_PAGES_PER_CACHE) {
        const keys = [...pageCache.pages.keys()].sort((a, b) => a - b);
        for (const key of keys.slice(MAX_CACHED_PAGES_PER_CACHE)) {
            pageCache.pages.delete(key);
        }
    }
    persistPageCaches();
}

export function deleteScreenDataCache(key) {
    if (screenDataCaches.delete(key)) {
        flagPersistType('screen');
        persistPageCaches();
    }
}

export function getPostDetailCacheKey(postId) {
    const userScope = getCurrentUser()?.id ?? 'guest';
    return `${userScope}:post_detail:${postId}`;
}

export function getPostActivityCacheKey(postId) {
    const userScope = getCurrentUser()?.id ?? 'guest';
    return `${userScope}:post_activity:${postId}`;
}

export function getDmCacheKey(...parts) {
    const userScope = getCurrentUser()?.id ?? 'guest';
    const cleanParts = parts.filter((p) => p !== null && p !== undefined && p !== '');
    return `${userScope}:dm:${cleanParts.join(':')}`;
}

export function invalidateDmCaches(dmId = null) {
    // キーは `${userScope}:dm:...` の形。セグメント単位で正確に判定する。
    const targetDmId = dmId ? String(dmId).trim() : null;
    let changed = false;
    for (const key of screenDataCaches.keys()) {
        const parts = key.split(':');
        if (parts[1] !== 'dm') continue;
        const isList = parts[2] === 'list';
        const isConversation = parts[2] === 'conversation' && parts[3] === targetDmId;
        const isLegacyConversation = parts[2] === targetDmId;
        if (!targetDmId || isList || isConversation || isLegacyConversation) {
            screenDataCaches.delete(key);
            changed = true;
        }
    }
    if (changed) {
        flagPersistType('screen');
        persistPageCaches();
    }
}

// 会話のキャッシュだけを破棄し、一覧のキャッシュは残す。DM 画面へ
// 入るたびに一覧を破棄すると、毎回読み込み直しになる。
export function invalidateDmConversationCaches() {
    let changed = false;
    for (const key of screenDataCaches.keys()) {
        const parts = key.split(':');
        if (parts[1] !== 'dm') continue;
        if (parts[2] === 'list') continue;
        screenDataCaches.delete(key);
        changed = true;
    }
    if (changed) {
        flagPersistType('screen');
        persistPageCaches();
    }
}

const COMPOSER_DRAFT_KEY_PREFIXES = [
    'nyaitter-composer-draft:',
    'nyaitter-composer-drafts:',
];

// 対象アカウントのページキャッシュと画面キャッシュだけを消す。
// 下書き・DM キーコード・翻訳キャッシュは触らない。
function deleteAccountPageCaches(id) {
    const prefix = `${id}:`;
    const deletePrefixed = (cacheMap) => {
        for (const key of [...cacheMap.keys()]) {
            if (typeof key === 'string' && key.startsWith(prefix)) cacheMap.delete(key);
        }
    };
    deletePrefixed(timelinePageCaches);
    deletePrefixed(profilePostPageCaches);
    deletePrefixed(auxiliaryPostPageCaches);
    deletePrefixed(userPageCaches);
    deletePrefixed(screenDataCaches);
    try {
        for (const type of PERSIST_TYPES) {
            const raw = sessionStorage.getItem(persistStorageKey(type));
            if (!raw) continue;
            let entries;
            try {
                entries = JSON.parse(raw);
            } catch (_) {
                continue;
            }
            if (!Array.isArray(entries)) continue;
            const kept = entries.filter(
                ([key]) => !(typeof key === 'string' && key.startsWith(prefix)),
            );
            if (kept.length === entries.length) continue;
            if (kept.length === 0) sessionStorage.removeItem(persistStorageKey(type));
            else sessionStorage.setItem(persistStorageKey(type), JSON.stringify(kept));
        }
    } catch (_) {}
}

// アカウント切替で、前の利用者のページキャッシュだけを消す。下書きは残す。
export function clearAccountPageCaches(userId) {
    const id = Number(userId);
    if (!Number.isInteger(id) || id < 0) return;
    deleteAccountPageCaches(id);
    cacheIndexState.dirty = true;
    flagPersistAllTypes();
    persistPageCaches();
}

// アカウント切替・ログアウトで、閲覧者依存の画面キャッシュを消す。
// 対象は画面側のモジュールのため動的 import で読む。未読込なら消すものがない。
export async function clearAccountViewerCaches() {
    clearRealtimeTimelineUpdate();
    try {
        const { clearDecryptedDmPreviews } = await import('../screens/dmScreen.js');
        clearDecryptedDmPreviews();
    } catch (_) {}
    try {
        const { clearHubViewCache } = await import('../screens/hubScreen.js');
        clearHubViewCache();
    } catch (_) {}
    try {
        const { clearCachedHubEmojiSets } = await import('./hubEmoji.js');
        clearCachedHubEmojiSets();
    } catch (_) {}
    try {
        const { clearHubThemesCache } = await import('./hub.js');
        clearHubThemesCache();
    } catch (_) {}
}

// ログアウト・アカウント削除・セッション失効で、対象アカウントの残置を消す。
export async function clearAccountLocalState(userId) {
    const id = Number(userId);
    if (!Number.isInteger(id) || id < 0) return;
    deleteAccountPageCaches(id);
    await clearAccountViewerCaches();
    try {
        for (const keyPrefix of COMPOSER_DRAFT_KEY_PREFIXES) {
            localStorage.removeItem(`${keyPrefix}${id}`);
        }
    } catch (_) {}
    try {
        const { clearDmKeyCode } = await import('./dmCrypto.js');
        await clearDmKeyCode(id);
    } catch (_) {}
    try {
        const { clearTranslationCache } = await import('./translateText.js');
        clearTranslationCache();
    } catch (_) {}
    flagPersistAllTypes();
    persistPageCaches();
}

export function invalidateTimelinePageCache() {
    const pageKey = getTimelinePageCacheKey();
    const newTabCache = () => {
        const created = { pages: new Map() };
        pageCacheType.set(created, 'timeline');
        return created;
    };
    const existing = timelinePageCaches.get(pageKey);
    if (existing) {
        for (const tab of existing.timelines.keys()) {
            existing.timelines.set(tab, newTabCache());
        }
        if (!existing.timelines.has('all')) {
            existing.timelines.set('all', newTabCache());
        }
        if (!existing.timelines.has('announce')) {
            existing.timelines.set('announce', newTabCache());
        }
    } else {
        timelinePageCaches.set(pageKey, {
            timelines: new Map([
                ['all', newTabCache()],
                ['foryou', newTabCache()],
                ['following', newTabCache()],
                ['announce', newTabCache()],
            ]),
        });
    }
    flagPersistType('timeline');
    persistPageCaches();
}

export function invalidateUserProfilePageCaches(userId) {
    const normalizedUserId = Number(userId);
    if (!Number.isInteger(normalizedUserId) || normalizedUserId < 0)
        return;

    let changed = false;
    for (const key of profilePostPageCaches.keys()) {
        if (key.includes(`:profile:${normalizedUserId}:`)) {
            profilePostPageCaches.delete(key);
            changed = true;
        }
    }

    if (changed) {
        flagPersistType('profile');
        persistPageCaches();
    }
}

// 戻る・進む以外の画面移動では、移動先の画面のキャッシュを破棄して
// 読み直させる。タブ切り替えは画面移動を通らないため保持される。
export function invalidateScreenCachesForRoute(hash) {
    const normalizedHash = !hash || hash === '#' ? '#' : hash;
    let changed = false;
    const deletePrefixed = (cacheMap, prefix) => {
        for (const key of [...cacheMap.keys()]) {
            if (key.startsWith(prefix)) {
                cacheMap.delete(key);
                changed = true;
            }
        }
    };
    const deleteMatching = (cacheMap, marker) => {
        for (const key of [...cacheMap.keys()]) {
            if (key.includes(marker)) {
                cacheMap.delete(key);
                changed = true;
            }
        }
    };

    const postMatch = normalizedHash.match(/^#\/?post\/(\d+)(?:\/(activity))?/i);
    if (postMatch) {
        if (postMatch[2]) {
            deletePrefixed(screenDataCaches, getPostActivityCacheKey(postMatch[1]));
        } else {
            deletePrefixed(screenDataCaches, getPostDetailCacheKey(postMatch[1]));
        }
    } else if (normalizedHash.startsWith('#profile/')) {
        const userId = parseInt(normalizedHash.substring(9), 10);
        if (Number.isInteger(userId) && userId >= 0) {
            invalidateUserProfilePageCaches(userId);
            deleteMatching(userPageCaches, `:profile-users:${userId}:`);
            getPublicProfileCache().delete(getPublicProfileCacheKey(userId));
        }
    } else if (normalizedHash === '#dm') {
        invalidateDmConversationCaches();
    } else if (normalizedHash.startsWith('#dm/')) {
        const dmId = decodeURIComponent(normalizedHash.substring(4));
        const conversationKey = dmId ? getDmCacheKey('conversation', dmId) : null;
        if (conversationKey && screenDataCaches.has(conversationKey)) {
            deleteScreenDataCache(conversationKey);
        }
    } else if (normalizedHash === '#likes') {
        deleteMatching(auxiliaryPostPageCaches, ':likes:');
    } else if (normalizedHash === '#stars') {
        deleteMatching(auxiliaryPostPageCaches, ':stars:');
    } else if (normalizedHash.startsWith('#search/')) {
        deleteMatching(auxiliaryPostPageCaches, ':search:');
        deleteMatching(userPageCaches, ':search:');
    } else {
        const route = resolveRoute(normalizedHash, getCurrentUser());
        if (!route || route.name === 'main') {
            invalidateTimelinePageCache();
        }
    }
    if (changed) {
        flagPersistAllTypes();
        persistPageCaches();
    }
}

export function getPendingRealtimeTimelinePostIds(stream) {
    return [...(pendingRealtimeTimelineUpdates.get(stream) || [])];
}

export function hasPendingRealtimeTimelineUpdate(tab = getCurrentTimelineTab()) {
    if (tab === 'foryou') return foryouNewArrivalPending;
    const stream = timelineStreamForTab(tab);
    if (!stream) return false;
    return (pendingRealtimeTimelineUpdates.get(stream) || []).length > 0;
}

export function updateRealtimeTimelineIndicator(tab = getCurrentTimelineTab()) {
    const indicator = document.getElementById('new-posts-indicator');
    if (!indicator) return;
    const isMainTimeline = (window.location.hash || '#') === '#';
    const isRealtimeActive = Boolean(getRealtimeChannel());
    if (isMainTimeline && isRealtimeActive && hasPendingRealtimeTimelineUpdate(tab)) {
        indicator.classList.remove('hidden');
    } else {
        indicator.classList.add('hidden');
    }
    renderRealtimeTimelineIndicatorContent(tab);
}

// 保留中の新しいポストの投稿者を、新しい順に最大3人まで返す。
function getPendingRealtimeAuthorIds(tab) {
    if (tab === 'foryou') return foryouNewArrivalAuthors.slice(0, 3);
    const stream = timelineStreamForTab(tab);
    if (!stream) return [];
    const authors = pendingRealtimeTimelineAuthors.get(stream);
    if (!authors) return [];
    const seen = new Set();
    const result = [];
    for (const postId of pendingRealtimeTimelineUpdates.get(stream) || []) {
        const authorId = authors.get(postId);
        if (!authorId || seen.has(authorId)) continue;
        seen.add(authorId);
        result.push(authorId);
        if (result.length >= 3) break;
    }
    return result;
}

// 投稿者が分かる間は矢印と投稿者のアイコンを重ねたピルにし、
// 分からなければ従来の文言だけの形に戻す。
function renderRealtimeTimelineIndicatorContent(tab) {
    const button = document.querySelector('#new-posts-indicator button');
    if (!button) return;
    const authorIds = getPendingRealtimeAuthorIds(tab);
    const signature = authorIds.join(',');
    if (button.dataset.indicatorAuthors === signature) return;
    button.dataset.indicatorAuthors = signature;
    button.replaceChildren();
    if (authorIds.length === 0) {
        button.classList.remove('new-posts-indicator--avatars');
        button.removeAttribute('aria-label');
        button.textContent = t('timeline.new_posts');
        return;
    }
    button.classList.add('new-posts-indicator--avatars');
    button.setAttribute('aria-label', t('timeline.new_posts'));
    const arrow = document.createElement('span');
    arrow.className = 'new-posts-indicator-arrow';
    arrow.innerHTML = ICONS.arrowUp;
    button.appendChild(arrow);
    const stack = document.createElement('span');
    stack.className = 'new-posts-indicator-avatars';
    for (const authorId of authorIds) {
        const img = document.createElement('img');
        img.className = 'new-posts-indicator-avatar';
        img.src = getUserIconUrl(getCachedUser(authorId) || { id: authorId });
        img.alt = '';
        stack.appendChild(img);
    }
    button.appendChild(stack);
}

export function queueRealtimeTimelineUpdate(stream, postId, authorId = null) {
    const id = Number(postId);
    if (!stream || !Number.isInteger(id) || id <= 0) return;
    let queue = pendingRealtimeTimelineUpdates.get(stream);
    if (!queue) {
        queue = [];
        pendingRealtimeTimelineUpdates.set(stream, queue);
    }
    if (!queue.includes(id)) {
        queue.unshift(id);
        // Keep the newest posts; anything older is one manual refresh
        // away, and an unattended tab must not accumulate ids
        // for every realtime event forever.
        if (queue.length > 300) {
            const dropped = queue.slice(300);
            queue.length = 300;
            const authors = pendingRealtimeTimelineAuthors.get(stream);
            if (authors) for (const droppedId of dropped) authors.delete(droppedId);
        }
    }
    const author = Number(authorId);
    if (Number.isInteger(author) && author > 0) {
        let authors = pendingRealtimeTimelineAuthors.get(stream);
        if (!authors) {
            authors = new Map();
            pendingRealtimeTimelineAuthors.set(stream, authors);
        }
        authors.set(id, author);
    }
    updateRealtimeTimelineIndicator(getCurrentTimelineTab());
}

export function removePendingRealtimeTimelinePostIds(stream, postIds) {
    const queue = pendingRealtimeTimelineUpdates.get(stream);
    if (!queue) return;
    const removed = new Set((postIds || []).map(Number));
    const next = queue.filter((id) => !removed.has(id));
    if (next.length === 0) pendingRealtimeTimelineUpdates.delete(stream);
    else pendingRealtimeTimelineUpdates.set(stream, next);
    const authors = pendingRealtimeTimelineAuthors.get(stream);
    if (authors) {
        for (const removedId of removed) authors.delete(removedId);
        if (authors.size === 0) pendingRealtimeTimelineAuthors.delete(stream);
    }
    updateRealtimeTimelineIndicator(getCurrentTimelineTab());
}

export function clearRealtimeTimelineUpdate(tab = null) {
    if (tab) {
        if (tab === 'foryou') {
            foryouNewArrivalPending = false;
            foryouNewArrivalAuthors = [];
        }
        const stream = timelineStreamForTab(tab);
        if (stream) {
            pendingRealtimeTimelineUpdates.delete(stream);
            pendingRealtimeTimelineAuthors.delete(stream);
        }
    } else {
        foryouNewArrivalPending = false;
        foryouNewArrivalAuthors = [];
        pendingRealtimeTimelineUpdates.clear();
        pendingRealtimeTimelineAuthors.clear();
    }
    const indicator = document.getElementById('new-posts-indicator');
    if (indicator && (!tab || tab === getCurrentTimelineTab())) {
        indicator.classList.add('hidden');
    }
    updateRealtimeTimelineIndicator(getCurrentTimelineTab());
}

// モジュールロード時に即座にストレージからキャッシュを復元
restorePageCaches();
