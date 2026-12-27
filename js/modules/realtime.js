import { postTextWithoutUrlAttachments } from '../utils/urlAttachment.js';
import { postEditEchoes } from './postEditEcho.js';
// The call stack (callsCore) is only needed while a call is active. Call
// events are always consumed by the call handler (events for rooms without
// an open call panel are dropped there), so dispatch can safely go through
// a lazy import: the first call event loads the stack, later events reuse
// the same promise and therefore stay in arrival order.
let callsModulePromise = null;
function loadCallsModule() {
    if (!callsModulePromise) {
        callsModulePromise = import('./calls.js');
    }
    return callsModulePromise;
}
function dispatchCallEvent(event) {
    void loadCallsModule()
        .then((module) => module.handleCallEvent(event))
        .catch(() => {});
}
function notifyCallConnectionClosed() {
    if (!callsModulePromise) return;
    void callsModulePromise
        .then((module) => module.callConnectionClosed())
        .catch(() => {});
}
function notifyCallConnectionInterrupted() {
    if (!callsModulePromise) return;
    void callsModulePromise
        .then((module) => module.callConnectionInterrupted?.())
        .catch(() => {});
}
function notifyCallConnectionRestored() {
    if (!callsModulePromise) return;
    void callsModulePromise
        .then((module) => module.callConnectionRestored?.())
        .catch(() => {});
}
// posts.js と timelineScreen.js は realtime.js を経由する循環参照になるため、
// 呼び出し時点の遅延 import で解決する（通話スタックと同じ方式）。
let postsModulePromise = null;
function loadPostsModule() {
    if (!postsModulePromise) {
        postsModulePromise = import('./posts.js');
    }
    return postsModulePromise;
}
let timelineScreenModulePromise = null;
function loadTimelineScreenModule() {
    if (!timelineScreenModulePromise) {
        timelineScreenModulePromise = import('../screens/timelineScreen.js');
    }
    return timelineScreenModulePromise;
}
let postDetailScreenModulePromise = null;
function loadPostDetailScreenModule() {
    if (!postDetailScreenModulePromise) {
        postDetailScreenModulePromise = import('../screens/postDetailScreen.js');
    }
    return postDetailScreenModulePromise;
}
let postActivityScreenModulePromise = null;
function loadPostActivityScreenModule() {
    if (!postActivityScreenModulePromise) {
        postActivityScreenModulePromise = import('../screens/postActivityScreen.js');
    }
    return postActivityScreenModulePromise;
}
// 切断を挟んだ再接続かどうか。明示的な停止では復帰扱いにしない。
let realtimeInterrupted = false;
let presenceActivityDirty = false;
let presenceActivityTimer = null;
let presenceListenersBound = false;
const markPresenceActivity = () => { presenceActivityDirty = true; };
const toastedNotificationIds = new Set();
import { t } from './i18n.js';

import { trackRealtimeUsage } from './networkUsage.js';
import { applyDmUnreadEvent } from './dmUnread.js';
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
    getRealtimeSummaryFreshTimer,
    setRealtimeSummaryFreshTimer,
} from '../state.js';
import { showToast, showAppAlert } from '../utils/helpers.js';
import { tryOpenQuickSpaceDetail } from './quickspaceBridge.js';
import { isDataSaverEnabled } from './theme.js';
import {
    invalidateDmCaches,
    queueRealtimeTimelineUpdate,
    markRealtimeForyouNewArrival,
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
        node.querySelectorAll(postSelector).forEach(visit);
    };
    document.querySelectorAll(postSelector).forEach(observePostElement);
    postDomObserver = new MutationObserver((mutations) => {
        let changed = false;
        const removePostElement = (element) => {
            if (document.body.contains(element) || !observed.delete(element)) return;
            postVisibilityObserver.unobserve(element);
            unregisterDisplayedPostElement(element);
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

export function markRealtimeSummaryFresh() {
    const user = getCurrentUser();
    if (!user) return;
    user.nav_summary_fetched_recently = true;
    if (getRealtimeSummaryFreshTimer()) {
        clearTimeout(getRealtimeSummaryFreshTimer());
    }
    setRealtimeSummaryFreshTimer(
        setTimeout(() => {
            if (getCurrentUser()) {
                getCurrentUser().nav_summary_fetched_recently = false;
            }
        }, 10000),
    );
}

export async function refreshNavSummaryFallback() {
    const user = getCurrentUser();
    if (!user) return;
    let summary = null;
    try {
        summary = await globalThis.NyaitterClientInstance.ui.getSummary();
    } catch {
        return;
    }
    if (!summary || !getCurrentUser()) return;
    getCurrentUser().notification_unread_count = Number(
        summary.notification_unread_count || 0,
    );
    getCurrentUser().unreadDmTotal = Number(summary.dm_unread_count || 0);
    markRealtimeSummaryFresh();
    await updateNavAndSidebars();
}

export function clearRealtimeTimers() {
    if (getRealtimeReconnectTimer()) {
        clearTimeout(getRealtimeReconnectTimer());
    }
    if (getRealtimePingTimer()) {
        clearInterval(getRealtimePingTimer());
    }
    setRealtimeReconnectTimer(null);
    setRealtimePingTimer(null);
}

export function stopRealtimeConnection() {
    guestRealtime = false;
    realtimeInterrupted = false;
    notifyCallConnectionClosed();
    void import('./mcs/call/incomingCall.js').then(module => module.dismissIncomingCall());
    setRealtimeShouldReconnect(false);
    clearRealtimeTimers();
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
    if (isDataSaverEnabled()) return;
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
    setRealtimeReconnectTimer(
        setTimeout(() => {
            setRealtimeReconnectTimer(null);
            connectRealtimeSocket(guestRealtime);
        }, delay),
    );
}

// 通知の表示まわりは通知が届くまで不要なため、最初の通知で読み込む。
// 読み込み中に届いた通知と未読数の更新は到着順に処理し、順序を入れ替えない。
let notificationsModule = null;
let notificationsModulePromise = null;
let notificationEventChain = null;
function loadNotificationsModule() {
    if (!notificationsModulePromise) {
        notificationsModulePromise = import('./notifications.js').then(
            (module) => {
                notificationsModule = module;
                return module;
            },
            (error) => {
                notificationsModulePromise = null;
                throw error;
            },
        );
    }
    return notificationsModulePromise;
}
function enqueueNotificationEvent(run, runOnLoadFailure = false) {
    const base = notificationEventChain || loadNotificationsModule();
    const chain = base
        .then(
            () => run(notificationsModule),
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
        const inList = Array.isArray(user.notice) && user.notice.some(entry => Number(entry.id) === notificationId);
        wasKnown = inList || toastedNotificationIds.has(`${user.id}:${notificationId}`);
        if (Array.isArray(user.notice) && !inList) {
            user.notice.unshift(normalized);
            changed = true;
        }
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
        event.unread_count || user.notification_unread_count || 0,
    );
    if (Number(user.notification_unread_count || 0) !== nextUnreadCount) {
        user.notification_unread_count = nextUnreadCount;
        changed = true;
    }
    markRealtimeSummaryFresh();
    if (changed) void updateNavAndSidebars();
}

function handleNotificationUnreadCountEvent(event, user) {
    // 切替前に積まれた未読数は、切替先の利用者には入れない。
    if (Number(user?.id) !== Number(getCurrentUser()?.id)) return;
    const nextUnreadCount = Number(event.unread_count || 0);
    const changed = Number(user.notification_unread_count || 0) !== nextUnreadCount;
    user.notification_unread_count = nextUnreadCount;
    markRealtimeSummaryFresh();
    if (changed) void updateNavAndSidebars();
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
        if (notificationsModule && !notificationEventChain) {
            handleNotificationNewEvent(event, user, notificationsModule);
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
        void loadPostDetailScreenModule()
            .then((module) => module.handleRealtimePostReply?.(event))
            .catch(() => {});
        return;
    }

    if (event.type === 'timeline_new') {
        if (event.stream === 'foryou' && Number(event.author_id) !== Number(user.id)) {
            markRealtimeForyouNewArrival(Number(event.author_id));
            void loadTimelineScreenModule()
                .then((module) => module.handleRealtimeForyouSignal?.())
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
        invalidateDmCaches(event.dm_id ?? null);
        emitDmEvent(event);
        markRealtimeSummaryFresh();
        if (changed) void updateNavAndSidebars();
    } else if (['dm_message', 'dm_message_edited', 'dm_message_deleted'].includes(event.type)) {
        invalidateDmCaches(event.dm_id);
        emitDmEvent(event);
    } else if (['dm_typing', 'dm_message_reaction', 'dm_read'].includes(event.type)) {
        emitDmEvent(event);
    }

}

export function connectRealtimeSocket(guestMode = guestRealtime) {
    if (isDataSaverEnabled()) {
        stopRealtimeConnection();
        return;
    }
    if (!getRealtimeShouldReconnect() || (!getCurrentUser() && !guestMode)) return;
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
    const socket = new WebSocket(apiWebSocketUrl('/realtime'));
    trackRealtimeUsage(socket);
    setRealtimeChannel(socket);
    setRealtimeAuthKey(authKey);

    socket.onopen = () => {
        if (getRealtimeChannel() !== socket) return;
        setRealtimeReconnectAttempts(0);
        if (realtimeInterrupted) {
            realtimeInterrupted = false;
            notifyCallConnectionRestored();
            if (!guestMode) emitDmEvent({ type: 'dm_reconnected' });
        }
        if (!guestMode) {
            void refreshNavSummaryFallback();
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
        try {
            handleRealtimeEvent(JSON.parse(message.data));
        } catch (_) {}
    };

    socket.onerror = () => {};

    socket.onclose = () => {
        if (getRealtimeChannel() !== socket) return;
        realtimeInterrupted = true;
        notifyCallConnectionInterrupted();
        setRealtimeChannel(null);
        setRealtimeAuthKey(null);
        if (getRealtimePingTimer()) clearInterval(getRealtimePingTimer());
        setRealtimePingTimer(null);
        if (presenceActivityTimer) clearInterval(presenceActivityTimer);
        presenceActivityTimer = null;
        if (!isDataSaverEnabled()) {
            if (!guestMode) refreshNavSummaryFallback();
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

export function subscribeToChanges() {
    if (isDataSaverEnabled()) {
        stopRealtimeConnection();
        return;
    }
    setRealtimeShouldReconnect(true);
    connectRealtimeSocket();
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
