import { DOM } from '../dom.js';
import { t } from '../modules/i18n.js';

import {
    getCurrentUser,
    getPostLoadObserver,
    setPostLoadObserver,
} from '../state.js';
import { normalizeStructuredNotification, appendNotificationDisplay, getNotificationTypeIcon, markNotificationItemAsRead, deleteNotificationItem } from '../modules/notifications.js';
import { updateNavAndSidebars } from '../modules/sidebar.js';
import { createViewportObserver } from '../utils/viewport.js';
import { getNotificationsPerPage, setupTimelinePullToRefresh } from '../modules/theme.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import { showLoading, showAppAlert, showAppConfirm, escapeHTML } from '../utils/helpers.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { ICONS } from '../icons.js';
import { createUserInvitePicker } from '../modules/userInvite.js';
import { trackModalOpen, trackModalClose } from '../modules/modalHistory.js';
import '../iconsExtra.js';

const NOTIFICATION_FILTER_TYPE_GROUPS = [
    { id: 'like', types: ['like'] },
    { id: 'reply', types: ['reply'] },
    { id: 'repost', types: ['repost'] },
    { id: 'quote', types: ['quote'] },
    { id: 'mention', types: ['mention'] },
    { id: 'follow', types: ['follow'] },
    { id: 'star', types: ['star'] },
    { id: 'post', types: ['post'] },
    { id: 'dm', types: ['dm_invite', 'dm_removed', 'dm_host_transfer', 'dm_call'] },
    { id: 'group', types: ['group_invite', 'group_join_request', 'group_announcement', 'group_call', 'stage_invite'] },
];

let notificationFilter = { typeIds: new Set(), users: [] };
let disposeNotificationView = null;

function isNotificationFilterActive() {
    return notificationFilter.typeIds.size > 0 || notificationFilter.users.length > 0;
}

let groupNotifications = false;

function buildNotificationListParams(limit, offset, cursor = null) {
    // offset は cursor 付きでも一緒に送る。サーバーは cursor があるとき
    // offset を無視するため、古い SDK が cursor を落としても offset で辿れる。
    const params = cursor ? { limit, offset, cursor } : { limit, offset };
    if (groupNotifications) params.grouped = true;
    const types = NOTIFICATION_FILTER_TYPE_GROUPS
        .filter((group) => notificationFilter.typeIds.has(group.id))
        .flatMap((group) => group.types);
    if (types.length) params.types = types;
    if (notificationFilter.users.length) {
        params.fromUserIds = notificationFilter.users.map((user) => Number(user.id));
    }
    return params;
}


export async function showNotificationsScreen(showScreenFn = null) {
    disposeNotificationView?.();
    const user = getCurrentUser();
    if (!user) {
        DOM.pageHeaderMain.innerHTML = `<h2 id="page-title">${t('notifications.title')}</h2>`;
        showScreenCompat('notifications-screen', showScreenFn);
        renderLoggedOut();
        showLoading(false);
        return;
    }

    renderHeader();

    showScreenCompat('notifications-screen', showScreenFn);

    const screenContext = getActiveScreenContext();
    const controller = new AbortController();
    const { signal } = controller;
    const isCurrent = () => !signal.aborted && getCurrentUser() === user;
    let observer = null;
    const dispose = () => {
        controller.abort();
        observer?.disconnect();
        if (getPostLoadObserver() === observer) setPostLoadObserver(null);
        unregisterCleanup?.();
        if (disposeNotificationView === dispose) disposeNotificationView = null;
    };
    const unregisterCleanup = screenContext?.addCleanup(dispose);
    disposeNotificationView = dispose;
    document.addEventListener('current-user-change', () => {
        if (!isCurrent()) dispose();
    }, { signal });

    if (getPostLoadObserver()) {
        getPostLoadObserver().disconnect();
        setPostLoadObserver(null);
    }
    const contentDiv = DOM.notificationsContent;
    contentDiv.classList.add('nui-list', 'nui-list--flush');
    contentDiv.setAttribute('data-nui', 'list');

    setupTimelinePullToRefresh(async (context) => {
        if (context?.type !== 'notifications') return;
        await showNotificationsScreen(showScreenFn);
    });

    document
        .getElementById('mark-all-read-btn')
        ?.addEventListener('click', async () => {
            if (!isCurrent() || !(await showAppConfirm(t('notifications.mark_all_confirm')))) return;
            if (!isCurrent()) return;

            showLoading(true);
            try {
                const data = await globalThis.NyaitterClientInstance.notifications.markAllAsClicked();
                if (!isCurrent()) return;

                if (user.notice) {
                    user.notice.forEach((n) => {
                        n.read = true;
                        n.clicked = true;
                    });
                }
                user.notification_unread_count = Number(
                    data?.notification_unread_count || 0,
                );
                await showNotificationsScreen(showScreenFn);
                await updateNavAndSidebars();
            } catch (e) {
                if (isCurrent()) {
                    console.error('すべて既読処理でエラー:', e);
                    showAppAlert(t('notifications.error'));
                }
            } finally {
                if (isCurrent()) showLoading(false);
            }
        }, { signal });

    document.getElementById('notification-group-btn')?.addEventListener('click', () => {
        groupNotifications = !groupNotifications;
        void showNotificationsScreen(showScreenFn);
    }, { signal });

    document
        .getElementById('notification-filter-btn')
        ?.addEventListener('click', () => {
            openNotificationFilterModal(screenContext, showScreenFn);
        }, { signal });

    try {
        const pageSize = getNotificationsPerPage();
        let offset = 0;
        let hasMore = true;
        let loading = false;
        let waitingForRetry = false;
        let resumePending = false;
        let firstPageLoaded = false;
        let notificationCursor = null;
        let cursorSupported = true;
        const renderedIds = new Set();
        const trigger = document.createElement('div');
        trigger.className = 'load-more-trigger';
        trigger.tabIndex = -1;
        contentDiv.replaceChildren(trigger);

        const fetchPage = async (pageOffset) => {
            const params = cursorSupported && notificationCursor
                ? buildNotificationListParams(pageSize, pageOffset, notificationCursor)
                : buildNotificationListParams(pageSize, pageOffset);
            let payload;
            try {
                payload = await globalThis.NyaitterClientInstance.notifications
                    .list(params, { signal });
            } catch (error) {
                // カーソルに対応していない構成では 400 が返るため、この画面では offset へ戻す。
                if (params.cursor && Number(error?.status) === 400) {
                    cursorSupported = false;
                    notificationCursor = null;
                    payload = await globalThis.NyaitterClientInstance.notifications
                        .list(buildNotificationListParams(pageSize, pageOffset), { signal });
                } else {
                    throw error;
                }
            }
            if (!Array.isArray(payload?.notifications)) throw new Error(t('notifview.load_failed'));
            return payload;
        };

        const markListOpened = async () => {
            try {
                const data = await globalThis.NyaitterClientInstance.notifications.markAllAsRead({ signal });
                if (!isCurrent()) return;
                (user.notice || []).forEach((notification) => { notification.read = true; });
                user.notification_unread_count = Number(data?.notification_unread_count || 0);
                user.nav_summary_fetched_recently = false;
                void updateNavAndSidebars();
            } catch (error) {
                if (isCurrent()) console.error('通知一覧表示後の既読化に失敗しました:', error);
            }
        };

        const loadPage = async ({ retry = false } = {}) => {
            if (!isCurrent() || loading || !hasMore || (waitingForRetry && !retry)) return;

            loading = true;
            waitingForRetry = false;
            if (trigger.contains(document.activeElement) && document.activeElement !== trigger) {
                trigger.focus({ preventScroll: true });
            }
            trigger.setAttribute('aria-busy', 'true');
            renderLoading(trigger);
            try {
                const payload = await fetchPage(offset);
                if (!isCurrent()) return;
                const notifications = payload.notifications.map(normalizeStructuredNotification).filter(Boolean);
                const currentNotifications = offset === 0 || !Array.isArray(user.notice) ? [] : user.notice;
                const knownIds = new Set(currentNotifications.map((notification) => String(notification.id)));
                const fragment = document.createDocumentFragment();
                for (const notification of notifications) {
                    const id = String(notification.id);
                    if (!knownIds.has(id)) {
                        knownIds.add(id);
                        currentNotifications.push(notification);
                    }
                    if (!renderedIds.has(id)) {
                        renderedIds.add(id);
                        fragment.append(createNotificationElement(notification));
                    }
                }
                user.notice = currentNotifications;
                user.notification_unread_count = Number(payload.notification_unread_count || 0);
                user.nav_summary_fetched_recently = false;

                contentDiv.insertBefore(fragment, trigger);
                offset += notifications.reduce((count, notice) => count + (notice.groupIds?.length || 1), 0);
                if (!firstPageLoaded) {
                    firstPageLoaded = true;
                    void markListOpened();
                }

                notificationCursor = typeof payload?.next_cursor === 'string' && payload.next_cursor
                    ? payload.next_cursor
                    : null;
                hasMore = typeof payload?.has_more === 'boolean'
                    ? payload.has_more
                    : payload.notifications.length >= pageSize;
                if (!hasMore) {
                    renderEmptyState(trigger, renderedIds.size > 0);
                    observer?.disconnect();
                } else {
                    trigger.textContent = '';
                    requestAnimationFrame(() => {
                        if (!isCurrent() || waitingForRetry) return;
                        const rect = trigger.getBoundingClientRect();
                        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
                        if (rect.top <= vh + 300 && rect.bottom >= -300) void loadPage();
                    });
                }
            } catch (error) {
                if (!isCurrent()) return;
                console.error('通知の取得に失敗しました:', error);
                waitingForRetry = true;
                renderLoadError(trigger, renderedIds.size > 0, () => void loadPage({ retry: true }));
            } finally {
                loading = false;
                const resume = resumePending;
                resumePending = false;
                if (isCurrent()) {
                    trigger.removeAttribute('aria-busy');
                    if (waitingForRetry && resume) recover();
                }
            }
        };

        const recover = () => {
            if (!navigator.onLine || document.visibilityState !== 'visible') return;
            if (loading) resumePending = true;
            else if (waitingForRetry) void loadPage({ retry: true });
        };
        window.addEventListener('online', recover, { signal });
        window.addEventListener('pageshow', (event) => { if (event.persisted) recover(); }, { signal });
        document.addEventListener('visibilitychange', recover, { signal });

        observer = createViewportObserver((entries) => {
            if (entries[0]?.isIntersecting) void loadPage();
        }, { rootMargin: '240px' });
        setPostLoadObserver(observer);
        observer.observe(trigger);
        await loadPage();
    } catch (e) {
        console.error('通知画面エラー:', e);
        if (isCurrent()) renderError(contentDiv);
    } finally {
        if (isCurrent()) showLoading(false);
    }
}

export function renderHeader() {
    DOM.pageHeaderMain.innerHTML = `
        <div class="header-with-action-button">
            <h2 id="page-title">${t('nav.notifications')}</h2>
            <div class="notifications-header-actions">
                <button type="button" id="notification-group-btn" class="notification-filter-btn${groupNotifications ? ' is-active' : ''}" aria-pressed="${groupNotifications}" aria-label="${t('wave2.group_notifications')}" title="${t('wave2.group_notifications')}">${ICONS.group}</button>
                <button type="button" id="notification-filter-btn" class="notification-filter-btn${isNotificationFilterActive() ? ' is-active' : ''}" aria-label="${t('notifview.filter')}" title="${t('notifview.filter')}">${ICONS.filter}</button>
                <button type="button" id="mark-all-read-btn" class="notification-mark-all-read-btn" aria-label="${t('notifview.mark_all_read')}" title="${t('notifview.mark_all_read')}">${ICONS.check_double}</button>
            </div>
        </div>`;
}

function openNotificationFilterModal(screenContext, showScreenFn) {
    if (document.querySelector('.notification-filter-overlay')) return;
    const modal = document.createElement('div');
    modal.className = 'modal-overlay nui-modal-backdrop notification-filter-overlay';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'notification-filter-title');
    modal.innerHTML = `
    <section class="modal-content nui-modal notification-filter-modal" data-nui="modal" style="width: min(416px, calc(100% - 2rem));">
        <header class="notification-filter-heading">
            <h2 id="notification-filter-title" class="nui-modal-title">${t('notifview.filter')}</h2>
            <button type="button" class="notification-filter-close" aria-label="${t('common.close')}">×</button>
        </header>
        <div class="notification-filter-body">
            <fieldset class="notification-filter-fieldset">
                <legend>${t('notifview.filter_types')}</legend>
                <div class="notification-filter-types">
                    ${NOTIFICATION_FILTER_TYPE_GROUPS.map((group) => `
                    <label class="notification-filter-type">
                        <input type="checkbox" value="${group.id}"${notificationFilter.typeIds.has(group.id) ? ' checked' : ''}>
                        <span>${t(`notifview.type_${group.id}`)}</span>
                    </label>`).join('')}
                </div>
            </fieldset>
            <fieldset class="notification-filter-fieldset">
                <legend>${t('notifview.filter_users')}</legend>
                <div class="user-invite-form">
                    <input type="search" class="nui-input" autocomplete="off" placeholder="${t('notifview.user_search_placeholder')}" data-nf-user-input>
                    <div class="user-invite-suggestions" role="listbox" data-nf-suggestions></div>
                    <div class="user-invite-selected" aria-live="polite" data-nf-selected></div>
                </div>
            </fieldset>
        </div>
        <footer class="notification-filter-actions">
            <button type="button" class="nui-button-secondary" data-nf-clear>${t('notifview.filter_clear')}</button>
            <button type="button" class="nui-button-secondary" data-nf-cancel>${t('common.cancel')}</button>
            <button type="button" class="nui-button settings-primary-button" data-nf-apply>${t('notifview.filter_apply')}</button>
        </footer>
    </section>`;

    const picker = createUserInvitePicker({
        input: modal.querySelector('[data-nf-user-input]'),
        suggestions: modal.querySelector('[data-nf-suggestions]'),
        selected: modal.querySelector('[data-nf-selected]'),
        signal: screenContext?.signal,
        initialUsers: notificationFilter.users,
        emptyText: '',
    });

    const previousOverflow = document.body.style.overflow;
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKeyDown, true);
        document.body.style.overflow = previousOverflow;
        trackModalClose('notification-filter');
        modal.remove();
    };
    const onKeyDown = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close();
        }
    };
    document.addEventListener('keydown', onKeyDown, true);
    modal.querySelector('.notification-filter-close').addEventListener('click', close);
    modal.querySelector('[data-nf-cancel]').addEventListener('click', close);
    modal.addEventListener('click', (event) => {
        if (event.target === modal) close();
    });
    modal.querySelector('[data-nf-clear]').addEventListener('click', () => {
        modal.querySelectorAll('.notification-filter-type input[type="checkbox"]').forEach((input) => {
            input.checked = false;
        });
        picker.clear();
    });
    modal.querySelector('[data-nf-apply]').addEventListener('click', () => {
        const typeIds = new Set(
            [...modal.querySelectorAll('.notification-filter-type input[type="checkbox"]:checked')]
                .map((input) => input.value),
        );
        notificationFilter = { typeIds, users: picker.users };
        close();
        void showNotificationsScreen(showScreenFn);
    });
    screenContext?.addCleanup(() => {
        document.removeEventListener('keydown', onKeyDown, true);
        document.body.style.overflow = previousOverflow;
        modal.remove();
    });

    document.body.append(modal);
    document.body.style.overflow = 'hidden';
    trackModalOpen('notification-filter', close);
}

export function renderLoggedOut() {
    if (DOM.notificationsContent) {
        DOM.notificationsContent.innerHTML = `<p class="notifications-empty-message nui-empty-text">${t('notifview.login_required')}</p>`;
    }
}

export function renderLoading(content) {
    if (content) content.innerHTML = `<div class="spinner" aria-label="${t('common.loading')}"></div>`;
}

export function createNotificationElement(notification) {
    const notice = document.createElement('div');
    notice.className = 'widget-item notification-item nui-list-item';
    if (!notification.clicked) notice.classList.add('notification-new');
    if (notification.clicked) notice.classList.add('notification-clicked');
    notice.dataset.notificationId = notification.id;
    notice.dataset.notificationClicked = String(notification.clicked);

    const readBg = document.createElement('div');
    readBg.className = 'notification-swipe-bg notification-swipe-bg-read';
    readBg.setAttribute('aria-hidden', 'true');
    readBg.innerHTML = ICONS.check;

    const deleteBg = document.createElement('div');
    deleteBg.className = 'notification-swipe-bg notification-swipe-bg-delete';
    deleteBg.setAttribute('aria-hidden', 'true');
    deleteBg.innerHTML = ICONS.trash;

    const main = document.createElement('div');
    main.className = 'notification-item-main';

    const avatar = createNotificationAvatar(notification);

    const content = document.createElement('div');
    content.className = 'notification-item-content nui-list-copy';
    appendNotificationDisplay(content, notification);
    if (notification.groupIds?.length > 1) {
        const count = document.createElement('span');
        count.textContent = t('wave2.notification_count', { count: notification.groupIds.length });
        content.append(count);
    }

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'notification-delete-btn nui-button-danger';
    deleteButton.textContent = '×';
    deleteButton.title = t('notifview.delete_title');
    deleteButton.setAttribute('aria-label', deleteButton.title);
    main.append(avatar, content, deleteButton);
    notice.append(readBg, deleteBg, main);
    bindNotificationSwipe(notice, main);
    return notice;
}

const NOTIFICATION_SWIPE_THRESHOLD = 72;

function bindNotificationSwipe(notice, main) {
    let gesture = null;
    let ignoreClickUntil = 0;
    let settleTimer;

    function endGesture(pointerId, release = null) {
        if (!gesture || pointerId !== gesture.id) return;
        const { axis, x, y } = gesture;
        gesture = null;
        if (!axis) return;
        ignoreClickUntil = performance.now() + 350;
        if (axis !== 'horizontal') return;
        notice.classList.remove('notification-swiping', 'notification-swipe-right', 'notification-swipe-left');
        main.classList.add('notification-item-settling');
        main.style.transform = '';
        settleTimer = setTimeout(() => main.classList.remove('notification-item-settling'), 250);
        if (!release || !main.isConnected) return;
        const dx = release.clientX - x;
        const dy = release.clientY - y;
        if (Math.abs(dx) <= Math.abs(dy)) return;
        const notificationId = notice.dataset.notificationId;
        if (dx >= NOTIFICATION_SWIPE_THRESHOLD) {
            void markNotificationItemAsRead(notificationId, notice);
        } else if (dx <= -NOTIFICATION_SWIPE_THRESHOLD) {
            void deleteNotificationItem(notificationId, notice);
        }
    }

    main.addEventListener('pointerdown', (event) => {
        if (!event.isPrimary) {
            if (event.pointerType === 'touch' && gesture?.type === 'touch') {
                endGesture(gesture.id);
            }
            return;
        }
        if (event.button !== 0 || (gesture && gesture.id !== event.pointerId)) return;
        endGesture(event.pointerId);
        ignoreClickUntil = 0;
        // 名前やバッジのリンクも通知行の一部。タップはリンクに届き、横移動したときだけ行が取る。
        const control = event.target.closest('button, a[href], input, select, textarea, [role="button"]');
        if (control && !control.matches('.notification-actor-link, .notification-badge-link')) return;
        clearTimeout(settleTimer);
        main.classList.remove('notification-item-settling');
        gesture = { id: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY, axis: null };
    });

    main.addEventListener('pointermove', (event) => {
        if (!gesture || event.pointerId !== gesture.id) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (!gesture.axis) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            gesture.axis = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
            if (gesture.axis === 'horizontal') {
                try {
                    main.setPointerCapture?.(event.pointerId);
                } catch (_) {}
                notice.classList.add('notification-swiping');
            }
        }
        if (gesture.axis !== 'horizontal') return;
        main.style.transform = `translateX(${dx}px)`;
        notice.classList.toggle('notification-swipe-right', dx > 0);
        notice.classList.toggle('notification-swipe-left', dx < 0);
    });

    main.addEventListener('pointerup', (event) => {
        endGesture(event.pointerId, event.button === 0 ? event : null);
    });
    main.addEventListener('pointercancel', (event) => endGesture(event.pointerId));
    main.addEventListener('lostpointercapture', (event) => {
        // タッチ開始要素から行へキャプチャを移すと、子要素の lostpointercapture が伝播する。
        // それで行自身のスワイプを取り消さない。
        if (event.target === main) endGesture(event.pointerId);
    });
    main.addEventListener('pointerleave', (event) => {
        if (!main.hasPointerCapture?.(event.pointerId)) endGesture(event.pointerId);
    });

    // スワイプ直後のポインタークリックだけを抑え、キーボード操作は通す。
    main.addEventListener('click', (event) => {
        if (event.detail === 0 || performance.now() > ignoreClickUntil) return;
        ignoreClickUntil = 0;
        event.stopPropagation();
        event.preventDefault();
    }, true);
}

function createNotificationAvatar(notification) {
    const wrap = document.createElement('div');
    wrap.className = 'notification-avatar-wrap';
    const from = notification.from && typeof notification.from === 'object'
        ? notification.from
        : null;
    const type = escapeHTML(String(notification.type || ''));
    const icon = getNotificationTypeIcon(notification.type);
    if (from && Number.isInteger(Number(from.id))) {
        wrap.innerHTML = `
            <img ${userAvatarAttributes(from)} class="notification-avatar" alt="">
            <span class="notification-type-badge" data-type="${type}">${icon}</span>
        `;
    } else {
        wrap.innerHTML = `<span class="notification-avatar notification-avatar-icon" data-type="${type}">${icon}</span>`;
    }
    return wrap;
}

export function renderEmptyState(trigger, hasNotifications) {
    if (trigger) {
        trigger.textContent = hasNotifications
            ? t('notifview.all_loaded')
            : isNotificationFilterActive()
              ? t('notifview.filter_empty')
              : t('notifview.empty');
    }
}

function renderLoadError(trigger, hasNotifications, retry) {
    const message = document.createElement('p');
    message.setAttribute('role', 'status');
    message.textContent = t(hasNotifications ? 'notifview.load_more_failed' : 'notifview.load_failed');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nui-button-secondary';
    button.textContent = t('common.retry');
    button.addEventListener('click', retry, { once: true });
    trigger.replaceChildren(message, button);
}

export function renderError(content) {
    if (content) content.innerHTML = `<p class="error-message">${t('notifview.load_failed')}</p>`;
}
