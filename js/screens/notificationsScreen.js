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
import { showLoading, showAppAlert, showAppConfirm, escapeHTML, getUserIconUrl } from '../utils/helpers.js';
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

function isNotificationFilterActive() {
    return notificationFilter.typeIds.size > 0 || notificationFilter.users.length > 0;
}

function buildNotificationListParams(limit, offset, cursor = null) {
    // offset は cursor 付きでも一緒に送る。サーバーは cursor があるとき
    // offset を無視するため、古い SDK が cursor を落としても offset で辿れる。
    const params = cursor ? { limit, offset, cursor } : { limit, offset };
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
    if (!getCurrentUser()) {
        DOM.pageHeaderMain.innerHTML = `<h2 id="page-title">${t('notifications.title')}</h2>`;
        showScreenCompat('notifications-screen', showScreenFn);
        renderLoggedOut();
        showLoading(false);
        return;
    }

    renderHeader();

    showScreenCompat('notifications-screen', showScreenFn);

    const screenContext = getActiveScreenContext();
    const signal = screenContext?.signal;

    if (getPostLoadObserver()) {
        getPostLoadObserver().disconnect();
        setPostLoadObserver(null);
    }
    const contentDiv = DOM.notificationsContent;
    contentDiv.classList.add('nui-list', 'nui-list--flush');
    contentDiv.setAttribute('data-nui', 'list');
    renderLoading(contentDiv);

    setupTimelinePullToRefresh(async (context) => {
        if (context?.type !== 'notifications') return;
        await showNotificationsScreen(showScreenFn);
    });

    document
        .getElementById('mark-all-read-btn')
        ?.addEventListener('click', async () => {
            if (!(await showAppConfirm(t('notifications.mark_all_confirm')))) return;

            showLoading(true);
            try {
                const data = await globalThis.NyaitterClientInstance.notifications.markAllAsClicked();

                if (getCurrentUser().notice) {
                    getCurrentUser().notice.forEach((n) => {
                        n.read = true;
                        n.clicked = true;
                    });
                }
                getCurrentUser().notification_unread_count = Number(
                    data?.notification_unread_count || 0,
                );
                await showNotificationsScreen(showScreenFn);
                await updateNavAndSidebars();
            } catch (e) {
                console.error('すべて既読処理でエラー:', e);
                showAppAlert(t('notifications.error'));
            } finally {
                showLoading(false);
            }
        });

    document
        .getElementById('notification-filter-btn')
        ?.addEventListener('click', () => {
            openNotificationFilterModal(screenContext, showScreenFn);
        });

    try {
        const NOTIFICATIONS_PER_PAGE = getNotificationsPerPage();
        let notificationOffset = 0;
        let notificationCursor = null;
        let cursorSupported = true;
        let hasMoreNotifications = true;
        let isLoadingMoreNotifications = false;
        const renderedNotificationIds = new Set();
        const trigger = document.createElement('div');
        trigger.className = 'load-more-trigger';
        contentDiv.innerHTML = '';
        contentDiv.appendChild(trigger);

        const appendNotifications = (notifications) => {
            const fragment = document.createDocumentFragment();
            notifications.forEach((notification) => {
                const notificationId = String(notification.id);
                if (renderedNotificationIds.has(notificationId)) return;
                renderedNotificationIds.add(notificationId);

                fragment.appendChild(createNotificationElement(notification));
            });
            contentDiv.insertBefore(fragment, trigger);
        };

        const nextNotificationListParams = () => (
            cursorSupported && notificationCursor
                ? buildNotificationListParams(NOTIFICATIONS_PER_PAGE, notificationOffset, notificationCursor)
                : buildNotificationListParams(NOTIFICATIONS_PER_PAGE, notificationOffset)
        );

        // カーソルに対応していない構成では 400 が返るため、その場合は
        // この画面では offset へ戻す。
        const fetchNotificationPage = async (params) => {
            const res = await globalThis.NyaitterClientInstance.notifications
                .list(params, { signal })
                .then(
                    (data) => ({ data, error: null }),
                    (error) => ({ data: null, error }),
                );
            if (res.error && params.cursor && Number(res.error?.status) === 400) {
                cursorSupported = false;
                notificationCursor = null;
                return globalThis.NyaitterClientInstance.notifications
                    .list(buildNotificationListParams(NOTIFICATIONS_PER_PAGE, notificationOffset), { signal })
                    .then(
                        (data) => ({ data, error: null }),
                        (error) => ({ data: null, error }),
                    );
            }
            return res;
        };

        let preloadNotificationsPromise = null;
        const triggerPreloadNextNotifications = () => {
            if (!hasMoreNotifications || !getCurrentUser()) return;
            preloadNotificationsPromise = fetchNotificationPage(nextNotificationListParams())
                .catch(() => null);
        };

        const loadMoreNotifications = async () => {
            if (signal?.aborted || isLoadingMoreNotifications || !hasMoreNotifications || !getCurrentUser()) {
                return;
            }

            isLoadingMoreNotifications = true;
            trigger.innerHTML = '<div class="spinner"></div>';
            try {
                let notificationPayload;
                let error;
                if (preloadNotificationsPromise) {
                    const res = await preloadNotificationsPromise;
                    preloadNotificationsPromise = null;
                    notificationPayload = res?.data;
                    error = res?.error;
                } else {
                    const res = await fetchNotificationPage(nextNotificationListParams());
                    notificationPayload = res?.data;
                    error = res?.error;
                }
                if (error) throw error;
                if (signal?.aborted) return;

                const notifications = (
                    notificationPayload?.notifications || []
                )
                    .map(normalizeStructuredNotification)
                    .filter(Boolean);
                const currentNotifications = Array.isArray(getCurrentUser().notice)
                    ? getCurrentUser().notice
                    : [];
                if (notificationOffset === 0) {
                    getCurrentUser().notice = notifications;
                } else {
                    const existingIds = new Set(
                        currentNotifications.map((n) => String(n.id)),
                    );
                    notifications.forEach((n) => {
                        if (existingIds.has(String(n.id))) return;
                        existingIds.add(String(n.id));
                        currentNotifications.push(n);
                    });
                    getCurrentUser().notice = currentNotifications;
                }
                getCurrentUser().notification_unread_count = Number(
                    notificationPayload?.notification_unread_count || 0,
                );
                getCurrentUser().nav_summary_fetched_recently = false;

                notificationCursor = typeof notificationPayload?.next_cursor === 'string'
                    && notificationPayload.next_cursor
                    ? notificationPayload.next_cursor
                    : null;
                appendNotifications(notifications);
                notificationOffset += notifications.length;
                if (typeof notificationPayload?.has_more === 'boolean') {
                    hasMoreNotifications = notificationPayload.has_more;
                } else {
                    hasMoreNotifications = notifications.length >= NOTIFICATIONS_PER_PAGE;
                }
                if (!hasMoreNotifications) {
                    renderEmptyState(trigger, notificationOffset > 0);
                    if (getPostLoadObserver()) getPostLoadObserver().disconnect();
                } else {
                    trigger.textContent = '';
                    triggerPreloadNextNotifications();
                    requestAnimationFrame(() => {
                        if (signal?.aborted || !hasMoreNotifications || isLoadingMoreNotifications || !getCurrentUser()) return;
                        const rect = trigger.getBoundingClientRect();
                        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
                        if (rect.top <= vh + 300 && rect.bottom >= -300) {
                            void loadMoreNotifications();
                        }
                    });
                }
            } catch (error) {
                console.error('通知の取得に失敗しました:', error);
                hasMoreNotifications = false;
                renderLoadError(trigger, notificationOffset > 0);
                if (getPostLoadObserver()) getPostLoadObserver().disconnect();
            } finally {
                isLoadingMoreNotifications = false;
            }
        };

        setPostLoadObserver(
            createViewportObserver(
                (entries) => {
                    if (entries[0].isIntersecting) {
                        void loadMoreNotifications();
                    }
                },
                { rootMargin: '300px' },
            ),
        );
        const notificationObserver = getPostLoadObserver();
        notificationObserver.observe(trigger);
        screenContext?.addCleanup(() => notificationObserver.disconnect());
        await loadMoreNotifications();

        try {
            let readAllOnOpenData = null;
            let readAllOnOpenError = null;
            try {
                readAllOnOpenData = await globalThis.NyaitterClientInstance.notifications.markAllAsRead({ signal });
            } catch (error) {
                readAllOnOpenError = error;
            }
            if (readAllOnOpenError) {
                console.error('通知一覧表示後の既読化に失敗しました:', readAllOnOpenError);
            } else {
                if (getCurrentUser()?.notice) {
                    getCurrentUser().notice.forEach((notification) => {
                        notification.read = true;
                    });
                }
                if (getCurrentUser()) {
                    getCurrentUser().notification_unread_count = Number(
                        readAllOnOpenData?.notification_unread_count || 0,
                    );
                    getCurrentUser().nav_summary_fetched_recently = false;
                }
                void updateNavAndSidebars();
            }
        } catch (readErr) {
            console.error('通知一覧既読化エラー:', readErr);
        }
    } catch (e) {
        console.error('通知画面エラー:', e);
        if (!signal?.aborted) renderError(contentDiv);
    } finally {
        if (!signal?.aborted) showLoading(false);
    }
}

export function renderHeader() {
    DOM.pageHeaderMain.innerHTML = `
        <div class="header-with-action-button">
            <h2 id="page-title">${t('nav.notifications')}</h2>
            <div class="notifications-header-actions">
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
    <section class="modal-content nui-modal notification-filter-modal" data-nui="modal" style="width: min(520px, calc(100% - 2rem));">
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

    const deleteButton = document.createElement('button');
    deleteButton.className = 'notification-delete-btn nui-button-danger';
    deleteButton.textContent = '×';
    deleteButton.title = t('notifview.delete_title');
    main.append(avatar, content, deleteButton);
    notice.append(readBg, deleteBg, main);
    bindNotificationSwipe(notice, main);
    return notice;
}

const NOTIFICATION_SWIPE_THRESHOLD = 72;

function bindNotificationSwipe(notice, main) {
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dragging = false;
    let horizontal = false;
    let swiped = false;

    main.addEventListener('pointerdown', (event) => {
        if (event.button !== undefined && event.button !== 0) return;
        if (event.target.closest('.notification-delete-btn')) return;
        dragging = true;
        horizontal = false;
        dx = 0;
        startX = event.clientX;
        startY = event.clientY;
    });

    main.addEventListener('pointermove', (event) => {
        if (!dragging) return;
        const moveX = event.clientX - startX;
        const moveY = event.clientY - startY;
        if (!horizontal) {
            if (Math.abs(moveX) < 8 && Math.abs(moveY) < 8) return;
            if (Math.abs(moveX) <= Math.abs(moveY)) {
                // 縦方向の移動が勝ったらスワイプをやめてスクロールに任せる
                dragging = false;
                return;
            }
            horizontal = true;
            main.setPointerCapture?.(event.pointerId);
            notice.classList.add('notification-swiping');
        }
        dx = moveX;
        main.style.transform = `translateX(${dx}px)`;
        notice.classList.toggle('notification-swipe-right', dx > 0);
        notice.classList.toggle('notification-swipe-left', dx < 0);
    });

    const finish = () => {
        if (!dragging) return;
        dragging = false;
        if (!horizontal) return;
        horizontal = false;
        swiped = true;
        setTimeout(() => { swiped = false; }, 350);
        notice.classList.remove(
            'notification-swiping',
            'notification-swipe-right',
            'notification-swipe-left',
        );
        main.classList.add('notification-item-settling');
        main.style.transform = '';
        setTimeout(() => main.classList.remove('notification-item-settling'), 250);
        const notificationId = notice.dataset.notificationId;
        if (dx >= NOTIFICATION_SWIPE_THRESHOLD) {
            void markNotificationItemAsRead(notificationId, notice);
        } else if (dx <= -NOTIFICATION_SWIPE_THRESHOLD) {
            void deleteNotificationItem(notificationId, notice);
        }
        dx = 0;
    };
    main.addEventListener('pointerup', finish);
    main.addEventListener('pointercancel', finish);

    // スワイプ直後のクリックで詳細へ遷移しないようにする
    main.addEventListener('click', (event) => {
        if (!swiped) return;
        swiped = false;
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
            <img src="${escapeHTML(getUserIconUrl(from))}" class="notification-avatar nui-avatar" alt="">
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

export function renderLoadError(trigger, hasNotifications) {
    if (trigger) {
        trigger.textContent = hasNotifications
            ? t('notifview.load_more_failed')
            : t('notifview.load_failed');
    }
}

export function renderError(content) {
    if (content) content.innerHTML = `<p class="error-message">${t('notifview.load_failed')}</p>`;
}
