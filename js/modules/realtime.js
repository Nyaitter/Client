import { receivePostCreateResult } from './postCreateResults.js';
import { insertNotification } from '../utils/notificationList.js';
import { lazyModule } from '../utils/lazyModule.js';
import { postTextWithoutUrlAttachments } from '../utils/urlAttachment.js';
import { postEditEchoes } from './postEditEcho.js';
import { withRequestTimeout } from '../utils/requestTimeout.js';
// Keep call events in arrival order, including disconnects while the module loads.
let callsModulePromise;
function loadCallsModule() {
    return callsModulePromise ??= import('./calls.js');
}

function dispatchCallEvent(event) {
    void loadStylesheet('call').catch(() => {});
    void loadCallsModule().then(module => module.handleCallEvent(event)).catch(console.error);
}

function notifyCallConnection(method) {
    void callsModulePromise?.then(module => module[method]()).catch(console.error);
}

const loadPostsModule = lazyModule(() => import('./posts.js'));
const loadTimelineScreenModule = lazyModule(() => import('../screens/timelineScreen.js'));
const loadPostDetailScreenModule = lazyModule(() => import('../screens/postDetailScreen.js'));
const loadPostActivityScreenModule = lazyModule(() => import('../screens/postActivityScreen.js'));

// 切断を挟んだ再接続かどうか。明示的な停止では復帰扱いにしない。
let realtimeInterrupted = false;
let presenceActivityDirty = false;
let presenceActivityTimer = null;
let presenceListenersBound = false;
const markPresenceActivity = () => { presenceActivityDirty = true; };
const toastedNotificationIds = new Set();
import { t } from './i18n.js';

import { trackRealtimeUsage } from './networkUsage.js';
import { loadStylesheet } from './stylesheets.js';
import { applyDmUnreadEvent } from './dmUnread.js';
import { getNavUnreadRevisions, setNotificationUnreadCount, setDmUnreadTotal } from './navUnreadCounts.js';
import { emitDmEvent } from './mcs/message/bridge.js';
import {
    getCurrentUser,
    getRealtimeChannel,
    setRealtimeChannel,
    getRealtimeReconnectTimer,
    setRealtimeReconnectTimer,
    getRealtimePingTimer,
    setRealtimePingTimer,
    getRealtimeReconnectAttempts,
    setRealtimeReconnectAttempts,
    getRealtimeShouldReconnect,
    setRealtimeShouldReconnect,
    getRealtimeAuthKey,
    setRealtimeAuthKey,
} from '../state.js';
import { showToast, showAppAlert } from '../utils/helpers.js';
import { tryOpenQuickSpaceDetail } from './quickspaceBridge.js';
import { isDataSaverEnabled } from './theme.js';
import {
    queueRealtimeTimelineUpdate,
    activateDisplayedPostIndex,
    registerDisplayedPostElement,
    unregisterDisplayedPostElement,
} from './cache.js';
import { updateNavAndSidebars } from './sidebar.js';
import { createVisiblePostSubscriptions } from './visiblePostSubscriptions.js';
import {
    getDesiredTimelineStream,
    onRealtimeTimelineStreamChange,
    registerRealtimeModule,
} from './realtimeClient.js';

const { apiWebSocketUrl } = globalThis.NyaitterClientConfig || {};
let guestRealtime = false;

// ── リアルタイム反映の購読 ──────────────────────────────────────────────
// 配信は「見ているもの」だけに絞る。タイムラインは開いているストリーム、
// エンゲージメントは画面に表示中のポスト集合を、まとめて登録する。

function sendRealtimeJson(payload) {
    const socket = getRealtimeChannel();
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
        socket.send(JSON.stringify(payload));
        return true;
    } catch (_) {
        return false;
    }
}

function resendTimelineSubscription() {
    const stream = getDesiredTimelineStream();
    if (stream) {
        sendRealtimeJson({ type: 'timeline:subscribe', stream });
    }
}

onRealtimeTimelineStreamChange((previous, next) => {
    if (previous) sendRealtimeJson({ type: 'timeline:unsubscribe', stream: previous });
    if (next) sendRealtimeJson({ type: 'timeline:subscribe', stream: next });
});

const visiblePostSubscriptions = createVisiblePostSubscriptions();
const sentPostSubscriptions = new WeakMap();
const pinnedPostIds = new Set();
let postVisibilityObserver = null;
let postDomObserver = null;
let postSubscriptionTimer = null;

function sendPostSubscriptions() {
    const socket = getRealtimeChannel();
    if (!getCurrentUser() || !socket || getRealtimeAuthKey() !== 'cookie') return;
    const ids = visiblePostSubscriptions.idsWithPins(pinnedPostIds);
    const previous = sentPostSubscriptions.get(socket);
    if (previous?.size === ids.size && [...ids].every((id) => previous.has(id))) return;
    if (sendRealtimeJson({ type: 'posts:subscribe', post_ids: [...ids] })) {
        sentPostSubscriptions.set(socket, ids);
    }
}

// 画面にポスト要素が無くても購読を保つ。画面を閉じたら外すこと。
export function pinPostSubscription(postId) {
    const id = Number(postId);
    if (!Number.isInteger(id) || id <= 0 || pinnedPostIds.has(id)) return;
    pinnedPostIds.add(id);
    schedulePostSubscriptionUpdate();
}

export function unpinPostSubscription(postId) {
    const id = Number(postId);
    if (!Number.isInteger(id) || id <= 0) return;
    if (pinnedPostIds.delete(id)) schedulePostSubscriptionUpdate();
}

function schedulePostSubscriptionUpdate() {
    if (postSubscriptionTimer) return;
    postSubscriptionTimer = setTimeout(() => {
        postSubscriptionTimer = null;
        sendPostSubscriptions();
    }, 250);
}

function ensurePostVisibilityTracking() {
    if (postVisibilityObserver || typeof IntersectionObserver === 'undefined' || !document.body) return;
    const observed = new WeakSet();
    postVisibilityObserver = new IntersectionObserver((entries) => {
        let changed = false;
        for (const entry of entries) {
            if (!observed.has(entry.target) || !entry.target.isConnected) continue;
            if (visiblePostSubscriptions.setVisible(entry.target, entry.isIntersecting)) changed = true;
        }
        if (changed) schedulePostSubscriptionUpdate();
    });
    activateDisplayedPostIndex();
    const observePostElement = (element) => {
        if (!document.body.contains(element) || observed.has(element)) return;
        observed.add(element);
        postVisibilityObserver.observe(element);
        registerDisplayedPostElement(element);
    };
    const postSelector = '.post[data-post-id]';
    const forEachPost = (node, visit) => {
        if (node.nodeType !== 1) return;
        if (node.matches(postSelector)) visit(node);
        if (node.firstElementChild) node.querySelectorAll(postSelector).forEach(visit);
    };
    document.querySelectorAll(postSelector).forEach(observePostElement);
    postDomObserver = new MutationObserver((mutations) => {
        let changed = false;
        const removePostElement = (element) => {
            if (document.body.contains(element) || !observed.delete(element)) return;
            postVisibilityObserver.unobserve(element);
            unregisterDisplayedPostElement(element);
            loadPostsModule.current?.releaseRealtimePostMetrics(element);
            if (visiblePostSubscriptions.setVisible(element, false)) changed = true;
        };
        for (const mutation of mutations) {
            mutation.addedNodes.forEach((node) => forEachPost(node, observePostElement));
            mutation.removedNodes.forEach((node) => forEachPost(node, removePostElement));
        }
        if (changed) schedulePostSubscriptionUpdate();
    });
    postDomObserver.observe(document.body, { childList: true, subtree: true });
}

const SUMMARY_FALLBACK_INTERVAL_MS = 10_000;
const SUMMARY_REQUEST_TIMEOUT_MS = 10_000;
const STABLE_CONNECTION_MS = 25_000;
let summaryRequest = null;
let lastSummaryAttempt = null;
let reconnectDueAt = 0;
let resumeListenersBound = false;

// 接続回復後の集計は、接続前の応答では代用しない。失敗中の再取得は
// 同じ利用者の1件にまとめ、再試行のたびに集計を重ねない。
export async function refreshNavSummaryFallback({ afterOpen = false } = {}) {
    const user = getCurrentUser();
    const client = globalThis.NyaitterClientInstance;
    if (!user || navigator.onLine === false
        || document.documentElement.dataset.guestAccess !== 'ready'
        || document.documentElement.dataset.offlineSession === 'true') return;
    const ownerId = String(user.id);
    if (summaryRequest?.ownerId === ownerId && summaryRequest.client === client) {
        if (afterOpen) summaryRequest.afterOpen = true;
        return;
    }
    const now = Date.now();
    if (!afterOpen && lastSummaryAttempt?.ownerId === ownerId && lastSummaryAttempt.client === client
        && now - lastSummaryAttempt.at < SUMMARY_FALLBACK_INTERVAL_MS) return;
    const request = { ownerId, client, afterOpen: false };
    summaryRequest = request;
    lastSummaryAttempt = { ownerId, client, at: now };
    const stillOwned = () => summaryRequest === request && String(getCurrentUser()?.id) === ownerId
        && client === globalThis.NyaitterClientInstance;
    const started = getNavUnreadRevisions();
    try {
        const summary = await withRequestTimeout(SUMMARY_REQUEST_TIMEOUT_MS, signal =>
            client.request('GET', '/ui/summary', { signal }));
        if (!stillOwned() || !summary) return;
        const currentUser = getCurrentUser();
        const current = getNavUnreadRevisions();
        const notification = Number(summary.notification_unread_count);
        const dm = Number(summary.dm_unread_count);
        let changed = false;
        if (started.notification === current.notification
            && Number.isSafeInteger(notification) && notification >= 0) {
            changed = setNotificationUnreadCount(currentUser, notification);
        }
        if (started.dm === current.dm && Number.isSafeInteger(dm) && dm >= 0) {
            changed = setDmUnreadTotal(currentUser, dm) || changed;
        }
        if (changed) void updateNavAndSidebars({ badgesOnly: true });
    } catch (_) {
        // 次の接続試行で再取得する。
    } finally {
        if (summaryRequest === request) {
            const refresh = request.afterOpen && stillOwned()
                && getRealtimeChannel()?.readyState === WebSocket.OPEN;
            summaryRequest = null;
            if (refresh) void refreshNavSummaryFallback({ afterOpen: true });
        }
    }
}

function clearReconnectTimer() {
    if (getRealtimeReconnectTimer()) clearTimeout(getRealtimeReconnectTimer());
    setRealtimeReconnectTimer(null);
    reconnectDueAt = 0;
}

export function clearRealtimeTimers() {
    clearReconnectTimer();
    if (getRealtimePingTimer()) clearInterval(getRealtimePingTimer());
    setRealtimePingTimer(null);
    if (presenceActivityTimer) clearInterval(presenceActivityTimer);
    presenceActivityTimer = null;
}

export function stopRealtimeConnection() {
    guestRealtime = false;
    realtimeInterrupted = false;
    notifyCallConnection('callConnectionClosed');
    void import('./mcs/call/incomingCall.js').then(module => module.dismissIncomingCall());
    setRealtimeShouldReconnect(false);
    clearRealtimeTimers();
    setRealtimeReconnectAttempts(0);
    summaryRequest = null;
    lastSummaryAttempt = null;
    const socket = getRealtimeChannel();
    setRealtimeChannel(null);
    setRealtimeAuthKey(null);
    if (socket) {
        // 閉じる途中に届いた分を適用しないよう、受け口を先に外す。
        socket.onmessage = null;
        socket.onopen = null;
        socket.onerror = null;
        socket.onclose = null;
    }
    if (
        socket &&
        (socket.readyState === WebSocket.OPEN ||
            socket.readyState === WebSocket.CONNECTING)
    ) {
        socket.close(1000, 'Session changed');
    }
}

export function scheduleRealtimeReconnect() {
    if (isDataSaverEnabled() || navigator.onLine === false) return;
    if (
        !getRealtimeShouldReconnect() ||
        (!getCurrentUser() && !guestRealtime) ||
        getRealtimeReconnectTimer()
    ) {
        return;
    }
    const delay = Math.min(30000, 1000 * 2 ** getRealtimeReconnectAttempts());
    setRealtimeReconnectAttempts(
        Math.min(getRealtimeReconnectAttempts() + 1, 5),
    );
    reconnectDueAt = Date.now() + delay;
    setRealtimeReconnectTimer(
        setTimeout(() => {
            clearReconnectTimer();
            connectRealtimeSocket(guestRealtime);
        }, delay),
    );
}

// 通知の表示まわりは通知が届くまで不要なため、最初の通知で読み込む。
// 読み込み中に届いた通知と未読数の更新は到着順に処理し、順序を入れ替えない。
let notificationEventChain = null;
const loadNotificationsModule = lazyModule(() => import('./notifications.js'));
function enqueueNotificationEvent(run, runOnLoadFailure = false) {
    const base = notificationEventChain || loadNotificationsModule();
    const chain = base
        .then(
            () => run(loadNotificationsModule.current),
            runOnLoadFailure ? () => run(null) : undefined,
        )
        .catch(() => {});
    notificationEventChain = chain;
    void chain.then(() => {
        if (notificationEventChain === chain) notificationEventChain = null;
    });
}

function handleNotificationNewEvent(event, user, notifications) {
    // 切替前に積まれた通知は、切替先の利用者には出さない。
    if (Number(user?.id) !== Number(getCurrentUser()?.id)) return;
    const normalized = notifications.normalizeStructuredNotification(event.notification);
    let changed = false;
    let wasKnown = false;
    if (normalized) {
        const notificationId = Number(normalized.id);
        const hasList = Array.isArray(user.notice);
        changed = hasList && insertNotification(user.notice, normalized, { prepend: true });
        wasKnown = (hasList && !changed) || toastedNotificationIds.has(`${user.id}:${notificationId}`);
    }
    const isCall = normalized?.type === 'dm_call' || normalized?.type === 'group_call';
    if (normalized && !normalized.read && !wasKnown && (isCall || !window.location.hash.startsWith('#notifications'))) {
        const notificationId = Number(normalized.id);
        if (Number.isInteger(notificationId)) {
            toastedNotificationIds.add(`${user.id}:${notificationId}`);
            if (toastedNotificationIds.size > 200) {
                toastedNotificationIds.delete(toastedNotificationIds.values().next().value);
            }
        }
        const preview = typeof normalized.targetPost?.content === 'string'
            ? postTextWithoutUrlAttachments(normalized.targetPost.content).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
            : '';
        if (isCall) {
            const targetId = normalized.target?.kind === 'dm' || normalized.target?.kind === 'stage' ? normalized.target.id : null;
            const callKind = normalized.target?.kind === 'stage' ? 'stage' : 'dm';
            const callHash = targetId != null ? `#call/${callKind}/${encodeURIComponent(String(targetId))}` : null;
            const displayText = notifications.getNotificationDisplayText(normalized);
            const from = normalized.from && typeof normalized.from === 'object' ? normalized.from : {};
            if (callHash && callKind === 'dm') {
                // DM 通話の着信は専用のトースト／スレッド内バナーで応答・拒否できる。
                void loadStylesheet('call').catch(() => {});
                void import('./mcs/call/incomingCall.js')
                    .then((module) => getCurrentUser()?.id === user.id && module.receiveIncomingCall({
                        kind: 'dm',
                        id: targetId,
                        fromId: from.id ?? null,
                        fromName: from.name || '',
                        title: displayText,
                        notificationId,
                    }))
                    .catch(() => {});
            } else if (callHash) {
                void import('./mcs/sound/ringtones.js')
                    .then((module) => module.startIncomingRingtone())
                    .catch(() => {});
                if (window.location.hash !== callHash) {
                    showToast(null, {
                        title: displayText,
                        duration: 45000,
                        onInteract: () => { void notifications.markNotificationItemAsReadSilently(notificationId); },
                        onClick: () => {
                            if (callHash && tryOpenQuickSpaceDetail(callHash)) return;
                            void loadCallsModule()
                                .then((module) => module.openCall(callKind, targetId, { requireActive: true, autoJoin: true }))
                                .catch((error) => showAppAlert(error.message));
                        },
                    });
                }

            }
        } else {
            showToast(null, {
                title: notifications.getNotificationDisplayText(normalized),
                body: preview || undefined,
                onInteract: () => { void notifications.markNotificationItemAsReadSilently(notificationId); },
                onClick: () => {
                    const hash = notifications.getNotificationTargetHash(normalized);
                    if (!tryOpenQuickSpaceDetail(hash)) window.location.hash = hash;
                },
            });
        }
    }
    const nextUnreadCount = Number(
        event.unread_count ?? user.notification_unread_count ?? 0,
    );
    changed = setNotificationUnreadCount(user, nextUnreadCount) || changed;
    if (changed) void updateNavAndSidebars({ badgesOnly: true });
}

function handleNotificationUnreadCountEvent(event, user) {
    // 切替前に積まれた未読数は、切替先の利用者には入れない。
    if (Number(user?.id) !== Number(getCurrentUser()?.id)) return;
    const nextUnreadCount = Number(event.unread_count || 0);
    const changed = setNotificationUnreadCount(user, nextUnreadCount);
    if (changed) void updateNavAndSidebars({ badgesOnly: true });
}

export function handleRealtimeEvent(event) {
    const user = getCurrentUser();
    if (!event || typeof event.type !== 'string') return;
    if (event.type === 'call:invite-closed') {
        if (!user) return;
        void import('./mcs/call/incomingCall.js').then(module => {
            if (getCurrentUser()?.id === user.id) module.closeIncomingInvite(event.id, event.notification_id);
        });
        return;
    }
    if (event.type.startsWith('call:')) {
        dispatchCallEvent(event);
        return;
    }
    if (!user) return;

    if (event.type === 'notification_new') {
        if (loadNotificationsModule.current && !notificationEventChain) {
            handleNotificationNewEvent(event, user, loadNotificationsModule.current);
        } else {
            enqueueNotificationEvent((notifications) =>
                handleNotificationNewEvent(event, user, notifications),
            );
        }
        return;
    }

    if (event.type === 'notification_unread_count') {
        if (!notificationEventChain) {
            handleNotificationUnreadCountEvent(event, user);
        } else {
            enqueueNotificationEvent(
                () => handleNotificationUnreadCountEvent(event, user),
                true,
            );
        }
        return;
    }

    if (event.type === 'post_create_result') {
        receivePostCreateResult(event);
        return;
    }

    if (event.type === 'post_repost_state') {
        const client = globalThis.NyaitterClientInstance;
        void import('./postRepostActions.js').then(module => {
            if (getCurrentUser()?.id===user.id && globalThis.NyaitterClientInstance===client) module.receiveRepostState(event);
        }).catch(console.error);
        return;
    }

    if (event.type === 'post_metrics') {
        void loadPostsModule()
            .then((module) => module.applyRealtimePostMetrics?.(event))
            .catch(() => {});
        void loadPostActivityScreenModule()
            .then((module) => module.applyRealtimePostMetricsToActivity?.(event))
            .catch(() => {});
        return;
    }

    if (event.type === 'post_updated') {
        if (postEditEchoes.receive(event, user, globalThis.NyaitterClientInstance)) return;
        void loadPostsModule()
            .then((module) => getCurrentUser() === user && module.refreshDisplayedPost?.(event.post_id))
            .catch(() => {});
        return;
    }

    if (event.type === 'post_reply') {
        const client = globalThis.NyaitterClientInstance;
        const socket = getRealtimeChannel();
        void loadPostDetailScreenModule()
            .then((module) => {
                if (getCurrentUser() === user && globalThis.NyaitterClientInstance === client
                    && getRealtimeChannel() === socket) module.handleRealtimePostReply?.(event);
            })
            .catch(() => {});
        return;
    }

    if (event.type === 'timeline_new') {
        const viewingForyou = () => getCurrentUser() === user
            && getDesiredTimelineStream() === 'foryou'
            && (window.location.hash || '#') === '#'
            && document.body.dataset.activeScreen === 'main-screen';
        if (event.stream === 'foryou' && Number(event.author_id) !== Number(user.id) && viewingForyou()) {
            void loadTimelineScreenModule()
                .then((module) => {
                    if (viewingForyou()) module.handleRealtimeForyouSignal?.();
                })
                .catch(() => {});
        }
        return;
    }

    if (event.type === 'timeline_post') {
        const stream = typeof event.stream === 'string'
            ? event.stream
            : (event.timeline === 'following' ? 'following' : null);
        const postId = Number(event.post_id);
        if (!stream || !Number.isInteger(postId) || Number(event.author_id) === Number(user.id)) {
            return;
        }
        queueRealtimeTimelineUpdate(stream, postId, Number(event.author_id));
        void loadTimelineScreenModule()
            .then((module) => module.handleRealtimeTimelinePost?.(stream, postId))
            .catch(() => {});
        return;
    }

    if (event.type === 'dm_unread_count') {
        const changed = applyDmUnreadEvent(event);
        emitDmEvent(event);
        if (changed) void updateNavAndSidebars({ badgesOnly: true });
    } else if ([
        'dm_message', 'dm_message_edited', 'dm_message_deleted', 'dm_typing', 'dm_message_reaction', 'dm_read',
    ].includes(event.type)) {
        emitDmEvent(event);
    }

}

export function connectRealtimeSocket(guestMode = guestRealtime) {
    if (isDataSaverEnabled()) {
        stopRealtimeConnection();
        return;
    }
    if (!getRealtimeShouldReconnect() || (!getCurrentUser() && !guestMode)
        || navigator.onLine === false) return;
    const authKey = guestMode ? 'guest' : 'cookie';
    if (
        getRealtimeChannel() &&
        getRealtimeAuthKey() === authKey &&
        (getRealtimeChannel().readyState === WebSocket.OPEN ||
            getRealtimeChannel().readyState === WebSocket.CONNECTING)
    ) {
        return;
    }
    if (getRealtimeChannel()) stopRealtimeConnection();
    setRealtimeShouldReconnect(true);

    if (!apiWebSocketUrl) return;
    clearReconnectTimer();
    const socket = new WebSocket(apiWebSocketUrl('/realtime'));
    let openedAt = null;
    trackRealtimeUsage(socket);
    setRealtimeChannel(socket);
    setRealtimeAuthKey(authKey);

    socket.onopen = () => {
        if (getRealtimeChannel() !== socket) return;
        openedAt = Date.now();
        if (realtimeInterrupted) {
            realtimeInterrupted = false;
            notifyCallConnection('callConnectionRestored');
            if (!guestMode) emitDmEvent({ type: 'dm_reconnected' });
        }
        if (!guestMode) {
            void refreshNavSummaryFallback({ afterOpen: true });
            ensurePostVisibilityTracking();
            sendPostSubscriptions();
            resendTimelineSubscription();
        }
        if (getRealtimePingTimer()) clearInterval(getRealtimePingTimer());
        setRealtimePingTimer(
            setInterval(() => {
                if (socket.readyState === WebSocket.OPEN) {
                    socket.send(JSON.stringify({ type: 'ping' }));
                }
            }, 25000),
        );
        if (!presenceListenersBound) {
            presenceListenersBound = true;
            window.addEventListener('pointerdown', markPresenceActivity, { passive: true });
            window.addEventListener('keydown', markPresenceActivity);
        }
        presenceActivityDirty = false;
        if (presenceActivityTimer) clearInterval(presenceActivityTimer);
        presenceActivityTimer = setInterval(() => {
            if (!presenceActivityDirty || guestMode) return;
            if (socket.readyState === WebSocket.OPEN) {
                socket.send(JSON.stringify({ type: 'presence_activity' }));
                presenceActivityDirty = false;
            }
        }, 30000);
    };

    socket.onmessage = (message) => {
        if (getRealtimeChannel() !== socket) return;
        try {
            handleRealtimeEvent(JSON.parse(message.data));
        } catch (_) {}
    };

    socket.onerror = () => {};

    socket.onclose = () => {
        if (getRealtimeChannel() !== socket) return;
        realtimeInterrupted = true;
        notifyCallConnection('callConnectionInterrupted');
        setRealtimeChannel(null);
        setRealtimeAuthKey(null);
        clearRealtimeTimers();
        // 開いてすぐ切れる接続で、指数バックオフを毎回1秒へ戻さない。
        if (openedAt !== null && Date.now() - openedAt >= STABLE_CONNECTION_MS) {
            setRealtimeReconnectAttempts(0);
        }
        if (!isDataSaverEnabled()) {
            if (!guestMode) void refreshNavSummaryFallback();
            scheduleRealtimeReconnect();
        }
    };
}

export function waitForRealtimeOpen(timeoutMs = 8000) {
    const socket = getRealtimeChannel();
    if (socket?.readyState === WebSocket.OPEN) return Promise.resolve();
    if (isDataSaverEnabled()) {
        return Promise.reject(new Error(t('realtime.datasaver_blocked')));
    }
    setRealtimeShouldReconnect(true);
    if (socket?.readyState !== WebSocket.CONNECTING) {
        if (socket) setRealtimeChannel(null);
        connectRealtimeSocket(guestRealtime);
    }
    return new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const poll = () => {
            const current = getRealtimeChannel();
            if (current?.readyState === WebSocket.OPEN) return resolve();
            if (Date.now() - startedAt > timeoutMs) {
                return reject(new Error(t('call.disconnected')));
            }
            setTimeout(poll, 100);
        };
        poll();
    });
}

export function connectGuestRealtime() {
    bindRealtimeResume();
    guestRealtime = true;
    setRealtimeShouldReconnect(true);
    const current = getRealtimeChannel();
    if (current?.readyState === WebSocket.OPEN) return Promise.resolve();
    connectRealtimeSocket(true);
    return new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const poll = () => {
            const socket = getRealtimeChannel();
            if (!guestRealtime) return reject(new Error(t('realtime.guest_aborted')));
            if (socket?.readyState === WebSocket.OPEN) return resolve();
            if (Date.now() - startedAt > 10000) return reject(new Error(t('realtime.guest_failed')));
            setTimeout(poll, 100);
        };
        poll();
    });
}

export function stopGuestRealtime() {
    if (guestRealtime) stopRealtimeConnection();
}

function resumeRealtime({ networkRestored = false } = {}) {
    if (!getRealtimeShouldReconnect() || isDataSaverEnabled()
        || navigator.onLine === false) return;
    if (getRealtimeReconnectTimer()) {
        if (!networkRestored && Date.now() < reconnectDueAt) return;
        clearReconnectTimer();
    }
    connectRealtimeSocket(guestRealtime);
}

function bindRealtimeResume() {
    if (resumeListenersBound) return;
    resumeListenersBound = true;
    window.addEventListener('online', () => resumeRealtime({ networkRestored: true }));
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') resumeRealtime();
    });
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) resumeRealtime();
    });
}

export function subscribeToChanges() {
    if (isDataSaverEnabled()) {
        if (getRealtimeShouldReconnect() || getRealtimeChannel()) stopRealtimeConnection();
        return;
    }
    bindRealtimeResume();
    setRealtimeShouldReconnect(true);
    // 画面移動は接続を始めるきっかけにはなっても、再接続の待機を破らない。
    if (!getRealtimeReconnectTimer()) connectRealtimeSocket();
}

export function unsubscribeFromChanges() {
    stopRealtimeConnection();
}

export function applyDataSaverRealtimePreference() {
    if (!getCurrentUser()) return;
    if (isDataSaverEnabled()) unsubscribeFromChanges();
    else subscribeToChanges();
}

registerRealtimeModule({ subscribeToChanges, unsubscribeFromChanges, applyDataSaverRealtimePreference });
