import { getCurrentUser } from '../state.js';

let emojiSetsCache = null;
let themesCache = null;
let emojiSetsPromise = null;
let themesPromise = null;

const imageByToken = new Map();
const knownSetIds = new Set();

export function hubEmojiFileUrl(setId, emojiId) {
    return globalThis.NyaitterClientConfig.apiUrl(
        `/hub/emoji-file/${encodeURIComponent(setId)}/${encodeURIComponent(emojiId)}`,
    );
}

function rebuildEmojiRegistry() {
    imageByToken.clear();
    knownSetIds.clear();
    for (const set of emojiSetsCache || []) {
        knownSetIds.add(set.id);
        for (const emoji of set.emojis || []) {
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

export function hasHubEmojiCandidate(html) {
    if (!html || knownSetIds.size === 0) return false;
    for (const setId of knownSetIds) {
        if (html.includes(`_${setId}:`)) return true;
    }
    return false;
}

function client() {
    return globalThis.NyaitterClientInstance;
}

export function loadHubEmojiSets({ force = false } = {}) {
    if (!force && emojiSetsCache) return Promise.resolve(emojiSetsCache);
    if (!force && emojiSetsPromise) return emojiSetsPromise;
    emojiSetsPromise = (async () => {
        try {
            const data = await client().request('GET', '/hub/emoji-sets');
            emojiSetsCache = Array.isArray(data?.sets) ? data.sets : [];
            rebuildEmojiRegistry();
        } catch (_) {}
        emojiSetsPromise = null;
        return emojiSetsCache || [];
    })();
    return emojiSetsPromise;
}

export function loadHubThemes({ force = false } = {}) {
    if (!force && themesCache) return Promise.resolve(themesCache);
    if (!force && themesPromise) return themesPromise;
    themesPromise = (async () => {
        try {
            const data = await client().request('GET', '/hub/themes');
            themesCache = Array.isArray(data?.themes) ? data.themes : [];
        } catch (_) {}
        themesPromise = null;
        return themesCache || [];
    })();
    return themesPromise;
}

export async function loadMyHubEmojiSets({ query = '' } = {}) {
    const params = {};
    const q = String(query || '').trim();
    if (q) params.q = q;
    const data = await client().request('GET', '/hub/me/emoji', { query: params });
    const sets = Array.isArray(data?.sets) ? data.sets : [];
    mergeHubEmojiSets(sets);
    return sets;
}

export async function loadMyHubThemes({ query = '' } = {}) {
    const params = {};
    const q = String(query || '').trim();
    if (q) params.q = q;
    const data = await client().request('GET', '/hub/me/theme', { query: params });
    const themes = Array.isArray(data?.themes) ? data.themes : [];
    mergeHubThemes(themes);
    return themes;
}

export async function loadLikedHubEmojiSets({ query = '' } = {}) {
    const params = {};
    const q = String(query || '').trim();
    if (q) params.q = q;
    const data = await client().request('GET', '/hub/me/emoji/liked', { query: params });
    const sets = Array.isArray(data?.sets) ? data.sets : [];
    mergeHubEmojiSets(sets);
    return sets;
}

export async function loadLikedHubThemes({ query = '' } = {}) {
    const params = {};
    const q = String(query || '').trim();
    if (q) params.q = q;
    const data = await client().request('GET', '/hub/me/theme/liked', { query: params });
    const themes = Array.isArray(data?.themes) ? data.themes : [];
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

export function mergeHubEmojiSets(sets) {
    if (!Array.isArray(sets) || sets.length === 0) return;
    if (!emojiSetsCache) emojiSetsCache = [];
    for (const set of sets) {
        const index = emojiSetsCache.findIndex((entry) => entry.id === set.id);
        if (index >= 0) emojiSetsCache[index] = set;
        else emojiSetsCache.push(set);
    }
    rebuildEmojiRegistry();
}

export function mergeHubThemes(themes) {
    if (!Array.isArray(themes) || themes.length === 0) return;
    if (!themesCache) themesCache = [];
    for (const theme of themes) {
        const index = themesCache.findIndex((entry) => entry.id === theme.id);
        if (index >= 0) themesCache[index] = theme;
        else themesCache.push(theme);
    }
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
        emojiSetsCache = [...(emojiSetsCache || []), data.set];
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
