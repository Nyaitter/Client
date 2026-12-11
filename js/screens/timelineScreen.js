import { DOM } from '../dom.js';
import { t } from '../modules/i18n.js';
import { ICONS } from '../icons.js';
import {
    getCurrentUser,
    setCurrentUser,
    getCurrentTimelineTab,
    setCurrentTimelineTab,
    setIsLoadingMore,
    getPostLoadObserver,
    getAllUsersCache,
} from '../state.js';
import {
    getTimelinePageCache,
    updateRealtimeTimelineIndicator,
    clearRealtimeTimelineUpdate,
    timelineStreamForTab,
    timelineSubscribeStreamForTab,
    getPendingRealtimeTimelinePostIds,
    removePendingRealtimeTimelinePostIds,
    savePostPageCache,
    cacheUser,
    getDisplayedPostElements,
} from '../modules/cache.js';
import { setRealtimeTimelineStream } from '../modules/realtimeClient.js';
import {
    createPostFormHTML,
    attachPostFormListeners,
    syncPostFormDestinationWithTimeline,
    renderPost,
    finalizePostSizes,
    filterBlockedPosts,
    ensureMentionedUsersCached,
} from '../modules/posts.js';
import { setupTimelinePullToRefresh, getPostsPerPage, applyDataSaverButtonState } from '../modules/theme.js';
import { loadPostsWithPagination } from '../modules/pagination.js';
import { showLoading } from '../utils/helpers.js';
import { positionElementRelativeToAnchor } from '../utils/viewport.js';

import {
    saveScrollPosition,
    beginScrollRouteTransition,
    restoreScrollPosition,
    getScrollRouteKey,
    clearSavedScrollPosition,
} from '../modules/scroll.js';
import { getSavedHomeTabs, getSavedHomeGroupTabs } from './settings/homeTabs.js';
import { renderHeader, renderTabs } from './timeline/view.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';

export const LAST_TIMELINE_TAB_KEY = 'nyaitter_last_timeline_tab';

function parseGroupTimelineTab(tab) {
    if (!String(tab || '').startsWith('group:')) return null;
    const groupId = String(tab).slice('group:'.length);
    return groupId || null;
}

function getGroupTimelineMode(groupId) {
    try {
        const value = localStorage.getItem(`nyaitter_group_timeline_mode_${groupId}`);
        return ['all', 'recommended', 'announcements'].includes(value) ? value : 'all';
    } catch (_) {
        return 'all';
    }
}

function setGroupTimelineMode(groupId, mode) {
    if (!['all', 'recommended', 'announcements'].includes(mode)) return;
    try {
        localStorage.setItem(`nyaitter_group_timeline_mode_${groupId}`, mode);
    } catch (_) {}
}

const FOLLOWING_TIMELINE_MODE_KEY = 'nyaitter_following_timeline_mode';

function getFollowingTimelineMode() {
    const userId = getCurrentUser()?.id ?? 'guest';
    try {
        return localStorage.getItem(`${FOLLOWING_TIMELINE_MODE_KEY}_${userId}`) === 'friends'
            ? 'friends'
            : 'following';
    } catch (_) {
        return 'following';
    }
}

function setFollowingTimelineMode(mode) {
    if (!['following', 'friends'].includes(mode)) return;
    const userId = getCurrentUser()?.id ?? 'guest';
    try {
        localStorage.setItem(`${FOLLOWING_TIMELINE_MODE_KEY}_${userId}`, mode);
    } catch (_) {}
}

function updateFollowingTabLabel() {
    const button = document.querySelector('.timeline-tab-button[data-tab="following"]');
    if (button) {
        button.textContent = t(getFollowingTimelineMode() === 'friends' ? 'timeline.tab.friends' : 'timeline.tab.following');
    }
}

function closeFollowingTimelineMenu() {
    document.querySelector('.following-timeline-mode-menu')?.remove();
}

function openFollowingTimelineMenu(button) {
    closeFollowingTimelineMenu();
    const menu = document.createElement('div');
    menu.className = 'group-timeline-mode-menu following-timeline-mode-menu';
    const mode = getFollowingTimelineMode();
    const options = [
        { value: 'following', label: t('timeline.tab.following'), icon: 'group' },
        { value: 'friends', label: t('timeline.tab.friends'), icon: 'user_check' },
    ];
    menu.innerHTML = options.map((option) => `<button type="button" class="${option.value === mode ? 'active' : ''}" data-following-mode="${option.value}"><span class="menu-item-icon" aria-hidden="true">${ICONS[option.icon]}</span><span class="menu-item-label">${option.label}</span></button>`).join('');
    document.body.appendChild(menu);
    positionElementRelativeToAnchor(menu, button, { placement: 'bottom-start', gap: 6 });
    menu.querySelectorAll('[data-following-mode]').forEach((item) => item.addEventListener('click', () => {
        setFollowingTimelineMode(item.dataset.followingMode);
        updateFollowingTabLabel();
        closeFollowingTimelineMenu();
        void switchTimelineTab('following', { forceRefresh: true });
    }));
    setTimeout(() => document.addEventListener('click', closeFollowingTimelineMenu, { once: true }), 0);
}

function attachFollowingTabMenu() {
    const button = document.querySelector('.timeline-tab-button[data-tab="following"]');
    if (!button || button.dataset.followingMenuAttached) return;
    button.dataset.followingMenuAttached = '1';
    let longPressTimer = null;
    let touchActive = false;
    let suppressNextClick = false;
    const clearLongPressTimer = () => {
        if (longPressTimer) window.clearTimeout(longPressTimer);
        longPressTimer = null;
    };
    button.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        clearLongPressTimer();
        if (touchActive) suppressNextClick = true;
        openFollowingTimelineMenu(button);
    });
    button.addEventListener('touchstart', () => {
        touchActive = true;
        longPressTimer = window.setTimeout(() => {
            suppressNextClick = true;
            openFollowingTimelineMenu(button);
        }, 600);
    }, { passive: true });
    ['touchend', 'touchcancel'].forEach((eventName) => button.addEventListener(eventName, () => {
        touchActive = false;
        clearLongPressTimer();
        // 直後のクリックで抑制が消費されなかった場合に備え、抑制は短時間で解除する
        if (suppressNextClick) window.setTimeout(() => { suppressNextClick = false; }, 500);
    }, { passive: true }));
    button.addEventListener('touchmove', clearLongPressTimer, { passive: true });
    button.addEventListener('click', (event) => {
        if (!suppressNextClick) return;
        suppressNextClick = false;
        event.preventDefault();
        event.stopPropagation();
    }, true);
}

function closeGroupTimelineMenu() {
    document.querySelector('.group-timeline-mode-menu')?.remove();
}

function openGroupTimelineMenu(button, groupId) {
    closeGroupTimelineMenu();
    const menu = document.createElement('div');
    menu.className = 'group-timeline-mode-menu';
    const mode = getGroupTimelineMode(groupId);
    const options = [
        { value: 'all', label: t('timeline.tab.all'), icon: 'home_outline' },
        { value: 'recommended', label: t('timeline.tab.recommended'), icon: 'stars' },
        { value: 'announcements', label: t('timeline.tab.announcements'), icon: 'megaphone' },
    ];
    menu.innerHTML = options.map((option) => `<button type="button" class="${option.value === mode ? 'active' : ''}" data-group-mode="${option.value}"><span class="menu-item-icon" aria-hidden="true">${ICONS[option.icon]}</span><span class="menu-item-label">${option.label}</span></button>`).join('')
        + `<button type="button" class="group-tab-hide-button" data-group-hide><span class="menu-item-icon" aria-hidden="true">${ICONS.trash}</span><span class="menu-item-label">${t('settings.home_tabs.hidden_state')}</span></button>`;
    document.body.appendChild(menu);
    positionElementRelativeToAnchor(menu, button, { placement: 'bottom-start', gap: 6 });
    menu.querySelectorAll('[data-group-mode]').forEach((item) => item.addEventListener('click', () => {
        setGroupTimelineMode(groupId, item.dataset.groupMode);
        closeGroupTimelineMenu();
        void switchTimelineTab(`group:${groupId}`, { forceRefresh: true });
    }));
    menu.querySelector('[data-group-hide]')?.addEventListener('click', () => {
        closeGroupTimelineMenu();
        void hideGroupTimelineTab(groupId);
    });
    setTimeout(() => document.addEventListener('click', closeGroupTimelineMenu, { once: true }), 0);
}

async function hideGroupTimelineTab(groupId) {
    const user = getCurrentUser();
    if (!user) return;
    const prefs = getSavedHomeGroupTabs();
    const hidden = prefs.hidden.includes(String(groupId))
        ? prefs.hidden
        : [...prefs.hidden, String(groupId)];
    const sanitized = { order: prefs.order, hidden };
    try {
        localStorage.setItem(`nyaitter_home_group_tabs_${user.id ?? 'guest'}`, JSON.stringify(sanitized));
    } catch (_) {}
    if (!user.settings) user.settings = {};
    user.settings.home_group_tabs = sanitized;
    try {
        const data = await globalThis.NyaitterClientInstance.users.updateProfile({
            settings: { ...user.settings, home_group_tabs: sanitized },
        });
        setCurrentUser({
            ...user,
            settings: { ...(user.settings || {}), ...(data?.settings || {}), home_group_tabs: sanitized },
        });
    } catch (_) {}
    document
        .querySelector(`.group-timeline-tab[data-group-id="${CSS.escape(String(groupId))}"]`)
        ?.remove();
    await switchTimelineTab('all');
}

export function getLastTimelineTab() {
    const userId = getCurrentUser()?.id ?? 'guest';
    try {
        return (
            localStorage.getItem(`${LAST_TIMELINE_TAB_KEY}_${userId}`) ||
            'foryou'
        );
    } catch (_) {
        return 'foryou';
    }
}

export function saveLastTimelineTab(tab) {
    const userId = getCurrentUser()?.id ?? 'guest';
    try {
        localStorage.setItem(`${LAST_TIMELINE_TAB_KEY}_${userId}`, tab);
    } catch (_) {}
}

export async function switchTimelineTab(
    tab,
    { forceRefresh = false, resetScroll = false } = {},
) {
    if (tab === 'following' && !getCurrentUser()) return;
    const previousTab = getCurrentTimelineTab();
    const previousRouteKey = getScrollRouteKey('#', previousTab);
    const targetRouteKey = getScrollRouteKey('#', tab);

    // 異なるタブへ切り替える場合のみ、直前のタブのスクロール位置を保存する
    if (previousTab && previousTab !== tab) {
        saveScrollPosition(previousRouteKey);
        beginScrollRouteTransition();
    }

    if (resetScroll) {
        clearSavedScrollPosition(targetRouteKey);
        window.scrollTo({ left: 0, top: 0, behavior: 'auto' });
    }

    setIsLoadingMore(false);
    setCurrentTimelineTab(tab);
    saveLastTimelineTab(tab);
    document
        .querySelectorAll('.timeline-tab-button')
        .forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
    const groupId = parseGroupTimelineTab(tab);
    const groupName = groupId
        ? [...document.querySelectorAll('.timeline-tab-button')]
            .find((button) => button.dataset.tab === tab)
            ?.textContent?.trim()
        : '';
    syncPostFormDestinationWithTimeline(DOM.postFormContainer, groupId, groupName);
    setRealtimeTimelineStream(timelineSubscribeStreamForTab(tab));
    clearRealtimeTimelineUpdate(tab);

    if (getPostLoadObserver()) getPostLoadObserver().disconnect();
    const pageCache = getTimelinePageCache(
        tab === 'following' ? `following:${getFollowingTimelineMode()}` : tab,
        { forceRefresh },
    );
    // 同じタブへ戻る場合、キャッシュがあれば古い投稿を残したまま読み直す。
    // 先に空にすると描画完了までタイムラインが空に見える。
    const keepPreviousPosts = !forceRefresh && previousTab === tab && pageCache.pages.has(0);
    if (!keepPreviousPosts) DOM.timeline.innerHTML = '';
    if (groupId) {
        await loadPostsWithPagination(DOM.timeline, 'group_posts', {
            groupId,
            mode: getGroupTimelineMode(groupId),
            pageCache,
            signal: getActiveScreenContext()?.signal,
        });
    } else {
        await loadPostsWithPagination(DOM.timeline, 'timeline', {
            tab,
            followingMode: tab === 'following' ? getFollowingTimelineMode() : undefined,
            pageCache,
            signal: getActiveScreenContext()?.signal,
        });
    }

    if (!resetScroll) {
        restoreScrollPosition(targetRouteKey);
    }
}

export async function showMainScreen(showScreenFn) {
    renderHeader();
    showScreenCompat('main-screen', showScreenFn);

    const screenSignal = getActiveScreenContext()?.signal;

    setupTimelinePullToRefresh(async () => {
        await switchTimelineTab(getCurrentTimelineTab(), { forceRefresh: true });
    });
    updateRealtimeTimelineIndicator();
    applyDataSaverButtonState();

    const tabsContainer = document.querySelector('.timeline-tabs');
    if (tabsContainer) {
        let joinedGroups = [];
        let homeTabLimit = 0;
        const savedTabs = getSavedHomeTabs();

        const attachGroupTabMenus = () => {
            tabsContainer.querySelectorAll('.group-timeline-tab').forEach((button) => {
                const groupId = button.dataset.groupId;
                let longPressTimer = null;
                const openMenu = (event) => {
                    event.preventDefault();
                    if (groupId) openGroupTimelineMenu(button, groupId);
                };
                button.addEventListener('contextmenu', openMenu);
                button.addEventListener('touchstart', () => {
                    longPressTimer = window.setTimeout(() => openGroupTimelineMenu(button, groupId), 600);
                }, { passive: true });
                ['touchend', 'touchcancel', 'touchmove'].forEach((eventName) => button.addEventListener(eventName, () => {
                    if (longPressTimer) window.clearTimeout(longPressTimer);
                    longPressTimer = null;
                }, { passive: true }));
            });
        };

        if (getCurrentUser()) {
            // グループタブに戻る場合だけ一覧を待つ。それ以外はタイムラインを先に
            // 描画し、一覧は後から取得してタブを描き直す。
            if (getLastTimelineTab().startsWith('group:')) {
                try {
                    const data = await globalThis.NyaitterClientInstance.groups.listMine(
                        { limit: 200 },
                        { signal: screenSignal },
                    );
                    joinedGroups = Array.isArray(data?.groups) ? data.groups : [];
                    homeTabLimit = Math.max(0, Number(data?.home_tab_limit) || 0);
                } catch (_) {}
                renderTabs(tabsContainer, savedTabs, { joinedGroups, homeTabLimit });
            } else {
                renderTabs(tabsContainer, savedTabs, { joinedGroups, homeTabLimit });
                void (async () => {
                    try {
                        const data = await globalThis.NyaitterClientInstance.groups.listMine(
                            { limit: 200 },
                            { signal: screenSignal },
                        );
                        if (screenSignal?.aborted || !tabsContainer.isConnected) return;
                        joinedGroups = Array.isArray(data?.groups) ? data.groups : [];
                        homeTabLimit = Math.max(0, Number(data?.home_tab_limit) || 0);
                        renderTabs(tabsContainer, savedTabs, { joinedGroups, homeTabLimit });
                        document
                            .querySelectorAll('.timeline-tab-button')
                            .forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === getCurrentTimelineTab()));
                        attachGroupTabMenus();
                        attachFollowingTabMenu();
                        updateFollowingTabLabel();
                    } catch (_) {}
                })();
            }
            attachGroupTabMenus();
            attachFollowingTabMenu();
            updateFollowingTabLabel();

            const restoredTab = getLastTimelineTab();
            const renderedTabs = Array.from(tabsContainer.querySelectorAll('.timeline-tab-button')).map((b) => b.dataset.tab);
            const isTabValid = (tab) => renderedTabs.includes(tab) && (tab !== 'following' || Boolean(getCurrentUser()));
            const initialTab = isTabValid(restoredTab) ? restoredTab : (renderedTabs.find(isTabValid) || 'foryou');
            setCurrentTimelineTab(initialTab);
        } else {
            renderTabs(tabsContainer, savedTabs, { guest: true });
            const renderedTabs = Array.from(tabsContainer.querySelectorAll('.timeline-tab-button')).map((b) => b.dataset.tab);
            const restoredTab = getLastTimelineTab();
            const isTabValid = (tab) => renderedTabs.includes(tab) && tab !== 'following';
            const initialTab = isTabValid(restoredTab) ? restoredTab : (renderedTabs.find(isTabValid) || 'foryou');
            setCurrentTimelineTab(initialTab);
        }
    }

    if (getCurrentUser()) {
        DOM.postFormContainer.innerHTML = createPostFormHTML(false);
        attachPostFormListeners(DOM.postFormContainer);
    } else {
        DOM.postFormContainer.innerHTML = '';
    }

    if (!screenSignal?.aborted) {
        await switchTimelineTab(getCurrentTimelineTab());
        showLoading(false);
    }
}

// ── リアルタイムタイムライン ────────────────────────────────────────────
// 新しいポストはスクロール位置によらず取得して先頭へ差し込む。
// インジケーターは先頭へ戻るためだけに使う。

let realtimeInsertTimer = null;
let realtimeInsertInFlight = false;
let realtimeInsertLastRunAt = 0;
const REALTIME_INSERT_BATCH_MS = 400;

function scheduleRealtimeInsert(waitMs) {
    if (realtimeInsertTimer) return;
    realtimeInsertTimer = setTimeout(() => {
        realtimeInsertTimer = null;
        void runRealtimeInsert();
    }, waitMs);
}

async function runRealtimeInsert() {
    realtimeInsertLastRunAt = Date.now();
    const stream = timelineStreamForTab(getCurrentTimelineTab());
    const done = await insertPendingRealtimeTimelinePosts();
    // 取得中に届いた分は、まとめる間隔を空けて続けて取り込む。
    if (
        done
        && stream
        && stream === timelineStreamForTab(getCurrentTimelineTab())
        && (window.location.hash || '#') === '#'
        && getPendingRealtimeTimelinePostIds(stream).length > 0
    ) {
        scheduleRealtimeInsert(REALTIME_INSERT_BATCH_MS);
    }
}

export function handleRealtimeTimelinePost(stream) {
    if (stream !== timelineStreamForTab(getCurrentTimelineTab())) return;
    if ((window.location.hash || '#') !== '#') return;
    if (realtimeInsertTimer) return;
    // 単発の新着は待たずに反映し、続けて届く分だけまとめる。
    const waitMs = REALTIME_INSERT_BATCH_MS - (Date.now() - realtimeInsertLastRunAt);
    if (waitMs <= 0) void runRealtimeInsert();
    else scheduleRealtimeInsert(waitMs);
}

// インジケーターの役割は先頭へ戻すことだけ。新しいポストの取り込みは
// イベント側で常に行われ、ここでは適用しない。
export function scrollToTimelineTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 差し込んだポストの高さが画像の読み込みなどで後から変わっても、
// 見ていたポストの表示位置がずれないよう、アンカーの位置を基準に補正し続ける。
let realtimeAnchorSession = null;
const realtimeAnchorWatched = new Set();

function stopRealtimeAnchorSession() {
    if (!realtimeAnchorSession) return;
    realtimeAnchorSession.observer.disconnect();
    clearTimeout(realtimeAnchorSession.timeoutId);
    realtimeAnchorSession = null;
    realtimeAnchorWatched.clear();
}

function correctRealtimeAnchor(session) {
    const anchor = session.anchor;
    if (!anchor.isConnected) {
        if (realtimeAnchorSession === session) stopRealtimeAnchorSession();
        return;
    }
    const delta = anchor.getBoundingClientRect().top - session.anchorTop;
    if (Math.abs(delta) < 0.5) {
        session.expectedScrollY = window.scrollY;
        return;
    }
    // 補正以外でスクロール位置が動いていたら、利用者の操作を優先して追随を終える。
    if (session.expectedScrollY !== null && Math.abs(window.scrollY - session.expectedScrollY) > 1) {
        if (realtimeAnchorSession === session) stopRealtimeAnchorSession();
        return;
    }
    window.scrollBy(0, delta);
    session.expectedScrollY = window.scrollY;
}

function startRealtimeAnchorSession(anchor, anchorTop, elements) {
    const carried = [...realtimeAnchorWatched].filter((element) => element.isConnected);
    stopRealtimeAnchorSession();
    const session = { anchor, anchorTop, expectedScrollY: null, observer: null, timeoutId: null };
    realtimeAnchorSession = session;
    correctRealtimeAnchor(session);
    session.observer = new ResizeObserver(() => correctRealtimeAnchor(session));
    for (const element of [...carried, ...elements]) {
        realtimeAnchorWatched.add(element);
        session.observer.observe(element);
    }
    session.timeoutId = setTimeout(() => {
        if (realtimeAnchorSession === session) stopRealtimeAnchorSession();
    }, 10000);
}

// posts は表示したい順（先頭が一番上）。表示済みのポストは動かさず、
// まだ表示されていないものだけを先頭側へ差し込む。
// tab と isCurrent は呼び出し側が取得開始時点のタブを渡す。取得と描画の
// 間にタブや画面が切り替わっていたら、別ストリームのポストを今の
// タイムラインへ差し込まない。
async function insertPostsAtTimelineTop(posts, { tab = null, isCurrent = null } = {}) {
    const container = DOM.timeline;
    if (!container || !Array.isArray(posts) || posts.length === 0) return 0;
    if (!container._renderedPostIds) container._renderedPostIds = new Set();
    const renderedIds = container._renderedPostIds;
    const candidates = posts.filter((post) => !renderedIds.has(Number(post.id)));
    // 表示済みかどうかは候補ごとに表示要素の索引で確かめ、一覧全体は走査しない。
    let displayedIds = null;
    const freshPosts = candidates.filter((post) => {
        const displayed = getDisplayedPostElements(post.id);
        if (displayed) return !displayed.some((element) => container.contains(element));
        if (!displayedIds) {
            displayedIds = new Set([...container.querySelectorAll('.post[data-post-id]')]
                .map((element) => Number(element.dataset.postId)));
        }
        return !displayedIds.has(Number(post.id));
    });
    if (freshPosts.length === 0) return 0;

    await ensureMentionedUsersCached(freshPosts.map((post) => post.content));
    const rendered = await Promise.all(freshPosts.map((post) => renderPost(post, post.author, {
        userCache: getAllUsersCache(),
        clampHeight: true,
    })));
    const elements = rendered.filter(Boolean);
    if (elements.length === 0) return 0;
    if (typeof isCurrent === 'function' && !isCurrent()) return 0;

    elements.forEach((element, index) => {
        element.classList.add('post-realtime-enter');
        element.style.animationDelay = `${Math.min(index, 5) * 45}ms`;
    });

    const scrollYBefore = window.scrollY;
    // 差し込み前に、画面の上端にかかっているポストをアンカーとして記録する。
    // 一覧の直下だけを見れば足りるため、子要素を1回だけ辿る。
    let anchor = null;
    let anchorTop = 0;
    let firstPost = null;
    let trigger = null;
    for (const child of container.children) {
        if (!trigger && child.classList.contains('load-more-trigger')) trigger = child;
        if (!child.classList.contains('post')) continue;
        if (!firstPost) firstPost = child;
        if (scrollYBefore > 0 && !anchor) {
            const rect = child.getBoundingClientRect();
            if (rect.bottom > 0) {
                anchor = child;
                anchorTop = rect.top;
            }
        }
        if (firstPost && (scrollYBefore <= 0 || anchor)) break;
    }
    const fragment = document.createDocumentFragment();
    // 逆順に先頭へ入れていくと、元の順序のまま先頭に並ぶ。
    for (const element of [...elements].reverse()) fragment.prepend(element);
    if (firstPost) container.insertBefore(fragment, firstPost);
    else if (trigger) container.insertBefore(fragment, trigger);
    else container.appendChild(fragment);
    finalizePostSizes(elements);
    freshPosts.forEach((post) => renderedIds.add(Number(post.id)));
    prependPostsToTimelinePageCache(freshPosts, tab);
    if (anchor) {
        startRealtimeAnchorSession(anchor, anchorTop, elements);
    } else {
        stopRealtimeAnchorSession();
    }
    return freshPosts.length;
}

async function insertPendingRealtimeTimelinePosts() {
    const tabAtStart = getCurrentTimelineTab();
    const stream = timelineStreamForTab(tabAtStart);
    if (!stream) return false;
    const pendingIds = getPendingRealtimeTimelinePostIds(stream);
    if (pendingIds.length === 0) return false;
    if (realtimeInsertInFlight) return true;
    if (!DOM.timeline) return false;

    realtimeInsertInFlight = true;
    try {
        let data;
        try {
            data = await globalThis.NyaitterClientInstance.posts.getPage({
                mode: 'ids',
                ids: pendingIds,
                limit: pendingIds.length,
                offset: 0,
            });
        } catch (_) {
            return false;
        }
        // 取得中にタブや画面が切り替わっていたら、このストリームのポストを
        // 切り替え先へ差し込まない。保留キューはこのストリーム側に残す。
        if (getCurrentTimelineTab() !== tabAtStart || (window.location.hash || '#') !== '#') {
            return true;
        }
        const fetched = Array.isArray(data?.posts) ? data.posts : [];
        for (const user of data?.context?.users || []) cacheUser(user);
        if (fetched.length === 0) {
            removePendingRealtimeTimelinePostIds(stream, pendingIds);
            return true;
        }
        const visible = filterBlockedPosts(fetched);
        // 保留キューは新しい順。取得結果をその順に並べ直す。
        const order = new Map(pendingIds.map((id, index) => [Number(id), index]));
        visible.sort((a, b) => (order.get(Number(a.id)) ?? 0) - (order.get(Number(b.id)) ?? 0));
        await insertPostsAtTimelineTop(visible, {
            tab: tabAtStart,
            isCurrent: () => getCurrentTimelineTab() === tabAtStart && (window.location.hash || '#') === '#',
        });
        removePendingRealtimeTimelinePostIds(stream, pendingIds);
        return true;
    } finally {
        realtimeInsertInFlight = false;
    }
}

// ── おすすめのリアルタイム更新 ──────────────────────────────────────────
// 合図が来たら先頭だけを取り直し、表示中の先頭より上にある新しい分だけを
// 差し込む。並び全体は入れ替えない。再計算は間引いて連続で走らせない。

const FORYOU_HEAD_THROTTLE_MS = 15000;
let foryouHeadLastRunAt = 0;
let foryouHeadTimer = null;
let foryouHeadInFlight = false;

export function handleRealtimeForyouSignal() {
    if (getCurrentTimelineTab() !== 'foryou') return;
    if ((window.location.hash || '#') !== '#') return;
    if (foryouHeadTimer) return;
    const waitMs = Math.max(0, FORYOU_HEAD_THROTTLE_MS - (Date.now() - foryouHeadLastRunAt));
    foryouHeadTimer = setTimeout(() => {
        foryouHeadTimer = null;
        void refreshForyouHead();
    }, waitMs);
}

async function refreshForyouHead() {
    if (getCurrentTimelineTab() !== 'foryou') return false;
    if (foryouHeadInFlight || realtimeInsertInFlight) return true;
    const container = DOM.timeline;
    if (!container) return false;

    foryouHeadInFlight = true;
    foryouHeadLastRunAt = Date.now();
    try {
        let data;
        try {
            data = await globalThis.NyaitterClientInstance.posts.getPage({
                mode: 'recommended',
                limit: getPostsPerPage(),
                offset: 0,
            });
        } catch (_) {
            return false;
        }
        // 取得中に「おすすめ」から離れていたら、取得した先頭を
        // 切り替え先のタイムラインへ差し込まない。
        if (getCurrentTimelineTab() !== 'foryou' || (window.location.hash || '#') !== '#') {
            return false;
        }
        const head = Array.isArray(data?.posts) ? data.posts : [];
        for (const user of data?.context?.users || []) cacheUser(user);
        const visible = filterBlockedPosts(head);
        // 表示中の先頭より上にある分だけが新しいポスト。表示済みは動かさない。
        const firstDisplayedId = Number(container.querySelector('.post[data-post-id]')?.dataset.postId);
        const newHeadPosts = [];
        for (const post of visible) {
            if (Number(post.id) === firstDisplayedId) break;
            if (container.querySelector(`.post[data-post-id="${Number(post.id)}"]`)) continue;
            newHeadPosts.push(post);
        }
        await insertPostsAtTimelineTop(newHeadPosts, {
            tab: 'foryou',
            isCurrent: () => getCurrentTimelineTab() === 'foryou' && (window.location.hash || '#') === '#',
        });
        clearRealtimeTimelineUpdate('foryou');
        return true;
    } finally {
        foryouHeadInFlight = false;
    }
}

function prependPostsToTimelinePageCache(posts, tab = getCurrentTimelineTab()) {
    const cacheKey = tab === 'following' ? `following:${getFollowingTimelineMode()}` : tab;
    const pageCache = getTimelinePageCache(cacheKey);
    const page0 = pageCache.pages.get(0);
    if (!page0 || !Array.isArray(page0.posts)) return;
    const existingIds = new Set(page0.posts.map((post) => Number(post.id)));
    const fresh = posts.filter((post) => !existingIds.has(Number(post.id)));
    if (fresh.length === 0) return;
    page0.posts = [...fresh, ...page0.posts];
    savePostPageCache(pageCache, 0, page0);
}
