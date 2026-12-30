import { getTimelinePostIndex } from './timelinePostIndex.js';
import { isPlainRepost } from '../utils/postIdentity.js';
import { getCurrentTimelineTab, getCurrentUser } from '../state.js';
import { hasPendingRealtimeTimelineUpdate, clearRealtimeTimelineUpdate } from './cache.js';

const STORAGE_KEY = 'nyaitter_foryou_history';
const MAX_SEEN = 256;
const MAX_SCOPES = 8;
const TTL_MS = 72 * 3600 * 1000;
const POST_SELECTOR = ':scope > .post[data-post-id]';
const MAX_POST_ID = 2147483647;
const validId = id => Number.isSafeInteger(id) && id > 0 && id <= MAX_POST_ID;
let history;
let persistTimer = null;

function scopeKey() {
    const viewer = Number(getCurrentUser()?.id);
    const endpoint = globalThis.NyaitterClientConfig?.apiUrl?.('/posts');
    return Number.isSafeInteger(viewer) && viewer > 0 && endpoint
        ? JSON.stringify([endpoint, viewer]) : null;
}

function parseHistory(value) {
    try {
        const stored = JSON.parse(value || '{}');
        return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
    } catch (_) {
        return {};
    }
}

function loadHistory() {
    try {
        return parseHistory(localStorage.getItem(STORAGE_KEY));
    } catch (_) {
        return {};
    }
}

function readHistory() {
    if (!history) history = mergeHistories(loadHistory(), {});
    return history;
}

function prune(entries, now) {
    return (Array.isArray(entries) ? entries : [])
        .filter(entry => Array.isArray(entry) && entry.length === 2)
        .filter(([id, viewedAt]) => validId(id)
            && Number.isFinite(viewedAt) && viewedAt <= now && now - viewedAt < TTL_MS)
        .sort((a, b) => b[1] - a[1])
        .slice(0, MAX_SEEN);
}

function mergeHistories(left, right, now = Date.now()) {
    const scopes = new Set([...Object.keys(left), ...Object.keys(right)]);
    const merged = [];
    for (const scope of scopes) {
        const entries = new Map();
        for (const [id, timestamp] of [...prune(left[scope], now), ...prune(right[scope], now)]) {
            entries.set(id, Math.max(timestamp, entries.get(id) || 0));
        }
        const rows = prune([...entries], now);
        if (rows.length) merged.push([scope, rows]);
    }
    merged.sort((a, b) => b[1][0][1] - a[1][0][1]);
    return Object.fromEntries(merged.slice(0, MAX_SCOPES));
}

export function getForyouSeen(now = Date.now()) {
    const scope = scopeKey();
    if (!scope) return [];
    return prune(readHistory()[scope], now)
        .map(([id, viewedAt]) => ({ id, age_seconds: Math.floor((now - viewedAt) / 1000) }));
}

function recordVisible(scope, ids) {
    if (!scope || scope !== scopeKey() || !ids.length) return;
    const now = Date.now();
    const history = readHistory();
    const entries = new Map(prune(history[scope], now));
    for (const id of ids) entries.set(id, now);
    delete history[scope];
    history[scope] = prune([...entries], now);
    const scopes = Object.keys(history);
    if (scopes.length > MAX_SCOPES) {
        scopes.sort((a, b) => (history[b][0]?.[1] || 0) - (history[a][0]?.[1] || 0));
        for (const key of scopes.slice(MAX_SCOPES)) delete history[key];
    }
    if (persistTimer === null) persistTimer = setTimeout(persistHistory, 300);
}

function persistHistory() {
    if (persistTimer === null) return;
    clearTimeout(persistTimer);
    persistTimer = null;
    try {
        history = mergeHistories(history, loadHistory());
        localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch (_) {
        // Storage may be unavailable.
    }
}

window.addEventListener('pagehide', persistHistory);
window.addEventListener('storage', event => {
    if (event.key === STORAGE_KEY || event.key === null) {
        history = event.newValue === null && persistTimer === null
            ? {} : mergeHistories(readHistory(), parseHistory(event.newValue));
    }
});
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistHistory();
});


function visibleRecommendationSourceId(post) {
    let current = post;
    while (isPlainRepost(current) && current.reposted_post && !current.reposted_post.unknown) {
        current = current.reposted_post;
    }
    return current !== post && !isPlainRepost(current) ? Number(current.id) : null;
}

function cardIds(node) {
    return [Number(node.dataset.postId), Number(node.dataset.foryouSourceId)].filter(validId);
}

export function getForyouPresentIds(container) {
    const ids = new Set();
    for (const node of container?.children || []) {
        if (!node.matches('.post[data-post-id]')) continue;
        for (const id of cardIds(node)) {
            ids.add(id);
            if (ids.size === 1024) return [...ids];
        }
    }
    return [...ids];
}

export function selectNovelForyouPosts(posts, container) {
    const { postIds, sourceIds } = getTimelinePostIndex(container);
    const mounted = id => validId(id) && (postIds.has(id) || sourceIds.has(id));
    return posts.filter(post => !mounted(Number(post.id))
        && !mounted(visibleRecommendationSourceId(post)));
}

export function createForyouInsertionFilter(container) {
    const { postIds, sourceIds } = getTimelinePostIndex(container);
    const inserted = new Set();
    return element => {
        const ids = cardIds(element);
        if (ids.some(id => postIds.has(id) || sourceIds.has(id) || inserted.has(id))) return false;
        for (const id of ids) inserted.add(id);
        return true;
    };
}

let stopTracking = () => {};

export function trackForyouVisibility(container, isCurrent) {
    stopTracking();
    if (!container || typeof IntersectionObserver !== 'function') return;
    const scope = scopeKey();
    if (!scope) return;
    const observed = new Set();
    const visible = (element) => element.parentElement === container && element.isConnected
        && !element.classList.contains('unknown-post') && !element.closest('[hidden], .hidden');
    const active = () => isCurrent() && scope === scopeKey() && getCurrentTimelineTab() === 'foryou'
        && document.body.dataset.activeScreen === 'main-screen'
        && (location.hash || '#') === '#' && document.visibilityState === 'visible';
    const intersecting = new Set();
    const viewed = new Set();
    let frame = null;
    const measure = () => {
        frame = null;
        if (!active()) {
            viewed.clear();
            return;
        }
        const header = document.getElementById('page-header');
        const tabs = document.querySelector('#main-screen .timeline-tabs-sticky-container');
        const top = Math.max(0, header?.getBoundingClientRect().bottom || 0,
            tabs?.getBoundingClientRect().bottom || 0);
        const newlyVisible = [];
        for (const element of intersecting) {
            const rect = element.getBoundingClientRect();
            const height = Math.min(window.innerHeight, rect.bottom) - Math.max(top, rect.top);
            if (!visible(element) || rect.height <= 0 || height < Math.min(40, rect.height * 0.5)) {
                viewed.delete(element);
                continue;
            }
            if (viewed.has(element)) continue;
            viewed.add(element);
            newlyVisible.push(...cardIds(element));
        }
        recordVisible(scope, newlyVisible);
    };
    const scheduleMeasure = () => {
        if (frame === null) frame = requestAnimationFrame(measure);
    };
    const observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (entry.isIntersecting) intersecting.add(entry.target);
            else {
                intersecting.delete(entry.target);
                viewed.delete(entry.target);
            }
        }
        scheduleMeasure();
    }, { threshold: [0, 0.5] });
    // A pixel threshold is not a fixed IntersectionObserver ratio. While cards
    // intersect, measure only those cards after scroll or layout changes.
    window.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure, { passive: true });
    const resize = typeof ResizeObserver === 'function'
        ? new ResizeObserver(scheduleMeasure) : null;
    const observe = node => {
        if (node.nodeType !== 1 || !node.matches('.post[data-post-id]') || observed.has(node)) return;
        observed.add(node);
        observer.observe(node);
        resize?.observe(node);
    };
    const mutations = new MutationObserver(records => {
        for (const record of records) {
            for (const node of record.removedNodes) {
                if (node.parentElement !== container && observed.delete(node)) {
                    observer.unobserve(node);
                    resize?.unobserve(node);
                    intersecting.delete(node);
                    viewed.delete(node);
                }
            }
            for (const node of record.addedNodes) {
                if (node.parentElement === container) observe(node);
            }
        }
    });
    mutations.observe(container, { childList: true });
    for (const node of container.querySelectorAll(POST_SELECTOR)) observe(node);
    const rescan = () => {
        if (!active()) viewed.clear();
        else scheduleMeasure();
    };
    document.addEventListener('visibilitychange', rescan);
    stopTracking = () => {
        document.removeEventListener('visibilitychange', rescan);
        window.removeEventListener('scroll', scheduleMeasure);
        window.removeEventListener('resize', scheduleMeasure);
        observer.disconnect();
        resize?.disconnect();
        mutations.disconnect();
        if (frame !== null) cancelAnimationFrame(frame);
        observed.clear();
        intersecting.clear();
        viewed.clear();
    };
}

export async function fetchForyouHead(client, { limit, container = null, signal, seen = getForyouSeen() }) {
    return client.request('POST', '/posts/recommended/head', {
        body: { limit, present_ids: getForyouPresentIds(container), seen },
        signal,
    });
}


const HEAD_THROTTLE_MS = 15000;
let headLastRunAt = 0;
let headTimer = null;
let headPending = null;

export function markForyouHeadRun() {
    headLastRunAt = Date.now();
}

export function cancelRealtimeForyouHead() {
    clearTimeout(headTimer);
    headTimer = null;
    headPending = null;
}

function scheduleRealtimeForyouHead() {
    if (!headPending?.isCurrent()) {
        cancelRealtimeForyouHead();
        return;
    }
    if (document.visibilityState !== 'visible' || headTimer !== null) return;
    const waitMs = Math.max(0, HEAD_THROTTLE_MS - (Date.now() - headLastRunAt));
    headTimer = setTimeout(() => {
        headTimer = null;
        if (document.visibilityState !== 'visible') return;
        const pending = headPending;
        headPending = null;
        if (pending?.isCurrent()) pending.run();
    }, waitMs);
}

export function queueRealtimeForyouHead(isCurrent, run) {
    headPending = { isCurrent, run };
    scheduleRealtimeForyouHead();
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
        clearTimeout(headTimer);
        headTimer = null;
    } else if (headPending) scheduleRealtimeForyouHead();
});

window.addEventListener('scroll', () => {
    if (window.scrollY <= 1 && getCurrentTimelineTab() === 'foryou'
        && (window.location.hash || '#') === '#' && hasPendingRealtimeTimelineUpdate('foryou')) {
        clearRealtimeTimelineUpdate('foryou');
    }
}, { passive: true });
