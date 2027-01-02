import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { trackSearchComposition } from '../utils/searchIme.js';
import { rankAvatarAttributes } from './rankAvatarIntegration.js';
import {
    getCurrentUser,
    setRecommendedUsersCache,
} from '../state.js';
import { loadRecommendedUsers } from './recommendedUsers.js';
import { userIdListIncludes } from './cache.js';
import { getEmoji } from './format.js';
import { t } from './i18n.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getSafeHttpUrl,
    getUserDisplayId,
    matchesMedia,
} from '../utils/helpers.js';
import { restoreDetachedPanel, restoreDetachedPanelsIn, syncNavIndicator } from './sidebar.js';
import { createSidebarOverflowMotion, positionPanelInViewport, detachPanelToViewport } from './sidebarOverflowMotion.js';
import '../iconsExtra.js';

function getSafeWidgetUrl(value) {
    const raw = String(value || '').trim();
    if (!raw || /[\u0000-\u001F\u007F"'<>]/.test(raw)) return '#';
    if (/^https?:\/\//i.test(raw)) return getSafeHttpUrl(raw) || '#';
    if (raw.startsWith('/') || raw.startsWith('#')) return raw.includes('..') ? '#' : raw;
    return '#';
}

let sidebarOverflowResizeHandler = null;
let sidebarOverflowResizeTimer = null;
let sidebarOverflowAbortController = null;
let lastRightSidebarLinksHTML = null;
let lastRecommendationsHTML = null;
let lastRecommendationsViewer = null;

const sidebarHidden = window.matchMedia?.('(max-width: 880px)');

function resumeRightSidebar() {
    if (!sidebarHidden?.matches && !document.hidden
        && document.documentElement.dataset.guestAccess === 'ready') {
        void loadRightSidebar({ retryRecommendations: true });
    }
}
window.addEventListener('online', resumeRightSidebar);
document.addEventListener('visibilitychange', resumeRightSidebar);

export async function loadRightSidebar({ retryRecommendations = false } = {}) {
    const viewer = getCurrentUser()?.id ?? null;
    if (viewer !== lastRecommendationsViewer) {
        lastRecommendationsViewer = viewer;
        lastRecommendationsHTML = null;
        DOM.rightSidebar.recommendations?.replaceChildren();
    }
    if (sidebarHidden?.matches) return;
    if (DOM.rightSidebar.searchWidget) {
        // 検索画面では本文側の検索欄と重なるため、サイドバーの検索欄は出さない。
        // 出し分けが変わるときだけ作り直し、入力中の欄は壊さない。
        const searchMode = (window.location.hash || '').startsWith('#search/')
            ? 'hidden'
            : 'shown';
        if (DOM.rightSidebar.searchWidget.dataset.searchMode !== searchMode) {
            DOM.rightSidebar.searchWidget.dataset.searchMode = searchMode;
            DOM.rightSidebar.searchWidget.innerHTML = searchMode === 'hidden'
                ? ''
                : `<div class="sidebar-search-widget">${ICONS.explore}<input type="search" id="sidebar-search-input" placeholder="${t('nav.search_placeholder')}"></div>`;
            const searchInput = document.getElementById('sidebar-search-input');
            const isComposing = searchInput && trackSearchComposition(searchInput);
            searchInput?.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !isComposing(e)) {
                    const query = e.target.value.trim();
                    if (query) {
                        window.location.hash = `#search/${encodeURIComponent(query)}`;
                    }
                }
            });
        }
    }

    const data = await loadRecommendedUsers({ background: true, retry: retryRecommendations }).catch(() => []);
    if (data === null || viewer !== (getCurrentUser()?.id ?? null)) return;
    const widgetLinks = globalThis.NyaitterClientConfig?.widgetLinks;
    const linkItems = Array.isArray(widgetLinks) ? widgetLinks : [];
    if (DOM.rightSidebar.links) {
        const linksHTML = linkItems
            .map((item) => {
                const name = escapeHTML(String(item?.name || t('nav.link')));
                const rawUrl = String(item?.url || item?.link || '#');
                const url = escapeHTML(getSafeWidgetUrl(rawUrl));
                const external = /^https:\/\//i.test(rawUrl);
                return `<a href="${url}" class="link"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${name}</a>`;
            })
            .join('');
        if (lastRightSidebarLinksHTML !== linksHTML) {
            lastRightSidebarLinksHTML = linksHTML;
            DOM.rightSidebar.links.innerHTML = linksHTML;
        }
    }

    const currentUser = getCurrentUser();
    const recommendedUsers = Array.isArray(data) ? data : [];
    if (recommendedUsers.length === 0) {
        if (DOM.rightSidebar.recommendations && lastRecommendationsHTML !== '') {
            lastRecommendationsHTML = '';
            DOM.rightSidebar.recommendations.innerHTML = '';
        }
        return;
    }

    let recHTML = `<div class="widget-title">${t('nav.recommended_users')}</div>`;
    recHTML += recommendedUsers
        .map((user) => `<div class="widget-item recommend-user">
                <a href="#profile/${encodeURIComponent(user.id)}" class="profile-link" style="text-decoration:none; color:inherit; display:flex; align-items:center; gap:0.5rem;">
                    <img ${rankAvatarAttributes(user)} ${userAvatarAttributes(user)} class="user-icon" style="width:32px;height:32px;" alt="${escapeHTML(user.name)}'s icon">
                    <div>
                        <span>${getEmoji(escapeHTML(user.name))}</span>
                        <small style="color:var(--secondary-text-color); display:block;">${escapeHTML(getUserDisplayId(user))}</small>
                    </div>
                </a>
                ${currentUser ? `<button class="follow-button-not-following" data-user-id="${user.id}">${t('nav.follow')}</button>` : ''}
            </div>`)
        .join('');

    const recommendationsHTML = `<div class="sidebar-widget">${recHTML}</div>`;
    if (
        DOM.rightSidebar.recommendations
        && lastRecommendationsHTML !== recommendationsHTML
    ) {
        lastRecommendationsHTML = recommendationsHTML;
        DOM.rightSidebar.recommendations.innerHTML = recommendationsHTML;

        DOM.rightSidebar.recommendations
            .querySelectorAll('.recommend-user button')
            .forEach((button) => {
                const userId = parseInt(button.dataset.userId, 10);
                if (isNaN(userId)) return;
                button.onclick = async () => {
                    await window.handleFollowToggle(userId, button);
                    if (userIdListIncludes(getCurrentUser()?.follow, userId)) {
                        setRecommendedUsersCache(null);
                        void loadRightSidebar({ retryRecommendations: true });
                    }
                };
            });
    }
}

export function setupSidebarOverflowMenu({ restoreMoreFocus = false } = {}) {
    const focused = document.activeElement;
    restoreMoreFocus = restoreMoreFocus || focused?.matches('#nav-menu-top .nav-overflow-toggle') ||
        Boolean(focused?.closest('#nav-overflow-panel'));
    if (sidebarOverflowAbortController) {
        sidebarOverflowAbortController.abort();
        sidebarOverflowAbortController = null;
    }

    if (!sidebarOverflowResizeHandler) {
        sidebarOverflowResizeHandler = () => {
            window.clearTimeout(sidebarOverflowResizeTimer);
            sidebarOverflowResizeTimer = window.setTimeout(
                setupSidebarOverflowMenu,
                100,
            );
        };
        window.addEventListener('resize', sidebarOverflowResizeHandler, { passive: true });

        const mql = window.matchMedia?.('(max-width: 544px)');
        if (mql?.addEventListener) {
            mql.addEventListener('change', () => {
                window.clearTimeout(sidebarOverflowResizeTimer);
                sidebarOverflowResizeTimer = window.setTimeout(setupSidebarOverflowMenu, 50);
            });
        }
    }

    const sidebar = document.getElementById('left-nav');
    sidebar?.classList.remove('sidebar-overflow-open');
    const menu = DOM.navMenuTop;
    const existingOverflow = menu?.querySelector('.nav-overflow-menu');
    if (existingOverflow && menu) {
        restoreDetachedPanelsIn(existingOverflow);
        existingOverflow
            .querySelectorAll(':scope > .nav-overflow-panel > a.nav-item')
            .forEach((item) => menu.insertBefore(item, existingOverflow));
        existingOverflow.remove();
        syncNavIndicator(menu);
    }

    if (matchesMedia('(max-width: 544px)')) return;

    const focusVisibleNav = () => {
        if (!restoreMoreFocus) return;
        const target = focused?.isConnected && focused.getClientRects().length
            ? focused : menu?.querySelector(':scope > a.nav-item.active, :scope > a.nav-item');
        target?.focus({ preventScroll: true });
    };

    const logo = DOM.navLogo;
    const menuBottom = DOM.navMenuBottom;
    const postButton = menu?.querySelector('.nav-item-post');
    const menuLinks = menu
        ? [...menu.querySelectorAll(':scope > a.nav-item')]
        : [];
    if (!sidebar || !menu || menuLinks.length === 0) return;

    // 高さあふれの自動移動が手動設定を上書きしないよう、手動固定項目は計算から外す
    const pinnedLinks = menuLinks.filter((item) =>
        item.hasAttribute('data-menu-overflow'),
    );
    const flexLinks = menuLinks.filter((item) =>
        !item.hasAttribute('data-menu-overflow'),
    );

    const availableMenuHeight = () =>
        Math.max(
            0,
            sidebar.clientHeight -
                (logo?.offsetHeight || 0) -
                (menuBottom?.offsetHeight || 0) -
                24,
        );

    // ピルは絶対配置で scrollHeight に算入され、位置によっては収まっているのに
    // あふれて見えるため、項目と切替ボタンの実高さだけで測る
    const menuContentHeight = () => {
        let total = 0;
        let count = 0;
        for (const child of menu.children) {
            if (child.classList.contains('nav-active-indicator')) continue;
            total += child.offsetHeight;
            count += 1;
        }
        const gap = Number.parseFloat(getComputedStyle(menu).rowGap) || 0;
        return total + gap * Math.max(0, count - 1);
    };

    if (!pinnedLinks.length && menuContentHeight() <= availableMenuHeight()) {
        focusVisibleNav();
        return;
    }

    const overflow = document.createElement('div');
    overflow.className = 'nav-overflow-menu nui-nav';
    overflow.innerHTML = `
        <button type="button" class="nav-item nav-overflow-toggle nui-nav-item" aria-expanded="false" aria-controls="nav-overflow-panel">
            <span class="nav-item-icon-container">${ICONS.more}</span>
            <span class="nav-item-text">${t('nav.more')}</span>
        </button>
        <div id="nav-overflow-panel" class="nav-overflow-panel hidden" role="menu"></div>`;
    const toggle = overflow.querySelector('.nav-overflow-toggle');
    const panel = overflow.querySelector('.nav-overflow-panel');
    menu.insertBefore(overflow, postButton || null);

    const fitsInSidebar = () => menuContentHeight() <= availableMenuHeight();

    pinnedLinks.forEach((item) => panel.append(item));

    let visibleCount = flexLinks.length;
    while (!fitsInSidebar() && visibleCount > 0) {
        visibleCount -= 1;
        panel.prepend(flexLinks[visibleCount]);
    }

    if (!pinnedLinks.length && visibleCount === flexLinks.length) {
        overflow.remove();
        focusVisibleNav();
        return;
    }

    if (restoreMoreFocus) toggle.focus({ preventScroll: true });
    sidebarOverflowAbortController = new AbortController();
    const { signal } = sidebarOverflowAbortController;

    const motion = createSidebarOverflowMotion({
        panel, toggle, signal,
        position: () => {
            detachPanelToViewport(panel);
            positionPanelInViewport(panel, toggle);
        },
        restore: () => restoreDetachedPanel(panel),
    });

    const closeOverflow = ({ restoreFocus = false } = {}) => {
        if (restoreFocus && overflow.classList.contains('is-open')) toggle.focus({ preventScroll: true });
        overflow.classList.remove('is-open');
        sidebar?.classList.remove('sidebar-overflow-open');
        motion.hide();
    };

    const toggleOverflow = () => {
        if (overflow.classList.contains('is-open')) {
            closeOverflow({ restoreFocus: true });
            return;
        }
        overflow.classList.add('is-open');
        sidebar?.classList.add('sidebar-overflow-open');
        motion.show();
        panel.querySelector('a[href]')?.focus({ preventScroll: true });
    };

    toggle?.addEventListener('click', (event) => {
        event.stopPropagation();
        toggleOverflow();
    }, { signal });

    document.addEventListener('click', (event) => {
        if (!overflow.contains(event.target)) closeOverflow();
    }, { signal });

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || event.isComposing || !overflow.classList.contains('is-open')) return;
        event.preventDefault();
        event.stopPropagation();
        closeOverflow({ restoreFocus: true });
    }, { signal, capture: true });

    syncNavIndicator(menu);
}
