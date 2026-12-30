import { isHomeTimelineTab } from '../utils/homeTimelineTabs.js';
import { syncRepostButtons } from '../modules/postRepostPending.js';
import { DOM } from '../dom.js';
import { t } from '../modules/i18n.js';
import {
    getCurrentUser,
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
import { loadPostsWithPagination, fetchOptimizedPostPage } from '../modules/pagination.js';
import {
    findScrollAnchor,
    startScrollAnchorSession,
    stopScrollAnchorSession,
    preserveViewportAround,
} from '../modules/scrollAnchor.js';
import { showLoading } from '../utils/helpers.js';

import {
    saveScrollPosition,
    beginScrollRouteTransition,
    restoreScrollPosition,
    getScrollRouteKey,
    getSavedScrollTargetY,
    scrollWindowTo,
    clearSavedScrollPosition,
} from '../modules/scroll.js';
import { getSavedHomeTabs, getSavedHomeListTabs, getHomeLists } from './settings/homeTabs.js';
import { renderHeader, renderTabs } from './timeline/view.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { getJoinedGroups } from '../modules/joinedGroups.js';
import { selectLeadingNewPosts } from '../utils/timelineMerge.js';
import {
    getOfflineTimeline,
    getOfflineTimelineGroups,
    getOfflineTimelineLists,
    isOffline,
    saveOfflineTimeline,
} from '../modules/offlineTimeline.js';

export const LAST_TIMELINE_TAB_KEY = 'nyaitter_last_timeline_tab';

function parseGroupTimelineTab(tab) {
    if (!String(tab || '').startsWith('group:')) return null;
    const groupId = String(tab).slice('group:'.length);
    return groupId || null;
}

function parseListTimelineTab(tab) {
    if (!String(tab || '').startsWith('list:')) return null;
    const listId = String(tab).slice('list:'.length);
    return listId || null;
}

function getGroupTimelineMode(groupId) {
    const userId = getCurrentUser()?.id ?? 'guest';
    try {
        const value = localStorage.getItem(`nyaitter_group_timeline_mode_${userId}_${groupId}`);
        return ['all', 'recommended', 'announcements'].includes(value) ? value : 'all';
    } catch (_) {
        return 'all';
    }
}

function setGroupTimelineMode(groupId, mode) {
    if (!['all', 'recommended', 'announcements'].includes(mode)) return;
    const userId = getCurrentUser()?.id ?? 'guest';
    try {
        localStorage.setItem(`nyaitter_group_timeline_mode_${userId}_${groupId}`, mode);
        localStorage.removeItem(`nyaitter_group_timeline_mode_${groupId}`);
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

// タブの長押しメニューは開く操作が起きてから読み込む。
function openFollowingTimelineMenu(button) {
    void import('./timeline/tabMenu.js').then(
        (module) => {
            if (!button.isConnected) return;
            module.openFollowingTimelineMenu(button, {
                mode: getFollowingTimelineMode(),
                onSelect: (mode) => {
                    setFollowingTimelineMode(mode);
                    updateFollowingTabLabel();
                    void switchTimelineTab('following', { forceRefresh: true });
                },
            });
        },
        (error) => console.error(error),
    );
}

function openGroupTimelineMenu(button, groupId) {
    void import('./timeline/tabMenu.js').then(
        (module) => {
            if (!button.isConnected) return;
            module.openGroupTimelineMenu(button, groupId, {
                mode: getGroupTimelineMode(groupId),
                onSelect: (mode) => {
                    setGroupTimelineMode(groupId, mode);
                    void switchTimelineTab(`group:${groupId}`, { forceRefresh: true });
                },
                onHide: () => {
                    const current = getCurrentTimelineTab();
                    if (current === `group:${groupId}`) return switchTimelineTab(getFirstAvailableTimelineTab());
                },
            });
        },
        (error) => console.error(error),
    );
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

function getFirstAvailableTimelineTab() {
    return [...document.querySelectorAll('#main-screen .timeline-tab-button')]
        .map(button => button.dataset.tab)
        .find(tab => isHomeTimelineTab(tab) && (tab !== 'following' || getCurrentUser())) || 'foryou';
}

export function getLastTimelineTab() {
    const userId = getCurrentUser()?.id ?? 'guest';
    try {
        const tab = localStorage.getItem(`${LAST_TIMELINE_TAB_KEY}_${userId}`);
        return tab === null ? 'foryou' : isHomeTimelineTab(tab) ? tab : '';
    } catch (_) {
        return 'foryou';
    }
}

export function saveLastTimelineTab(tab) {
    if (!isHomeTimelineTab(tab)) return;
    const userId = getCurrentUser()?.id ?? 'guest';
    try {
        localStorage.setItem(`${LAST_TIMELINE_TAB_KEY}_${userId}`, tab);
    } catch (_) {}
}

// タブごとに、最後に描かれていた一覧の中身を覚えておく。タブを指で
// 引いている間や切替の途中に、読み込み済みの一覧をスピナーの代わりに
// 見せるために使う。
const timelineSnapshots = new Map();
const TIMELINE_SNAPSHOT_LIMIT = 6;
const TIMELINE_SNAPSHOT_MAX_LENGTH = 600000;

function timelineSnapshotKey(tab) {
    const value = String(tab || '');
    if (!value) return '';
    const stream = value === 'following' ? `following:${getFollowingTimelineMode()}` : value;
    return JSON.stringify([getCurrentUser()?.id, stream]);
}

function rememberTimelineSnapshot(tab, html) {
    const key = timelineSnapshotKey(tab);
    if (!key) return;
    if (!html || html.length > TIMELINE_SNAPSHOT_MAX_LENGTH) {
        timelineSnapshots.delete(key);
        return;
    }
    timelineSnapshots.delete(key);
    timelineSnapshots.set(key, html);
    while (timelineSnapshots.size > TIMELINE_SNAPSHOT_LIMIT) {
        const oldest = timelineSnapshots.keys().next().value;
        timelineSnapshots.delete(oldest);
    }
}

/** タブの、最後に描かれていた一覧の中身。まだ一度も描かれていなければ null。 */
export function getTimelineSnapshot(tab) {
    const key = timelineSnapshotKey(tab);
    return key ? (timelineSnapshots.get(key) || null) : null;
}

// どの一覧を描き終えているかを覚えておく。詳細から戻ったときに、
// 同じ一覧が残っていれば戻る位置をすぐに反映するために使う。
let renderedTimelineKey = null;
let timelineRequest = 0;

function setTimelineOffline(offline) {
    DOM.timeline.closest('#main-screen').toggleAttribute('data-timeline-offline', offline);
    const status = document.getElementById('timeline-offline-status');
    status.hidden = !offline;
    status.textContent = offline ? t('timeline.offline') : '';
    const submit = DOM.postFormContainer.querySelector('#post-submit-button');
    if (offline) {
        submit?.setAttribute('aria-disabled', 'true');
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'nui-button-text';
        retry.textContent = t('common.retry');
        retry.addEventListener('click', () => {
            if (document.documentElement.dataset.offlineSession === 'true') {
                window.location.reload();
            } else {
                void switchTimelineTab(getCurrentTimelineTab(), { forceRefresh: true });
            }
        });
        status.append(' ', retry);
    } else {
        submit?.removeAttribute('aria-disabled');
    }
}

async function renderOfflineTimeline(viewerId, key, isCurrent) {
    setTimelineOffline(true);
    setRealtimeTimelineStream(null);
    DOM.timeline.replaceChildren();
    const saved = getOfflineTimeline(viewerId, key);
    for (const user of saved?.users || []) cacheUser(user);
    const posts = await Promise.all(filterBlockedPosts(saved?.posts || []).map((post) =>
        renderPost(post, post.author, {
            readOnly: true,
            mentionsCached: true,
            clampHeight: true,
            userCache: getAllUsersCache(),
        })));
    if (!isCurrent()) return;
    const elements = posts.filter(Boolean);
    if (elements.length) {
        DOM.timeline.replaceChildren(...elements);
        finalizePostSizes(elements);
    } else {
        const empty = document.createElement('p');
        empty.className = 'nui-empty-text';
        empty.textContent = t('timeline.offline_empty');
        DOM.timeline.replaceChildren(empty);
    }
}

export async function switchTimelineTab(
    tab,
    { forceRefresh = false, resetScroll = false, returningToTimeline = false } = {},
) {
    if (!isHomeTimelineTab(tab)) tab = getFirstAvailableTimelineTab();
    if (tab === 'following' && !getCurrentUser()) return;
    const signal = getActiveScreenContext()?.signal;
    const viewerId = getCurrentUser()?.id;
    const request = ++timelineRequest;
    const isCurrent = () => request === timelineRequest && !signal?.aborted && viewerId === getCurrentUser()?.id;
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
    const listId = parseListTimelineTab(tab);
    const collectionName = groupId || listId
        ? [...document.querySelectorAll('.timeline-tab-button')]
            .find((button) => button.dataset.tab === tab)
            ?.textContent?.trim()
        : '';
    if (getCurrentUser()) syncPostFormDestinationWithTimeline(DOM.postFormContainer, groupId, collectionName);
    clearRealtimeTimelineUpdate(tab);

    if (getPostLoadObserver()) getPostLoadObserver().disconnect();
    const followingMode = tab === 'following' ? getFollowingTimelineMode() : undefined;
    const groupMode = groupId ? getGroupTimelineMode(groupId) : undefined;
    const cacheKey = JSON.stringify([tab, followingMode, groupMode]);
    const canFetch = !isOffline() && document.documentElement.dataset.offlineSession !== 'true';
    if (!canFetch) {
        renderedTimelineKey = null;
        await renderOfflineTimeline(viewerId, cacheKey, isCurrent);
        if (isCurrent() && !resetScroll) restoreScrollPosition(targetRouteKey);
        return;
    }

    setRealtimeTimelineStream(timelineSubscribeStreamForTab(tab));
    const pageCache = getTimelinePageCache(
        followingMode ? `following:${followingMode}` : groupId ? `${tab}:${groupMode}` : tab,
        { forceRefresh },
    );
    const renderKey = JSON.stringify([viewerId, targetRouteKey, cacheKey]);
    const savedY = returningToTimeline && !forceRefresh && !resetScroll
        ? getSavedScrollTargetY(targetRouteKey)
        : 0;
    // 同じ一覧が残っていれば、戻る位置を再取得の完了まで待たず反映する。
    const keepPreviousView = savedY > 0 && renderKey === renderedTimelineKey && DOM.timeline.querySelector('.post');
    // 同じタブへ戻る場合、キャッシュがあれば古い投稿を残したまま読み直す。
    // 先に空にすると描画完了までタイムラインが空に見える。
    const keepCachedPosts = !forceRefresh && previousTab === tab && pageCache.pages.has(0);
    if (previousTab && previousTab !== tab && DOM.timeline?.childElementCount
        && !DOM.timeline.querySelector('.timeline-skeleton')
        && !DOM.timeline.closest('[data-timeline-offline]')) {
        rememberTimelineSnapshot(previousTab, DOM.timeline.innerHTML);
    }
    if (keepPreviousView) {
        scrollWindowTo(savedY);
    } else if (!keepCachedPosts) {
        renderedTimelineKey = null;
        // このタブを前に開いていれば、そのときの一覧を先に置いておく。
        // 描き直しが終わるまでの間、空の面やスピナーではなく中身が見える。
        DOM.timeline.innerHTML = forceRefresh ? '' : (timelineSnapshots.get(timelineSnapshotKey(tab)) || '');
        syncRepostButtons(DOM.timeline);
        if (DOM.timeline.querySelector('[data-x-embed-url][data-x-embed-id]')) {
            void import('../modules/urlCard.js').then(({ hydrateXUrlCards }) => {
                if (isCurrent()) hydrateXUrlCards(DOM.timeline);
            }).catch(error => console.error(error));
        }
    }
    if (!getCurrentUser() && !DOM.timeline.childElementCount) {
        const skeleton = document.createElement('div');
        skeleton.className = 'timeline-skeleton';
        skeleton.setAttribute('role', 'status');
        skeleton.setAttribute('aria-label', t('common.loading'));
        DOM.timeline.append(skeleton);
    }
    const loader = await loadPostsWithPagination(DOM.timeline, listId ? 'list_posts' : groupId ? 'group_posts' : 'timeline', {
        tab,
        followingMode,
        groupId,
        listId,
        mode: groupMode,
        pageCache,
        signal,
        isCurrent,
        onTimelineHead: (page) => {
            const saved = !forceRefresh && getOfflineTimeline(viewerId, cacheKey);
            const pendingIds = new Set(saved?.realtimeIds || []);
            if (pendingIds.size) {
                const receivedIds = new Set(page.posts.map(({ id }) => String(id)));
                const pending = filterBlockedPosts(saved.posts).filter(({ id }) =>
                    pendingIds.has(String(id)) && !receivedIds.has(String(id)));
                if (pending.length) {
                    page = {
                        ...page,
                        posts: [...pending, ...page.posts],
                        context: { ...page.context, users: mergeTimelineUsers(saved.users, page.context?.users) },
                    };
                }
            }
            saveOfflineTimeline(viewerId, cacheKey, filterBlockedPosts(page.posts), page.context?.users || [], collectionName);
            return page;
        },
        onTimelineFetchError: async (error) => {
            if (!isOffline(error)) return false;
            renderedTimelineKey = null;
            await renderOfflineTimeline(viewerId, cacheKey, isCurrent);
            if (isCurrent() && !resetScroll) restoreScrollPosition(targetRouteKey);
            return true;
        },
    });

    if (!loader?.isActive()) return;
    setTimelineOffline(false);
    renderedTimelineKey = renderKey;
    if (!resetScroll) {
        restoreScrollPosition(targetRouteKey);
    }
}

export async function showMainScreen(showScreenFn) {
    renderHeader();
    showScreenCompat('main-screen', showScreenFn);
    const returningToTimeline = document.getElementById('main-screen')?.classList.contains('screen-enter-peer-push');

    const screenSignal = getActiveScreenContext()?.signal;

    window.addEventListener('offline', () => {
        void switchTimelineTab(getCurrentTimelineTab());
    }, { signal: screenSignal });
    window.addEventListener('online', () => {
        if (document.documentElement.dataset.offlineSession !== 'true') {
            void switchTimelineTab(getCurrentTimelineTab(), { forceRefresh: true });
        }
    }, { signal: screenSignal });
    setupTimelinePullToRefresh(() => refreshTimelineInPlace({ tab: getCurrentTimelineTab() }));
    updateRealtimeTimelineIndicator();
    applyDataSaverButtonState();

    const tabsContainer = document.querySelector('.timeline-tabs');
    if (tabsContainer) {
        let joinedGroups = [];
        let homeLists = [];
        let homeTabLimit = 0;
        const savedTabs = getSavedHomeTabs();
        const needsHomeLists = getSavedHomeListTabs().visible.length > 0;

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
            if (isOffline() || document.documentElement.dataset.offlineSession === 'true') {
                renderTabs(tabsContainer, savedTabs, {
                    joinedGroups: getOfflineTimelineGroups(getCurrentUser().id),
                    homeLists: getOfflineTimelineLists(getCurrentUser().id),
                });
            } else if (getLastTimelineTab().startsWith('group:') || getLastTimelineTab().startsWith('list:')) {
                const listsPromise = needsHomeLists || getLastTimelineTab().startsWith('list:')
                    ? getHomeLists(screenSignal).catch((error) =>
                        isOffline(error) ? getOfflineTimelineLists(getCurrentUser()?.id) : [])
                    : Promise.resolve([]);
                try {
                    const data = await getJoinedGroups();
                    joinedGroups = Array.isArray(data?.groups) ? data.groups : [];
                    homeTabLimit = Math.max(0, Number(data?.home_tab_limit) || 0);
                } catch (error) {
                    if (isOffline(error)) joinedGroups = getOfflineTimelineGroups(getCurrentUser()?.id);
                }
                homeLists = await listsPromise;
                if (screenSignal?.aborted) return;
                renderTabs(tabsContainer, savedTabs, { joinedGroups, homeLists, homeTabLimit });
            } else {
                renderTabs(tabsContainer, savedTabs, { joinedGroups, homeLists, homeTabLimit });
                void (async () => {
                    try {
                        const listsPromise = needsHomeLists
                            ? getHomeLists(screenSignal).catch(() => [])
                            : Promise.resolve([]);
                        try {
                            const data = await getJoinedGroups();
                            joinedGroups = Array.isArray(data?.groups) ? data.groups : [];
                            homeTabLimit = Math.max(0, Number(data?.home_tab_limit) || 0);
                        } catch (error) {
                            if (!needsHomeLists) throw error;
                        }
                        homeLists = await listsPromise;
                        if (screenSignal?.aborted || !tabsContainer.isConnected) return;
                        renderTabs(tabsContainer, savedTabs, { joinedGroups, homeLists, homeTabLimit });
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
            const isTabValid = (tab) => isHomeTimelineTab(tab) && renderedTabs.includes(tab) && (tab !== 'following' || Boolean(getCurrentUser()));
            const initialTab = isTabValid(restoredTab) ? restoredTab : (renderedTabs.find(isTabValid) || 'foryou');
            setCurrentTimelineTab(initialTab);
        } else {
            renderTabs(tabsContainer, savedTabs, { guest: true });
            const renderedTabs = Array.from(tabsContainer.querySelectorAll('.timeline-tab-button')).map((b) => b.dataset.tab);
            const restoredTab = getLastTimelineTab();
            const isTabValid = (tab) => isHomeTimelineTab(tab) && renderedTabs.includes(tab) && tab !== 'following';
            const initialTab = isTabValid(restoredTab) ? restoredTab : (renderedTabs.find(isTabValid) || 'foryou');
            setCurrentTimelineTab(initialTab);
        }
    }

    const composer = DOM.postFormContainer;
    const composerViewer = getCurrentUser()?.id;
    if (composerViewer) {
        // 画面を離れて戻っても、送信中の同じ投稿欄には新しい下書きを重ねない。
        const sending = composer.querySelector('.post-form[aria-busy="true"]');
        if (!sending || composer.dataset.viewerId !== String(composerViewer)) {
            composer.innerHTML = createPostFormHTML(false);
            composer.dataset.viewerId = String(composerViewer);
            attachPostFormListeners(composer);
        }
    } else {
        composer.innerHTML = '';
        delete composer.dataset.viewerId;
    }

    if (!screenSignal?.aborted) {
        await switchTimelineTab(getCurrentTimelineTab(), { returningToTimeline });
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


// posts は表示したい順（先頭が一番上）。表示済みのポストは動かさず、
// まだ表示されていないものだけを先頭側へ差し込む。
// tab と isCurrent は呼び出し側が取得開始時点のタブを渡す。取得と描画の
// 間にタブや画面が切り替わっていたら、別ストリームのポストを今の
// タイムラインへ差し込まない。
async function insertPostsAtTimelineTop(posts, { isCurrent = null } = {}) {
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
        mentionsCached: true,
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

    const scrollYBefore = window.scrollY || 0;
    // 差し込み前に、画面の上端にかかっているポストをアンカーとして記録する。
    const anchor = scrollYBefore > 0 ? findScrollAnchor(container) : null;
    let firstPost = null;
    let trigger = null;
    for (const child of container.children) {
        if (!trigger && child.classList.contains('load-more-trigger')) trigger = child;
        if (!firstPost && child.classList.contains('post')) firstPost = child;
        if (firstPost && trigger) break;
    }
    const fragment = document.createDocumentFragment();
    // 逆順に先頭へ入れていくと、元の順序のまま先頭に並ぶ。
    for (const element of [...elements].reverse()) fragment.prepend(element);
    if (firstPost) container.insertBefore(fragment, firstPost);
    else if (trigger) container.insertBefore(fragment, trigger);
    else container.appendChild(fragment);
    finalizePostSizes(elements);
    freshPosts.forEach((post) => renderedIds.add(Number(post.id)));
    if (anchor) {
        startScrollAnchorSession(anchor.element, anchor.top, {
            watch: [container, ...elements],
            timeoutMs: 10000,
        });
    } else {
        stopScrollAnchorSession();
    }
    return freshPosts.length;
}

async function insertPendingRealtimeTimelinePosts() {
    const tabAtStart = getCurrentTimelineTab();
    const request = timelineRequest;
    const viewerId = getCurrentUser()?.id;
    const stream = timelineStreamForTab(tabAtStart);
    if (!stream || isOffline() || DOM.timeline?.closest('[data-timeline-offline]')) return false;
    const pendingIds = getPendingRealtimeTimelinePostIds(stream);
    if (pendingIds.length === 0) return false;
    if (realtimeInsertInFlight) return true;
    if (!DOM.timeline) return false;

    realtimeInsertInFlight = true;
    try {
        // サーバーは limit を100で頭打ちにするため、保留が100件を超えると
        // 101件目以降が取得できないままキューから消える。100件ずつ分けて取る。
        // 途中で取得に失敗したときはキューを残し、次回に取り直す。
        const fetched = [];
        const contextUsers = [];
        for (let start = 0; start < pendingIds.length; start += 100) {
            const chunk = pendingIds.slice(start, start + 100);
            let data;
            try {
                data = await globalThis.NyaitterClientInstance.posts.getPage({
                    mode: 'ids',
                    ids: chunk,
                    limit: chunk.length,
                    offset: 0,
                });
            } catch (_) {
                return false;
            }
            if (Array.isArray(data?.posts)) fetched.push(...data.posts);
            if (Array.isArray(data?.context?.users)) contextUsers.push(...data.context.users);
        }
        // 取得中にタブや画面が切り替わっていたら、このストリームのポストを
        // 切り替え先へ差し込まない。保留キューはこのストリーム側に残す。
        if (request !== timelineRequest || viewerId !== getCurrentUser()?.id
            || getCurrentTimelineTab() !== tabAtStart || (window.location.hash || '#') !== '#') {
            return true;
        }
        for (const user of contextUsers) cacheUser(user);
        if (fetched.length === 0) {
            removePendingRealtimeTimelinePostIds(stream, pendingIds);
            return true;
        }
        const visible = filterBlockedPosts(fetched);
        // 保留キューは新しい順。取得結果をその順に並べ直す。
        const order = new Map(pendingIds.map((id, index) => [Number(id), index]));
        visible.sort((a, b) => (order.get(Number(a.id)) ?? 0) - (order.get(Number(b.id)) ?? 0));
        syncRealtimeTimelineCache(visible, contextUsers, tabAtStart);
        await insertPostsAtTimelineTop(visible, {
            isCurrent: () => request === timelineRequest && viewerId === getCurrentUser()?.id
                && getCurrentTimelineTab() === tabAtStart && (window.location.hash || '#') === '#'
                && !DOM.timeline.closest('[data-timeline-offline]'),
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
    if (getCurrentTimelineTab() !== 'foryou' || isOffline() || DOM.timeline?.closest('[data-timeline-offline]')) return false;
    if (foryouHeadInFlight || realtimeInsertInFlight) return true;
    const container = DOM.timeline;
    if (!container) return false;
    const request = timelineRequest;
    const viewerId = getCurrentUser()?.id;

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
        if (request !== timelineRequest || viewerId !== getCurrentUser()?.id
            || getCurrentTimelineTab() !== 'foryou' || (window.location.hash || '#') !== '#') {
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
        syncRealtimeTimelineCache(newHeadPosts, data?.context?.users || [], 'foryou');
        await insertPostsAtTimelineTop(newHeadPosts, {
            isCurrent: () => request === timelineRequest && viewerId === getCurrentUser()?.id
                && getCurrentTimelineTab() === 'foryou' && (window.location.hash || '#') === '#'
                && !DOM.timeline.closest('[data-timeline-offline]'),
        });
        clearRealtimeTimelineUpdate('foryou');
        return true;
    } finally {
        foryouHeadInFlight = false;
    }
}

let timelineInPlaceInFlight = false;
let timelineInPlaceQueuedTab = null;
let timelineInPlacePromise = null;

function timelineFetchTarget(tab) {
    const groupId = parseGroupTimelineTab(tab);
    const listId = parseListTimelineTab(tab);
    if (listId) return { type: 'list_posts', options: { listId } };
    if (groupId) return { type: 'group_posts', options: { groupId, mode: getGroupTimelineMode(groupId) } };
    return {
        type: 'timeline',
        options: {
            tab,
            followingMode: tab === 'following' ? getFollowingTimelineMode() : undefined,
        },
    };
}

function createTimelineGapElement({ cursor, tab, type, options, viewerId, container }) {
    const gap = document.createElement('div');
    gap.className = 'timeline-gap';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'timeline-gap-button nui-button-secondary';
    button.dataset.nui = 'button-secondary';
    button.textContent = t('timeline.load_missing_posts');
    gap.appendChild(button);
    let nextCursor = cursor;
    let loading = false;

    const isCurrent = () => gap.isConnected
        && viewerId === getCurrentUser()?.id
        && getCurrentTimelineTab() === tab
        && (window.location.hash || '#') === '#'
        && document.body.dataset.activeScreen === 'main-screen';

    button.addEventListener('click', async () => {
        if (loading || !isCurrent()) return;
        loading = true;
        button.disabled = true;
        button.textContent = t('common.loading');
        try {
            const page = await fetchOptimizedPostPage(
                type,
                { ...options, signal: getActiveScreenContext()?.signal },
                1,
                nextCursor,
            );
            if (!isCurrent()) return;
            for (const user of page?.context?.users || []) cacheUser(user);
            const fresh = filterBlockedPosts(page?.posts || []);
            const displayedIds = new Set([...container.querySelectorAll('.post[data-post-id]')]
                .map((element) => Number(element.dataset.postId)));
            const { posts: unseen, connected: reached } = selectLeadingNewPosts(fresh, displayedIds);
            if (unseen.length) {
                await ensureMentionedUsersCached(unseen.map((post) => post.content));
                const rendered = await Promise.all(unseen.map((post) => renderPost(post, post.author, {
                    mentionsCached: true,
                    userCache: getAllUsersCache(),
                    clampHeight: true,
                })));
                if (!isCurrent()) return;
                const elements = rendered.filter(Boolean);
                preserveViewportAround(gap, () => {
                    for (const element of elements) gap.before(element);
                    finalizePostSizes(elements);
                });
                if (!container._renderedPostIds) container._renderedPostIds = new Set();
                for (const element of elements) {
                    container._renderedPostIds.add(Number(element.dataset.postId));
                }
                syncRealtimeTimelineCache(unseen, page?.context?.users || [], tab);
            }
            nextCursor = page?.nextCursor ?? null;
            if (reached || !page?.hasMore || !nextCursor) {
                preserveViewportAround(gap, () => gap.remove());
                return;
            }
            loading = false;
            button.disabled = false;
            button.textContent = t('timeline.load_missing_posts');
        } catch (_) {
            if (gap.isConnected) {
                loading = false;
                button.disabled = false;
                button.textContent = t('timeline.load_missing_posts');
            }
        }
    });
    return gap;
}

// 一覧を消さずに先頭の最新分だけ取得し、まだ表示していない新着を上に重ねる。
// PTR やタブの再タップで使う。既存の一覧がなければ通常の読み直しに戻す。
async function refreshTimelineInPlaceOnce(tabAtStart) {
    const container = DOM.timeline;
    const request = timelineRequest;
    const viewerId = getCurrentUser()?.id;
    const signal = getActiveScreenContext()?.signal;
    const { type, options } = timelineFetchTarget(tabAtStart);
    let page;
    try {
        page = await fetchOptimizedPostPage(
            type,
            { ...options, signal },
            0,
            null,
        );
    } catch (_) {
        return false;
    }
    if (request !== timelineRequest || viewerId !== getCurrentUser()?.id
        || getCurrentTimelineTab() !== tabAtStart || (window.location.hash || '#') !== '#'
        || document.body.dataset.activeScreen !== 'main-screen' || !container?.isConnected) {
        return false;
    }
    for (const user of page?.context?.users || []) cacheUser(user);
    const fresh = filterBlockedPosts(page?.posts || []);
    const displayedIds = new Set([...container.querySelectorAll('.post[data-post-id]')]
        .map((element) => Number(element.dataset.postId)));
    const { posts: newPosts, connected } = selectLeadingNewPosts(fresh, displayedIds);
    if (newPosts.length === 0) return true;

    const oldFirst = container.querySelector(':scope > .post[data-post-id]');
    const inserted = await insertPostsAtTimelineTop(newPosts, {
        isCurrent: () => viewerId === getCurrentUser()?.id
            && getCurrentTimelineTab() === tabAtStart
            && (window.location.hash || '#') === '#'
            && document.body.dataset.activeScreen === 'main-screen',
    });
    if (inserted > 0) {
        syncRealtimeTimelineCache(newPosts, page?.context?.users || [], tabAtStart);
        clearRealtimeTimelineUpdate(tabAtStart);
        if (!connected && page?.hasMore && page?.nextCursor && oldFirst?.parentElement === container) {
            const gap = createTimelineGapElement({
                cursor: page.nextCursor,
                tab: tabAtStart,
                type,
                options,
                viewerId,
                container,
            });
            oldFirst.before(gap);
        }
    }
    return true;
}

export async function refreshTimelineInPlace({ tab = getCurrentTimelineTab() } = {}) {
    const container = DOM.timeline;
    const onHome = document.body.dataset.activeScreen === 'main-screen'
        && (window.location.hash || '#') === '#';
    const hasExisting = Boolean(container?.querySelector(':scope > .post[data-post-id]'));
    if (!container || !onHome || !hasExisting || isOffline() || tab !== getCurrentTimelineTab()) {
        await switchTimelineTab(tab, { forceRefresh: true, resetScroll: false });
        return false;
    }
    if (timelineInPlaceInFlight) {
        timelineInPlaceQueuedTab = tab;
        return timelineInPlacePromise;
    }

    timelineInPlaceInFlight = true;
    timelineInPlaceQueuedTab = null;
    const run = async () => {
        let nextTab = tab;
        let completed = true;
        while (nextTab) {
            timelineInPlaceQueuedTab = null;
            const tabAtStart = nextTab;
            nextTab = null;
            const ok = await refreshTimelineInPlaceOnce(tabAtStart);
            completed = ok && completed;
            const queued = timelineInPlaceQueuedTab;
            if (queued && queued === getCurrentTimelineTab()) nextTab = queued;
        }
        return completed;
    };
    timelineInPlacePromise = run().finally(() => {
        timelineInPlaceInFlight = false;
        timelineInPlaceQueuedTab = null;
        timelineInPlacePromise = null;
    });
    return timelineInPlacePromise;
}

function mergeTimelineUsers(...lists) {
    const users = new Map();
    for (const list of lists) {
        for (const user of list || []) {
            if (user?.id != null) users.set(String(user.id), user);
        }
    }
    return [...users.values()];
}

function syncRealtimeTimelineCache(posts, users, tab) {
    if (!posts.length) return;
    const followingMode = tab === 'following' ? getFollowingTimelineMode() : undefined;
    const groupId = parseGroupTimelineTab(tab);
    const groupMode = groupId ? getGroupTimelineMode(groupId) : undefined;
    const cacheKey = followingMode ? `following:${followingMode}` : groupId ? `${tab}:${groupMode}` : tab;
    const pageCache = getTimelinePageCache(cacheKey);
    const page = pageCache.pages.get(0);
    const viewerId = getCurrentUser()?.id;
    const key = JSON.stringify([tab, followingMode, groupMode]);
    const offline = getOfflineTimeline(viewerId, key);
    const contextUsers = mergeTimelineUsers(offline?.users, page?.context?.users, users);
    const mergePosts = (previous) => {
        const existingIds = new Set(previous.map((post) => String(post.id)));
        return [...posts.filter((post) => !existingIds.has(String(post.id))), ...previous];
    };
    if (page) {
        savePostPageCache(pageCache, 0, {
            ...page,
            posts: mergePosts(page.posts),
            context: { ...page.context, users: contextUsers },
        });
    }
    const previous = offline?.posts || page?.posts || [];
    const previousIds = new Set(previous.map(({ id }) => String(id)));
    const realtimeIds = [
        ...(offline?.realtimeIds || []),
        ...posts.map(({ id }) => String(id)).filter((id) => !previousIds.has(id)),
    ];
    saveOfflineTimeline(viewerId, key, filterBlockedPosts(mergePosts(previous)),
        contextUsers, offline?.groupName, realtimeIds);
}
