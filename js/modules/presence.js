// アクティブステータスの一括取得と購読。表示側は購読するだけで、
// 取得の間引きと定期更新はここに寄せる。

import { getCurrentUser } from '../state.js';

const cache = new Map();
const subscribers = new Map();
const pendingIds = new Set();
const TTL_MS = 30000;
const MAX_CACHE_ENTRIES = 1000;
let flushTimer = null;
let refreshTimer = null;
let viewerId;
let client;
let inFlight = new Set();

function syncViewer() {
    const nextViewer = getCurrentUser()?.id ?? null;
    const nextClient = globalThis.NyaitterClientInstance;
    if (nextViewer === viewerId && nextClient === client) return;
    viewerId = nextViewer;
    client = nextClient;
    inFlight = new Set();
    cache.clear();
    pendingIds.clear();
    for (const id of subscribers.keys()) notify(id);
    refreshSubscribed();
}

function snapshot(userId) {
    const id = Number(userId);
    return cache.get(id)?.data ?? null;
}

function notify(userId) {
    const data = snapshot(userId);
    for (const callback of subscribers.get(userId) || []) {
        try { callback(data); } catch (_) {}
    }
}

async function fetchBatch(ids) {
    const requestClient = client;
    const requested = inFlight;
    const owner = viewerId;
    if (typeof requestClient?.users?.getPresence !== 'function' || ids.length === 0) return;
    for (const id of ids) requested.add(id);
    try {
        const data = await requestClient.users.getPresence(ids);
        if (requested !== inFlight || owner !== (getCurrentUser()?.id ?? null)
            || requestClient !== globalThis.NyaitterClientInstance) return;
        const fetchedAt = Date.now();
        for (const id of ids) {
            const entry = data?.presence?.[String(id)] ?? null;
            const previous = cache.get(id)?.data ?? null;
            cache.set(id, { data: entry, fetchedAt });
            // 変化がないときは購読側へ通知しない。
            if ((previous?.state ?? null) !== (entry?.state ?? null) || (previous?.text ?? null) !== (entry?.text ?? null)) {
                notify(id);
            }
        }
        while (cache.size > MAX_CACHE_ENTRIES) {
            cache.delete(cache.keys().next().value);
        }
    } catch (_) {
        // 取得できない間は点を出さない。
    } finally {
        for (const id of ids) requested.delete(id);
    }
}

function isStale(id) {
    const entry = cache.get(id);
    return !entry || Date.now() - entry.fetchedAt > TTL_MS;
}

function enqueuePresence(id) {
    if (!inFlight.has(id) && isStale(id)) pendingIds.add(id);
}

function scheduleFlush() {
    if (flushTimer || pendingIds.size === 0 || document.hidden) return;
    flushTimer = setTimeout(() => {
        flushTimer = null;
        if (document.hidden) return;
        syncViewer();
        const ids = [...pendingIds].filter(id => subscribers.has(id) && !inFlight.has(id) && isStale(id));
        pendingIds.clear();
        if (ids.length) void fetchBatch(ids);
    }, 50);
}

function refreshSubscribed() {
    if (document.hidden) return;
    for (const id of subscribers.keys()) enqueuePresence(id);
    scheduleFlush();
}

function ensureRefreshLoop() {
    if (refreshTimer) return;
    refreshTimer = setInterval(() => {
        syncViewer();
        refreshSubscribed();
    }, 60000);
    document.addEventListener('current-user-change', syncViewer);
    document.addEventListener('visibilitychange', () => {
        syncViewer();
        refreshSubscribed();
    });
}

export function subscribePresence(userId, callback) {
    const id = Number(userId);
    if (!Number.isSafeInteger(id) || id <= 0 || typeof callback !== 'function') return () => {};
    syncViewer();
    if (!subscribers.has(id)) subscribers.set(id, new Set());
    subscribers.get(id).add(callback);
    const entry = cache.get(id);
    if (entry) callback(snapshot(id));
    enqueuePresence(id);
    scheduleFlush();
    ensureRefreshLoop();
    return () => {
        const set = subscribers.get(id);
        if (!set) return;
        set.delete(callback);
        if (set.size === 0) subscribers.delete(id);
    };
}

export function getPresenceSnapshot(userId) {
    if (viewerId !== (getCurrentUser()?.id ?? null) || client !== globalThis.NyaitterClientInstance) return null;
    return snapshot(userId);
}

// アカウント切替・ログアウトで、前の利用者向けに取った表示を消す。
// 購読は残し、次回の取得は新しい利用者の権限で行う。
export function clearPresenceCache() {
    cache.clear();
    pendingIds.clear();
    if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
    }
}
