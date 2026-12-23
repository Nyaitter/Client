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
