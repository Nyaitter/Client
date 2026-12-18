// The call stack (callsCore) is only needed when a call is actually started,
// so it is imported on first use instead of during initial page load.
const openCall = async (...args) => (await import('./modules/calls.js')).openCall(...args);
/**
 * events.js
 * Global delegated event handlers for click, keydown, submit, hashchange, etc.
 * All event listeners are attached once at app startup to avoid memory leaks.
 */

import { t } from './modules/i18n.js';

import { DOM, openImageModal, closeImageModal } from './dom.js';
import { ICONS, decorateMenuButtons } from './icons.js';
import { getCurrentUser, getCurrentTimelineTab, getActiveDmId } from './state.js';
import { router } from './router.js';
import { clearRealtimeTimelineUpdate } from './modules/cache.js';
import { switchTimelineTab, scrollToTimelineTop } from './screens/timelineScreen.js';
import { animateTabContentSwitch } from './modules/tabSwipe.js';
// DM/admin screens load on navigation (see screenRegistry.js); the modal
// entry points used here follow the same on-demand loading.
const openCreateDmModal = async (...args) => (await import('./screens/dmScreen.js')).openCreateDmModal(...args);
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
} from './modules/posts.js';
// DM の操作は DM 画面でだけ必要なため、使う時点で読み込む。
// 表示中の DM メニューは positionDmMessageMenu でだけ開くので、
// 読み込み済みのときだけスクロールで閉じる処理へ渡せば足りる。
let dmModule = null;
const loadDmModule = async () => {
    dmModule = await import('./modules/dm.js');
    return dmModule;
};
const openDmEditModal = async (...args) => (await loadDmModule()).openDmEditModal(...args);
const openDmManageModal = async (...args) => (await loadDmModule()).openDmManageModal(...args);
const handleDeleteDmMessage = async (...args) => (await loadDmModule()).handleDeleteDmMessage(...args);
const positionDmMessageMenu = async (...args) => (await loadDmModule()).positionDmMessageMenu(...args);
const downloadDmAttachment = async (...args) => (await loadDmModule()).downloadDmAttachment(...args);
const loadDmEncryptedMedia = async (...args) => (await loadDmModule()).loadDmEncryptedMedia(...args);
// 通知の表示まわりは通知画面か通知の操作でだけ必要なため、使う時点で読み込む。
const deleteNotificationItem = async (...args) =>
    (await import('./modules/notifications.js')).deleteNotificationItem(...args);
const getNotificationTargetHash = async (...args) =>
    (await import('./modules/notifications.js')).getNotificationTargetHash(...args);
import { ROUTES } from './routeTable.js';
import {
    beginScrollRouteTransition,
    isSameSearchHashHistoryTraversal,
    saveScrollPosition,
    scrollActiveScreenToTop,
} from './modules/scroll.js';
import { setZoomOrigin } from './screenManager.js';
import { goToLoginPage } from './modules/auth.js';
import {
    getSafeHttpUrl,
    copyTextToClipboard,
    showAppAlert,
    downloadUserFile,
} from './utils/helpers.js';


// ルート直下絶対パス (/emoji/neko.svg) ではなく、このモジュール (js/) からの
// 相対で解決する。プロキシ配下のパス接頭辞を保つ。
const NEKO_EMOJI_URL = new URL('../emoji/neko.svg', import.meta.url).href;

/**
 * Attach all global delegated event listeners.
 * Call this once from initApp().
 */
let lastPointerDownTarget = null;
let lastPointerDownTime = 0;
let lastPointerDownPos = { x: 0, y: 0 };
let lastPressDuration = 0;
let lastPressDistance = 0;

function adjustPostMenuPosition(menu, menuButton) {
    if (!menu) return;
    menu.style.top = '';
    menu.style.bottom = '';
    menu.style.left = '';
    menu.style.right = '';
    menu.classList.add('post-menu-popover', 'is-visible');
    if (!menuButton) return;

    const edgeMargin = 8;
    const gap = 4;
    const buttonRect = menuButton.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const menuWidth = menuRect.width;
    const menuHeight = menuRect.height;

    let left = buttonRect.right - menuWidth;
    left = Math.max(edgeMargin, Math.min(left, window.innerWidth - menuWidth - edgeMargin));

    let top = buttonRect.bottom + gap;
    if (top + menuHeight > window.innerHeight - edgeMargin) {
        top = buttonRect.top - menuHeight - gap;
    }
    top = Math.max(edgeMargin, Math.min(top, window.innerHeight - menuHeight - edgeMargin));

    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
}

function togglePostMenu(menuToToggle, menuButton) {
    if (!menuToToggle) return;
    decorateMenuButtons(menuToToggle);
    const isCurrentlyVisible = menuToToggle.classList.contains('is-visible');
    document.querySelectorAll('.post-menu.is-visible').forEach((m) => {
        m.classList.remove('is-visible', 'post-menu-popover');
        m.style.top = '';
        m.style.bottom = '';
        m.style.left = '';
        m.style.right = '';
    });
    if (!isCurrentlyVisible) {
        if (menuButton.classList.contains('dm-message-menu-btn')) {
            void positionDmMessageMenu(menuToToggle, menuButton);
        } else {
            adjustPostMenuPosition(menuToToggle, menuButton);
        }
    }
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
            new ResizeObserver(updatePageHeaderHeight).observe(headerEl);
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
        lastPointerDownTarget = e.target;
        lastPointerDownTime = Date.now();
        lastPointerDownPos = { x: e.clientX, y: e.clientY };
        lastPressDuration = 0;
        lastPressDistance = 0;
    }, { passive: true });
    document.addEventListener('pointerup', (e) => {
        if (!lastPointerDownTime) return;
        lastPressDuration = Date.now() - lastPointerDownTime;
        lastPressDistance = Math.hypot(
            e.clientX - lastPointerDownPos.x,
            e.clientY - lastPointerDownPos.y,
        );
    }, { passive: true });
    document.addEventListener('pointercancel', () => {
        lastPointerDownTime = 0;
        lastPressDuration = 0;
        lastPressDistance = 0;
    }, { passive: true });

    // ---- Global fallback for broken/failed user avatar images ----
    document.addEventListener(
        'error',
        (event) => {
            const target = event.target;
            if (target instanceof HTMLImageElement) {
                const isUserAvatar =
                    target.classList.contains('user-icon') ||
                    target.classList.contains('notification-avatar') ||
                    target.classList.contains('user-icon-large') ||
                    target.classList.contains('dm-list-item-avatar') ||
                    target.classList.contains('dm-message-icon') ||
                    target.classList.contains('dm-search-user-icon') ||
                    target.classList.contains('switcher-user-icon') ||
                    target.classList.contains('nyauth-account-avatar') ||
                    target.classList.contains('post-account-menu-icon') ||
                    target.id === 'setting-icon-preview';
                if (isUserAvatar && !target.src.endsWith('/emoji/neko.svg')) {
                    target.src = NEKO_EMOJI_URL;
                }
            }
        },
        true,
    );

    // ---- ヘッダーのボタン以外の領域のタップで、現在の画面を一番上までスクロール ----
    DOM.pageHeader?.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest('a, button, input, select, textarea, label, [role="button"], [role="tab"]')) return;
        scrollActiveScreenToTop();
    });

    // ---- Click handler ----
    document.addEventListener('click', handleGlobalClick);
    document.addEventListener('scroll', (event) => {
        dmModule?.closeDmMessageMenusOnScroll(event.target);
    }, true);
    document.addEventListener('dblclick', (event) => {
        const target = event.target;
        if (!(target instanceof Element) || target.closest('a, button, input, textarea, select, video, audio, [contenteditable], [data-action]')) return;
        const bubble = target.closest('.dm-message-container.sent .dm-message-content');
        bubble?.closest('.dm-message-container')?.querySelector('.edit-dm-msg-btn')?.click();
    });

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
        router();
    });

    // 同じ検索語の別履歴にまとめて移動した場合だけ、hashchange の代わりに描画する。
    window.addEventListener('popstate', () => {
        if (globalThis.NyaitterServerStatus && isSameSearchHashHistoryTraversal()) router();
    });

    // ---- Image modal close & spoiler keyboard toggle ----
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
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

function isRouteHash(hash) {
    if (!hash || hash === '#') return false;
    return ROUTES.some((routeDefinition) => {
        const match = routeDefinition.match;
        if (typeof match === 'string') return match === hash;
        if (match instanceof RegExp) return match.test(hash);
        return Boolean(match(hash));
    });
}

function configuredShareBase() {
    const configured =
        globalThis.NyaitterClientConfig?.shareUrl ||
        globalThis.NyaitterClientConfig?.postShareUrl;
    if (!configured) return null;
    try {
        const url = new URL(String(configured).trim());
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
        url.hash = '';
        url.search = '';
        return url;
    } catch (_) {
        return null;
    }
}

function pathWithinBase(pathname, basePath) {
    if (!basePath) return pathname;
    if (pathname === basePath) return '/';
    if (pathname.startsWith(`${basePath}/`)) return pathname.slice(basePath.length);
    return null;
}

function decodePathSegment(segment) {
    try {
        return decodeURIComponent(segment);
    } catch (_) {
        return null;
    }
}

// フルURLの内部リンクに対応するハッシュルートを返す。対応付けできない場合は null。
function internalLinkDestination(url) {
    let relativePath = null;
    if (url.origin === window.location.origin) {
        const appBasePath = new URL('.', document.baseURI).pathname.replace(/\/+$/, '');
        relativePath = pathWithinBase(url.pathname, appBasePath);
    }
    if (relativePath === null) {
        const shareBase = configuredShareBase();
        if (shareBase && url.origin === shareBase.origin) {
            relativePath = pathWithinBase(
                url.pathname,
                shareBase.pathname.replace(/\/+$/, ''),
            );
        }
    }
    if (relativePath === null) return null;

    if (url.hash && isRouteHash(url.hash)) return url.hash;

    const postPathMatch = relativePath.match(/^(?:\/@[^/]+)?\/posts?\/(\d+)$/i);
    if (postPathMatch) return `#post/${postPathMatch[1]}`;

    const groupPathMatch = relativePath.match(/^\/groups?\/([^/]+)\/?$/i);
    if (groupPathMatch) {
        const groupId = decodePathSegment(groupPathMatch[1]);
        if (groupId) return `#group/${groupId.toLowerCase()}`;
    }

    const stagePathMatch = relativePath.match(/^\/(?:stages?|spaces?)\/([^/]+)\/?$/i);
    if (stagePathMatch) {
        const stageId = decodePathSegment(stagePathMatch[1]);
        if (stageId) return `#stage/${stageId.toLowerCase()}`;
    }

    const queryPostId = url.searchParams.get('post');
    if (queryPostId && /^\d+$/.test(queryPostId)) return `#post/${queryPostId}`;

    return null;
}

// 詳細・プロフィールなど、ズームで開く行き先のリンクから、押した枠を控える。
function rememberZoomOriginFor(link) {
    const href = link.getAttribute('href') || '';
    if (!/^#(post\/|profile\/|groups\/|admin\/reports\/)/.test(href)) return;
    const rect = link.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) setZoomOrigin(rect);
}

function handleGlobalClick(e) {
    const target = e.target;

    // ── Footnote link ─────────────────────────────────────────────────────
    // 脚注は同一ポスト内の移動で、ハッシュを変えずに対象へスクロールする。
    const footnoteLink = target.closest('a[href^="#ndfn-"], a[href^="#ndfnref-"]');
    const isPlainFootnoteClick =
        footnoteLink &&
        e.button === 0 &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey;
    if (isPlainFootnoteClick) {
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
    const isPlainHashNavigation =
        hashLink &&
        !hashLink.hasAttribute('data-action') &&
        e.button === 0 &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey;
    if (isPlainHashNavigation) {
        e.preventDefault();
        const destinationHash = hashLink.getAttribute('href') || '#';
        const currentHash = window.location.hash || '#';
        if (destinationHash !== currentHash) {
            beginScrollRouteTransition();
            if (hashLink.classList.contains('post-time')) {
                const post = hashLink.closest('.post');
                if (post) setZoomOrigin(post.getBoundingClientRect());
            }
            window.location.hash = destinationHash;
        }
        return;
    }

    // ── Full-URL internal link navigation ─────────────────────────────────
    const pageLink = target.closest('a[href]');
    const isPlainClick =
        e.button === 0 &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey;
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
            const currentHash = window.location.hash || '#';
            if (destinationHash !== currentHash) {
                beginScrollRouteTransition();
                window.location.hash = destinationHash;
            }
            return;
        }
    }

    // ── data-action dispatch ──────────────────────────────────────────────
    const actionTarget = target.closest('[data-action]');
    const action = actionTarget?.dataset.action;

    if (action === 'refresh-realtime-timeline') {
        e.preventDefault();
        scrollToTimelineTop();
        return;
    }

    if (action === 'history-back') {
        e.preventDefault();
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

            const parentContainer = actionTarget.closest('.attachments-container, .post-attachments, .dm-attachments, .post, .dm-message-container');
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
            if (actionTarget.dataset.e2eKv) {
                void downloadDmAttachment(
                    actionTarget.dataset.dmId,
                    downloadKey,
                    actionTarget.dataset.e2eKv,
                );
            } else {
                downloadUserFile(
                    downloadKey,
                    String(actionTarget.dataset.name || t('post.attachment_fallback')).slice(0, 255),
                );
            }
        }
        return;
    }

    if (action === 'load-dm-media') {
        e.preventDefault();
        e.stopPropagation();
        void loadDmEncryptedMedia(actionTarget);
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

    if (action === 'join-dm-call') {
        e.preventDefault();
        void openCall('dm', actionTarget.dataset.dmId).catch(error => showAppAlert(error.message));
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
            reportDmMessageButton.closest('.post-menu')?.classList.remove('is-visible');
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
    const menuButton = target.closest('.post-menu-btn, .dm-message-menu-btn');
    if (menuButton) {
        e.stopPropagation();
        let menuToToggle;
        if (menuButton.classList.contains('dm-message-menu-btn')) {
            menuToToggle = menuButton
                .closest('.dm-message-container')
                ?.querySelector('.post-menu');
        } else {
            menuToToggle = menuButton
                .closest('.post-header')
                ?.querySelector('.post-menu')
                ?? menuButton._ensurePostMenu?.();
        }
        if (menuToToggle instanceof Promise) {
            // メニューの読み込みが終わってから開く。
            void menuToToggle.then(
                (menu) => {
                    if (menuButton.isConnected) togglePostMenu(menu, menuButton);
                },
                (error) => console.error(error),
            );
        } else {
            togglePostMenu(menuToToggle, menuButton);
        }
        return;
    }

    if (!target.closest('.post-menu')) {
        const openMenus = [...document.querySelectorAll('.post-menu.is-visible')];
        if (openMenus.length > 0) {
            openMenus.forEach((m) => {
                m.classList.remove('is-visible', 'post-menu-popover');
                m.style.top = '';
                m.style.bottom = '';
                m.style.left = '';
                m.style.right = '';
            });
            return;
        }
    }

    // ── DM message edit / delete ──────────────────────────────────────────
    const dmEditBtn = target.closest('.edit-dm-msg-btn');
    if (dmEditBtn) {
        const container = dmEditBtn.closest('.dm-message-container');
        const activeHash = window.location.hash || '';
        const dmId = activeHash.startsWith('#dm/') ? decodeURIComponent(activeHash.substring(4)) : getActiveDmId();
        if (dmId && container?.dataset.messageId) {
            import('./screens/dmScreen.js').then(({ showDmConversation }) => {
                if (!container.isConnected || window.location.hash !== activeHash) return;
                openDmEditModal(dmId, container.dataset.messageId, async () => {
                    if (window.location.hash === activeHash) await showDmConversation(dmId);
                });
            });
        }
        return;
    }
    const dmDeleteBtn = target.closest('.delete-dm-msg-btn');
    if (dmDeleteBtn) {
        const container = dmDeleteBtn.closest('.dm-message-container');
        const activeHash = window.location.hash || '';
        const dmId = activeHash.startsWith('#dm/') ? decodeURIComponent(activeHash.substring(4)) : getActiveDmId();
        if (dmId && container?.dataset.messageId) {
            handleDeleteDmMessage(dmId, container.dataset.messageId, () => {
                container.remove();
                void loadDmModule().then((module) => module.applyDmMessageGrouping());
            });
        }
        return;
    }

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
            target.closest('.post-menu')?.classList.remove('is-visible');
            const targetId = Number(actionTargetPostId || timelinePostId);
            if (targetId) {
                window.location.hash = `#post/${targetId}/activity`;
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
            target.closest('.post-menu')?.classList.remove('is-visible');
            return;
        }
        if (target.closest('.report-btn')) {
            openReportModal({
                targetKind: 'post',
                targetId: Number(actionTargetPostId || timelinePostId),
                targetLabel: t('post.this_post'),
            });
            target.closest('.post-menu')?.classList.remove('is-visible');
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
            window.location.hash = `#post/${actionTargetPostId}/activity`;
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
        const isInteractive = Boolean(
            target.closest('a') ||
            target.closest('button') ||
            target.closest('.post-menu-btn') ||
            target.closest('.attachment-item') ||
            target.closest('.post-poll-container') ||
            target.closest('.post-clamp-toggle') ||
            target.closest('.post-action-btn') ||
            target.closest('.post-action') ||
            target.closest('.custom-emoji-btn') ||
            target.closest('.markdown-spoiler') ||
            target.closest('.deleted-post-container') ||
            target.closest('input, textarea, select, label')
        );

        if (!isInteractive) {
            const targetId = Number(actionTargetPostId || timelinePostId);
            if (targetId) {
                saveScrollPosition();
                // 押した投稿の枠をズームの起点にする。
                setZoomOrigin(postElement.getBoundingClientRect());
                window.location.hash = `#post/${targetId}`;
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
                window.location.hash = hash;
            });
        }
        return;
    }

    // ── Timeline tab buttons ──────────────────────────────────────────────
    const timelineTab = target.closest('.timeline-tab-button');
    if (timelineTab) {
        const isCurrentActive = timelineTab.classList.contains('active') || timelineTab.dataset.tab === getCurrentTimelineTab();
        clearRealtimeTimelineUpdate();
        // タップでの切り替えも、スワイプと同じ向きにスクロールで動く。
        if (
            !isCurrentActive &&
            document.documentElement.dataset.uiStyle === 'modern' &&
            !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
            const tabs = [...document.querySelectorAll('.timeline-tab-button')]
                .filter((btn) => !btn.classList.contains('hidden') && btn.offsetParent !== null);
            const prevIndex = tabs.findIndex((btn) => btn.classList.contains('active'));
            const nextIndex = tabs.indexOf(timelineTab);
            if (prevIndex >= 0 && nextIndex >= 0 && prevIndex !== nextIndex) {
                const direction = nextIndex > prevIndex ? 1 : -1;
                void animateTabContentSwitch(DOM.timeline, direction, () =>
                    switchTimelineTab(timelineTab.dataset.tab, {
                        forceRefresh: isCurrentActive,
                        resetScroll: isCurrentActive,
                    }),
                );
                return;
            }
        }
        void switchTimelineTab(timelineTab.dataset.tab, {
            forceRefresh: isCurrentActive,
            resetScroll: isCurrentActive,
        });
        return;
    }

    // ── Guest banner buttons ──────────────────────────────────────────────
    if (target.closest('#banner-signup-button') || target.closest('#banner-login-button')) {
        goToLoginPage();
        return;
    }
}
