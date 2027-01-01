import { animateTabContentSwitch } from './tabContentMotion.js';
import { activeTabGroups, getTabKeyFromButton, scrollTabIntoCenter } from './tabSwipe.js';
import { registerDynamicPtrHandler, unregisterDynamicPtrHandler } from './theme.js';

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
        tabSelector = '.tab-button, .timeline-tab-button, .settings-group-button, [data-tab], [data-sub-tab]',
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

        // 向きが渡されていないときは、タブの並びから決める。
        if (direction === 0 && prevBtn) {
            const prevIndex = tabs.indexOf(prevBtn);
            const nextIndex = tabs.indexOf(targetBtn);
            if (prevIndex >= 0 && nextIndex >= 0 && prevIndex !== nextIndex) {
                direction = nextIndex > prevIndex ? 1 : -1;
            }
        }

        if (triggerCallback && typeof onTabChange === 'function') {
            // 中身の切替は、ホームのタイムラインと同じ一枚の面の
            // スクロールで動かす。Modern でないときは、従来の
            // 小さい動きにフォールバックする。
            if (direction !== 0 && contentContainer) {
                void animateTabContentSwitch(contentContainer, direction, () =>
                    onTabChange(newKey, targetBtn, prevKey),
                );
            } else {
                onTabChange(newKey, targetBtn, prevKey);
            }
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
