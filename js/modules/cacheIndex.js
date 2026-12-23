import {
    timelinePageCaches,
    profilePostPageCaches,
    auxiliaryPostPageCaches,
    screenDataCaches,
    persistPageCaches,
    flagPersistType,
    indexCachedUserHandle,
    cacheIndexState,
} from './cache.js';
import { getAllUsersCache, getCurrentUser } from '../state.js';
import { updateRankAvatarUser } from './rankAvatarIntegration.js';

// ポストと投稿者の所在索引。ペイロード単位の並びは検証できるため、
// 索引が古くなっていたら作り直し、通常は対象のペイロードだけを触る。
let postIndex = new Map();
let userPostIndex = new Map();
let indexedPayloadSequence = [];
let indexedViewerId = null;

// ページキャッシュと画面キャッシュの鍵は閲覧者 ID から始まる。
// 索引は現閲覧者の分だけを見る。
function currentViewerPrefix() {
    return `${getCurrentUser()?.id ?? 'guest'}:`;
}

function currentPayloadSequence() {
    const prefix = currentViewerPrefix();
    const sequence = [];
    for (const [key, pageCache] of timelinePageCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
        if (pageCache?.timelines) {
            for (const tabCache of pageCache.timelines.values()) {
                if (tabCache?.pages) {
                    for (const payload of tabCache.pages.values()) sequence.push(payload);
                }
            }
        }
    }
    for (const [key, pageCache] of profilePostPageCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) sequence.push(payload);
        }
    }
    for (const [key, pageCache] of auxiliaryPostPageCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) sequence.push(payload);
        }
    }
    for (const [key, data] of screenDataCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
        sequence.push(data);
    }
    return sequence;
}

function buildCacheIndex() {
    postIndex = new Map();
    userPostIndex = new Map();
    const prefix = currentViewerPrefix();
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

    for (const [key, pageCache] of timelinePageCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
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
    for (const [key, pageCache] of profilePostPageCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                scanPayload(payload, 'profile');
                scanUserPayload(payload, 'profile');
            }
        }
    }
    for (const [key, pageCache] of auxiliaryPostPageCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) scanPayload(payload, 'auxiliary');
        }
    }
    for (const [key, data] of screenDataCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
        if (!data || typeof data !== 'object') continue;
        if (key.includes(':post_detail:') || key.includes(':post_activity:')) {
            visitPost(data, 0, data, 'screen');
        }
        scanPayload(data, 'screen');
    }

    indexedPayloadSequence = currentPayloadSequence();
    indexedViewerId = getCurrentUser()?.id ?? 'guest';
    cacheIndexState.dirty = false;
}

function ensureCacheIndex() {
    const viewerId = getCurrentUser()?.id ?? 'guest';
    if (indexedViewerId !== viewerId) {
        buildCacheIndex();
        return;
    }
    if (!cacheIndexState.dirty && payloadSequenceMatchesIndex()) return;
    buildCacheIndex();
}

// 索引を作ったときのペイロードの並びと今の並びが同じか、配列を作らずに比べる。
function payloadSequenceMatchesIndex() {
    const prefix = currentViewerPrefix();
    let index = 0;
    const matches = (payload) =>
        index < indexedPayloadSequence.length &&
        indexedPayloadSequence[index++] === payload;
    for (const [key, pageCache] of timelinePageCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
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
    for (const [key, pageCache] of profilePostPageCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                if (!matches(payload)) return false;
            }
        }
    }
    for (const [key, pageCache] of auxiliaryPostPageCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
        if (pageCache?.pages) {
            for (const payload of pageCache.pages.values()) {
                if (!matches(payload)) return false;
            }
        }
    }
    for (const [key, data] of screenDataCaches.entries()) {
        if (!key.startsWith(prefix)) continue;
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
            cacheIndexState.dirty = true;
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
        if (!key.startsWith(currentViewerPrefix())) continue;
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
        cacheIndexState.dirty = true;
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
        if (nextAuthorId !== targetUserId) cacheIndexState.dirty = true;
    }

    if (changed) {
        for (const type of touchedTypes) flagPersistType(type);
        persistPageCaches();
    }
}

