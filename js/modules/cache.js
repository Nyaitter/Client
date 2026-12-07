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

function doPersistPageCaches() {
    persistScheduled = false;
    try {
        const timelineCaches = Array.from(timelinePageCaches.entries()).map(
            ([pageKey, pageCache]) => [
                pageKey,
                {
                    timelines: Array.from(
                        pageCache.timelines.entries(),
                    ).map(([tab, tabCache]) => [
                        tab,
                        serializePostPageCache(tabCache),
                    ]),
                },
            ],
        );
        const profileCaches = Array.from(
            profilePostPageCaches.entries(),
        ).map(([pageKey, pageCache]) => [
            pageKey,
            serializePostPageCache(pageCache),
        ]);
        const auxiliaryPostCaches = Array.from(
            auxiliaryPostPageCaches.entries(),
        ).map(([pageKey, pageCache]) => [
            pageKey,
            serializePostPageCache(pageCache),
        ]);
        const userCaches = Array.from(userPageCaches.entries()).map(
            ([pageKey, pageCache]) => [
                pageKey,
                serializePostPageCache(pageCache),
            ],
        );
        const screenData = Array.from(screenDataCaches.entries());
        const serialized = JSON.stringify({
            timelineCaches,
            profileCaches,
            auxiliaryPostCaches,
            userCaches,
            screenData,
        });
        try {
            sessionStorage.setItem(PAGE_CACHE_STORAGE_KEY, serialized);
        } catch (_) {}
        // localStorage に誤って残ったキーがあれば確実に削除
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
        // localStorage に誤って残ったキーがあれば削除
        try {
            localStorage.removeItem(PAGE_CACHE_STORAGE_KEY);
        } catch (_) {}

        const stored = sessionStorage.getItem(PAGE_CACHE_STORAGE_KEY);
        if (!stored) return;
        const parsed = JSON.parse(stored);
        if (!parsed || typeof parsed !== 'object') return;

        if (Array.isArray(parsed.timelineCaches)) {
            parsed.timelineCaches.forEach(([pageKey, pageCache]) => {
                if (typeof pageKey !== 'string' || !pageCache) return;
                const timelines = new Map();
                if (Array.isArray(pageCache.timelines)) {
                    pageCache.timelines.forEach(([tab, tabCache]) => {
                        if (typeof tab === 'string') {
                            timelines.set(tab, restorePostPageCache(tabCache));
                        }
                    });
                }
                timelinePageCaches.set(pageKey, { timelines });
            });
            trimPageCacheMap(timelinePageCaches, MAX_TIMELINE_PAGE_CACHES);
        }

        if (Array.isArray(parsed.profileCaches)) {
            parsed.profileCaches.forEach(([pageKey, pageCache]) => {
                if (typeof pageKey !== 'string') return;
                profilePostPageCaches.set(
                    pageKey,
                    restorePostPageCache(pageCache),
                );
            });
            trimPageCacheMap(
                profilePostPageCaches,
                MAX_PROFILE_POST_PAGE_CACHES,
            );
        }

        if (Array.isArray(parsed.auxiliaryPostCaches)) {
            parsed.auxiliaryPostCaches.forEach(([pageKey, pageCache]) => {
                if (typeof pageKey !== 'string') return;
                auxiliaryPostPageCaches.set(
                    pageKey,
                    restorePostPageCache(pageCache),
                );
            });
            trimPageCacheMap(
                auxiliaryPostPageCaches,
                MAX_AUXILIARY_PAGE_CACHES,
            );
        }

        if (Array.isArray(parsed.userCaches)) {
            parsed.userCaches.forEach(([pageKey, pageCache]) => {
                if (typeof pageKey !== 'string') return;
                userPageCaches.set(pageKey, restorePostPageCache(pageCache));
            });
            trimPageCacheMap(userPageCaches, MAX_AUXILIARY_PAGE_CACHES);
        }

        if (Array.isArray(parsed.screenData)) {
            parsed.screenData.forEach(([key, value]) => {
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
    updateRankAvatarUser(user);
    if (Number(getCurrentUser()?.id) === userId) syncRankAvatarSession();

    // Bounded LRU cache eviction to prevent unbounded memory growth
    if (cache.size > MAX_USER_CACHE_LIMIT) {
        const oldestId = cache.keys().next().value;
        if (oldestId !== undefined) cache.delete(oldestId);
    }
    return cachedUser;
}

export function cacheUsers(users) {
    for (const user of users || []) cacheUser(user);
}

export function getCachedUserByHandleId(handleId, userCache = null) {
    const normalized = String(handleId || '').trim().toLowerCase();
    if (!normalized) return null;
    for (const cache of [userCache, getAllUsersCache()]) {
        if (!cache) continue;
        for (const user of cache.values()) {
            if (user?.handle_id && String(user.handle_id).toLowerCase() === normalized) return user;
        }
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
        timelinePageCaches.set(pageKey, {
            timelines: new Map([
                ['foryou', { pages: new Map() }],
                ['following', { pages: new Map() }],
            ]),
        });
        trimPageCacheMap(timelinePageCaches, MAX_TIMELINE_PAGE_CACHES);
    }
    const tabCaches = timelinePageCaches.get(pageKey).timelines;
    if (forceRefresh || !tabCaches.has(tab)) {
        tabCaches.set(tab, { pages: new Map() });
        persistPageCaches();
    }
    return tabCaches.get(tab);
}

const MAX_CACHED_PAGES_PER_CACHE = 50;

export function savePostPageCache(pageCache, pageNumber, payload) {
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
        profilePostPageCaches.set(pageKey, { pages: new Map() });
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

    if (changed) persistPageCaches();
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

    if (changed) persistPageCaches();
}

export function getAuxiliaryPostPageCache(scope, targetId) {
    const userScope = getCurrentUser()?.id ?? 'guest';
    const pageKey = `${userScope}:${scope}:${targetId}`;
    if (!auxiliaryPostPageCaches.has(pageKey)) {
        auxiliaryPostPageCaches.set(pageKey, { pages: new Map() });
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
        userPageCaches.set(pageKey, { pages: new Map() });
        trimPageCacheMap(userPageCaches, MAX_AUXILIARY_PAGE_CACHES);
    }
    return userPageCaches.get(pageKey);
}

export function getScreenDataCache(key) {
    return screenDataCaches.get(key);
}

export function setScreenDataCache(key, value) {
    screenDataCaches.set(key, value);
    trimPageCacheMap(screenDataCaches, MAX_SCREEN_DATA_CACHES);
    persistPageCaches();
}

export function deleteScreenDataCache(key) {
    if (screenDataCaches.delete(key)) persistPageCaches();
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
    let changed = false;
    if (dmId) {
        const targetDmId = String(dmId).trim();
        for (const key of screenDataCaches.keys()) {
            if (key.includes(`:dm:conversation:${targetDmId}`) || key.includes(`:dm:${targetDmId}`) || key.includes(':dm:list')) {
                screenDataCaches.delete(key);
                changed = true;
            }
        }
    } else {
        for (const key of screenDataCaches.keys()) {
            if (key.includes(':dm:')) {
                screenDataCaches.delete(key);
                changed = true;
            }
        }
    }
    if (changed) persistPageCaches();
}

export function invalidateTimelinePageCache() {
    const pageKey = getTimelinePageCacheKey();
    const existing = timelinePageCaches.get(pageKey);
    if (existing) {
        for (const tab of existing.timelines.keys()) {
            existing.timelines.set(tab, { pages: new Map() });
        }
        if (!existing.timelines.has('all')) {
            existing.timelines.set('all', { pages: new Map() });
        }
        if (!existing.timelines.has('announce')) {
            existing.timelines.set('announce', { pages: new Map() });
        }
    } else {
        timelinePageCaches.set(pageKey, {
            timelines: new Map([
                ['all', { pages: new Map() }],
                ['foryou', { pages: new Map() }],
                ['following', { pages: new Map() }],
                ['announce', { pages: new Map() }],
            ]),
        });
    }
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
    if (changed) persistPageCaches();
}

export function findCachedPost(postId) {
    const targetId = Number(postId);
    if (!Number.isInteger(targetId) || targetId <= 0) return null;

    const visited = new WeakSet();
    let topLevelMatch = null;
    let nestedMatch = null;

    const visitPost = (post, depth = 0) => {
        if (!post || typeof post !== 'object' || depth > 4 || visited.has(post)) return;
        visited.add(post);
        if (Number(post.id) === targetId) {
            if (depth === 0 && !topLevelMatch) topLevelMatch = post;
            if (!nestedMatch) nestedMatch = post;
        }
        visitPost(post.reply_to_post, depth + 1);
        visitPost(post.reposted_post, depth + 1);
        visitPost(post.quoted_post, depth + 1);
    };

    const scanList = (posts) => {
        if (!Array.isArray(posts)) return;
        for (const post of posts) visitPost(post);
    };

    const scanPayload = (payload) => {
        if (!payload || typeof payload !== 'object') return;
        if (Array.isArray(payload)) {
            scanList(payload);
            return;
        }
        if (payload.post) visitPost(payload.post);
        scanList(payload.posts);
        scanList(payload.items);
        scanList(payload.quotes);
        scanList(payload.replies);
        scanList(payload.ancestors);
    };

    for (const pageCache of timelinePageCaches.values()) {
        if (pageCache?.timelines) {
            for (const tabCache of pageCache.timelines.values()) {
                if (tabCache?.pages) {
                    for (const payload of tabCache.pages.values()) scanPayload(payload);
                }
            }
        }
    }
    for (const pageCache of profilePostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) scanPayload(payload);
        }
    }
    for (const pageCache of auxiliaryPostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) scanPayload(payload);
        }
    }
    for (const [key, data] of screenDataCaches.entries()) {
        if (!data || typeof data !== 'object') continue;
        if (key.includes(':post_detail:') || key.includes(':post_activity:')) {
            visitPost(data);
        }
        scanPayload(data);
    }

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

    let changed = false;
    const visited = new WeakSet();

    const applyUpdate = (post) => {
        if (!post || Number(post.id) !== targetId) return false;
        if (typeof updater === 'function') {
            updater(post);
        } else if (updater && typeof updater === 'object') {
            Object.assign(post, updater);
        }
        return true;
    };

    // 投稿は返信先・リポスト先として入れ子にも現れるため、同一オブジェクトへの
    // 二重適用を避けながら入れ子まで辿る。
    const visitPost = (post, depth = 0) => {
        if (!post || typeof post !== 'object' || depth > 4 || visited.has(post)) return;
        visited.add(post);
        if (applyUpdate(post)) changed = true;
        visitPost(post.reply_to_post, depth + 1);
        visitPost(post.reposted_post, depth + 1);
        visitPost(post.quoted_post, depth + 1);
    };

    const updatePostList = (posts) => {
        if (!Array.isArray(posts)) return;
        for (const post of posts) visitPost(post);
    };

    const updatePayload = (payload) => {
        if (!payload || typeof payload !== 'object') return;
        if (Array.isArray(payload)) {
            updatePostList(payload);
            return;
        }
        if (payload.post) visitPost(payload.post);
        updatePostList(payload.posts);
        updatePostList(payload.items);
        updatePostList(payload.quotes);
        updatePostList(payload.replies);
        updatePostList(payload.ancestors);
    };

    // 1. timelinePageCaches
    for (const pageCache of timelinePageCaches.values()) {
        if (pageCache?.timelines) {
            for (const tabCache of pageCache.timelines.values()) {
                if (tabCache?.pages) {
                    for (const payload of tabCache.pages.values()) {
                        updatePayload(payload);
                    }
                }
            }
        }
    }

    // 2. profilePostPageCaches
    for (const pageCache of profilePostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                updatePayload(payload);
            }
        }
    }

    // 3. auxiliaryPostPageCaches
    for (const pageCache of auxiliaryPostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                updatePayload(payload);
            }
        }
    }

    // 4. screenDataCaches (ポスト詳細キャッシュなど)
    for (const [key, data] of screenDataCaches.entries()) {
        if (!data || typeof data !== 'object') continue;
        if (key.includes(':post_detail:') || key.includes(':post_activity:')) {
            visitPost(data);
        }
        updatePayload(data);
    }

    if (changed) {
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

    for (const pageCache of timelinePageCaches.values()) {
        if (pageCache?.timelines) {
            for (const tabCache of pageCache.timelines.values()) {
                if (tabCache?.pages) {
                    for (const payload of tabCache.pages.values()) {
                        if (payload?.posts) {
                            payload.posts = filterPostList(payload.posts);
                        } else if (payload?.items) {
                            payload.items = filterPostList(payload.items);
                        }
                    }
                }
            }
        }
    }

    for (const pageCache of profilePostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                if (payload?.posts) {
                    payload.posts = filterPostList(payload.posts);
                } else if (payload?.items) {
                    payload.items = filterPostList(payload.items);
                }
            }
        }
    }

    for (const pageCache of auxiliaryPostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                if (payload?.posts) {
                    payload.posts = filterPostList(payload.posts);
                } else if (payload?.items) {
                    payload.items = filterPostList(payload.items);
                }
            }
        }
    }

    for (const [key, data] of screenDataCaches.entries()) {
        if (key.includes(`:post_detail:${targetId}`) || key.includes(`:post_activity:${targetId}`)) {
            screenDataCaches.delete(key);
            changed = true;
            continue;
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
        for (const field of ['posts', 'items', 'replies', 'ancestors']) {
            if (Array.isArray(data[field])) {
                data[field] = filterPostList(data[field]);
            }
        }
        if (data.post && Number(data.post.id) === targetId) {
            screenDataCaches.delete(key);
            changed = true;
        }
    }

    if (changed) {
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
        if (typeof updater === 'function') {
            updater(existing);
        } else if (updater && typeof updater === 'object') {
            Object.assign(existing, updater);
        }
        changed = true;
        updateRankAvatarUser(existing);
    }

    const applyUserUpdate = (post) => {
        if (!post) return;
        const authorId = Number(post.userId ?? post.user_id ?? post.author?.id ?? post.user?.id);
        if (authorId === targetUserId) {
            if (post.author) {
                if (typeof updater === 'function') updater(post.author);
                else Object.assign(post.author, updater);
                changed = true;
            }
            if (post.user) {
                if (typeof updater === 'function') updater(post.user);
                else Object.assign(post.user, updater);
                changed = true;
            }
        }
    };

    const scanPosts = (posts) => {
        if (!Array.isArray(posts)) return;
        for (const post of posts) {
            applyUserUpdate(post);
            if (post?.quoted_post) applyUserUpdate(post.quoted_post);
            if (post?.reposted_post) applyUserUpdate(post.reposted_post);
        }
    };

    for (const pageCache of timelinePageCaches.values()) {
        if (pageCache?.timelines) {
            for (const tabCache of pageCache.timelines.values()) {
                if (tabCache?.pages) {
                    for (const payload of tabCache.pages.values()) {
                        scanPosts(payload?.posts || payload?.items);
                    }
                }
            }
        }
    }

    for (const pageCache of profilePostPageCaches.values()) {
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                scanPosts(payload?.posts || payload?.items);
            }
        }
    }

    if (changed) {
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
