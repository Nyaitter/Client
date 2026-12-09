// アクティブステータスの一括取得と購読。表示側は購読するだけで、
// 取得の間引きと定期更新はここに寄せる。

const cache = new Map();
const subscribers = new Map();
const pendingIds = new Set();
const TTL_MS = 30000;
const MAX_CACHE_ENTRIES = 1000;
let flushTimer = null;
let refreshTimer = null;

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
    const client = globalThis.NyaitterClientInstance;
    if (!client || typeof client.request !== 'function' || ids.length === 0) return;
    try {
        const data = await client.request('POST', '/users/presence', { body: { user_ids: ids } });
        const fetchedAt = Date.now();
        for (const id of ids) {
            const entry = data?.presence?.[String(id)] ?? null;
            cache.set(id, { data: entry, fetchedAt });
            notify(id);
        }
        while (cache.size > MAX_CACHE_ENTRIES) {
            cache.delete(cache.keys().next().value);
        }
    } catch (_) {
        // 取得できない間は点を出さない。
    }
}

function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
        flushTimer = null;
        const ids = [...pendingIds];
        pendingIds.clear();
        if (ids.length) void fetchBatch(ids);
    }, 50);
}

function ensureRefreshLoop() {
    if (refreshTimer) return;
    refreshTimer = setInterval(() => {
        const ids = [...subscribers.keys()];
        if (ids.length) void fetchBatch(ids);
    }, 60000);
}

export function subscribePresence(userId, callback) {
    const id = Number(userId);
    if (!Number.isSafeInteger(id) || id <= 0 || typeof callback !== 'function') return () => {};
    if (!subscribers.has(id)) subscribers.set(id, new Set());
    subscribers.get(id).add(callback);
    const entry = cache.get(id);
    if (entry) callback(snapshot(id));
    if (!entry || Date.now() - entry.fetchedAt > TTL_MS) {
        pendingIds.add(id);
        scheduleFlush();
    }
    ensureRefreshLoop();
    return () => {
        const set = subscribers.get(id);
        if (!set) return;
        set.delete(callback);
        if (set.size === 0) subscribers.delete(id);
    };
}

export function getPresenceSnapshot(userId) {
    return snapshot(userId);
}

export function invalidatePresence(userId) {
    const id = Number(userId);
    cache.delete(id);
    if (subscribers.has(id)) {
        pendingIds.add(id);
        scheduleFlush();
    }
}
