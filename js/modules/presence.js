// アクティブステータスの一括取得と購読。表示側は購読するだけで、
// 取得の間引きと定期更新はここに寄せる。
import { getCurrentUser, getRealtimeChannel } from '../state.js';

const cache = new Map();
const subscribers = new Map();
const pendingIds = new Set();
const TTL_MS = 30000;
const AFK_THRESHOLD_MS = 300000;
let flushTimer = null;
let refreshTimer = null;
let socketWatchTimer = null;
let lastSocketOpen = null;
let lastActivityAt = 0;
let activityBound = false;

function bindActivity() {
    if (activityBound) return;
    activityBound = true;
    lastActivityAt = Date.now();
    const mark = () => { lastActivityAt = Date.now(); };
    window.addEventListener('pointerdown', mark, { passive: true });
    window.addEventListener('keydown', mark);
}

function socketOpen() {
    const socket = getRealtimeChannel();
    return Boolean(socket) && socket.readyState === 1;
}

// 自分の実状態は、この端末の接続と操作そのもの。取得結果がオフラインでも、
// この端末が接続中なら接続側の実状態で表示する。
function localRealState() {
    if (!socketOpen()) return 'offline';
    return Date.now() - lastActivityAt < AFK_THRESHOLD_MS ? 'online' : 'afk';
}

function adjustForSelf(id, data) {
    if (!data || data.state !== 'offline') return data;
    if (id !== Number(getCurrentUser()?.id)) return data;
    const local = localRealState();
    if (local === 'offline') return data;
    return { ...data, state: local, real_state: local };
}

function snapshot(userId) {
    const id = Number(userId);
    return adjustForSelf(id, cache.get(id)?.data ?? null);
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

// 接続の開閉に自分の表示を追随させる（開いたら即オンライン側へ寄せる）。
function ensureSocketWatch() {
    if (socketWatchTimer) return;
    lastSocketOpen = socketOpen();
    socketWatchTimer = setInterval(() => {
        const open = socketOpen();
        if (open === lastSocketOpen) return;
        lastSocketOpen = open;
        if (open) lastActivityAt = Date.now();
        const selfId = Number(getCurrentUser()?.id);
        if (!Number.isSafeInteger(selfId) || selfId <= 0 || !subscribers.has(selfId)) return;
        notify(selfId);
        invalidatePresence(selfId);
    }, 3000);
}

export function subscribePresence(userId, callback) {
    const id = Number(userId);
    if (!Number.isSafeInteger(id) || id <= 0 || typeof callback !== 'function') return () => {};
    bindActivity();
    if (!subscribers.has(id)) subscribers.set(id, new Set());
    subscribers.get(id).add(callback);
    const entry = cache.get(id);
    if (entry) callback(snapshot(id));
    if (!entry || Date.now() - entry.fetchedAt > TTL_MS) {
        pendingIds.add(id);
        scheduleFlush();
    }
    ensureRefreshLoop();
    ensureSocketWatch();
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
