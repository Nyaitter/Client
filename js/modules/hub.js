import { getCurrentUser } from '../state.js';

let emojiSetsCache = null;
let themesCache = null;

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
const MAX_THEMES_CACHE = 300;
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

export async function loadHubTheme(themeId) {
    const data = await client().request('GET', `/hub/themes/${encodeURIComponent(themeId)}`);
    const theme = data?.theme || null;
    if (theme) mergeHubThemes([theme]);
    return theme;
}

const HUB_LIST_PAGE_SIZE = 100;

export async function fetchAllHubList(path, params, key) {
    const items = [];
    let offset = 0;
    for (;;) {
        const data = await client().request('GET', path, {
            query: { ...params, limit: HUB_LIST_PAGE_SIZE, offset },
        });
        const page = Array.isArray(data?.[key]) ? data[key] : [];
        items.push(...page);
        if (!data?.has_more || page.length === 0) break;
        offset += page.length;
    }
    return items;
}

export async function loadMyHubEmojiSets({ query = '' } = {}) {
    const params = {};
    const q = String(query || '').trim();
    if (q) params.q = q;
    const sets = await fetchAllHubList('/hub/me/emoji', params, 'sets');
    mergeHubEmojiSets(sets);
    return sets;
}

export async function loadMyHubThemes({ query = '' } = {}) {
    const params = {};
    const q = String(query || '').trim();
    if (q) params.q = q;
    const themes = await fetchAllHubList('/hub/me/theme', params, 'themes');
    mergeHubThemes(themes);
    return themes;
}

export async function loadLikedHubEmojiSets({ query = '' } = {}) {
    const params = {};
    const q = String(query || '').trim();
    if (q) params.q = q;
    const sets = await fetchAllHubList('/hub/me/emoji/liked', params, 'sets');
    mergeHubEmojiSets(sets);
    return sets;
}

export async function loadLikedHubThemes({ query = '' } = {}) {
    const params = {};
    const q = String(query || '').trim();
    if (q) params.q = q;
    const themes = await fetchAllHubList('/hub/me/theme/liked', params, 'themes');
    mergeHubThemes(themes);
    return themes;
}

export async function lookupHubEmojiSets(ids) {
    const data = await client().request('POST', '/hub/emoji-sets/lookup', { body: { ids } });
    const sets = Array.isArray(data?.sets) ? data.sets : [];
    mergeHubEmojiSets(sets);
    return sets;
}

export function getCachedHubEmojiSets() {
    return emojiSetsCache || [];
}

export function getCachedHubThemes() {
    return themesCache || [];
}

function trimEmojiSetsCache() {
    if (emojiSetsCache && emojiSetsCache.length > MAX_EMOJI_SETS_CACHE) {
        emojiSetsCache.splice(0, emojiSetsCache.length - MAX_EMOJI_SETS_CACHE);
    }
}

export function mergeHubEmojiSets(sets) {
    if (!Array.isArray(sets) || sets.length === 0) return;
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

function trimThemesCache() {
    if (themesCache && themesCache.length > MAX_THEMES_CACHE) {
        themesCache.splice(0, themesCache.length - MAX_THEMES_CACHE);
    }
}

export function mergeHubThemes(themes) {
    if (!Array.isArray(themes) || themes.length === 0) return;
    if (!themesCache) themesCache = [];
    for (const theme of themes) {
        const index = themesCache.findIndex((entry) => entry.id === theme.id);
        if (index >= 0) themesCache[index] = theme;
        else themesCache.push(theme);
    }
    trimThemesCache();
}

export async function toggleHubEmojiSetLike(setId) {
    const data = await client().request('POST', `/hub/emoji-sets/${encodeURIComponent(setId)}/like`);
    if (data?.set && emojiSetsCache) {
        const index = emojiSetsCache.findIndex((set) => set.id === setId);
        if (index >= 0) emojiSetsCache[index] = data.set;
    }
    return data?.set || null;
}

export async function toggleHubThemeLike(themeId) {
    const data = await client().request('POST', `/hub/themes/${encodeURIComponent(themeId)}/like`);
    if (data?.theme && themesCache) {
        const index = themesCache.findIndex((theme) => theme.id === themeId);
        if (index >= 0) themesCache[index] = data.theme;
    }
    return data?.theme || null;
}

export async function createHubEmojiSet(payload) {
    const data = await client().request('POST', '/hub/emoji-sets', { body: payload });
    if (data?.set) {
        missingEmojiSetIds.delete(data.set.id);
        emojiSetsCache = [...(emojiSetsCache || []), data.set];
        trimEmojiSetsCache();
        rebuildEmojiRegistry();
    }
    return data?.set || null;
}

export async function updateHubEmojiSet(setId, payload) {
    const data = await client().request('PUT', `/hub/emoji-sets/${encodeURIComponent(setId)}`, { body: payload });
    if (data?.set && emojiSetsCache) {
        const index = emojiSetsCache.findIndex((set) => set.id === setId);
        if (index >= 0) emojiSetsCache[index] = data.set;
        rebuildEmojiRegistry();
    }
    return data?.set || null;
}

export async function deleteHubEmojiSet(setId) {
    await client().request('DELETE', `/hub/emoji-sets/${encodeURIComponent(setId)}`);
    if (emojiSetsCache) {
        emojiSetsCache = emojiSetsCache.filter((set) => set.id !== setId);
        rebuildEmojiRegistry();
    }
    removePickerSet(setId);
}

export async function createHubTheme(payload) {
    const data = await client().request('POST', '/hub/themes', { body: payload });
    if (data?.theme) {
        themesCache = [...(themesCache || []), data.theme];
        trimThemesCache();
    }
    return data?.theme || null;
}

export async function updateHubTheme(themeId, payload) {
    const data = await client().request('PUT', `/hub/themes/${encodeURIComponent(themeId)}`, { body: payload });
    if (data?.theme && themesCache) {
        const index = themesCache.findIndex((theme) => theme.id === themeId);
        if (index >= 0) themesCache[index] = data.theme;
    }
    return data?.theme || null;
}

export async function deleteHubTheme(themeId) {
    await client().request('DELETE', `/hub/themes/${encodeURIComponent(themeId)}`);
    if (themesCache) {
        themesCache = themesCache.filter((theme) => theme.id !== themeId);
    }
}

const RECENT_EMOJI_LIMIT = 24;

function recentEmojisKey() {
    return `nyaitter_emoji_recent_${getCurrentUser()?.id ?? 'guest'}`;
}

export function getRecentEmojiValues() {
    try {
        const parsed = JSON.parse(localStorage.getItem(recentEmojisKey()) || '[]');
        return Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string') : [];
    } catch (_) {
        return [];
    }
}

export function pushRecentEmojiValue(value) {
    if (!value) return;
    const values = [value, ...getRecentEmojiValues().filter((entry) => entry !== value)]
        .slice(0, RECENT_EMOJI_LIMIT);
    try {
        localStorage.setItem(recentEmojisKey(), JSON.stringify(values));
    } catch (_) {}
}

const PICKER_SETS_KEY = 'nyaitter_picker_sets';

export function getPickerSetIds() {
    try {
        const parsed = JSON.parse(localStorage.getItem(PICKER_SETS_KEY) || '[]');
        return Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string') : [];
    } catch (_) {
        return [];
    }
}

export function isPickerSetAdded(setId) {
    return getPickerSetIds().includes(setId);
}

export function addPickerSet(setId) {
    if (!setId || isPickerSetAdded(setId)) return;
    try {
        localStorage.setItem(PICKER_SETS_KEY, JSON.stringify([...getPickerSetIds(), setId]));
    } catch (_) {}
}

export function removePickerSet(setId) {
    if (!setId || !isPickerSetAdded(setId)) return;
    try {
        localStorage.setItem(PICKER_SETS_KEY, JSON.stringify(getPickerSetIds().filter((id) => id !== setId)));
    } catch (_) {}
}
