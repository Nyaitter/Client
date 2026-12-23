// 本文中の Hub 絵文字を解決するための控え。Hub 画面や絵文字ピッカーを
// 開いていなくても本文の表示で必要な分だけをここに置く。
import { getCurrentUser } from '../state.js';

let emojiSetsCache = null;

const imageByToken = new Map();

export function hubEmojiFileUrl(setId, emojiId) {
    return globalThis.NyaitterClientConfig.apiUrl(
        `/hub/emoji-file/${encodeURIComponent(setId)}/${encodeURIComponent(emojiId)}`,
    );
}

const EMOJI_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

function rebuildEmojiRegistry() {
    imageByToken.clear();
    for (const set of emojiSetsCache || []) {
        for (const emoji of set.emojis || []) {
            if (!EMOJI_ID_PATTERN.test(String(emoji.id || ''))) continue;
            imageByToken.set(`${set.id}:${emoji.id}`, {
                url: hubEmojiFileUrl(set.id, emoji.id),
                name: emoji.name || emoji.id,
                format: String(emoji.format || '').toLowerCase(),
            });
        }
    }
}

export function getHubEmojiImage(token) {
    return imageByToken.get(token) || null;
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
        if ((emojiSetsCache || []).some((set) => set.id === id)) continue;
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

export function getCachedHubEmojiSets() {
    return emojiSetsCache || [];
}

export function clearCachedHubEmojiSets() {
    emojiSetsCache = null;
    imageByToken.clear();
    requestedEmojiSetIds.clear();
    pendingEmojiSetIds.clear();
}

function trimEmojiSetsCache() {
    if (emojiSetsCache && emojiSetsCache.length > MAX_EMOJI_SETS_CACHE) {
        emojiSetsCache.splice(0, emojiSetsCache.length - MAX_EMOJI_SETS_CACHE);
    }
}

export function mergeHubEmojiSets(sets, expectedViewerId = undefined) {
    if (!Array.isArray(sets) || sets.length === 0) return;
    // 取得の開始後に利用者が変わっていたら、前の利用者の分は入れない。
    if (expectedViewerId !== undefined
        && Number(expectedViewerId ?? null) !== Number(getCurrentUser()?.id ?? null)) return;
    if (!emojiSetsCache) emojiSetsCache = [];
    for (const set of sets) {
        missingEmojiSetIds.delete(set.id);
        const index = emojiSetsCache.findIndex((entry) => entry.id === set.id);
        if (index >= 0) emojiSetsCache[index] = set;
        else emojiSetsCache.push(set);
    }
    // 落ちたセットは、本文の再表示やピッカーを開くときに取り直される。
    trimEmojiSetsCache();
    rebuildEmojiRegistry();
}

// Hub 画面での作成・更新・削除を控えへ反映する。
export function appendCachedHubEmojiSet(set) {
    missingEmojiSetIds.delete(set.id);
    emojiSetsCache = [...(emojiSetsCache || []), set];
    trimEmojiSetsCache();
    rebuildEmojiRegistry();
}

export function replaceCachedHubEmojiSet(setId, set, { rebuild = false } = {}) {
    if (!emojiSetsCache) return;
    const index = emojiSetsCache.findIndex((entry) => entry.id === setId);
    if (index >= 0) emojiSetsCache[index] = set;
    if (rebuild) rebuildEmojiRegistry();
}

export function removeCachedHubEmojiSet(setId) {
    if (!emojiSetsCache) return;
    emojiSetsCache = emojiSetsCache.filter((set) => set.id !== setId);
    rebuildEmojiRegistry();
}
