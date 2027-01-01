import { getCurrentUser } from '../state.js';
import { showAppAlert, showToast } from '../utils/helpers.js';
import { t } from './i18n.js';

const RESULT_TIMEOUT_MS = 30_000;
const MAX_RESULTS = 128;
const waiting = new Map();
const early = new Map();
const completed = new Map();
const recentToasts = new Set();
let owner = null;
let client = null;
let epoch = 0;

function syncIdentity() {
    const currentOwner = getCurrentUser()?.id ?? null;
    const currentClient = globalThis.NyaitterClientInstance ?? null;
    if (owner === currentOwner && client === currentClient) return;
    owner = currentOwner;
    client = currentClient;
    epoch += 1;
    for (const record of waiting.values()) clearTimeout(record.timer);
    waiting.clear();
    early.clear();
    completed.clear();
    for (const entry of recentToasts) entry.dismiss?.();
    recentToasts.clear();
}

if (typeof document !== 'undefined') document.addEventListener('current-user-change', syncIdentity);

export function capturePostCreateIdentity() {
    syncIdentity();
    return { owner, client, epoch };
}

function isCurrent(identity) {
    syncIdentity();
    return Boolean(owner && client && identity?.owner === owner && identity.client === client && identity.epoch === epoch);
}

function validActionId(id) {
    return typeof id === 'string' && id.length > 0 && id.length <= 128;
}
function validPostId(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function prune(now = Date.now()) {
    for (const [id, record] of early) if (record.expires <= now) early.delete(id);
    for (const [id, expires] of completed) if (expires <= now) completed.delete(id);
    for (const entry of recentToasts) if (entry.el && !entry.el.isConnected) recentToasts.delete(entry);
}

function rememberBounded(map, key, value) {
    if (!map.has(key) && map.size >= MAX_RESULTS) map.delete(map.keys().next().value);
    map.set(key, value);
}

function creationToast(identity, message, postId = null) {
    if (!isCurrent(identity)) return;
    const entry = showToast(t(message), postId ? {
        onClick: () => {
            if (isCurrent(identity)) window.location.hash = `#post/${postId}`;
        },
    } : {});
    if (entry) {
        // Toasts use user-configurable durations and pause while hovered. Keep
        // the dismissal handle independently from the result-event deadline.
        if (recentToasts.size >= MAX_RESULTS) {
            const oldest = recentToasts.values().next().value;
            recentToasts.delete(oldest);
            oldest.dismiss?.();
        }
        recentToasts.add(entry);
    }
}

function confirmed(record, event) {
    if (!isCurrent(record.identity)) return;
    const scheduled = record.scheduled || event.scheduled === true;
    const postId = scheduled ? null : validPostId(event.post_id);
    creationToast(record.identity, scheduled ? 'post.scheduled_posted' : 'post.posted', postId);
    if (typeof record.onConfirmed === 'function') {
        void Promise.resolve().then(() => {
            if (isCurrent(record.identity)) return record.onConfirmed(event);
        }).catch(console.error);
    }
}
function unconfirmed(record) {
    creationToast(record.identity, 'post.post_unconfirmed');
}

function settle(actionId, record, event) {
    waiting.delete(actionId);
    clearTimeout(record.timer);
    early.delete(actionId);
    rememberBounded(completed, actionId, Date.now() + RESULT_TIMEOUT_MS);
    if (!isCurrent(record.identity)) return;
    if (event?.success === true) confirmed(record, event);
    else if (!event || event.unconfirmed === true) unconfirmed(record);
    else showAppAlert(t('post.post_failed', { message: t('post.unknown_error') }));
}

/** Private realtime acknowledgement; can precede its matching HTTP 202. */
export function receivePostCreateResult(event) {
    const identity = capturePostCreateIdentity();
    if (!isCurrent(identity) || !validActionId(event?.action_id) || typeof event.success !== 'boolean') return;
    const id = event.action_id;
    prune();
    if (completed.has(id)) return;
    const result = { success: event.success, unconfirmed: event.unconfirmed === true,
        scheduled: event.scheduled === true, post_id: validPostId(event.post_id) };
    const record = waiting.get(id);
    if (record) {
        settle(id, record, result);
        return;
    }
    rememberBounded(early, id, { identity, result, expires: Date.now() + RESULT_TIMEOUT_MS });
}

/** Accepted forms close normally; the success toast waits for confirmed creation. */
export function observePostCreateResult(response, { identity, scheduled = false, onConfirmed } = {}) {
    if (!isCurrent(identity)) return;
    const record = { identity, scheduled, onConfirmed, timer: null };
    if (response?.queued !== true) {
        const id = validPostId(response?.post?.id ?? response?.id);
        if (id) confirmed(record, {
            success: true,
            scheduled: Boolean(response?.post?.scheduledAt || response?.post?.scheduled_at),
            post_id: id,
        });
        else creationToast(identity, scheduled ? 'post.scheduled_posted' : 'post.posted');
        return;
    }
    if (response.result_event !== true) {
        // Servers predating private create results retain their accepted toast,
        // but never invent a link or call the definitive-success hook.
        creationToast(identity, scheduled ? 'post.scheduled_posted' : 'post.posted');
        return;
    }
    const id = response.action_id;
    if (!validActionId(id)) { unconfirmed(record); return; }
    prune();
    if (completed.has(id) || waiting.has(id)) return;
    const previous = early.get(id);
    if (previous && isCurrent(previous.identity)) {
        settle(id, record, previous.result);
        return;
    }
    early.delete(id);
    if (waiting.size >= MAX_RESULTS) {
        const [expiredId, expiredRecord] = waiting.entries().next().value;
        settle(expiredId, expiredRecord, null);
    }
    waiting.set(id, record);
    record.timer = setTimeout(() => {
        if (waiting.get(id) === record) settle(id, record, null);
    }, RESULT_TIMEOUT_MS);
}
