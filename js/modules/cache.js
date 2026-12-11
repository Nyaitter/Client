import { updateRankAvatarUser, syncRankAvatarSession } from './rankAvatarIntegration.js';
import {
    getAllUsersCache,
    getCurrentUser,
    getCurrentTimelineTab,
    getPublicProfileCache,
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
    return { pages: Array.from(pageCache?.pages?.entries?.() || []) };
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
const lastPersistedByType = { timeline: null, profile: null, auxiliary: null, user: null, screen: null };
const dirtyPersistTypes = new Set();
const pageCacheType = new WeakMap();

function flagPersistType(type) {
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
    return Array.from(screenDataCaches.entries());
}

function doPersistPageCaches() {
    persistScheduled = false;
    try {
        const types = dirtyPersistTypes.size > 0 ? [...dirtyPersistTypes] : PERSIST_TYPES;
        dirtyPersistTypes.clear();
        for (const type of types) {
            const serialized = JSON.stringify(serializePersistType(type));
            if (serialized === lastPersistedByType[type]) continue;
            try {
                sessionStorage.setItem(persistStorageKey(type), serialized);
                lastPersistedByType[type] = serialized;
            } catch (_) {}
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
                if (typeof key === 'string' && value) {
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

function indexCachedUserHandle(cachedUser, previousHandleId) {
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
    cacheIndexDirty = true;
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

export function getProfilePostPageCache(userId, subType, pinId = '') {
    const userScope = getCurrentUser()?.id ?? 'guest';
    const normalizedUserId = Number(userId?.id ?? userId);
    const pageKey = `${userScope}:profile:${normalizedUserId}:${subType}:${pinId || ''}`;
    if (!profilePostPageCaches.has(pageKey)) {
        const created = { pages: new Map() };
        pageCacheType.set(created, 'profile');
        profilePostPageCaches.set(pageKey, created);
        trimPageCacheMap(
            profilePostPageCaches,
            MAX_PROFILE_POST_PAGE_CACHES,
        );
    }
    return profilePostPageCaches.get(pageKey);
}

export function invalidateProfileTabPageCache(userId, subpage) {
    const normalizedUserId = Number(userId);
    if (!Number.isInteger(normalizedUserId) || normalizedUserId < 0)
        return;

    const normalizedTab = String(subpage || 'posts');
    const postSubTypesByTab = {
        posts: ['posts_only', 'replies_only'],
        replies: ['posts_only', 'replies_only'],
        likes: ['likes'],
        stars: ['stars'],
    };
    const targetSubTypes = String(normalizedTab).startsWith('group:')
        ? [normalizedTab]
        : postSubTypesByTab[normalizedTab] || [];
    let changed = false;

    for (const key of profilePostPageCaches.keys()) {
        if (
            targetSubTypes.some((subType) =>
                String(subType).startsWith('group:')
                    ? key.includes(`:${normalizedUserId}:${subType}:`)
                    : key.includes(`:${normalizedUserId}:${subType}:`),
            )
        ) {
            profilePostPageCaches.delete(key);
            changed = true;
        }
    }

    if (normalizedTab === 'following' || normalizedTab === 'followers' || normalizedTab === 'friends') {
        const profileUserCacheKey = `:profile-users:${normalizedUserId}:${normalizedTab}`;
        for (const key of userPageCaches.keys()) {
            if (key.includes(profileUserCacheKey)) {
                userPageCaches.delete(key);
                changed = true;
            }
        }
    }

    if (changed) {
        flagPersistType('profile');
        flagPersistType('user');
        persistPageCaches();
    }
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

export function getAuxiliaryPostPageCache(scope, targetId) {
    const userScope = getCurrentUser()?.id ?? 'guest';
    const pageKey = `${userScope}:${scope}:${targetId}`;
    if (!auxiliaryPostPageCaches.has(pageKey)) {
        const created = { pages: new Map() };
        pageCacheType.set(created, 'auxiliary');
        auxiliaryPostPageCaches.set(pageKey, created);
        trimPageCacheMap(
            auxiliaryPostPageCaches,
            MAX_AUXILIARY_PAGE_CACHES,
        );
    }
    return auxiliaryPostPageCaches.get(pageKey);
}

export function getUserPageCache(scope, query = '') {
    const userScope = getCurrentUser()?.id ?? 'guest';
    const pageKey = `${userScope}:${scope}:${query}`;
    if (!userPageCaches.has(pageKey)) {
        const created = { pages: new Map() };
        pageCacheType.set(created, 'user');
        userPageCaches.set(pageKey, created);
        trimPageCacheMap(userPageCaches, MAX_AUXILIARY_PAGE_CACHES);
    }
    return userPageCaches.get(pageKey);
}

export function getScreenDataCache(key) {
    return screenDataCaches.get(key);
}

export function setScreenDataCache(key, value) {
    cacheIndexDirty = true;
    flagPersistType('screen');
    screenDataCaches.set(key, value);
    trimPageCacheMap(screenDataCaches, MAX_SCREEN_DATA_CACHES);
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
            getPublicProfileCache().delete(userId);
        }
    } else if (normalizedHash === '#dm') {
        invalidateDmCaches();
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

// ポストと投稿者の所在索引。ペイロード単位の並びは検証できるため、
// 索引が古くなっていたら作り直し、通常は対象のペイロードだけを触る。
let cacheIndexDirty = true;
let postIndex = new Map();
let userPostIndex = new Map();
let indexedPayloadSequence = [];

function currentPayloadSequence() {
    const sequence = [];
    for (const pageCache of timelinePageCaches.values()) {
        if (pageCache?.timelines) {
            for (const tabCache of pageCache.timelines.values()) {
                if (tabCache?.pages) {
                    for (const payload of tabCache.pages.values()) sequence.push(payload);
                }
            }
        }
    }
    for (const pageCache of profilePostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) sequence.push(payload);
        }
    }
    for (const pageCache of auxiliaryPostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) sequence.push(payload);
        }
    }
    for (const data of screenDataCaches.values()) sequence.push(data);
    return sequence;
}

function buildCacheIndex() {
    postIndex = new Map();
    userPostIndex = new Map();
    const visited = new WeakSet();

    const visitPost = (post, depth, payload, type) => {
        if (!post || typeof post !== 'object' || depth > 4 || visited.has(post)) return;
        visited.add(post);
        const id = Number(post.id);
        if (Number.isInteger(id) && id > 0) {
            let entry = postIndex.get(id);
            if (!entry) {
                entry = { records: [], pagePayloads: new Set(), types: new Set() };
                postIndex.set(id, entry);
            }
            entry.records.push({ post, depth });
            if (type !== 'screen') entry.pagePayloads.add(payload);
            entry.types.add(type);
        }
        visitPost(post.reply_to_post, depth + 1, payload, type);
        visitPost(post.reposted_post, depth + 1, payload, type);
        visitPost(post.quoted_post, depth + 1, payload, type);
    };

    const scanList = (posts, payload, type) => {
        if (!Array.isArray(posts)) return;
        for (const post of posts) visitPost(post, 0, payload, type);
    };

    const scanPayload = (payload, type) => {
        if (!payload || typeof payload !== 'object') return;
        if (Array.isArray(payload)) {
            scanList(payload, payload, type);
            return;
        }
        if (payload.post) visitPost(payload.post, 0, payload, type);
        scanList(payload.posts, payload, type);
        scanList(payload.items, payload, type);
        scanList(payload.quotes, payload, type);
        scanList(payload.replies, payload, type);
        scanList(payload.ancestors, payload, type);
    };

    const addUserCarrier = (post, type) => {
        if (!post || typeof post !== 'object') return;
        const authorId = Number(post.userId ?? post.user_id ?? post.author?.id ?? post.user?.id);
        if (!Number.isInteger(authorId) || authorId <= 0) return;
        let carriers = userPostIndex.get(authorId);
        if (!carriers) {
            carriers = [];
            userPostIndex.set(authorId, carriers);
        }
        carriers.push({ post, type });
    };

    const scanUserPayload = (payload, type) => {
        if (!payload || typeof payload !== 'object') return;
        const posts = payload?.posts || payload?.items;
        if (!Array.isArray(posts)) return;
        for (const post of posts) {
            addUserCarrier(post, type);
            if (post?.quoted_post) addUserCarrier(post.quoted_post, type);
            if (post?.reposted_post) addUserCarrier(post.reposted_post, type);
        }
    };

    for (const pageCache of timelinePageCaches.values()) {
        if (pageCache?.timelines) {
            for (const tabCache of pageCache.timelines.values()) {
                if (tabCache?.pages) {
                    for (const payload of tabCache.pages.values()) {
                        scanPayload(payload, 'timeline');
                        scanUserPayload(payload, 'timeline');
                    }
                }
            }
        }
    }
    for (const pageCache of profilePostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                scanPayload(payload, 'profile');
                scanUserPayload(payload, 'profile');
            }
        }
    }
    for (const pageCache of auxiliaryPostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) scanPayload(payload, 'auxiliary');
        }
    }
    for (const [key, data] of screenDataCaches.entries()) {
        if (!data || typeof data !== 'object') continue;
        if (key.includes(':post_detail:') || key.includes(':post_activity:')) {
            visitPost(data, 0, data, 'screen');
        }
        scanPayload(data, 'screen');
    }

    indexedPayloadSequence = currentPayloadSequence();
    cacheIndexDirty = false;
}

function ensureCacheIndex() {
    if (!cacheIndexDirty && payloadSequenceMatchesIndex()) return;
    buildCacheIndex();
}

// 索引を作ったときのペイロードの並びと今の並びが同じか、配列を作らずに比べる。
function payloadSequenceMatchesIndex() {
    let index = 0;
    const matches = (payload) =>
        index < indexedPayloadSequence.length &&
        indexedPayloadSequence[index++] === payload;
    for (const pageCache of timelinePageCaches.values()) {
        if (pageCache?.timelines) {
            for (const tabCache of pageCache.timelines.values()) {
                if (tabCache?.pages) {
                    for (const payload of tabCache.pages.values()) {
                        if (!matches(payload)) return false;
                    }
                }
            }
        }
    }
    for (const pageCache of profilePostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                if (!matches(payload)) return false;
            }
        }
    }
    for (const pageCache of auxiliaryPostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                if (!matches(payload)) return false;
            }
        }
    }
    for (const data of screenDataCaches.values()) {
        if (!matches(data)) return false;
    }
    return index === indexedPayloadSequence.length;
}

export function findCachedPost(postId) {
    const targetId = Number(postId);
    if (!Number.isInteger(targetId) || targetId <= 0) return null;

    ensureCacheIndex();
    const entry = postIndex.get(targetId);
    if (!entry || entry.records.length === 0) return null;
    const topLevelMatch = entry.records.find((record) => record.depth === 0)?.post || null;
    const nestedMatch = entry.records[0].post;
    const found = topLevelMatch || nestedMatch;
    if (!found) return null;
    try {
        return structuredClone(found);
    } catch (_) {
        try {
            return JSON.parse(JSON.stringify(found));
        } catch (_) {
            return found;
        }
    }
}

/**
 * Update a post's data or reaction metrics across all in-memory and persistent caches.
 * @param {number|string} postId
 * @param {Function|Object} updater - Updater function (post) => void or partial patch object
 */
export function updateCachedPost(postId, updater) {
    const targetId = Number(postId);
    if (!Number.isInteger(targetId) || targetId <= 0) return;

    ensureCacheIndex();
    const entry = postIndex.get(targetId);
    if (!entry || entry.records.length === 0) return;

    const pointersBefore = entry.records.map(({ post }) => [
        post.reply_to_post,
        post.reposted_post,
        post.quoted_post,
    ]);
    let changed = false;
    entry.records.forEach(({ post }) => {
        if (typeof updater === 'function') {
            updater(post);
        } else if (updater && typeof updater === 'object') {
            Object.assign(post, updater);
        }
        changed = true;
    });

    // 入れ子への参照が差し替わっていたら索引を作り直す
    entry.records.forEach(({ post }, i) => {
        const [replyTo, reposted, quoted] = pointersBefore[i];
        if (
            post.reply_to_post !== replyTo ||
            post.reposted_post !== reposted ||
            post.quoted_post !== quoted ||
            Number(post.id) !== targetId
        ) {
            cacheIndexDirty = true;
        }
    });

    if (changed) {
        for (const type of entry.types) flagPersistType(type);
        persistPageCaches();
    }
}

export function deleteCachedPost(postId) {
    const targetId = Number(postId);
    if (!Number.isInteger(targetId) || targetId <= 0) return;

    let changed = false;

    const filterPostList = (posts) => {
        if (!Array.isArray(posts)) return posts;
        const initialLen = posts.length;
        const filtered = posts.filter((post) => Number(post?.id) !== targetId);
        if (filtered.length !== initialLen) changed = true;
        return filtered;
    };

    ensureCacheIndex();
    const entry = postIndex.get(targetId);
    const touchedTypes = new Set(entry?.types || []);
    if (entry) {
        for (const payload of entry.pagePayloads) {
            if (payload?.posts) {
                payload.posts = filterPostList(payload.posts);
            } else if (payload?.items) {
                payload.items = filterPostList(payload.items);
            }
        }
    }

    for (const [key, data] of screenDataCaches.entries()) {
        if (key.includes(`:post_detail:${targetId}`) || key.includes(`:post_activity:${targetId}`)) {
            screenDataCaches.delete(key);
            changed = true;
            touchedTypes.add('screen');
            continue;
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
        for (const field of ['posts', 'items', 'replies', 'ancestors']) {
            if (Array.isArray(data[field])) {
                const before = changed;
                data[field] = filterPostList(data[field]);
                if (changed !== before) touchedTypes.add('screen');
            }
        }
        if (data.post && Number(data.post.id) === targetId) {
            screenDataCaches.delete(key);
            changed = true;
            touchedTypes.add('screen');
        }
    }

    if (changed) {
        cacheIndexDirty = true;
        for (const type of touchedTypes) flagPersistType(type);
        persistPageCaches();
    }
}

export function updateCachedUser(userId, updater) {
    const targetUserId = Number(userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) return;

    let changed = false;

    const cache = getAllUsersCache();
    const existing = cache.get(targetUserId);
    if (existing) {
        const previousHandleId = existing.handle_id;
        if (typeof updater === 'function') {
            updater(existing);
        } else if (updater && typeof updater === 'object') {
            Object.assign(existing, updater);
        }
        indexCachedUserHandle(existing, previousHandleId);
        changed = true;
        updateRankAvatarUser(existing);
    }

    ensureCacheIndex();
    const carriers = userPostIndex.get(targetUserId) || [];
    const touchedTypes = new Set();
    for (const { post, type } of carriers) {
        if (!post) continue;
        const authorId = Number(post.userId ?? post.user_id ?? post.author?.id ?? post.user?.id);
        if (authorId !== targetUserId) continue;
        let applied = false;
        if (post.author) {
            if (typeof updater === 'function') updater(post.author);
            else Object.assign(post.author, updater);
            applied = true;
        }
        if (post.user) {
            if (typeof updater === 'function') updater(post.user);
            else Object.assign(post.user, updater);
            applied = true;
        }
        if (applied) {
            changed = true;
            touchedTypes.add(type);
        }
        const nextAuthorId = Number(post.userId ?? post.user_id ?? post.author?.id ?? post.user?.id);
        if (nextAuthorId !== targetUserId) cacheIndexDirty = true;
    }

    if (changed) {
        for (const type of touchedTypes) flagPersistType(type);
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
