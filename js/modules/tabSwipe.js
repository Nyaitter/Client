/**
 * tabSwipe.js
 * Comprehensive tab management and touch gesture module:
 * - Common initTabGroup() function for any screen with tabbed navigation
 * - Touch swipe left/right transitions between tabs with smooth animation
 * - Swiping right at the leftmost tab or on tabless screens opens the mobile sidebar
 * - Keyboard navigation (ArrowLeft / ArrowRight) for tabs
 * - Seamless integration with Pull-To-Refresh (PTR)
 */

import { isNativeMediaControlTarget } from '../utils/nativeMedia.js';
import { clearRealtimeTimelineUpdate } from './cache.js';
import { switchTimelineTab, getTimelineSnapshot } from '../screens/timelineScreen.js';
import { getCurrentTimelineTab } from '../state.js';
import { loadHomeTabMotion } from './homeTabMotionLoader.js';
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

// タブの切替は、旧一覧と新一覧を横に並べた一枚の面を滑らせる。
// 指の動きにもそのまま付いて動く。重ねた二層の押し出しでは、
// 移動先が別々に滑り込んでスライドに見える。
const tabScrollTokens = new WeakMap();

// 指で引いていた一覧の移動分。離したときの切替にそのまま引き継ぐ。
const pendingTabSwitchOffsets = new WeakMap();
let activeFollow = null;

function resetFollowElement(el) {
    if (!el) return;
    if (el._tabFollowResetTimer) {
        window.clearTimeout(el._tabFollowResetTimer);
        el._tabFollowResetTimer = null;
    }
    el.style.transition = '';
    el.style.transform = '';
    el.classList.remove('modern-tab-following');
}

function finishFollowForSwitch(el) {
    if (!pendingTabSwitchOffsets.has(el)) return null;
    const offset = pendingTabSwitchOffsets.get(el);
    pendingTabSwitchOffsets.delete(el);
    if (activeFollow && activeFollow.el === el) {
        activeFollow.peek?.remove();
        activeFollow = null;
    }
    resetFollowElement(el);
    return offset;
}

function cancelActiveFollow() {
    if (!activeFollow) return;
    const follow = activeFollow;
    activeFollow = null;
    if (follow.homeGesture) {
        loadHomeTabMotion.current?.cancelHomeTabGesture(follow.homeGesture);
        return;
    }
    follow.peek?.remove();
    const el = follow.el;
    if (!el) return;
    if (Math.abs(follow.dx) > 1) {
        el.style.transition = 'transform 0.2s ease-out';
        el.style.transform = 'translateX(0px)';
        if (el._tabFollowResetTimer) window.clearTimeout(el._tabFollowResetTimer);
        el._tabFollowResetTimer = window.setTimeout(() => {
            el._tabFollowResetTimer = null;
            el.style.transition = '';
            el.style.transform = '';
            el.classList.remove('modern-tab-following');
        }, 220);
    } else {
        resetFollowElement(el);
    }
}

export function beginTabScroll(container, direction, fromOffset = null) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (
        !el ||
        !el.parentElement ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
        return null;
    }
    // 引いていた変形は面の位置へ写すので、面に入れる前に本体から外す。
    if (fromOffset !== null || el.style.transform) resetFollowElement(el);
    // 前の切替の帯が残っていることがある。中に入っている要素は外へ
    // 戻してから、帯を片付ける。中に残したまま測ると幅が半分になり、
    // 一覧が細い列のまま崩れる。
    const enclosing = el.parentElement.closest('.modern-tab-scroll-strip');
    if (enclosing) {
        const outer = enclosing.parentElement;
        if (outer) outer.insertBefore(el, enclosing);
        enclosing.remove();
    }
    const parent = el.parentElement;
    parent.querySelectorAll(':scope > .modern-tab-scroll-strip').forEach((stale) => stale.remove());
    const width = el.offsetWidth;
    if (!(width > 0)) return null;
    const oldPane = el.cloneNode(true);
    oldPane.classList.remove('tab-swipe-left', 'tab-swipe-right');
    oldPane.removeAttribute('id');
    oldPane.setAttribute('aria-hidden', 'true');
    oldPane.style.pointerEvents = 'none';
    for (const node of oldPane.querySelectorAll('[id]')) node.removeAttribute('id');
    for (const node of oldPane.querySelectorAll('iframe, video, audio')) node.remove();
    const strip = document.createElement('div');
    strip.className = 'modern-tab-scroll-strip';
    // 面の幅を実寸で固定する。親の幅から計算させると、囲みの余白や
    // 端数で1画面分ずれ、滑らせた先に白い帯が残る。
    strip.style.width = `${width * 2}px`;
    parent.insertBefore(strip, el);
    if (direction > 0) strip.append(oldPane, el);
    else strip.append(el, oldPane);
    // 指で引いていた分の変形は、面の位置へ写したので本体からは外す。
    el.style.transition = '';
    el.style.transform = '';
    const startOffset = fromOffset || 0;
    strip.style.transition = 'none';
    strip.style.transform = direction > 0
        ? `translateX(${startOffset}px)`
        : `translateX(${-width + startOffset}px)`;
    const token = (tabScrollTokens.get(el) || 0) + 1;
    tabScrollTokens.set(el, token);
    return { container: el, strip, token, width };
}

// タブの中身の切替は、ここを通す。Modern は新旧を並べた一枚の面の
// スクロール、それ以外は従来の小さな動きになる。change は中身の
// 入れ替えで、Promise を返してもよい。終わったら面を片付ける。
export function animateTabContentSwitch(container, direction, change) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el || !direction) {
        return Promise.resolve(change?.());
    }
    // 指で引いていた一覧なら、その位置から続ける。
    const fromOffset = finishFollowForSwitch(el);
    const handle = beginTabScroll(el, direction, fromOffset);
    if (!handle) {
        triggerTabSwipeAnimation(el, direction);
        return Promise.resolve(change?.());
    }
    const width = handle.width;
    const startOffset = fromOffset || 0;
    // 行き先の一覧が描かれるまでは、今の一覧の面を見せたままにする。
    // 描かれる前の空の面を指の位置へ動かすと、画面の半分が白くなる。
    handle.strip.style.transition = 'none';
    handle.strip.style.transform = `translateX(${direction > 0 ? startOffset : -width + startOffset}px)`;
    void handle.strip.offsetWidth;
    // 行き先の面には、中身が描かれるまで読み込み中の目印を重ねる。
    // ただし、切替と同時に読み込み済みの中身が置かれた場合は、その中身を
    // 目印で隠さない。
    const childrenBefore = el.childElementCount;
    let result;
    try {
        result = change?.();
    } catch (error) {
        endTabScroll(el, direction, handle);
        throw error;
    }
    const childrenAfter = el.childElementCount;
    const hasPreviewContent = childrenAfter > 1 && childrenAfter !== childrenBefore;
    const loadingPane = hasPreviewContent ? null : document.createElement('div');
    if (loadingPane) {
        loadingPane.className = 'modern-tab-loading-pane';
        loadingPane.dataset.side = direction > 0 ? 'right' : 'left';
        loadingPane.innerHTML = '<div class="spinner" aria-hidden="true"></div>';
        handle.strip.appendChild(loadingPane);
    }
    // 中身の入れ替えが終わっても、新しい面がまだ描かれていないことがある。
    // 描かれる前に滑らせると、行き先が白いまま流れて見える。2フレーム
    // 待ってから滑らせる。
    return Promise.resolve(result)
        .then(() => {
            loadingPane?.remove();
            return new Promise((resolve) => {
                requestAnimationFrame(() => requestAnimationFrame(resolve));
            });
        })
        .finally(() => {
            loadingPane?.remove();
            endTabScroll(el, direction, handle);
        });
}

export function endTabScroll(container, direction, handle) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el || !handle || handle.container !== el) return;
    const strip = handle.strip;
    if (!strip.isConnected) return;
    // 要素を帯の外へ戻す。帯がまだ他の帯の中にあるときは、外側の
    // 帯のさらに外へ出す。
    const releaseElement = () => {
        if (!strip.contains(el)) return;
        let outer = strip;
        while (outer.parentElement?.closest('.modern-tab-scroll-strip')) {
            outer = outer.parentElement.closest('.modern-tab-scroll-strip');
        }
        outer.parentElement?.insertBefore(el, outer);
    };
    if (tabScrollTokens.get(el) !== handle.token) {
        releaseElement();
        strip.remove();
        return;
    }
    const width = handle.width;
    strip.style.transition = 'transform 0.3s cubic-bezier(0.05, 0.7, 0.1, 1)';
    strip.style.transform = `translateX(${direction > 0 ? -width : 0}px)`;
    const clear = () => {
        const current = tabScrollTokens.get(el) === handle.token;
        releaseElement();
        if (current) {
            strip.style.width = '';
            el.style.transition = '';
            el.style.transform = '';
        }
        strip.remove();
    };
    strip.addEventListener('transitionend', clear, { once: true });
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
        if (hasScrollableOverflow && container.scrollWidth > container.clientWidth + 2 && container.clientWidth > 0) break;
        container = container.parentElement;
    }

    if (!container || container === document.body || container === document.documentElement) {
        container = tabButton.closest(
            '.timeline-tabs-sticky-container, .timeline-tabs, #profile-tabs, #profile-sub-tabs-container, .profile-sub-tabs, .group-ui-post-tabs, .group-ui-manage-tabs, .settings-group-list'
        ) || tabButton.parentElement;
    }

    if (!container) return;

    const buttonRect = tabButton.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const center = containerRect.left + container.clientLeft + container.clientWidth / 2;
    const targetScrollLeft = container.scrollLeft + buttonRect.left + buttonRect.width / 2 - center;

    try {
        container.scrollTo({
            left: targetScrollLeft,
            behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
    } catch (_) {
        container.scrollLeft = targetScrollLeft;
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

let isListening = false;

function canFollowFinger() {
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getVisibleTabButtons(selector) {
    return Array.from(document.querySelectorAll(selector))
        .filter((btn) => !btn.classList.contains('hidden') && btn.offsetParent !== null);
}

// スワイプで切り替わる一覧とタブを、今の画面から探す。
// keys はタブの識別子で、スワイプ中に見せる読み込み済みの中身を引くのに使う。
function getActiveSwipeTarget(screen) {
    for (const controller of activeTabGroups.values()) {
        if (!controller.enableSwipe) continue;
        if (!controller.container || !document.body.contains(controller.container) || controller.container.offsetParent === null) continue;
        const tabs = controller.getTabs();
        if (tabs.length === 0) continue;
        const activeIndex = tabs.findIndex((btn) => btn.classList.contains('active'));
        if (activeIndex === -1) continue;
        const el = controller.contentContainer;
        if (!el || !el.isConnected) continue;
        return { el, count: tabs.length, activeIndex, keys: tabs.map(getTabKeyFromButton) };
    }
    if (screen === 'home') {
        const tabs = getVisibleTabButtons('.timeline-tabs .timeline-tab-button');
        const activeIndex = tabs.findIndex((btn) => btn.classList.contains('active'));
        const el = document.getElementById('timeline');
        if (tabs.length && activeIndex !== -1 && el) {
            return {
                el,
                count: tabs.length,
                activeIndex,
                keys: tabs.map(getTabKeyFromButton),
                // ホームはタブごとに、最後に描かれていた一覧を覚えている。
                home: true,
                snapshotFor: (index) => getTimelineSnapshot(getTabKeyFromButton(tabs[index])),
            };
        }
        return null;
    }
    if (screen === 'profile') {
        const subTabs = getVisibleTabButtons('#profile-sub-tabs-container .tab-button');
        const tabs = subTabs.length ? subTabs : getVisibleTabButtons('#profile-tabs .tab-button');
        const activeIndex = tabs.findIndex((btn) => btn.classList.contains('active'));
        const el = document.getElementById('profile-content');
        if (tabs.length && activeIndex !== -1 && el) return { el, count: tabs.length, activeIndex, keys: tabs.map(getTabKeyFromButton) };
        return null;
    }
    if (screen === 'group') {
        const tabs = getVisibleTabButtons('.group-ui-post-tabs .tab-button, .group-ui-manage-tabs .settings-group-button');
        const activeIndex = tabs.findIndex((btn) => btn.classList.contains('active'));
        const el = document.querySelector('#group-detail-posts')
            || document.getElementById('group-content')
            || document.getElementById('groups-content');
        if (tabs.length && activeIndex !== -1 && el) return { el, count: tabs.length, activeIndex, keys: tabs.map(getTabKeyFromButton) };
        return null;
    }
    return null;
}

function startFollow(target) {
    if (activeFollow) cancelActiveFollow();
    const el = target?.el;
    if (!el || !el.isConnected) return;
    if (target.home) {
        const homeGesture = loadHomeTabMotion.current?.beginHomeTabGesture(el, target.keys[target.activeIndex]);
        if (homeGesture) {
            activeFollow = { ...target, homeGesture, dx: 0, direction: 0, canStep: false };
        }
        return;
    }
    resetFollowElement(el);
    el.style.transition = 'none';
    el.classList.add('modern-tab-following');
    // いま見えている一覧を、このタブの中身として覚えておく。戻ってきた
    // ときに、スピナーではなくこの中身を見せる。
    rememberPeekSnapshot(target);
    activeFollow = {
        el,
        count: target.count,
        activeIndex: target.activeIndex,
        keys: target.keys || [],
        snapshotFor: target.snapshotFor || null,
        dx: 0,
        direction: 0,
        canStep: false,
        peek: null,
        peekKey: null,
        peekContent: null,
    };
}

// 要素ごと・タブごとに、最後に描かれていた一覧の中身。
const peekSnapshots = new WeakMap();
const PEEK_SNAPSHOT_LIMIT = 8;
const PEEK_SNAPSHOT_MAX_LENGTH = 600000;

function peekKeyFor(target, index) {
    return target?.keys?.[index] || String(index);
}

function rememberPeekSnapshot(target) {
    const el = target?.el;
    if (!el || !(el instanceof HTMLElement)) return;
    const html = el.innerHTML;
    if (!html || html.length > PEEK_SNAPSHOT_MAX_LENGTH) return;
    let map = peekSnapshots.get(el);
    if (!map) {
        map = new Map();
        peekSnapshots.set(el, map);
    }
    const key = peekKeyFor(target, target.activeIndex);
    map.delete(key);
    map.set(key, html);
    while (map.size > PEEK_SNAPSHOT_LIMIT) {
        map.delete(map.keys().next().value);
    }
}

function getPeekHtml(follow, index) {
    const fromScreen = follow.snapshotFor?.(index);
    if (fromScreen) return fromScreen;
    const map = peekSnapshots.get(follow.el);
    return map?.get(peekKeyFor(follow, index)) || null;
}

function ensureFollowPeek(follow) {
    if (follow.peek) return follow.peek;
    const rect = follow.el.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return null;
    // 指で引いている分だけ一覧は横にずれている。下に敷く面は元の位置に置く。
    const dragged = follow.dx || 0;
    const peek = document.createElement('div');
    peek.className = 'modern-tab-swipe-peek';
    peek.style.top = `${rect.top}px`;
    peek.style.left = `${rect.left - dragged}px`;
    peek.style.width = `${rect.width}px`;
    peek.style.height = `${rect.height}px`;
    peek.innerHTML = '<div class="spinner" aria-hidden="true"></div>';
    document.body.appendChild(peek);
    follow.peek = peek;
    return peek;
}

// 引いている一覧の、行き先の面に何を置くかを決める。読み込み済みなら
// その中身を、まだならスピナーを置く。中身は行き先の一覧と同じ位置に
// 来るよう、指の移動分だけ横へずらす。
function applyFollowPeekContent(follow, peek, index, offset, width, direction) {
    const html = follow.canStep ? getPeekHtml(follow, index) : null;
    const key = html ? peekKeyFor(follow, index) : null;
    if (!html) {
        if (follow.peekKey !== null) {
            follow.peekKey = null;
            follow.peekContent = null;
            peek.classList.remove('has-content');
            peek.innerHTML = '<div class="spinner" aria-hidden="true"></div>';
        }
        return;
    }
    if (follow.peekKey !== key) {
        const holder = document.createElement('div');
        holder.className = 'modern-tab-swipe-content';
        holder.setAttribute('aria-hidden', 'true');
        holder.innerHTML = html;
        // 同じ id が二重に存在すると、要素の取得が混ざる。中身は見せる
        // だけなので、id を外して複製する。
        for (const node of holder.querySelectorAll('[id]')) node.removeAttribute('id');
        for (const node of holder.querySelectorAll('iframe, video, audio')) node.remove();
        peek.innerHTML = '';
        peek.classList.add('has-content');
        peek.appendChild(holder);
        follow.peekKey = key;
        follow.peekContent = holder;
    }
    if (follow.peekContent) {
        // 一覧と同じ座標系で、行き先の位置へずらす。
        const shift = direction > 0 ? offset + width : offset - width;
        follow.peekContent.style.transform = `translateX(${shift}px)`;
    }
}

function updateFollow(dx) {
    const follow = activeFollow;
    if (!follow) return;
    const el = follow.el;
    if (!el.isConnected) {
        cancelActiveFollow();
        return;
    }
    const direction = dx < 0 ? 1 : -1;
    follow.direction = direction;
    if (follow.homeGesture) {
        const targetIndex = follow.activeIndex + direction;
        follow.canStep = targetIndex >= 0 && targetIndex < follow.count;
        follow.dx = follow.canStep ? dx : 0;
        const targetKey = follow.canStep ? follow.keys[targetIndex] : null;
        // Only look up the cached preview when the direction changes. Every
        // subsequent move is just a compositor transform.
        if (follow.previewKey !== targetKey) {
            follow.previewKey = targetKey;
            follow.preview = follow.canStep ? follow.snapshotFor(targetIndex) : null;
        }
        loadHomeTabMotion.current?.dragHomeTabGesture(follow.homeGesture, targetKey, direction, follow.dx, follow.preview);
        return;
    }
    // 左端で右へ引く動きはサイドメニューを開く。中身は動かさない。
    if (direction === -1 && follow.activeIndex === 0) {
        follow.canStep = false;
        follow.dx = 0;
        el.style.transform = '';
        if (follow.peek) follow.peek.style.display = 'none';
        return;
    }
    const targetIndex = follow.activeIndex + direction;
    const canStep = targetIndex >= 0 && targetIndex < follow.count;
    follow.canStep = canStep;
    const width = el.offsetWidth || 1;
    const max = width * 0.66;
    const raw = canStep ? dx : dx * 0.25;
    const offset = Math.max(-max, Math.min(max, raw));
    follow.dx = offset;
    el.style.transition = 'none';
    el.style.transform = `translateX(${offset}px)`;
    const peek = ensureFollowPeek(follow);
    if (peek) {
        peek.style.display = offset === 0 ? 'none' : '';
        peek.dataset.side = direction > 0 ? 'right' : 'left';
        applyFollowPeekContent(follow, peek, targetIndex, offset, width, direction);
    }
}

// Both a tap and a completed gesture go through the same Home handoff.
export function switchHomeTimelineTab(targetBtn, direction = 0) {
    const current = getCurrentTimelineTab();
    const tab = targetBtn.dataset.tab;
    if (activeFollow?.homeGesture) activeFollow = null;
    const change = () => {
        clearRealtimeTimelineUpdate();
        return switchTimelineTab(tab, { forceRefresh: false, resetScroll: false });
    };
    const controller = loadHomeTabMotion.current;
    let result;
    if (controller) {
        result = controller.switchHomeTabMotion(document.getElementById('timeline'), current, tab,
            direction, direction ? getTimelineSnapshot(tab) : null, change);
    } else {
        // A cold chunk must not delay actual tab selection. The next
        // interaction will already have its compositor ready.
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) void loadHomeTabMotion().catch(() => {});
        result = change();
    }
    scrollTabIntoCenter(targetBtn);
    return result;
}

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

    function isInteractiveOrScrollable(target) {
        if (!target || !(target instanceof Element)) return false;
        if (isNativeMediaControlTarget(target)) return true;
        // 下部メニューやサイドメニューから始まるスワイプは、タブ切替や
        // サイドメニューを開くきっかけにしない。タイムライン本体の
        // スワイプ切替は残す。
        // 通知行で始まった横スワイプは行側が既読・削除に使う。
        // メッセージ行の横スワイプは行側が返信・編集に使う。
        if (target.closest('#left-nav, .mobile-sidebar-menu, .notification-item, .mcs-msg-row')) {
            return true;
        }
        // Ignore text inputs/areas while typing, active modal dialogs and toasts
        if (target.closest('textarea, input[type="text"], input[type="search"], input[type="password"], [contenteditable="true"], .modal-overlay:not(.hidden), .post-menu, #image-preview-modal:not(.hidden), .nyaitter-toast, #advanced-theme-editor, #advtheme-rotate-handle')) {
            return true;
        }
        // Ignore tap/swipe starting on tab buttons or tab bar containers
        if (target.closest('.tab-button, .timeline-tab-button, .settings-group-button, [data-tab], [data-sub-tab], [data-group-tab], [data-role-tab], [data-manage-tab], [data-tab-key], [role="tab"], .timeline-tabs, .timeline-tabs-sticky-container, #profile-tabs, #profile-sub-tabs-container, .profile-sub-tabs, .group-ui-post-tabs, .group-ui-manage-tabs, .settings-group-list, .tabs-container, [role="tablist"]')) {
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
            void switchHomeTimelineTab(targetBtn, direction);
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
                    return;
                }
            }
        }
        if (direction === -1) openMobileSidebar();
    }

    function switchTab(screen, direction) {
        if (handleDynamicTabGroupSwipe(direction)) return;
        if (screen === 'home') handleHomeSwipe(direction);
        else if (screen === 'profile') handleProfileSwipe(direction);
        else if (screen === 'group') handleGroupSwipe(direction);
        else if (direction === -1) openMobileSidebar();
    }

    document.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) {
            tracking = false;
            fromHeader = false;
            cancelActiveFollow();
            return;
        }
        const screen = getActiveScreenContext();
        if (!screen) {
            tracking = false;
            fromHeader = false;
            return;
        }
        const target = e.target;
        if (screen === 'home' && canFollowFinger() && !loadHomeTabMotion.current) {
            void loadHomeTabMotion().catch(() => {});
        }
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
        if (!touch) return;
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;

        if (!isHorizontalGesture) {
            if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
                if (Math.abs(dx) > Math.abs(dy) * 1.15) {
                    isHorizontalGesture = true;
                    if (!fromHeader && canFollowFinger()) {
                        const screen = getActiveScreenContext();
                        const target = screen ? getActiveSwipeTarget(screen) : null;
                        if (target) startFollow(target);
                    }
                } else {
                    tracking = false;
                    cancelActiveFollow();
                }
            }
        }
        if (isHorizontalGesture && activeFollow) {
            updateFollow(dx);
            if (e.cancelable) e.preventDefault();
        }
    }, { passive: false });

    document.addEventListener('touchend', (e) => {
        if (!tracking) return;
        tracking = false;
        const wasFromHeader = fromHeader;
        fromHeader = false;
        const touch = e.changedTouches[0];
        if (!touch) {
            cancelActiveFollow();
            return;
        }

        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        const elapsed = Date.now() - startTime;

        const committedDrag = activeFollow?.homeGesture && Math.abs(dx) >= activeFollow.el.offsetWidth / 3;
        if ((elapsed > MAX_TIME && !committedDrag) || Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * RATIO) {
            cancelActiveFollow();
            return;
        }

        const screen = getActiveScreenContext();
        if (!screen) {
            cancelActiveFollow();
            return;
        }

        // dx < 0: finger swiped left -> next tab (direction = +1)
        // dx > 0: finger swiped right -> prev tab / open sidebar (direction = -1)
        const direction = dx < 0 ? 1 : -1;

        // ヘッダーからの右スワイプはサイドメニューを開く
        if (wasFromHeader) {
            cancelActiveFollow();
            if (direction === -1) openMobileSidebar();
            return;
        }

        // 指に付いて動かした一覧は、その位置から切替へ続ける。
        const follow = activeFollow;
        if (follow && follow.canStep && Math.abs(follow.dx) > 1) {
            if (follow.homeGesture) {
                switchTab(screen, direction);
                if (activeFollow === follow) cancelActiveFollow();
                return;
            }
            pendingTabSwitchOffsets.set(follow.el, follow.dx);
            switchTab(screen, direction);
            if (pendingTabSwitchOffsets.has(follow.el)) {
                // 切替が起きなかった。指の位置から元へ戻す。
                pendingTabSwitchOffsets.delete(follow.el);
                cancelActiveFollow();
            }
            return;
        }
        cancelActiveFollow();

        switchTab(screen, direction);
    }, { passive: true });

    document.addEventListener('touchcancel', () => {
        tracking = false;
        fromHeader = false;
        cancelActiveFollow();
    }, { passive: true });
}
