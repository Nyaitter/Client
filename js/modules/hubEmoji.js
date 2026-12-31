// 本文中の Hub 絵文字を解決するための控え。Hub 画面や絵文字ピッカーを
// 開いていなくても本文の表示で必要な分だけをここに置く。
import { getCurrentUser } from '../state.js';

const emojiSetsCache = new Map();
const imagesBySet = new Map();

export function hubEmojiFileUrl(setId, emojiId) {
    return globalThis.NyaitterClientConfig.apiUrl(
        `/hub/emoji-file/${encodeURIComponent(setId)}/${encodeURIComponent(emojiId)}`,
    );
}

const EMOJI_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

function registerEmojiImages(set) {
    const images = new Map();
    for (const emoji of set.emojis || []) {
        if (!EMOJI_ID_PATTERN.test(String(emoji.id || ''))) continue;
        images.set(String(emoji.id), {
            url: hubEmojiFileUrl(set.id, emoji.id),
            name: emoji.name || emoji.id,
            format: String(emoji.format || '').toLowerCase(),
        });
    }
    imagesBySet.set(String(set.id), images);
}

export function getHubEmojiImage(token) {
    const separator = token.indexOf(':');
    if (separator === -1) return null;
    return imagesBySet.get(token.slice(0, separator))?.get(token.slice(separator + 1)) || null;
}

function client() {
    return globalThis.NyaitterClientInstance;
}

const HUB_SET_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
const MAX_EMOJI_SETS_CACHE = 300;
const MAX_MISSING_EMOJI_SET_IDS = 1000;
const requestedEmojiSetIds = new Set();
const missingEmojiSetIds = new Set();
const pendingEmojiSetIds = new Set();
let emojiSetFlushScheduled = false;
const hubEmojiResolvedListeners = new Set();

export function addHubEmojiResolvedListener(listener) {
    hubEmojiResolvedListeners.add(listener);
}

function notifyHubEmojiResolved(setIds) {
    for (const listener of hubEmojiResolvedListeners) {
        try {
            listener(setIds);
        } catch (_) {}
    }
}

// 表示中の本文に出てきたセットだけを ID 指定で取りに行く。
export function requestHubEmojiSets(ids) {
    let queued = false;
    for (const id of ids || []) {
        if (typeof id !== 'string' || !HUB_SET_ID_PATTERN.test(id)) continue;
        if (requestedEmojiSetIds.has(id) || missingEmojiSetIds.has(id)) continue;
        if (emojiSetsCache.has(id)) continue;
        requestedEmojiSetIds.add(id);
        pendingEmojiSetIds.add(id);
        queued = true;
    }
    if (queued && !emojiSetFlushScheduled) {
        emojiSetFlushScheduled = true;
        setTimeout(flushHubEmojiSetRequests, 0);
    }
}

async function flushHubEmojiSetRequests() {
    emojiSetFlushScheduled = false;
    const ids = [...pendingEmojiSetIds];
    pendingEmojiSetIds.clear();
    for (let index = 0; index < ids.length; index += 200) {
        const chunk = ids.slice(index, index + 200);
        let sets = [];
        try {
            sets = await lookupHubEmojiSets(chunk);
        } catch (_) {
            sets = [];
        }
        const foundIds = new Set(sets.map((set) => set.id));
        for (const id of chunk) {
            requestedEmojiSetIds.delete(id);
            if (!foundIds.has(id)) {
                missingEmojiSetIds.add(id);
                // 古いものから落とす。落ちた ID が再び本文に出てきたら取り直すだけで、表示は変わらない。
                while (missingEmojiSetIds.size > MAX_MISSING_EMOJI_SET_IDS) {
                    missingEmojiSetIds.delete(missingEmojiSetIds.values().next().value);
                }
            }
        }
        if (sets.length > 0) notifyHubEmojiResolved(sets.map((set) => set.id));
    }
}

export async function lookupHubEmojiSets(ids) {
    const viewerId = getCurrentUser()?.id ?? null;
    const data = await client().hub.lookupEmojiSets(ids);
    const sets = Array.isArray(data?.sets) ? data.sets : [];
    mergeHubEmojiSets(sets, viewerId);
    return sets;
}

export function getCachedHubEmojiSet(id) {
    return emojiSetsCache.get(id);
}

export function getCachedHubEmojiSets() {
    return [...emojiSetsCache.values()];
}

export function clearCachedHubEmojiSets() {
    emojiSetsCache.clear();
    imagesBySet.clear();
    requestedEmojiSetIds.clear();
    pendingEmojiSetIds.clear();
}

function trimEmojiSetsCache() {
    while (emojiSetsCache.size > MAX_EMOJI_SETS_CACHE) {
        removeCachedHubEmojiSet(emojiSetsCache.keys().next().value);
    }
}

export function mergeHubEmojiSets(sets, expectedViewerId = undefined) {
    if (!Array.isArray(sets) || sets.length === 0) return;
    // 取得の開始後に利用者が変わっていたら、前の利用者の分は入れない。
    if (expectedViewerId !== undefined
        && Number(expectedViewerId ?? null) !== Number(getCurrentUser()?.id ?? null)) return;
    for (const set of sets) {
        missingEmojiSetIds.delete(set.id);
        emojiSetsCache.set(set.id, set);
        registerEmojiImages(set);
    }
    trimEmojiSetsCache();
}

// Hub 画面での作成・更新・削除を控えへ反映する。
export function appendCachedHubEmojiSet(set) {
    mergeHubEmojiSets([set]);
}

export function replaceCachedHubEmojiSet(setId, set, { rebuild = false } = {}) {
    if (!emojiSetsCache.has(setId)) return;
    emojiSetsCache.set(setId, set);
    if (rebuild) registerEmojiImages(set);
}

export function removeCachedHubEmojiSet(setId) {
    emojiSetsCache.delete(setId);
    imagesBySet.delete(String(setId));
}
