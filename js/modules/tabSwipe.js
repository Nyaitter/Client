/**
 * tabSwipe.js
 * Comprehensive tab management and touch gesture module:
 * - Common initTabGroup() function for any screen with tabbed navigation
 * - Touch swipe left/right transitions between tabs with smooth animation
 * - Swiping right at the leftmost tab or on tabless screens opens the mobile sidebar
 * - Keyboard navigation (ArrowLeft / ArrowRight) for tabs
 * - Seamless integration with Pull-To-Refresh (PTR)
 */

import { clearRealtimeTimelineUpdate } from './cache.js';
import { switchTimelineTab } from '../screens/timelineScreen.js';
import { openMobileSidebar } from './sidebarMobile.js';
import { registerDynamicPtrHandler, unregisterDynamicPtrHandler } from './theme.js';

// Registry of active tab group controllers
const activeTabGroups = new Map();

/**
 * Trigger animated swipe visual feedback on a content container
 * @param {Element|string} container
 * @param {number} direction 1 for left swipe (moving to next), -1 for right swipe (moving to prev)
 */
export function triggerTabSwipeAnimation(container, direction) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el) return;
    el.classList.remove('tab-swipe-left', 'tab-swipe-right');
    void el.offsetWidth; // Force DOM reflow
    el.classList.add(direction > 0 ? 'tab-swipe-left' : 'tab-swipe-right');
    setTimeout(() => {
        el.classList.remove('tab-swipe-left', 'tab-swipe-right');
    }, 250);
}

// タイムラインのタブ切替は、画面の押し出しと同じ2層の動きにする。
// 切替前の投稿一覧をコピーして重ね、新しい一覧が入る画面と
// 反対側へ流す。単層の小さい移動では、スクロールに見えない。
const tabScrollTokens = new WeakMap();

export function beginTabScroll(container, direction) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (
        !el ||
        !el.parentElement ||
        document.documentElement.dataset.uiStyle !== 'modern' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
        return null;
    }
    const parent = el.parentElement;
    parent.querySelector(':scope > .modern-tab-leaving-layer')?.remove();
    const layer = el.cloneNode(true);
    layer.classList.remove('tab-swipe-left', 'tab-swipe-right', 'modern-tab-push-enter');
    layer.classList.add('modern-tab-leaving-layer');
    layer.removeAttribute('id');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.pointerEvents = 'none';
    layer.style.top = `${el.offsetTop}px`;
    layer.style.left = `${el.offsetLeft}px`;
    layer.style.width = `${el.offsetWidth}px`;
    for (const node of layer.querySelectorAll('[id]')) node.removeAttribute('id');
    for (const node of layer.querySelectorAll('iframe, video, audio')) node.remove();
    parent.insertBefore(layer, el);
    // 指で引いていた分の変形は、離脱層へ写したので本体からは外す。
    el.style.transition = '';
    el.style.transform = '';
    const token = (tabScrollTokens.get(el) || 0) + 1;
    tabScrollTokens.set(el, token);
    return { container: el, layer, direction, token };
}

// タブの中身の切替は、ここを通す。Modern は新旧2層のスクロール、
// それ以外は従来の小さな動きになる。change は中身の入れ替えで、
// Promise を返してもよい。終わったら離脱層を片付ける。
let pendingTabSwitchOffset = null;

export function setPendingTabSwitchOffset(offset) {
    pendingTabSwitchOffset = offset;
}

export function takePendingTabSwitchOffset() {
    const offset = pendingTabSwitchOffset;
    pendingTabSwitchOffset = null;
    return offset;
}

export function animateTabContentSwitch(container, direction, change) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el || !direction) {
        return Promise.resolve(change?.());
    }
    const fromOffset = takePendingTabSwitchOffset();
    const handle = beginTabScroll(el, direction);
    if (!handle) {
        triggerTabSwipeAnimation(el, direction);
        return Promise.resolve(change?.());
    }
    if (fromOffset !== null && fromOffset !== 0) {
        el.style.transition = 'none';
        el.style.transform = `translateX(${fromOffset + direction * el.offsetWidth}px)`;
    }
    let result;
    try {
        result = change?.();
    } catch (error) {
        endTabScroll(el, direction, handle, fromOffset);
        throw error;
    }
    return Promise.resolve(result).finally(() => {
        endTabScroll(el, direction, handle, fromOffset);
    });
}

export function endTabScroll(container, direction, handle, fromOffset = null) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el || !handle || handle.container !== el) return;
    if (tabScrollTokens.get(el) !== handle.token) {
        handle.layer.remove();
        return;
    }
    const layer = handle.layer;
    if (!layer.isConnected) return;
    if (fromOffset !== null && fromOffset !== 0) {
        const width = el.offsetWidth;
        layer.style.transition = 'none';
        layer.style.transform = `translateX(${fromOffset}px)`;
        el.style.transition = 'none';
        el.style.transform = `translateX(${fromOffset + direction * width}px)`;
        void el.offsetWidth;
        const transition = 'transform 0.3s cubic-bezier(0.05, 0.7, 0.1, 1)';
        layer.style.transition = transition;
        el.style.transition = transition;
        layer.style.transform = `translateX(${-direction * width}px)`;
        el.style.transform = 'translateX(0)';
        const clear = () => {
            layer.remove();
            if (tabScrollTokens.get(el) === handle.token) {
                el.style.transition = '';
                el.style.transform = '';
                el.classList.remove('modern-tab-push-enter');
                el.style.removeProperty('--modern-tab-enter');
            }
        };
        layer.addEventListener('transitionend', clear, { once: true });
        window.setTimeout(clear, 400);
        return;
    }
    el.style.setProperty('--modern-tab-enter', direction > 0 ? '100%' : '-100%');
    layer.style.setProperty('--modern-tab-exit', direction > 0 ? '-100%' : '100%');
    el.classList.remove('modern-tab-push-enter');
    void el.offsetWidth;
    el.classList.add('modern-tab-push-enter');
    layer.classList.add('modern-tab-push-leave');
    const clear = () => {
        layer.remove();
        if (tabScrollTokens.get(el) === handle.token) {
            el.style.transition = '';
            el.style.transform = '';
            el.classList.remove('modern-tab-push-enter');
            el.style.removeProperty('--modern-tab-enter');
        }
    };
    layer.addEventListener('animationend', clear, { once: true });
    window.setTimeout(clear, 400);
}

/**
 * Helper to get the tab identifier from a button element
 * @param {Element} button
 * @returns {string}
 */
export function getTabKeyFromButton(button) {
    if (!button || !(button instanceof Element)) return '';
    return button.dataset.tab
        || button.dataset.subTab
        || button.dataset.dmTab
        || button.dataset.groupTab
        || button.dataset.roleTab
        || button.dataset.manageTab
        || button.getAttribute('data-tab-key')
        || '';
}

/**
 * Safely scrolls a tab button to center inside its own scrollable tab bar container
 * WITHOUT triggering parent/window scroll shifts or moving fixed mobile headers/navs.
 * @param {Element} tabButton
 */
export function scrollTabIntoCenter(tabButton) {
    if (!tabButton || !(tabButton instanceof Element)) return;

    // Traverse up to find the actual horizontally scrollable container
    let container = tabButton.parentElement;
    while (container && container !== document.body && container !== document.documentElement) {
        const style = window.getComputedStyle(container);
        const overflowX = style.overflowX;
        const hasScrollableOverflow = overflowX === 'auto' || overflowX === 'scroll';
        if (hasScrollableOverflow || container.scrollWidth > container.clientWidth + 2) {
            if (container.clientWidth > 0) break;
        }
        container = container.parentElement;
    }

    if (!container || container === document.body || container === document.documentElement) {
        container = tabButton.closest(
            '.timeline-tabs-sticky-container, .timeline-tabs, #profile-tabs, #profile-sub-tabs-container, .profile-sub-tabs, .dm-tabs-container, .group-ui-post-tabs, .group-ui-manage-tabs, .settings-group-list'
        ) || tabButton.parentElement;
    }

    if (!container) return;

    // Calculate accurate position of button relative to scroll container
    const buttonRect = tabButton.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const relativeLeft = buttonRect.left - containerRect.left + container.scrollLeft;

    const containerWidth = container.clientWidth;
    const buttonWidth = tabButton.offsetWidth || buttonRect.width;
    const targetScrollLeft = relativeLeft - (containerWidth / 2) + (buttonWidth / 2);

    try {
        container.scrollTo({
            left: Math.max(0, targetScrollLeft),
            behavior: 'smooth',
        });
    } catch (_) {
        container.scrollLeft = Math.max(0, targetScrollLeft);
    }
}

/**
 * Initialize a Tab Group with full swipe, keyboard, and PTR support.
 * @param {Object} options
 * @param {Element|string} options.container - Tab buttons container (e.g. '.timeline-tabs', '#profile-tabs')
 * @param {string} [options.tabSelector] - Selector for tab buttons
 * @param {Element|string} [options.contentContainer] - Content element to animate on swipe
 * @param {string} [options.activeClass='active'] - Active class name
 * @param {Function} [options.getTabKey] - Custom extractor for tab key
 * @param {Function} [options.onTabChange] - Callback when a tab is selected (key, button, prevKey)
 * @param {Function} [options.onRefresh] - Pull-to-refresh callback for this tab group
 * @param {boolean} [options.enableSwipe=true] - Enable swipe gesture navigation
 * @param {boolean} [options.enableKeyboard=true] - Enable arrow key navigation
 * @param {string} [options.groupId] - Unique ID for registering this group
 * @returns {Object} Tab group controller
 */
export function initTabGroup(options = {}) {
    const {
        container,
        tabSelector = '.tab-button, .timeline-tab-button, .dm-tab-button, .settings-group-button, [data-tab], [data-sub-tab], [data-dm-tab]',
        contentContainer = null,
        activeClass = 'active',
        getTabKey = getTabKeyFromButton,
        onTabChange = null,
        onRefresh = null,
        enableSwipe = true,
        enableKeyboard = true,
        groupId = null,
    } = options;

    const containerEl = typeof container === 'string' ? document.querySelector(container) : container;
    if (!containerEl) {
        return {
            switchTab: () => {},
            nextTab: () => {},
            prevTab: () => {},
            getActiveTab: () => null,
            getTabs: () => [],
            destroy: () => {},
        };
    }

    const resolvedGroupId = groupId || `tab-group-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    function getTabButtons() {
        return Array.from(containerEl.querySelectorAll(tabSelector))
            .filter((btn) => !btn.classList.contains('hidden') && btn.offsetParent !== null);
    }

    function getActiveButton() {
        const tabs = getTabButtons();
        return tabs.find((btn) => btn.classList.contains(activeClass)) || tabs[0] || null;
    }

    function getActiveKey() {
        const activeBtn = getActiveButton();
        return activeBtn ? getTabKey(activeBtn) : null;
    }

    function switchTab(targetKeyOrIndex, triggerCallback = true, direction = 0) {
        const tabs = getTabButtons();
        if (tabs.length === 0) return null;

        let targetBtn = null;
        if (typeof targetKeyOrIndex === 'number') {
            targetBtn = tabs[targetKeyOrIndex];
        } else {
            targetBtn = tabs.find((btn) => getTabKey(btn) === String(targetKeyOrIndex));
        }

        if (!targetBtn) return null;

        const prevBtn = getActiveButton();
        const prevKey = prevBtn ? getTabKey(prevBtn) : null;
        const newKey = getTabKey(targetBtn);

        // Update active class on all tabs
        tabs.forEach((btn) => {
            btn.classList.toggle(activeClass, btn === targetBtn);
            if (btn.hasAttribute('aria-selected')) {
                btn.setAttribute('aria-selected', btn === targetBtn ? 'true' : 'false');
            }
        });

        // Smooth scroll tab into view horizontally inside its own tab bar
        scrollTabIntoCenter(targetBtn);

        // Trigger swipe visual feedback on content container if supplied
        if (direction !== 0 && contentContainer) {
            triggerTabSwipeAnimation(contentContainer, direction);
        }

        if (triggerCallback && typeof onTabChange === 'function') {
            onTabChange(newKey, targetBtn, prevKey);
        }

        return targetBtn;
    }

    function nextTab(triggerCallback = true) {
        const tabs = getTabButtons();
        const activeIndex = tabs.findIndex((btn) => btn.classList.contains(activeClass));
        if (activeIndex === -1 || activeIndex >= tabs.length - 1) return null;
        return switchTab(activeIndex + 1, triggerCallback, 1);
    }

    function prevTab(triggerCallback = true) {
        const tabs = getTabButtons();
        const activeIndex = tabs.findIndex((btn) => btn.classList.contains(activeClass));
        if (activeIndex <= 0) return null;
        return switchTab(activeIndex - 1, triggerCallback, -1);
    }

    // Bind tab clicks
    const handleClick = (e) => {
        const btn = e.target.closest(tabSelector);
        if (!btn || !containerEl.contains(btn)) return;
        const key = getTabKey(btn);
        switchTab(key, true);
    };
    containerEl.addEventListener('click', handleClick);

    // Bind keyboard navigation (ArrowLeft / ArrowRight)
    const handleKeyDown = (e) => {
        if (!enableKeyboard) return;
        if (e.key === 'ArrowRight') {
            const next = nextTab(true);
            if (next) {
                e.preventDefault();
                next.focus();
            }
        } else if (e.key === 'ArrowLeft') {
            const prev = prevTab(true);
            if (prev) {
                e.preventDefault();
                prev.focus();
            }
        }
    };
    containerEl.addEventListener('keydown', handleKeyDown);

    // Register PTR handler if provided
    if (typeof onRefresh === 'function') {
        registerDynamicPtrHandler(resolvedGroupId, onRefresh);
    }

    const controller = {
        id: resolvedGroupId,
        container: containerEl,
        contentContainer,
        enableSwipe,
        switchTab,
        nextTab,
        prevTab,
        getActiveTab: getActiveKey,
        getActiveButton,
        getTabs: getTabButtons,
        destroy: () => {
            containerEl.removeEventListener('click', handleClick);
            containerEl.removeEventListener('keydown', handleKeyDown);
            if (typeof onRefresh === 'function') {
                unregisterDynamicPtrHandler(resolvedGroupId);
            }
            activeTabGroups.delete(resolvedGroupId);
        },
    };

    activeTabGroups.set(resolvedGroupId, controller);
    return controller;
}

let isListening = false;

/**
 * Setup global swipe gestures for tabs and mobile sidebar
 */
export function setupTabSwipeNavigation() {
    if (isListening) return;
    isListening = true;

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let tracking = false;
    let isHorizontalGesture = false;
    let fromHeader = false;

    const MIN_DISTANCE = 45; // Minimum horizontal distance in px
    const MAX_TIME = 550; // Max duration in ms for a swipe gesture
    const RATIO = 1.35; // Must be at least 1.35x more horizontal than vertical

    // スワイプ中は中身が指に付いて動く。Modern のときだけ。
    let followEl = null;
    let followDx = 0;
    let followActive = false;

    const canFollowFinger = () =>
        document.documentElement.dataset.uiStyle === 'modern' &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const followContentEl = (screen) => {
        if (screen === 'home') return document.getElementById('timeline');
        if (screen === 'profile') return document.getElementById('profile-content');
        if (screen === 'dm') return document.getElementById('dm-list-container');
        if (screen === 'group') {
            return document.getElementById('group-content') || document.getElementById('groups-container');
        }
        return null;
    };

    const visibleTabs = (selector) =>
        Array.from(document.querySelectorAll(selector))
            .filter((btn) => !btn.classList.contains('hidden') && btn.offsetParent !== null);

    const tabStepExists = (screen, direction) => {
        let tabs = [];
        if (screen === 'home') tabs = visibleTabs('.timeline-tabs .timeline-tab-button');
        else if (screen === 'profile') {
            tabs = visibleTabs('#profile-sub-tabs-container .tab-button');
            if (tabs.length === 0) tabs = visibleTabs('#profile-tabs .tab-button');
        }
        else if (screen === 'dm') tabs = visibleTabs('.dm-tabs-container .dm-tab-button');
        else if (screen === 'group') tabs = visibleTabs('.group-ui-post-tabs .tab-button, .group-ui-manage-tabs .settings-group-button');
        else return false;
        if (tabs.length === 0) return false;
        const activeIndex = tabs.findIndex((btn) => btn.classList.contains('active'));
        if (activeIndex === -1) return false;
        const targetIndex = activeIndex + direction;
        return targetIndex >= 0 && targetIndex < tabs.length;
    };

    const cancelFollow = () => {
        if (!followActive || !followEl) {
            followActive = false;
            followEl = null;
            followDx = 0;
            return;
        }
        const el = followEl;
        followActive = false;
        followEl = null;
        followDx = 0;
        el.style.transition = 'transform 0.2s ease-out';
        el.style.transform = 'translateX(0)';
        window.setTimeout(() => {
            el.style.transition = '';
            el.style.transform = '';
        }, 220);
    };

    function isInteractiveOrScrollable(target) {
        if (!target || !(target instanceof Element)) return false;
        // 下部メニューやサイドメニューから始まるスワイプは、タブ切替や
        // サイドメニューを開くきっかけにしない。タイムライン本体の
        // スワイプ切替は残す。
        if (target.closest('#left-nav, .mobile-sidebar-menu')) {
            return true;
        }
        // Ignore text inputs/areas while typing, active modal dialogs and toasts
        if (target.closest('textarea, input[type="text"], input[type="search"], input[type="password"], [contenteditable="true"], .modal-overlay:not(.hidden), #image-preview-modal:not(.hidden), .nyaitter-toast, #advanced-theme-editor, #advtheme-rotate-handle')) {
            return true;
        }
        // Ignore tap/swipe starting on tab buttons or tab bar containers
        if (target.closest('.tab-button, .timeline-tab-button, .dm-tab-button, .settings-group-button, [data-tab], [data-sub-tab], [data-dm-tab], [data-group-tab], [data-role-tab], [data-manage-tab], [data-tab-key], [role="tab"], .timeline-tabs, .timeline-tabs-sticky-container, #profile-tabs, #profile-sub-tabs-container, .profile-sub-tabs, .dm-tabs-container, .group-ui-post-tabs, .group-ui-manage-tabs, .settings-group-list, .tabs-container, [role="tablist"]')) {
            return true;
        }
        // Check active dynamic tab group containers
        for (const controller of activeTabGroups.values()) {
            if (controller.container && controller.container.contains(target)) {
                return true;
            }
        }
        // Ignore swipes starting on content that can scroll horizontally itself
        let scroller = target;
        while (scroller && scroller !== document.body) {
            const style = window.getComputedStyle(scroller);
            if ((style.overflowX === 'auto' || style.overflowX === 'scroll')
                && scroller.scrollWidth > scroller.clientWidth + 8) {
                return true;
            }
            scroller = scroller.parentElement;
        }
        return false;
    }

    function getActiveScreenContext() {
        // If a modal or sidebar is open, ignore
        if (document.body.classList.contains('mobile-sidebar-open')) return null;
        if (document.querySelector('.modal-overlay:not(.hidden)')) return null;

        const hash = window.location.hash || '#';
        if (hash === '' || hash === '#') {
            const mainScreen = document.getElementById('main-screen');
            if (mainScreen && !mainScreen.classList.contains('hidden')) {
                return 'home';
            }
        }
        if (hash.startsWith('#profile')) {
            const profileScreen = document.getElementById('profile-screen');
            if (profileScreen && !profileScreen.classList.contains('hidden')) {
                return 'profile';
            }
        }
        if (hash === '#dm' || hash.startsWith('#dm/')) {
            const dmScreen = document.getElementById('dm-screen');
            if (dmScreen && !dmScreen.classList.contains('hidden')) {
                return 'dm';
            }
        }
        if (hash === '#notifications') {
            const notificationsScreen = document.getElementById('notifications-screen');
            if (notificationsScreen && !notificationsScreen.classList.contains('hidden')) {
                return 'notifications';
            }
        }
        if (hash === '#groups' || hash.startsWith('#group/')) {
            const groupScreen = document.getElementById('group-screen') || document.getElementById('groups-screen');
            if (groupScreen && !groupScreen.classList.contains('hidden')) {
                return 'group';
            }
        }
        return 'other';
    }

    function handleDynamicTabGroupSwipe(direction) {
        // Check dynamically registered active tab groups first
        for (const controller of activeTabGroups.values()) {
            if (!controller.enableSwipe) continue;
            if (controller.container && document.body.contains(controller.container) && controller.container.offsetParent !== null) {
                const tabs = controller.getTabs();
                if (tabs.length === 0) continue;
                const activeIndex = tabs.findIndex((btn) => btn.classList.contains('active'));
                if (activeIndex === -1) continue;

                // Swiping right on the leftmost tab opens mobile sidebar
                if (direction === -1 && activeIndex === 0) {
                    openMobileSidebar();
                    return true;
                }

                if (direction === 1 && activeIndex < tabs.length - 1) {
                    controller.nextTab(true);
                    return true;
                } else if (direction === -1 && activeIndex > 0) {
                    controller.prevTab(true);
                    return true;
                }
            }
        }
        return false;
    }

    function handleHomeSwipe(direction) {
        // direction: 1 for swipe left (next tab), -1 for swipe right (prev tab / sidebar)
        const tabs = Array.from(document.querySelectorAll('.timeline-tabs .timeline-tab-button'))
            .filter((btn) => !btn.classList.contains('hidden') && btn.offsetParent !== null);

        if (tabs.length === 0) {
            if (direction === -1) openMobileSidebar();
            return;
        }

        const activeIndex = tabs.findIndex((btn) => btn.classList.contains('active'));
        if (activeIndex === -1) return;

        // If swiping right on the leftmost tab (index 0), open the mobile sidebar
        if (direction === -1 && activeIndex === 0) {
            openMobileSidebar();
            return;
        }

        const targetIndex = activeIndex + direction;
        if (targetIndex >= 0 && targetIndex < tabs.length) {
            const targetBtn = tabs[targetIndex];
            clearRealtimeTimelineUpdate();
            void animateTabContentSwitch(document.getElementById('timeline'), direction, () =>
                switchTimelineTab(targetBtn.dataset.tab, {
                    forceRefresh: false,
                    resetScroll: false,
                }),
            );
            scrollTabIntoCenter(targetBtn);
        }
    }

    function handleProfileSwipe(direction) {
        // Check sub-tabs first (following/followers list)
        const subTabs = Array.from(document.querySelectorAll('#profile-sub-tabs-container .tab-button'))
            .filter((btn) => !btn.classList.contains('hidden') && btn.offsetParent !== null);
        if (subTabs.length > 0) {
            const activeIndex = subTabs.findIndex((btn) => btn.classList.contains('active'));
            if (activeIndex !== -1) {
                if (direction === -1 && activeIndex === 0) {
                    openMobileSidebar();
                    return;
                }
                const targetIndex = activeIndex + direction;
                if (targetIndex >= 0 && targetIndex < subTabs.length) {
                    subTabs[targetIndex].click();
                    return;
                }
            }
        }

        // Main profile tabs
        const mainTabs = Array.from(document.querySelectorAll('#profile-tabs .tab-button'))
            .filter((btn) => !btn.classList.contains('hidden') && btn.offsetParent !== null);
        if (mainTabs.length === 0) {
            if (direction === -1) openMobileSidebar();
            return;
        }

        const activeIndex = mainTabs.findIndex((btn) => btn.classList.contains('active'));
        if (activeIndex === -1) return;

        // If swiping right on the leftmost tab (index 0), open the mobile sidebar
        if (direction === -1 && activeIndex === 0) {
            openMobileSidebar();
            return;
        }

        const targetIndex = activeIndex + direction;
        if (targetIndex >= 0 && targetIndex < mainTabs.length) {
            const targetBtn = mainTabs[targetIndex];
            targetBtn.click();
            scrollTabIntoCenter(targetBtn);
        }
    }

    function handleDmSwipe(direction) {
        const dmTabs = Array.from(document.querySelectorAll('.dm-tabs-container .dm-tab-button'))
            .filter((btn) => !btn.classList.contains('hidden') && btn.offsetParent !== null);
        if (dmTabs.length > 0) {
            const activeIndex = dmTabs.findIndex((btn) => btn.classList.contains('active'));
            if (activeIndex !== -1) {
                if (direction === -1 && activeIndex === 0) {
                    openMobileSidebar();
                    return;
                }
                const targetIndex = activeIndex + direction;
                if (targetIndex >= 0 && targetIndex < dmTabs.length) {
                    dmTabs[targetIndex].click();
                    triggerTabSwipeAnimation(document.getElementById('dm-list-container'), direction);
                    return;
                }
            }
        }
        if (direction === -1) openMobileSidebar();
    }

    function handleGroupSwipe(direction) {
        const groupTabs = Array.from(document.querySelectorAll('.group-ui-post-tabs .tab-button, .group-ui-manage-tabs .settings-group-button'))
            .filter((btn) => !btn.classList.contains('hidden') && btn.offsetParent !== null);
        if (groupTabs.length > 0) {
            const activeIndex = groupTabs.findIndex((btn) => btn.classList.contains('active'));
            if (activeIndex !== -1) {
                if (direction === -1 && activeIndex === 0) {
                    openMobileSidebar();
                    return;
                }
                const targetIndex = activeIndex + direction;
                if (targetIndex >= 0 && targetIndex < groupTabs.length) {
                    groupTabs[targetIndex].click();
                    triggerTabSwipeAnimation(document.getElementById('group-content') || document.getElementById('groups-container'), direction);
                    return;
                }
            }
        }
        if (direction === -1) openMobileSidebar();
    }

    document.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) {
            tracking = false;
            fromHeader = false;
            cancelFollow();
            return;
        }
        const screen = getActiveScreenContext();
        if (!screen) {
            tracking = false;
            fromHeader = false;
            return;
        }
        const target = e.target;
        if (isInteractiveOrScrollable(target)) {
            tracking = false;
            fromHeader = false;
            return;
        }

        // 上のヘッダー（ボタン類を除く）から始まった右スワイプは、
        // サイドメニューを開く。
        fromHeader = target instanceof Element
            && Boolean(target.closest('#page-header'))
            && !target.closest('button, a, input, textarea, [role="button"], [contenteditable="true"]');

        const touch = e.touches[0];
        startX = touch.clientX;
        startY = touch.clientY;
        startTime = Date.now();
        tracking = true;
        isHorizontalGesture = false;
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
        if (!tracking) return;
        const touch = e.touches[0];
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;

        if (!isHorizontalGesture) {
            if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
                if (Math.abs(dx) > Math.abs(dy) * 1.15) {
                    isHorizontalGesture = true;
                } else {
                    tracking = false;
                }
            }
        }
        if (isHorizontalGesture && !fromHeader && canFollowFinger()) {
            if (!followActive) {
                const screen = getActiveScreenContext();
                const el = screen ? followContentEl(screen) : null;
                if (el) {
                    followActive = true;
                    followEl = el;
                }
            }
            if (followActive && followEl) {
                const screen = getActiveScreenContext();
                const direction = dx < 0 ? 1 : -1;
                const canSwitch = tabStepExists(screen, direction);
                const rawDx = canSwitch ? dx : dx * 0.3;
                const maxDx = followEl.offsetWidth * 0.6;
                followDx = Math.max(-maxDx, Math.min(maxDx, rawDx));
                followEl.style.transition = 'none';
                followEl.style.transform = `translateX(${followDx}px)`;
            }
        }
    }, { passive: true });

    document.addEventListener('touchend', (e) => {
        if (!tracking) return;
        tracking = false;
        const wasFromHeader = fromHeader;
        fromHeader = false;
        const follow = followActive && followEl ? { el: followEl, dx: followDx } : null;
        followActive = false;
        followEl = null;
        followDx = 0;
        const snapFollowBack = () => {
            if (!follow) return;
            const el = follow.el;
            el.style.transition = 'transform 0.2s ease-out';
            el.style.transform = 'translateX(0)';
            window.setTimeout(() => {
                el.style.transition = '';
                el.style.transform = '';
            }, 220);
        };

        const touch = e.changedTouches[0];
        if (!touch) {
            snapFollowBack();
            return;
        }

        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        const elapsed = Date.now() - startTime;

        if (elapsed > MAX_TIME) {
            snapFollowBack();
            return;
        }
        if (Math.abs(dx) < MIN_DISTANCE) {
            snapFollowBack();
            return;
        }
        if (Math.abs(dx) < Math.abs(dy) * RATIO) {
            snapFollowBack();
            return;
        }

        const screen = getActiveScreenContext();
        if (!screen) {
            snapFollowBack();
            return;
        }

        // dx < 0: finger swiped left -> next tab (direction = +1)
        // dx > 0: finger swiped right -> prev tab / open sidebar (direction = -1)
        const direction = dx < 0 ? 1 : -1;

        // 指に付いていた分を、切替の出発点として渡す。切替が起きなければ
        // そのまま戻す。
        if (follow) setPendingTabSwitchOffset(follow.dx);

        // ヘッダーからの右スワイプはサイドメニューを開く
        if (wasFromHeader) {
            if (direction === -1) openMobileSidebar();
            if (takePendingTabSwitchOffset() !== null) snapFollowBack();
            return;
        }

        // First attempt dynamically registered tab controller swipe
        if (handleDynamicTabGroupSwipe(direction)) {
            if (takePendingTabSwitchOffset() !== null) snapFollowBack();
            return;
        }

        if (screen === 'home') {
            handleHomeSwipe(direction);
        } else if (screen === 'profile') {
            handleProfileSwipe(direction);
        } else if (screen === 'dm') {
            handleDmSwipe(direction);
        } else if (screen === 'group') {
            handleGroupSwipe(direction);
        } else if (screen === 'other') {
            if (direction === -1) {
                openMobileSidebar();
            }
        }
        if (follow && takePendingTabSwitchOffset() !== null) snapFollowBack();
    }, { passive: true });

    document.addEventListener('touchcancel', () => {
        tracking = false;
        fromHeader = false;
        cancelFollow();
    }, { passive: true });
}
