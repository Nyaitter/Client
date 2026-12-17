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
    if (!client || typeof client.users?.getPresence !== 'function' || ids.length === 0) return;
    try {
        const data = await client.users.getPresence(ids);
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

function refreshSubscribed() {
    const ids = [...subscribers.keys()];
    if (ids.length) void fetchBatch(ids);
}

function ensureRefreshLoop() {
    if (refreshTimer) return;
    refreshTimer = setInterval(() => {
        // 非表示の間は取得しない。表示へ戻ったときに取り直す。
        if (document.hidden) return;
        refreshSubscribed();
    }, 60000);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        const stale = [...subscribers.keys()].some((id) => {
            const entry = cache.get(id);
            return !entry || Date.now() - entry.fetchedAt > TTL_MS;
        });
        if (stale) refreshSubscribed();
    });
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
