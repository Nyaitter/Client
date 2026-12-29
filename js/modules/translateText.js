import { getLanguage, languageName } from './i18n.js';
import { createBatchedRequest, getRequestScope, isCurrentRequestScope } from './requestBatch.js';

const translationCache = new Map();
const enqueueTranslation = createBatchedRequest();
let cacheGeneration = 0;

const PERSISTENT_CACHE_KEY = 'nyaitter-translation-cache-v5';
const LEGACY_CACHE_KEYS = ['nyaitter-translation-cache', 'nyaitter-translation-cache-v2', 'nyaitter-translation-cache-v3', 'nyaitter-translation-cache-v4'];
const PERSISTENT_CACHE_LIMIT = 300;
let persistentEntries = null;

// メモリ側も永続側と同じ上限で古い順に捨てる。
function setTranslationCache(cacheKey, promise) {
    translationCache.set(cacheKey, promise);
    while (translationCache.size > PERSISTENT_CACHE_LIMIT) {
        const oldestKey = translationCache.keys().next().value;
        if (oldestKey === undefined) break;
        translationCache.delete(oldestKey);
    }
}

function loadPersistentEntries() {
    if (persistentEntries) return persistentEntries;
    for (const key of LEGACY_CACHE_KEYS) { try { localStorage.removeItem(key); } catch (_) {} }
    try {
        const parsed = JSON.parse(localStorage.getItem(PERSISTENT_CACHE_KEY) || '{}');
        persistentEntries = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        persistentEntries = {};
    }
    return persistentEntries;
}

function savePersistentEntries() {
    try {
        localStorage.setItem(PERSISTENT_CACHE_KEY, JSON.stringify(persistentEntries));
    } catch (_) {
        // 容量超過時はキャッシュを空にして入れ直す。
        try {
            persistentEntries = {};
            localStorage.setItem(PERSISTENT_CACHE_KEY, '{}');
        } catch (_) {}
    }
}

function lookupPersistent(cacheKey) {
    const entry = loadPersistentEntries()[cacheKey];
    if (!entry || typeof entry.t !== 'string') return null;
    entry.a = Date.now();
    return { translatedText: entry.t, sourceLanguage: entry.s || null };
}

function storePersistent(cacheKey, result) {
    const entries = loadPersistentEntries();
    entries[cacheKey] = { t: result.translatedText, s: result.sourceLanguage, a: Date.now() };
    const keys = Object.keys(entries);
    if (keys.length > PERSISTENT_CACHE_LIMIT) {
        keys.sort((a, b) => (entries[a].a || 0) - (entries[b].a || 0));
        for (const key of keys.slice(0, keys.length - PERSISTENT_CACHE_LIMIT)) delete entries[key];
    }
    savePersistentEntries();
}

// 原文そのものをキーに置かないため、原文のハッシュをキーにする。
const sourceHashPromises = new Map();

async function computeSourceHash(source) {
    try {
        const digest = await globalThis.crypto?.subtle?.digest(
            'SHA-256',
            new TextEncoder().encode(source),
        );
        if (digest) {
            return [...new Uint8Array(digest)]
                .map((byte) => byte.toString(16).padStart(2, '0'))
                .join('');
        }
    } catch (_) {}
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < source.length; i += 1) {
        const ch = source.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function hashSourceText(source) {
    let pending = sourceHashPromises.get(source);
    if (!pending) {
        pending = computeSourceHash(source);
        sourceHashPromises.set(source, pending);
        while (sourceHashPromises.size > PERSISTENT_CACHE_LIMIT) {
            const oldestKey = sourceHashPromises.keys().next().value;
            if (oldestKey === undefined) break;
            sourceHashPromises.delete(oldestKey);
        }
    }
    return pending;
}

async function buildTranslationCacheKey(source, sourceLanguage, viewer, targetLanguage) {
    const hash = await hashSourceText(source);
    return `${viewer || 'guest'}\n${targetLanguage}\n${sourceLanguage || ''}\n${hash}`;
}

// ログアウト・アカウント切替時に翻訳キャッシュを消す。
export function clearTranslationCache() {
    cacheGeneration++;
    translationCache.clear();
    persistentEntries = null;
    for (const key of [PERSISTENT_CACHE_KEY, ...LEGACY_CACHE_KEYS]) {
        try { localStorage.removeItem(key); } catch (_) {}
    }
}

export function sameLanguage(a, b) {
    const left = String(a || '').trim().toLowerCase();
    const right = String(b || '').trim().toLowerCase();
    if (!left || !right) return false;
    if (left === right) return true;
    if (left.startsWith('zh') || right.startsWith('zh')) return false;
    return left.split('-')[0] === right.split('-')[0];
}

export function languageDisplayName(code) {
    try {
        const name = new Intl.DisplayNames([getLanguage()], { type: 'language' }).of(code);
        if (name) return name;
    } catch (_) {
        // Intl が引けない言語はパック側の名前へ寄せる。
    }
    return languageName(code) || String(code || '');
}

// サーバーへ翻訳を依頼する。失敗時は null。
// persist: false のときは永続キャッシュへ書かず、メモリだけを使う。
export async function translateText(text, { sourceLanguage, persist = true } = {}) {
    const source = String(text || '');
    if (!source.trim()) return null;
    const targetLanguage = getLanguage();
    const scope = getRequestScope();
    if (!scope.viewer || !scope.client) return null;
    const generation = cacheGeneration;
    const current = () => isCurrentRequestScope(scope) && generation === cacheGeneration
        && getLanguage() === targetLanguage;
    const cacheKey = await buildTranslationCacheKey(source, sourceLanguage, scope.viewer, targetLanguage);
    const memoryKey = `${scope.id}\n${cacheKey}`;
    if (!current()) return null;
    if (translationCache.has(memoryKey)) {
        const result = await translationCache.get(memoryKey);
        return current() ? result : null;
    }
    const cached = persist ? lookupPersistent(cacheKey) : null;
    if (cached) {
        const promise = Promise.resolve(cached);
        setTranslationCache(memoryKey, promise);
        return promise;
    }
    const promise = (async () => {
        let data;
        try {
            const language = { targetLanguage, ...(sourceLanguage ? { sourceLanguage } : {}) };
            data = await enqueueTranslation(scope, [generation, targetLanguage, sourceLanguage || ''], source, async texts => {
                if (!current()) return texts.map(() => null);
                const api = scope.client?.translate;
                const single = () => Promise.all(texts.map(async text => {
                    if (!current()) return null;
                    try { return await api.translate({ text, ...language }); }
                    catch { return null; }
                }));
                if (texts.length === 1 || !api?.translateMany) return single();
                try {
                    const result = await api.translateMany({ texts, ...language });
                    if (Array.isArray(result?.translations) && result.translations.length === texts.length) {
                        return result.translations;
                    }
                } catch (error) {
                    // 混雑やレート制限時に件数分の再通信を増やさない。
                    if (![400, 404, 405, 501].includes(error?.status)) throw error;
                }
                return single();
            });
        } catch {
            return null;
        }
        if (!current() || !data || typeof data.translated_text !== 'string') return null;
        const result = {
            translatedText: data.translated_text,
            sourceLanguage: data.source_language || sourceLanguage || null,
        };
        if (persist) storePersistent(cacheKey, result);
        return result;
    })();
    setTranslationCache(memoryKey, promise);
    const result = await promise;
    if (!result && translationCache.get(memoryKey) === promise) translationCache.delete(memoryKey);
    return current() ? result : null;
}
