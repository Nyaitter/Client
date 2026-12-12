import { getCurrentUser } from '../state.js';
import {
    profilePostPageCaches,
    userPageCaches,
    pageCacheType,
    trimPageCacheMap,
    flagPersistType,
    persistPageCaches,
    MAX_PROFILE_POST_PAGE_CACHES,
} from './cache.js';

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

