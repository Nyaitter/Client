import { getLanguage, languageName } from './i18n.js';
import { getCurrentUser } from '../state.js';

const translationCache = new Map();

const PERSISTENT_CACHE_KEY = 'nyaitter-translation-cache-v3';
const LEGACY_CACHE_KEYS = ['nyaitter-translation-cache', 'nyaitter-translation-cache-v2'];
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

let visibilityObserver = null;
const visibilityWaiters = new Map();
let visibilityCleanupAtSize = 300;
let visibilityCleanupAtTime = 0;

// 要素が画面に表示されたら一度だけ実行する。表示されていないコンテンツは対象にしない。
export function whenVisible(element, callback) {
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
        callback();
        return;
    }
    if (!visibilityObserver) {
        visibilityObserver = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                visibilityObserver.unobserve(entry.target);
                const waiter = visibilityWaiters.get(entry.target);
                visibilityWaiters.delete(entry.target);
                if (waiter) {
                    for (const callback of waiter.callbacks) callback();
                }
            }
        }, { rootMargin: '200px' });
    }
    const existingWaiter = visibilityWaiters.get(element);
    if (existingWaiter) {
        existingWaiter.callbacks.push(callback);
        return;
    }
    // 画面から外れたまま戻らない要素の控えを残し続けない。
    // 構築直後で未挿入の要素を消さないよう、古いものだけを対象にする。
    // 控えが多い間は登録のたびに全件を走査しない。件数が増えたときか、
    // 前回の掃除から時間が経ったときだけ掃除する。
    if (visibilityWaiters.size >= visibilityCleanupAtSize
        || (visibilityWaiters.size >= 300 && Date.now() - visibilityCleanupAtTime > 30000)) {
        const now = Date.now();
        visibilityCleanupAtTime = now;
        for (const [target, waiter] of visibilityWaiters) {
            if (!target.isConnected && now - waiter.registeredAt > 30000) {
                visibilityWaiters.delete(target);
                visibilityObserver.unobserve(target);
            }
        }
        visibilityCleanupAtSize = Math.max(300, visibilityWaiters.size + 300);
    }
    visibilityWaiters.set(element, { callbacks: [callback], registeredAt: Date.now() });
    visibilityObserver.observe(element);
}

export function autoTranslateEnabled() {
    return getCurrentUser()?.settings?.auto_translate !== false;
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
export async function translateText(text, { sourceLanguage } = {}) {
    const source = String(text || '');
    if (!source.trim()) return null;
    const targetLanguage = getLanguage();
    const cacheKey = `${targetLanguage}\n${sourceLanguage || ''}\n${source}`;
    if (translationCache.has(cacheKey)) return translationCache.get(cacheKey);
    const cached = lookupPersistent(cacheKey);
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
        storePersistent(cacheKey, result);
        return result;
    })();
    setTranslationCache(cacheKey, promise);
    return promise;
}

