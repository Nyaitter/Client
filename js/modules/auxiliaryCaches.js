import { getCurrentUser } from '../state.js';
import {
    auxiliaryPostPageCaches,
    userPageCaches,
    screenDataCaches,
    pageCacheType,
    cacheIndexState,
    trimPageCacheMap,
    flagPersistType,
    persistPageCaches,
    MAX_AUXILIARY_PAGE_CACHES,
    MAX_SCREEN_DATA_CACHES,
    deleteScreenDataCache,
} from './cache.js';

// タイムライン以外の画面で使う控え。開いた画面の時点で読み込む。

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
    cacheIndexState.dirty = true;
    flagPersistType('screen');
    screenDataCaches.set(key, value);
    trimPageCacheMap(screenDataCaches, MAX_SCREEN_DATA_CACHES);
    persistPageCaches();
}

// Retain the cached main post/ancestry and known branch nodes, but not an
// embedded ranking head made stale by a direct reply. Next entry asks Server
// for the authoritative order, rather than synthesising a reordered page.
export function updatePostDetailReplyCache(key, reply = null, direct = true) {
    const cached = getScreenDataCache(key);
    if (cached) {
        let next = cached;
        const replies = Array.isArray(cached.replies) ? cached.replies : [];
        if (reply && !replies.some(entry => Number(entry?.id) === Number(reply.id))) {
            next = { ...next, replies: [...replies, reply] };
        }
        if (direct && Object.hasOwn(next, 'list_page')) {
            next = { ...next };
            delete next.list_page;
        }
        if (next !== cached) setScreenDataCache(key, next);
    }
    if (direct) {
        const prefix = key + ':list:';
        for (const cachedKey of [...screenDataCaches.keys()]) {
            if (cachedKey.startsWith(prefix)) deleteScreenDataCache(cachedKey);
        }
    }
}
