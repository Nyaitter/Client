import { isNativeMediaControlTarget } from './utils/nativeMedia.js';
// The call stack (callsCore) is only needed when a call is actually started,
// so it is imported on first use instead of during initial page load.
const openCall = async (...args) => (await import('./modules/calls.js')).openCall(...args);
import { loadStylesheet } from './modules/stylesheets.js';
/**
 * events.js
 * Global delegated event handlers for click, keydown, submit, hashchange, etc.
 * All event listeners are attached once at app startup to avoid memory leaks.
 */

import { t } from './modules/i18n.js';
import { handleGroupAvatarError } from './utils/groupAvatar.js';
import { handleUserAvatarError } from './utils/userAvatar.js';

import { DOM, openImageModal, closeImageModal } from './dom.js';
import { ICONS, decorateMenuButtons } from './icons.js';
import { getCurrentUser, getCurrentTimelineTab } from './state.js';
import { router } from './router.js';
import { tryOpenQuickSpaceDetail } from './modules/quickspaceBridge.js';
import { clearRealtimeTimelineUpdate } from './modules/cache.js';
import { switchTimelineTab, scrollToTimelineTop, refreshTimelineInPlace } from './screens/timelineScreen.js';
import { animateTabContentSwitch } from './modules/tabSwipe.js';
// DM/admin screens load on navigation (see screenRegistry.js); the modal
// entry points used here follow the same on-demand loading.
const openCreateDmModal = async (...args) => {
    const [module] = await Promise.all([
        import('./modules/mcs/message/screen.js'),
        loadStylesheet('message'),
    ]);
    return module.openCreateDmModal(...args);
};
const openReportModal = async (...args) => (await import('./screens/adminScreen.js')).openReportModal(...args);
const closeReportModal = async (...args) => (await import('./screens/adminScreen.js')).closeReportModal(...args);
import {
    openEditPostModal,
    openRepostModal,
    copyPost,
    pinPost,
    deletePost,
    handleReplyClick,
    handleLike,
    handleStar,
    handleShowMaskedPost,
    handleDislikePost,
    handleFollowMenuToggle,
    handleBlockMenuToggle,
    handleMuteMenuToggle,
    openReplyControlModal,
    preloadPostInteractions,
    preparePostMenuOpen,
    closePostMenu,
    togglePostClamp,
    revealClippedPostFocus,
} from './modules/posts.js';
const openDmManageModal = async (id) => (await import('./modules/dmModals.js')).openDmManageModal(id);
// 通知の表示まわりは通知画面か通知の操作でだけ必要なため、使う時点で読み込む。
const deleteNotificationItem = async (...args) =>
    (await import('./modules/notifications.js')).deleteNotificationItem(...args);
const getNotificationTargetHash = async (...args) =>
    (await import('./modules/notifications.js')).getNotificationTargetHash(...args);
import { internalLinkDestination } from './utils/internalLink.js';
import {
    beginScrollRouteTransition,
    isSameScrollHashHistoryTraversal,
    saveScrollPosition,
    scrollActiveScreenToTop,
} from './modules/scroll.js';
import { setZoomOrigin } from './screenManager.js';
import { goToLoginPage, enterGuestLimitedRouteIfAllowed, leaveGuestLimitedRoute } from './modules/auth.js';
import {
    getSafeHttpUrl,
    copyTextToClipboard,
    showAppAlert,
    downloadUserFile,
} from './utils/helpers.js';

let lastPointerDownTime = 0;
let lastPointerDownPos = { x: 0, y: 0 };
let lastTouchRelease = null;
let lastPressDuration = 0;
let lastPressDistance = 0;
let postMenuIntent = 0;
let pendingMenuButton = null;

function adjustPostMenuPosition(menu, menuButton, focusFirst = false) {
    if (!menu) return;
    preparePostMenuOpen(menu, menuButton);
    menu.style.inset = '';
    menu.classList.add('post-menu-popover', 'is-visible');
    if (!menuButton) return;

    const edgeMargin = 8;
    const gap = 4;
    const viewport = window.visualViewport;
    const viewLeft = viewport?.offsetLeft || 0;
    const viewTop = viewport?.offsetTop || 0;
    const viewWidth = viewport?.width || window.innerWidth;
    const viewHeight = viewport?.height || window.innerHeight;
    const buttonRect = menuButton.getBoundingClientRect();
    menu.style.maxWidth = Math.max(0, viewWidth - edgeMargin * 2) + 'px';
    menu.style.minWidth = 'min(12rem, ' + menu.style.maxWidth + ')';
    menu.style.maxHeight = Math.max(0, viewHeight - edgeMargin * 2) + 'px';
    const menuRect = menu.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || menuRect.width;
    const menuHeight = menu.offsetHeight || menuRect.height;
    const left = Math.max(viewLeft + edgeMargin, Math.min(buttonRect.right - menuWidth, viewLeft + viewWidth - menuWidth - edgeMargin));
    const above = buttonRect.bottom + gap + menuHeight > viewTop + viewHeight - edgeMargin;
    const preferredTop = above ? buttonRect.top - menuHeight - gap : buttonRect.bottom + gap;
    const top = Math.max(viewTop + edgeMargin, Math.min(preferredTop, viewTop + viewHeight - menuHeight - edgeMargin));
    menu.style.setProperty('--post-menu-origin', above ? 'bottom right' : 'top right');
    menu.style.setProperty('--post-menu-offset', above ? '4.8px' : '-4.8px');
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    if (focusFirst) menu.querySelector('button:not(:disabled),a[href]')?.focus({preventScroll:true});
}

function closePostMenus() {
    const menus = document.querySelectorAll('.post-menu.is-visible:not(.is-closing)');
    for (const menu of menus) closePostMenu(menu);
    return menus.length > 0;
}

function togglePostMenu(menu, button, focusFirst = false) {
    if (!menu) return;
    decorateMenuButtons(menu);
    const visible = menu.classList.contains('is-visible') && !menu.classList.contains('is-closing');
    closePostMenus();
    if (!visible) adjustPostMenuPosition(menu, button, focusFirst);
}

export function setupGlobalEventListeners() {
    // ---- Page Header Height Observer ----
    const updatePageHeaderHeight = () => {
        const header = DOM.pageHeader || document.getElementById('page-header');
        if (header) {
            const h = header.offsetHeight || header.getBoundingClientRect().height || 49.6;
            document.documentElement.style.setProperty('--page-header-height', `${h}px`);
        }
    };
    if (typeof ResizeObserver !== 'undefined') {
        const headerEl = DOM.pageHeader || document.getElementById('page-header');
        if (headerEl) {
            new ResizeObserver(() => requestAnimationFrame(updatePageHeaderHeight)).observe(headerEl);
        }
    }
    window.addEventListener('resize', updatePageHeaderHeight, { passive: true });
    updatePageHeaderHeight();

    // ---- Suppress harmless browser notification for ResizeObserver loop limit ----
    window.addEventListener('error', (event) => {
        if (event?.message && /ResizeObserver loop/i.test(event.message)) {
            event.stopImmediatePropagation();
        }
    });

    // ---- Pointerdown / mousedown handler to track click start target ----
    document.addEventListener('pointerdown', (e) => {
        // クリックで開くメニューや反応の処理は、押した時点で読み始める。
        if (e.target instanceof Element
            && e.target.closest('.post-menu-btn, .post-actions')) {
            preloadPostInteractions();
        }
        lastPointerDownTime = Date.now();
        lastPointerDownPos = { x: e.clientX, y: e.clientY };
        lastTouchRelease = null;
        lastPressDuration = 0;
        lastPressDistance = 0;
    }, { passive: true });
    document.addEventListener('pointerup', (e) => {
        if (!lastPointerDownTime) return;
        if (e.pointerType === 'touch' && e.isPrimary) {
            lastTouchRelease = { x: e.clientX, y: e.clientY };
        }
        lastPressDuration = Date.now() - lastPointerDownTime;
        lastPressDistance = Math.hypot(
            e.clientX - lastPointerDownPos.x,
            e.clientY - lastPointerDownPos.y,
        );
    }, { passive: true });
    document.addEventListener('pointercancel', () => {
        lastPointerDownTime = 0;
        lastTouchRelease = null;
        lastPressDuration = 0;
        lastPressDistance = 0;
    }, { passive: true });

    document.addEventListener('error', handleUserAvatarError, true);
    document.addEventListener('error', handleGroupAvatarError, true);

    // ---- ヘッダーのボタン以外の領域のタップで、現在の画面を一番上までスクロール ----
    DOM.pageHeader?.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest('a, button, input, select, textarea, label, [role="button"], [role="tab"]')) return;
        scrollActiveScreenToTop();
    });

    // ---- Click handler ----
    document.addEventListener('click', handleGlobalClick);
    document.addEventListener('focusin', event => revealClippedPostFocus(event.target));
    // ---- Touch swipe for tabs navigation (Home & Profile) ----
    // スワイプ操作は初期描画に不要なため、読み込みを後回しにする。
    // 読み込みに失敗しても他のリスナー登録は止めない。
    import('./modules/tabSwipe.js')
        .then(({ setupTabSwipeNavigation }) => setupTabSwipeNavigation())
        .catch(() => {});

    // ---- 「再試行」ボタン（接続エラー画面は必要になった時だけ作る） ----
    document.addEventListener('click', async (event) => {
        if (!(event.target instanceof Element) || !event.target.closest('#retry-connection-btn')) return;
        const { hideConnectionErrorOverlay } = await import('./appShell.js');
        hideConnectionErrorOverlay();
        globalThis.__nyaitterStatusPromise = null;
        const { loadServerClientLimits } = await import('./app.js');
        if (!(await loadServerClientLimits())) return;
        const { checkSession } = await import('./modules/auth.js');
        void checkSession();
    });

    // ---- hashchange → router ----
    // サーバー設定取得前に描画するとCDNのbase URLが未確定のまま画像URLを組んでしまう。
    window.addEventListener('hashchange', () => {
        if (!globalThis.NyaitterServerStatus) return;
        enterGuestLimitedRouteIfAllowed();
        if (leaveGuestLimitedRoute()) return;
        router();
    });

    // 同じ URL の別履歴に移動した場合は hashchange の代わりに描画する。
    window.addEventListener('popstate', () => {
        if (globalThis.NyaitterServerStatus && isSameScrollHashHistoryTraversal()) router();
    });

    // ---- Image modal close & spoiler keyboard toggle ----
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            postMenuIntent++;
            pendingMenuButton = null;
            const activeModal = document.activeElement?.closest('[aria-modal="true"]:not(.hidden):not([hidden])');
            if ((!activeModal || activeModal.querySelector('.post-menu.is-visible:not(.is-closing)')) && closePostMenus()) {
                e.preventDefault();
                return;
            }
            closeImageModal();
            void closeReportModal();
            return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('markdown-spoiler')) {
            e.preventDefault();
            e.stopPropagation();
            const spoiler = e.target;
            const isRevealed = spoiler.classList.toggle('is-revealed');
            spoiler.setAttribute('aria-expanded', isRevealed ? 'true' : 'false');
            const spoilerContent = spoiler.querySelector('.markdown-spoiler-content');
            if (spoilerContent) {
                spoilerContent.setAttribute('aria-hidden', isRevealed ? 'false' : 'true');
            }
        }
    });
}

// ---------------------------------------------------------------------------
// handleGlobalClick — master delegated click handler
// ---------------------------------------------------------------------------

// 詳細・プロフィールなど、ズームで開く行き先のリンクから、押した枠を控える。
function rememberZoomOriginFor(link) {
    const href = link.getAttribute('href') || '';
    if (!/^#(post\/|profile\/|groups\/|admin\/reports\/)/.test(href)) return;
    const rect = link.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) setZoomOrigin(rect);
}

function navigateHashLink(destinationHash) {
    const same = destinationHash === (window.location.hash || '#');
    if (same && !destinationHash.startsWith('#profile/')) return;
    beginScrollRouteTransition();
    if (same) {
        window.history.pushState(null, '', destinationHash);
        void router();
    } else {
        window.location.hash = destinationHash;
    }
}

function handleGlobalClick(e) {
    let target = e.target;
    const touch = lastTouchRelease;
    lastTouchRelease = null;
    const isPlainClick = e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
    const snappedAction = touch && target.closest('.post-action > button');
    // ブラウザーが隣の本文へのタップをボタンに補正しても、操作の縦範囲はボタンに限る。
    if (snappedAction && e.isTrusted && e.detail > 0 && isPlainClick) {
        const rect = snappedAction.getBoundingClientRect();
        if (touch.y < rect.top || touch.y >= rect.bottom) {
            e.preventDefault();
            const hit = document.elementFromPoint(touch.x, touch.y);
            if (hit?.closest('.post') !== snappedAction.closest('.post')
                || hit.closest('a, button, input, select, textarea, label, [role="button"]')) return;
            target = hit;
        }
    }
    const intent = ++postMenuIntent;
    const previousPending = pendingMenuButton;
    pendingMenuButton = null;

    // ── Footnote link ─────────────────────────────────────────────────────
    // 脚注は同一ポスト内の移動で、ハッシュを変えずに対象へスクロールする。
    const footnoteLink = target.closest('a[href^="#ndfn-"], a[href^="#ndfnref-"]');
    if (footnoteLink && isPlainClick) {
        const footnoteTarget = document.getElementById(
            (footnoteLink.getAttribute('href') || '#').slice(1),
        );
        if (footnoteTarget) {
            e.preventDefault();
            footnoteTarget.scrollIntoView({ block: 'nearest' });
            return;
        }
    }

    // ── Hash link navigation ──────────────────────────────────────────────
    const hashLink = target.closest('a[href^="#"]');
    // 詳細やプロフィールを開くリンクは、押した枠をズームの起点にする。
    // 戻ったときに、その枠へ縮んで戻れるようにするため。
    if (hashLink) rememberZoomOriginFor(hashLink);
    if (hashLink && isPlainClick && !hashLink.hasAttribute('data-action')) {
        e.preventDefault();
        const destinationHash = hashLink.getAttribute('href') || '#';
        const currentHash = window.location.hash || '#';
        if (destinationHash !== currentHash || destinationHash.startsWith('#profile/')) {
            if (hashLink.classList.contains('post-time')) {
                const post = hashLink.closest('.post');
                if (post) setZoomOrigin(post.getBoundingClientRect());
            }
            navigateHashLink(destinationHash);
        } else if (hashLink.matches('.nav-item.active[href="#"]')) {
            void refreshTimelineInPlace({ tab: getCurrentTimelineTab() });
        }
        return;
    }

    // ── Full-URL internal link navigation ─────────────────────────────────
    const pageLink = target.closest('a[href]');
    if (
        isPlainClick &&
        pageLink &&
        !pageLink.hasAttribute('data-action') &&
        !pageLink.hasAttribute('download')
    ) {
        let destinationHash = null;
        try {
            const url = new URL(pageLink.href);
            if (url.protocol === 'http:' || url.protocol === 'https:') {
                destinationHash = internalLinkDestination(url);
            }
        } catch (_) {}
        if (destinationHash) {
            e.preventDefault();
            navigateHashLink(destinationHash);
            return;
        }
    }

    // ── data-action dispatch ──────────────────────────────────────────────
    const actionTarget = target.closest('[data-action]');
    const action = actionTarget?.dataset.action;

    if (action === 'toggle-post-clamp') {
        e.preventDefault();
        e.stopPropagation();
        togglePostClamp(actionTarget);
        return;
    }

    if (action === 'refresh-realtime-timeline') {
        e.preventDefault();
        scrollToTimelineTop();
        return;
    }

    if (action === 'history-back') {
        e.preventDefault();
        // QuickSpace 内で履歴がないまま戻ると、iframe の初期 about:blank まで戻ってしまう。
        // その場合は詳細の親にあたる一覧へ、QuickSpace 内だけで戻す。
        if (
            document.documentElement.dataset.quickspaceEmbed === '1'
            && (window.navigation ? window.navigation.canGoBack === false : window.history.length <= 2)
            && !actionTarget.dataset.backFallback
        ) {
            const hash = window.location.hash || '#';
            const parent = /^#admin\/reports\//.test(hash) ? '#admin/reports'
                : /^#group\//.test(hash) ? '#groups'
                : /^#lists\//.test(hash) ? '#lists'
                : /^#stage\//.test(hash) ? '#stages'
                : /^#search\//.test(hash) ? '#explore'
                : /^#docs\//.test(hash) ? '#docs'
                : /^#hub\/[^/]+\//.test(hash) ? '#hub'
                : /^#dm\//.test(hash) ? '#dm'
                : '#';
            window.location.replace(parent);
            return;
        }
        // 直リンクでアプリ内の履歴がないときは、戻る先を履歴に積み直さない。
        const fallback = actionTarget.dataset.backFallback;
        if (fallback?.startsWith('#') &&
            (window.history.length === 1 || window.navigation?.canGoBack === false)) {
            window.location.replace(fallback);
            return;
        }
        window.history.back();
        return;
    }

    if (action === 'open-create-dm') {
        e.preventDefault();
        openCreateDmModal();
        return;
    }

    if (action === 'open-dm-manage') {
        const dmId = String(actionTarget.dataset.dmId || '').trim();
        if (dmId && dmId.length <= 128) {
            e.preventDefault();
            e.stopPropagation();
            void openDmManageModal(dmId);
        }
        return;
    }

    if (action === 'open-image') {
        const imageUrl = getSafeHttpUrl(actionTarget.dataset.url);
        if (imageUrl) {
            e.preventDefault();
            e.stopPropagation();

            const parentContainer = actionTarget.closest('.attachments-container, .post-attachments, .post');
            let allImages = [];
            let imageIndex = 0;
            if (parentContainer) {
                const imageEls = Array.from(parentContainer.querySelectorAll('[data-action="open-image"], .attachment-image'));
                allImages = imageEls.map((el) => getSafeHttpUrl(el.dataset?.url || el.src)).filter(Boolean);
                imageIndex = imageEls.indexOf(actionTarget);
                if (imageIndex < 0) imageIndex = 0;
            }
            if (allImages.length <= 1) {
                allImages = [imageUrl];
                imageIndex = 0;
            }

            openImageModal(imageUrl, { images: allImages, index: imageIndex, origin: actionTarget });
        }
        return;
    }

    if (action === 'download-attachment') {
        const downloadKey = String(actionTarget.dataset.key || '');
        if (downloadKey) {
            e.preventDefault();
            e.stopPropagation();
            downloadUserFile(
                downloadKey,
                String(actionTarget.dataset.name || t('post.attachment_fallback')).slice(0, 255),
            );
        }
        return;
    }

    if (action === 'open-admin-report') {
        const reportId = Number(actionTarget.dataset.reportId);
        if (Number.isInteger(reportId) && reportId > 0) {
            e.preventDefault();
            window.location.hash = `#admin/reports/${reportId}`;
        }
        return;
    }

    // ── Report DM message button ──────────────────────────────────────────
    const reportDmMessageButton = target.closest('.report-dm-message-btn');
    if (reportDmMessageButton) {
        const dmId = String(reportDmMessageButton.dataset.dmId || '').trim();
        const messageId = String(reportDmMessageButton.dataset.messageId || '').trim();
        if (dmId && messageId && dmId.length <= 128 && messageId.length <= 128) {
            e.preventDefault();
            e.stopPropagation();
            openReportModal({
                targetKind: 'dm_message',
                targetId: `${dmId}:${messageId}`,
                targetLabel: t('events.this_message'),
            });
            closePostMenu(reportDmMessageButton.closest('.post-menu'));
        }
        return;
    }

    // ── Code block copy button ─────────────────────────────────────────────
    const copyButton = target.closest('.copy-btn');
    if (copyButton) {
        e.stopPropagation();
        const parentPre = copyButton.closest('pre');
        const parentInlineWrapper = copyButton.closest('.inline-code-wrapper');
        let textToCopy = '';
        if (parentPre) {
            textToCopy = parentPre.querySelector('code')?.textContent || '';
        } else if (parentInlineWrapper) {
            textToCopy = parentInlineWrapper.querySelector('code')?.textContent || '';
        }
        if (textToCopy) {
            copyTextToClipboard(textToCopy)
                .then(() => {
                    const orig = copyButton.innerHTML;
                    copyButton.innerHTML = 'Copied!';
                    copyButton.style.minWidth = '50px';
                    setTimeout(() => {
                        copyButton.innerHTML = orig;
                        copyButton.style.minWidth = '';
                    }, 1500);
                })
                .catch(() => {
                    copyButton.innerHTML = 'Copy failed';
                });
        }
        return;
    }

    // ── Post context menu toggle ──────────────────────────────────────────
    const menuButton = target.closest('.post-menu-btn');
    if (menuButton) {
        e.stopPropagation();
        if (previousPending === menuButton) return;
        const menuToToggle = menuButton.closest('.post-header')?.querySelector('.post-menu')
            ?? menuButton._ensurePostMenu?.();
        const focusFirst = e.detail === 0;
        if (menuToToggle instanceof Promise) {
            pendingMenuButton = menuButton;
            const route = location.href;
            const owner = getCurrentUser()?.id;
            void menuToToggle.then(
                (menu) => {
                    if (postMenuIntent !== intent || location.href !== route || getCurrentUser()?.id !== owner || !menuButton.isConnected) return;
                    pendingMenuButton = null;
                    togglePostMenu(menu, menuButton, focusFirst);
                },
                (error) => {
                    if (postMenuIntent === intent) pendingMenuButton = null;
                    console.error(error);
                },
            );
        } else {
            togglePostMenu(menuToToggle, menuButton, focusFirst);
        }
        return;
    }

    if (!target.closest('.post-menu') && closePostMenus()) return;

    // ── Post element actions ──────────────────────────────────────────────
    const postElement = target.closest('.post');
    if (postElement) {
        const timelinePostId = postElement.dataset.postId;
        const actionTargetPostId = postElement.dataset.actionTargetId || timelinePostId;

        if (target.closest('.share-btn')) {
            void copyPost(timelinePostId, target.closest('.share-btn'));
            return;
        }
        if (target.closest('.activity-btn')) {
            closePostMenu(target.closest('.post-menu'));
            const targetId = Number(actionTargetPostId || timelinePostId);
            if (targetId) {
                const hash = `#post/${targetId}/activity`;
                if (!tryOpenQuickSpaceDetail(hash)) window.location.hash = hash;
            }
            return;
        }
        if (target.closest('.dislike-btn')) {
            void handleDislikePost(actionTargetPostId || timelinePostId, target.closest('.post-menu'));
            return;
        }
        if (target.closest('.follow-menu-btn')) {
            const author = postElement._displayAuthor || postElement._nyaitterPost?.author || postElement._nyaitterPost?.user;
            void handleFollowMenuToggle(author, target.closest('.post-menu'));
            return;
        }
        if (target.closest('.mute-menu-btn')) {
            const author = postElement._displayAuthor || postElement._nyaitterPost?.author || postElement._nyaitterPost?.user;
            void handleMuteMenuToggle(author, target.closest('.post-menu'));
            return;
        }
        if (target.closest('.block-menu-btn')) {
            const author = postElement._displayAuthor || postElement._nyaitterPost?.author || postElement._nyaitterPost?.user;
            void handleBlockMenuToggle(author, target.closest('.post-menu'));
            return;
        }
        if (target.closest('.reply-control-menu-btn')) {
            const post = postElement._nyaitterPost || { id: Number(timelinePostId) };
            openReplyControlModal(post);
            closePostMenu(target.closest('.post-menu'));
            return;
        }
        if (target.closest('.report-btn')) {
            openReportModal({
                targetKind: 'post',
                targetId: Number(actionTargetPostId || timelinePostId),
                targetLabel: t('post.this_post'),
            });
            closePostMenu(target.closest('.post-menu'));
            return;
        }
        if (target.closest('.edit-btn')) {
            openEditPostModal(timelinePostId);
            return;
        }
        if (target.closest('.pin-btn')) {
            void pinPost(timelinePostId);
            return;
        }
        if (target.closest('.delete-btn')) {
            void deletePost(timelinePostId);
            return;
        }
        if (target.closest('.reply-button')) {
            const replyBtn = target.closest('.reply-button');
            if (replyBtn.disabled || replyBtn.classList.contains('disabled')) {
                return;
            }
            const replyPost = replyBtn._nyaitterPost;
            const replyAuthor = replyPost?.author || replyPost?.user;
            handleReplyClick(
                actionTargetPostId,
                replyAuthor?.name || replyBtn.dataset.username || '',
                replyBtn.dataset.isPrivate === 'true',
            );
            return;
        }
        if (target.closest('.like-button')) {
            void handleLike(target.closest('.like-button'), actionTargetPostId);
            return;
        }
        if (target.closest('.star-button')) {
            void handleStar(target.closest('.star-button'), actionTargetPostId);
            return;
        }
        if (target.closest('.repost-button')) {
            const btn = target.closest('.repost-button');
            const post = btn._nyaitterPost || {
                id: actionTargetPostId,
                user: { id: null, name: '', icon_data: null },
                content: '',
            };
            openRepostModal(post, btn);
            return;
        }
        if (target.closest('.impression-button')) {
            const hash = `#post/${actionTargetPostId}/activity`;
            if (!tryOpenQuickSpaceDetail(hash)) window.location.hash = hash;
            return;
        }
        if (target.closest('.post-mask-alert')) {
            handleShowMaskedPost(target.closest('.post-mask-alert'));
            return;
        }

        // ── Markdown spoiler interaction ──────────────────────────────────
        const spoiler = target.closest('.markdown-spoiler');
        if (spoiler) {
            e.preventDefault();
            e.stopPropagation();
            const isRevealed = spoiler.classList.toggle('is-revealed');
            spoiler.setAttribute('aria-expanded', isRevealed ? 'true' : 'false');
            const spoilerContent = spoiler.querySelector('.markdown-spoiler-content');
            if (spoilerContent) {
                spoilerContent.setAttribute('aria-hidden', isRevealed ? 'false' : 'true');
            }
            return;
        }

        // ── Code block copy button ────────────────────────────────────────
        const copyButton = target.closest('.markdown-code-copy');
        if (copyButton) {
            e.preventDefault();
            e.stopPropagation();
            const codeBlock = copyButton.closest('.markdown-code-block');
            const codeText = codeBlock?.querySelector('pre code')?.textContent || '';
            copyTextToClipboard(codeText)
                .then(() => {
                    copyButton.innerHTML = ICONS.check;
                    copyButton.setAttribute('aria-label', t('common.copied'));
                    copyButton.title = t('common.copied');
                    copyButton.classList.add('is-copied');
                    window.setTimeout(() => {
                        copyButton.innerHTML = ICONS.copy;
                        copyButton.setAttribute('aria-label', t('common.copy'));
                        copyButton.title = t('common.copy');
                        copyButton.classList.remove('is-copied');
                    }, 1500);
                })
                .catch(() => showAppAlert(t('common.copy_failed')));
            return;
        }

        // テキスト選択や長押しドラッグされた場合は、詳細画面遷移を阻止する。
        // 押下時間と移動量は pointerup 時点で確定させる。click の発火が遅れた
        // 場合でも、通常のタップを長押しと誤判定しないため。
        const selection = window.getSelection();
        const hasTextSelection = Boolean(
            selection && !selection.isCollapsed && selection.toString().trim()
            && selection.anchorNode && postElement.contains(selection.anchorNode),
        );
        const isLongPress = lastPressDuration > 500;
        const isDrag = lastPressDistance > 10;
        lastPressDuration = 0;
        lastPressDistance = 0;

        if (hasTextSelection || isLongPress || isDrag) {
            return;
        }

        // インタラクティブな要素以外をクリックした場合は
        // 詳細画面へ遷移
        const isInteractive = isNativeMediaControlTarget(target) || target.closest(
            'a,button,.post-menu-btn,.attachment-item,.post-poll-container,.post-clamp-toggle,.post-action-btn,.post-action,.custom-emoji-btn,.markdown-spoiler,.deleted-post-container,input,textarea,select,label',
        );

        if (!isInteractive) {
            const targetId = Number(actionTargetPostId || timelinePostId);
            if (targetId) {
                saveScrollPosition();
                // 押した投稿の枠をズームの起点にする。
                setZoomOrigin(postElement.getBoundingClientRect());
                const hash = `#post/${targetId}`;
                if (!tryOpenQuickSpaceDetail(hash)) window.location.hash = hash;
                return;
            }
        }
    }

    // ── Notification item ─────────────────────────────────────────────────
    // @メンションは通知本体のターゲットではなく、発信者プロフィールへ遷移する。
    if (target.closest('.notification-actor-link')) return;

    const notificationItem = target.closest('.notification-item');
    if (notificationItem) {
        const notificationId = notificationItem.dataset.notificationId;
        const notification = getCurrentUser()?.notice?.find(
            (n) => Number(n.id) === Number(notificationId),
        );

        // 削除ボタン
        if (target.closest('.notification-delete-btn')) {
            e.stopPropagation();
            void deleteNotificationItem(notificationId, notificationItem);
            return;
        }

        // クリック済み状態
        if (notification && !notification.clicked) {
            globalThis.NyaitterClientInstance.notifications.markAsClicked(notificationId).then(() => {
                notification.read = true;
                notification.clicked = true;
                notificationItem.classList.remove('notification-new');
                notificationItem.classList.add('notification-clicked');
                notificationItem.dataset.notificationClicked = 'true';
            }).catch(() => {});
        }
        if (notification) {
            if (notification.type === 'dm_call' || notification.type === 'group_call') {
                const dmId = notification.target?.kind === 'dm' ? notification.target.id : null;
                if (dmId != null) {
                    void openCall('dm', dmId, { requireActive: true, autoJoin: true }).catch(error => showAppAlert(error.message));
                    return;
                }
            }
            void getNotificationTargetHash(notification).then((hash) => {
                if (!tryOpenQuickSpaceDetail(hash)) window.location.hash = hash;
            });
        }
        return;
    }

    // ── Timeline tab buttons ──────────────────────────────────────────────
    const timelineTab = target.closest('.timeline-tab-button');
    if (timelineTab) {
        const isCurrentActive = timelineTab.classList.contains('active') || timelineTab.dataset.tab === getCurrentTimelineTab();
        if (isCurrentActive) {
            // 表示中の一覧を消さず、新着分だけを上に重ねる。
            void refreshTimelineInPlace({ tab: timelineTab.dataset.tab });
            return;
        }
        clearRealtimeTimelineUpdate();
        // タップでの切り替えも、スワイプと同じ向きにスクロールで動く。
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            const tabs = [...document.querySelectorAll('.timeline-tab-button')]
                .filter((btn) => !btn.classList.contains('hidden') && btn.offsetParent !== null);
            const prevIndex = tabs.findIndex((btn) => btn.classList.contains('active'));
            const nextIndex = tabs.indexOf(timelineTab);
            if (prevIndex >= 0 && nextIndex >= 0 && prevIndex !== nextIndex) {
                const direction = nextIndex > prevIndex ? 1 : -1;
                void animateTabContentSwitch(DOM.timeline, direction, () =>
                    switchTimelineTab(timelineTab.dataset.tab, {
                        forceRefresh: false,
                        resetScroll: false,
                    }),
                );
                return;
            }
        }
        void switchTimelineTab(timelineTab.dataset.tab, {
            forceRefresh: false,
            resetScroll: false,
        });
        return;
    }

    // ── Guest banner buttons ──────────────────────────────────────────────
    if (target.closest('#banner-signup-button,#banner-login-button')) {
        goToLoginPage();
    }
}
