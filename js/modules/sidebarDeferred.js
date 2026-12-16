import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { trackSearchComposition } from '../utils/searchIme.js';
import { rankAvatarAttributes } from './rankAvatarIntegration.js';
import {
    getCurrentUser,
    getRecommendedUsersCache,
    setRecommendedUsersCache,
} from '../state.js';
import { userIdListIncludes } from './cache.js';
import { getEmoji } from './format.js';
import { t } from './i18n.js';
import {
    escapeHTML,
    getSafeHttpUrl,
    getUserIconUrl,
    getUserDisplayId,
    matchesMedia,
} from '../utils/helpers.js';
import { fixedPanelOrigin, getAppScale, getVisualViewportSize, syncNavIndicator } from './sidebar.js';
import '../iconsExtra.js';

function getSafeWidgetUrl(value) {
    const raw = String(value || '').trim();
    if (!raw || /[\u0000-\u001F\u007F"'<>]/.test(raw)) return '#';
    if (/^https?:\/\//i.test(raw)) return getSafeHttpUrl(raw) || '#';
    if (raw.startsWith('/') || raw.startsWith('#')) return raw.includes('..') ? '#' : raw;
    return '#';
}

let recommendedUsersRequest = null;
let sidebarOverflowResizeHandler = null;
let sidebarOverflowResizeTimer = null;
let sidebarOverflowAbortController = null;
let lastRightSidebarLinksHTML = null;
let lastRecommendationsHTML = null;

export async function loadRightSidebar() {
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

    let error = null;
    if (getRecommendedUsersCache() === null) {
        if (!recommendedUsersRequest) {
            recommendedUsersRequest = globalThis.NyaitterClientInstance.users
                .getRecommended({ limit: 3 })
                .then(
                    (data) => ({ data, error: null }),
                    (error) => ({ data: null, error }),
                )
                .then((result) => {
                    if (!result.error) {
                        setRecommendedUsersCache(
                            Array.isArray(result.data?.users) ? result.data.users : [],
                        );
                    }
                    return result;
                })
                .finally(() => {
                    recommendedUsersRequest = null;
                });
        }
        const result = await recommendedUsersRequest;
        error = result.error;
    }

    const data = getRecommendedUsersCache() || [];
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
    if (error || recommendedUsers.length === 0) {
        if (DOM.rightSidebar.recommendations && lastRecommendationsHTML !== '') {
            lastRecommendationsHTML = '';
            DOM.rightSidebar.recommendations.innerHTML = '';
        }
        return;
    }

    let recHTML = `<div class="widget-title">${t('nav.recommended_users')}</div>`;
    recHTML += recommendedUsers
        .map((user) => `<div class="widget-item recommend-user">
                <a href="#profile/${user.id}" class="profile-link" style="text-decoration:none; color:inherit; display:flex; align-items:center; gap:0.5rem;">
                    <img ${rankAvatarAttributes(user)} src="${getUserIconUrl(user)}" class="user-icon" style="width:40px;height:40px;" alt="${escapeHTML(user.name)}'s icon">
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
                        void loadRightSidebar();
                    }
                };
            });
    }
}

export function setupSidebarOverflowMenu() {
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
        existingOverflow
            .querySelectorAll(':scope > .nav-overflow-panel > a.nav-item')
            .forEach((item) => menu.insertBefore(item, existingOverflow));
        existingOverflow.remove();
        syncNavIndicator(menu);
    }

    if (matchesMedia('(max-width: 544px)')) return;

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

    if (!pinnedLinks.length && menuContentHeight() <= availableMenuHeight()) return;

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
        return;
    }

    sidebarOverflowAbortController = new AbortController();
    const { signal } = sidebarOverflowAbortController;

    const closeOverflow = () => {
        overflow.classList.remove('is-open');
        sidebar?.classList.remove('sidebar-overflow-open');
        panel.classList.add('hidden');
        toggle?.setAttribute('aria-expanded', 'false');
    };

    const positionOverflowPanel = () => {
        if (!toggle || panel.classList.contains('hidden')) return;
        const edgeMargin = 8;
        const gap = 6;
        const scale = getAppScale();
        const viewport = getVisualViewportSize();
        const toggleRect = toggle.getBoundingClientRect();
        const panelWidth = Math.min(
            240,
            Math.max(0, viewport.width - edgeMargin * 2),
        );
        panel.style.width = `${panelWidth / scale}px`;
        panel.style.maxHeight = `${Math.max(0, viewport.height - edgeMargin * 2) / scale}px`;

        // rect は視覚座標。判定は視覚座標に揃える。
        // ガラスのナビ内では position:fixed の基準がナビになるため、
        // style.top/left へ入れるときはナビの位置を差し引いてから scale で割り戻す。
        const panelRect = panel.getBoundingClientRect();
        const panelHeight = panelRect.height;
        const panelWidthAfterLayout = panelRect.width;
        const origin = fixedPanelOrigin(panel);
        const originTop = origin ? origin.top : 0;
        const originLeft = origin ? origin.left : 0;
        let top = toggleRect.bottom + gap;
        if (top + panelHeight > viewport.height - edgeMargin) {
            top = toggleRect.top - panelHeight - gap;
        }
        top = Math.max(
            edgeMargin,
            Math.min(top, viewport.height - panelHeight - edgeMargin),
        );
        const left = Math.max(
            edgeMargin,
            Math.min(
                toggleRect.left,
                viewport.width - panelWidthAfterLayout - edgeMargin,
            ),
        );
        panel.style.top = `${(top - originTop) / scale}px`;
        panel.style.left = `${(left - originLeft) / scale}px`;
    };

    const toggleOverflow = () => {
        const isOpen = overflow.classList.toggle('is-open');
        sidebar?.classList.toggle('sidebar-overflow-open', isOpen);
        panel.classList.toggle('hidden', !isOpen);
        toggle?.setAttribute('aria-expanded', String(isOpen));
        if (isOpen) positionOverflowPanel();
    };

    toggle?.addEventListener('click', (event) => {
        event.stopPropagation();
        toggleOverflow();
    }, { signal });

    document.addEventListener('click', (event) => {
        if (!overflow.contains(event.target)) closeOverflow();
    }, { signal });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeOverflow();
    }, { signal });

    syncNavIndicator(menu);
}
