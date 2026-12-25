// Incoming DM call: ringing sound, the special call toast (message / answer /
// decline) and the in-thread banner share this one state.

import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import '../../../iconsExtra.js';
import { showToast } from '../../../utils/helpers.js';
import { getRealtimeChannel } from '../../../state.js';
import { startIncomingRingtone, stopIncomingRingtone } from '../sound/ringtones.js';

const INCOMING_UI_MAX_MS = 45000;
const listeners = new Set();
let active = null;
let toastEntry = null;
let expireTimer = null;

const dmHash = (id) => `#dm/${encodeURIComponent(String(id))}`;

export function getIncomingCall() {
    if (!active) return null;
    const { key, kind, id, fromId, fromName, title, notificationId, expiresAt } = active;
    return { key, kind, id, fromId, fromName, title, notificationId, expiresAt };
}

export function subscribeIncomingCall(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    try { listener(getIncomingCall()); } catch (_) {}
    return () => listeners.delete(listener);
}

function emit() {
    const state = getIncomingCall();
    for (const listener of listeners) {
        try { listener(state); } catch (_) {}
    }
}

function isViewingDm(id) {
    return window.location.hash === dmHash(id);
}

function markRead(notificationId) {
    if (notificationId == null || notificationId === '' || !Number.isFinite(Number(notificationId))) return;
    void import('../../notifications.js')
        .then((module) => module.markNotificationItemAsReadSilently(Number(notificationId)))
        .catch(() => {});
}

function dismissToast() {
    if (!toastEntry) return;
    const entry = toastEntry;
    toastEntry = null;
    try { entry.dismiss?.(); } catch (_) {}
}

function sendDeclineSignal(id) {
    const socket = getRealtimeChannel();
    if (!socket || socket.readyState !== 1) return false;
    try {
        socket.send(JSON.stringify({ type: 'call:decline', kind: 'dm', id: String(id) }));
        return true;
    } catch (_) {
        return false;
    }
}

function showCallToast(state) {
    dismissToast();
    const remaining = Math.max(1000, state.expiresAt - Date.now());
    toastEntry = showToast(null, {
        title: state.title || (state.fromName ? t('call.incoming_from', { name: state.fromName }) : t('call.incoming_call')),
        duration: remaining,
        variant: 'call',
        onInteract: () => markRead(state.notificationId),
        actions: [
            {
                id: 'message',
                label: t('call.message'),
                tone: 'neutral',
                icon: ICONS.reply,
                onClick: () => openMessage(),
            },
            {
                id: 'answer',
                label: t('call.answer'),
                tone: 'accent',
                icon: ICONS.phone,
                onClick: () => answer(),
            },
            {
                id: 'decline',
                label: t('call.decline'),
                tone: 'danger',
                icon: ICONS.phoneEnd,
                onClick: () => decline(),
            },
        ],
    });
}

function finish({ stopRing = true } = {}) {
    clearTimeout(expireTimer);
    expireTimer = null;
    dismissToast();
    if (stopRing) stopIncomingRingtone();
    const had = Boolean(active);
    active = null;
    if (had) emit();
}

function scheduleExpire() {
    clearTimeout(expireTimer);
    if (!active) return;
    const wait = Math.max(0, active.expiresAt - Date.now());
    expireTimer = setTimeout(() => {
        if (active) finish({ stopRing: true });
    }, wait);
}

function syncToastToRoute() {
    if (!active || active.kind !== 'dm') return;
    if (isViewingDm(active.id)) dismissToast();
    else if (!toastEntry) showCallToast(active);
}

if (typeof window !== 'undefined') {
    window.addEventListener('hashchange', syncToastToRoute);
}

/**
 * Shows the incoming call (toast when elsewhere, banner when the DM thread is
 * open) and starts the incoming ringtone. Duplicate signals for the same call
 * only enrich the existing state.
 */
export function receiveIncomingCall({ kind = 'dm', id, fromId = null, fromName = '', title = '', notificationId = null, ringMs = null } = {}) {
    if (kind !== 'dm' || id === undefined || id === null || id === '') return null;
    const key = `dm:${id}`;
    if (active && active.key === key) {
        if (!active.fromName && fromName) active.fromName = fromName;
        if (!active.title && title) active.title = title;
        if (active.notificationId == null && notificationId != null) active.notificationId = notificationId;
        syncToastToRoute();
        emit();
        return getIncomingCall();
    }
    if (active) finish({ stopRing: true });
    const requested = Number(ringMs);
    const duration = Number.isFinite(requested) && requested > 0 ? Math.min(requested, INCOMING_UI_MAX_MS) : INCOMING_UI_MAX_MS;
    active = {
        key,
        kind: 'dm',
        id: String(id),
        fromId,
        fromName: fromName || '',
        title: title || (fromName ? t('call.incoming_from', { name: fromName }) : t('call.incoming_call')),
        notificationId,
        expiresAt: Date.now() + duration,
    };
    startIncomingRingtone({ maxMs: duration });
    scheduleExpire();
    if (!isViewingDm(active.id)) showCallToast(active);
    emit();
    return getIncomingCall();
}

export function openMessage() {
    const state = active;
    if (!state) return;
    dismissToast();
    const hash = dmHash(state.id);
    if (window.location.hash !== hash) window.location.hash = hash;
    // 応答も拒否もせず、鳴動と状態はそのまま続ける。
}

export function answer() {
    const state = active;
    if (!state) return;
    finish({ stopRing: true });
    markRead(state.notificationId);
    void import('../../calls.js')
        .then((module) => module.openCall('dm', state.id, { requireActive: true, autoJoin: true }))
        .catch((error) => console.warn('[incoming-call] could not open call:', error?.message || error));
}

export function decline() {
    const state = active;
    if (!state) return;
    finish({ stopRing: true });
    markRead(state.notificationId);
    sendDeclineSignal(state.id);
    showToast(t('call.declined'));
}

// 通話画面を開いた・別の操作で応答したときは、鳴動とトーストだけ片付ける。
export function handleCallOpened(kind, id, { keepRing = false } = {}) {
    if (!active || active.kind !== kind || String(active.id) !== String(id)) return;
    finish({ stopRing: !keepRing });
}

export function dismissIncomingCall() {
    finish({ stopRing: true });
}
