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
let ringtonesModulePromise = null;
function loadRingtonesModule() {
    if (!ringtonesModulePromise) {
        ringtonesModulePromise = import('./ringtones.js');
    }
    return ringtonesModulePromise;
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
    getDmUnreadCounts,
    getActiveDmId,
} from '../state.js';
import { showToast, showAppAlert } from '../utils/helpers.js';
import { isDataSaverEnabled } from './theme.js';
import {
    invalidateDmCaches,
    queueRealtimeTimelineUpdate,
    markRealtimeForyouNewArrival,
    activateDisplayedPostIndex,
    registerDisplayedPostElement,
    unregisterDisplayedPostElement,
} from './cache.js';
// DM の表示反映はその会話を開いているときだけ行うため、
// 開いていない間は読み込まない。開いているかの判定は dm.js 側でも行う。
const appendRealtimeDmMessage = async (dmId, message, sender = null) => {
    if (!message?.id) return;
    if (String(getActiveDmId() || '') !== String(dmId || '')) return;
    if (window.location.hash !== `#dm/${encodeURIComponent(String(dmId))}`) return;
    const module = await import('./dm.js');
    return module.appendRealtimeDmMessage(dmId, message, sender);
};
const updateRealtimeDmMessage = async (dmId, message) => {
    if (!message?.id) return;
    if (window.location.hash !== `#dm/${encodeURIComponent(String(dmId))}`) return;
    const module = await import('./dm.js');
    return module.updateRealtimeDmMessage(dmId, message);
};
// 一覧が表示中なら、届いたメッセージでプレビューを更新する。
// 暗号化メッセージは復号できた本文を出し、できなければ到着文言のままにする。
const updateDmListPreview = async (dmId, message, currentUserId) => {
    if (!message?.id || dmId == null) return;
    const preview = document.querySelector(
        `.dm-list-item[data-dm-id="${CSS.escape(String(dmId))}"] .dm-list-item-preview`,
    );
    if (!preview) return;
    let text = typeof message.content === 'string' ? message.content : '';
    if (message.e2e && typeof message.e2e === 'object') {
        const { dmE2EDecryptMessage } = await import('./dmCrypto.js');
        text = await dmE2EDecryptMessage(dmId, message, currentUserId).catch(() => null) || '';
    }
    const normalized = String(text).replace(/\s+/g, ' ').trim();
    preview.textContent = normalized || t('dm.new_message_received');
};
import { updateNavAndSidebars } from './sidebar.js';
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

const visiblePostIds = new Set();
const pinnedPostIds = new Set();
let postVisibilityObserver = null;
let postDomObserver = null;
let postSubscriptionTimer = null;

function sendPostSubscriptions() {
    if (!getCurrentUser()) return;
    sendRealtimeJson({ type: 'posts:subscribe', post_ids: [...visiblePostIds, ...pinnedPostIds].slice(0, 300) });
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
    postVisibilityObserver = new IntersectionObserver((entries) => {
        let changed = false;
        for (const entry of entries) {
            const postId = Number(entry.target?.dataset?.postId);
            if (!Number.isInteger(postId) || postId <= 0) continue;
            if (entry.isIntersecting) {
                if (!visiblePostIds.has(postId)) {
                    visiblePostIds.add(postId);
                    changed = true;
                }
            } else if (visiblePostIds.delete(postId)) {
                changed = true;
            }
        }
        if (changed) schedulePostSubscriptionUpdate();
    });
    activateDisplayedPostIndex();
    const observePostElement = (element) => {
        if (element?.dataset?.postId) {
            postVisibilityObserver.observe(element);
            registerDisplayedPostElement(element);
        }
    };
    document.querySelectorAll('.post[data-post-id]').forEach(observePostElement);
    postDomObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            mutation.addedNodes.forEach((node) => {
                if (node.nodeType !== 1) return;
                if (node.matches?.('.post[data-post-id]')) observePostElement(node);
                node.querySelectorAll?.('.post[data-post-id]').forEach(observePostElement);
            });
            mutation.removedNodes.forEach((node) => {
                if (node.nodeType !== 1) return;
                const removed = [];
                if (node.matches?.('.post[data-post-id]')) removed.push(node);
                node.querySelectorAll?.('.post[data-post-id]').forEach((element) => removed.push(element));
                let changed = false;
                for (const element of removed) {
                    postVisibilityObserver.unobserve(element);
                    unregisterDisplayedPostElement(element);
                    const postId = Number(element.dataset.postId);
                    if (Number.isInteger(postId) && visiblePostIds.delete(postId)) changed = true;
                }
                if (changed) schedulePostSubscriptionUpdate();
            });
        }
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
        wasKnown = Array.isArray(user.notice)
            ? user.notice.some((entry) => Number(entry.id) === notificationId)
            : toastedNotificationIds.has(notificationId);
        if (Array.isArray(user.notice) && !wasKnown) {
            user.notice.unshift(normalized);
            changed = true;
        }
    }
    if (normalized && !wasKnown && !window.location.hash.startsWith('#notifications')) {
        const notificationId = Number(normalized.id);
        if (Number.isInteger(notificationId)) {
            toastedNotificationIds.add(notificationId);
            if (toastedNotificationIds.size > 200) {
                toastedNotificationIds.delete(toastedNotificationIds.values().next().value);
            }
        }
        const preview = typeof normalized.targetPost?.content === 'string'
            ? normalized.targetPost.content.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
            : '';
        if (normalized.type === 'dm_call' || normalized.type === 'group_call') {
            const targetId = normalized.target?.kind === 'dm' || normalized.target?.kind === 'stage' ? normalized.target.id : null;
            const callKind = normalized.target?.kind === 'stage' ? 'stage' : 'dm';
            const callHash = targetId != null ? `#call/${callKind}/${encodeURIComponent(String(targetId))}` : null;
            if (callHash && window.location.hash !== callHash) {
                const joinCall = () => {
                    void loadCallsModule()
                        .then((module) => module.openCall(callKind, targetId, { requireActive: true, autoJoin: true }))
                        .catch((error) => showAppAlert(error.message));
                };
                const stopRingtone = () => {
                    void loadRingtonesModule()
                        .then((module) => module.stopRingtone())
                        .catch(() => {});
                };
                void loadRingtonesModule()
                    .then((module) => module.playRingtone(getCurrentUser()?.settings?.ringtone))
                    .catch(() => {});
                showToast(null, {
                    title: notifications.getNotificationDisplayText(normalized),
                    duration: 45000,
                    actions: [
                        { label: t('call.answer'), primary: true, onClick: joinCall },
                        {
                            label: t('call.decline'),
                            onClick: () => { void notifications.markNotificationItemAsReadSilently(notificationId); },
                        },
                    ],
                    onInteract: () => { void notifications.markNotificationItemAsReadSilently(notificationId); },
                    onClick: joinCall,
                    onDismiss: stopRingtone,
                });
            } else if (!callHash) {
                showToast(null, {
                    title: notifications.getNotificationDisplayText(normalized),
                    body: preview || undefined,
                    onInteract: () => { void notifications.markNotificationItemAsReadSilently(notificationId); },
                    onClick: () => {
                        window.location.hash = notifications.getNotificationTargetHash(normalized);
                    },
                });
            }
        } else {
            showToast(null, {
                title: notifications.getNotificationDisplayText(normalized),
                body: preview || undefined,
                onInteract: () => { void notifications.markNotificationItemAsReadSilently(notificationId); },
                onClick: () => {
                    window.location.hash = notifications.getNotificationTargetHash(normalized);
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
        void loadPostsModule()
            .then((module) => module.refreshDisplayedPost?.(event.post_id))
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

    if (event.type === 'dm_message') {
        if (Number(event.message?.userid) === Number(user.id)) return;
        invalidateDmCaches(event.dm_id);
        void updateDmListPreview(event.dm_id, event.message, user.id);
        void appendRealtimeDmMessage(
            event.dm_id,
            event.message,
            event.sender || null,
        );
        return;
    }

    if (event.type === 'dm_message_edited') {
        invalidateDmCaches(event.dm_id);
        void updateRealtimeDmMessage(event.dm_id, event.message);
        return;
    }

    if (event.type === 'dm_unread_count') {
        invalidateDmCaches(
            event.dm_id !== undefined && event.dm_id !== null ? event.dm_id : null,
        );
        let changed = false;
        if (event.dm_id !== undefined && event.dm_id !== null) {
            const key = String(event.dm_id);
            const newCount = String(getActiveDmId() || '') === key
                ? 0
                : Number(event.unread_count || 0);
            const prevCount = getDmUnreadCounts().get(key) || 0;
            changed = prevCount !== newCount;
            getDmUnreadCounts().set(key, newCount);
            const prevTotal = Number(user.unreadDmTotal || 0);
            user.unreadDmTotal = Math.max(0, prevTotal - prevCount + newCount);

            const listItem = document.querySelector(
                `.dm-list-item[data-dm-id="${CSS.escape(key)}"]`,
            );
            if (listItem) {
                if (newCount > 0) {
                    listItem.classList.add('is-unread');
                } else {
                    listItem.classList.remove('is-unread');
                }
                const avatarWrap = listItem.querySelector('.dm-list-item-avatar-wrap');
                if (avatarWrap) {
                    let avatarBadge = avatarWrap.querySelector('.dm-avatar-unread-badge');
                    if (newCount > 0) {
                        if (!avatarBadge) {
                            avatarBadge = document.createElement('span');
                            avatarBadge.className = 'dm-avatar-unread-badge';
                            avatarWrap.appendChild(avatarBadge);
                        }
                        avatarBadge.textContent = String(newCount);
                    } else if (avatarBadge) {
                        avatarBadge.remove();
                    }
                }
            }
        } else {
            const nextTotal = Number(event.unread_count || 0);
            changed = Number(user.unreadDmTotal || 0) !== nextTotal;
            user.unreadDmTotal = nextTotal;
        }
        markRealtimeSummaryFresh();
        if (changed) void updateNavAndSidebars();
        return;
    }

    if (event.type === 'dm_read') {
        const eventDmId = String(event.dm_id);
        const activeDmId = getActiveDmId();
        if (activeDmId && String(activeDmId) === eventDmId) {
            const sentContainers = document.querySelectorAll('.dm-message-container.sent');
            sentContainers.forEach((container) => {
                const meta = container.querySelector('.dm-message-meta');
                if (meta) {
                    let readStatus = meta.querySelector('.dm-message-read-status');
                    if (!readStatus) {
                        readStatus = document.createElement('span');
                        readStatus.className = 'dm-message-read-status';
                        const timeEl = meta.querySelector('.dm-message-time');
                        if (timeEl) {
                            meta.insertBefore(readStatus, timeEl);
                        } else {
                            meta.appendChild(readStatus);
                        }
                    }
                    readStatus.textContent = t('dm.read_status');
                }
            });
        }
        return;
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
