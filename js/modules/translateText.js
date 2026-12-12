import { getLanguage, languageName } from './i18n.js';

const translationCache = new Map();

const PERSISTENT_CACHE_KEY = 'nyaitter-translation-cache-v4';
const LEGACY_CACHE_KEYS = ['nyaitter-translation-cache', 'nyaitter-translation-cache-v2', 'nyaitter-translation-cache-v3'];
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
    const cacheKey = `${targetLanguage}\n${sourceLanguage || ''}\n${source}`;
    if (translationCache.has(cacheKey)) return translationCache.get(cacheKey);
    const cached = persist ? lookupPersistent(cacheKey) : null;
    if (cached) {
        const promise = Promise.resolve(cached);
        setTranslationCache(cacheKey, promise);
        return promise;
    }
    const promise = (async () => {
        let data = null;
        try {
            data = await globalThis.NyaitterClientInstance.translate.translate({
                text: source,
                targetLanguage,
                ...(sourceLanguage ? { sourceLanguage } : {}),
            });
        } catch {
            return null;
        }
        if (!data || typeof data.translated_text !== 'string') return null;
        const result = {
            translatedText: data.translated_text,
            sourceLanguage: data.source_language || sourceLanguage || null,
        };
        if (persist) storePersistent(cacheKey, result);
        return result;
    })();
    setTranslationCache(cacheKey, promise);
    return promise;
}

