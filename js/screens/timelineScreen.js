import { getTimelinePostIndex } from '../modules/timelinePostIndex.js';
import { isHomeTimelineTab } from '../utils/homeTimelineTabs.js';
import { lazyModule } from '../utils/lazyModule.js';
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
    markRealtimeForyouInserted,
    clearRealtimeTimelineUpdate,
    timelineStreamForTab,
    timelineSubscribeStreamForTab,
    getPendingRealtimeTimelinePostIds,
    removePendingRealtimeTimelinePostIds,
    savePostPageCache,
    cacheUser,
} from '../modules/cache.js';
import { setRealtimeTimelineStream } from '../modules/realtimeClient.js';
import {
    renderPost,
    finalizePostSizes,
    filterBlockedPosts,
} from '../modules/posts.js';
import { setupTimelinePullToRefresh, getPostsPerPage, applyDataSaverButtonState } from '../modules/theme.js';
import {
    loadPostsWithPagination, fetchOptimizedPostPage, canResumePostRows,
    takeRetainedPostRows, matchesDetachedPostRows, restoreRetainedPostRows,
} from '../modules/pagination.js';
import { loadHomeTabMotion } from '../modules/homeTabMotionLoader.js';
import { showLoading } from '../utils/helpers.js';

import {
    saveScrollPosition,
    beginScrollRouteTransition,
    restoreScrollPosition,
    getScrollRouteKey,
    isHistoryTraversalNavigation,
    scrollWindowTo,
    smoothScrollWindowTo,
    clearSavedScrollPosition,
} from '../modules/scroll.js';
import { getSavedHomeTabs, getSavedHomeListTabs, getHomeLists } from './settings/homeTabs.js';
import { renderHeader, renderTabs } from './timeline/view.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { getJoinedGroups } from '../modules/joinedGroups.js';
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

// A bounded tab cache owns its rendered nodes, pagination state and
// viewport crop. It is only reusable while the exact page cache is valid.
const timelineSnapshots = new Map();
const TIMELINE_SNAPSHOT_LIMIT = 4;
const MAX_RETAINED_ROWS = 180;
const MAX_TOTAL_RETAINED_ROWS = 240;

function timelineSnapshotKey(tab) {
    const value = String(tab || '');
    if (!value) return '';
    const stream = value === 'following' ? `following:${getFollowingTimelineMode()}`
        : value.startsWith('group:') ? `${value}:${getGroupTimelineMode(parseGroupTimelineTab(value))}` : value;
    return JSON.stringify([getCurrentUser()?.id, stream]);
}

function rememberTimelineSnapshot(key, pageCache, tab) {
    const timeline = DOM.timeline;
    if (!key || !pageCache || timeline.childElementCount > MAX_RETAINED_ROWS) return;
    const count = timeline.childElementCount;
    const motion = loadHomeTabMotion.current;
    const preview = motion?.getHomeMotionViewport(tab) || motion?.captureTimelineViewport(timeline) || null;
    const retained = takeRetainedPostRows(timeline, pageCache);
    if (!retained) return;
    timelineSnapshots.delete(key);
    timelineSnapshots.set(key, { retained, preview, count });
    while (timelineSnapshots.size > TIMELINE_SNAPSHOT_LIMIT
        || [...timelineSnapshots.values()].reduce((total, entry) => total + entry.count, 0) > MAX_TOTAL_RETAINED_ROWS) {
        timelineSnapshots.delete(timelineSnapshots.keys().next().value);
    }
}

function getValidTimelineSnapshot(tab) {
    const key = timelineSnapshotKey(tab);
    const entry = timelineSnapshots.get(key);
    if (!entry) return null;
    const stream = JSON.parse(key)[1];
    const cache = getTimelinePageCache(stream);
    if (!matchesDetachedPostRows(entry.retained, cache)) {
        timelineSnapshots.delete(key);
        return null;
    }
    return entry;
}

// The gesture receives only the already measured viewport of that tab.
export function getTimelineSnapshot(tab) {
    return getValidTimelineSnapshot(tab)?.preview || null;
}

let renderedTimelineKey = null;
let renderedTimelineCache = null;
let renderedTimelineSnapshotKey = null;
let snapshotViewer = null;
function resetSnapshotsForViewer(viewer) {
    if (snapshotViewer === viewer) return;
    timelineSnapshots.clear();
    renderedTimelineKey = null;
    renderedTimelineCache = null;
    renderedTimelineSnapshotKey = null;
    snapshotViewer = viewer;
}
if (typeof document !== 'undefined') {
    document.addEventListener('current-user-change', () => resetSnapshotsForViewer(getCurrentUser()?.id));
}
let timelineRequest = 0;
let finishPendingTabRestore = null;
let foryouHistory = null;
let timelineReplacement = null;
let timelinePrependJob = null;

function setTimelineOffline(offline) {
    DOM.timeline.closest('#main-screen').toggleAttribute('data-timeline-offline', offline);
    const status = document.getElementById('timeline-offline-status');
    status.hidden = !offline;
    status.textContent = offline ? t('timeline.offline') : '';
    if (offline) {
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
    const context = getActiveScreenContext();
    const signal = context?.signal;
    const viewerId = getCurrentUser()?.id;
    const request = ++timelineRequest;
    const hadPendingRestore = Boolean(finishPendingTabRestore);
    finishPendingTabRestore?.();
    timelinePrependJob?.controller.abort();
    timelinePrependJob = null;
    const isCurrent = () => request === timelineRequest && !signal?.aborted && viewerId === getCurrentUser()?.id;
    foryouHistory?.trackForyouVisibility(null);
    foryouHistory?.cancelRealtimeForyouHead();
    const previousTab = getCurrentTimelineTab();
    const previousRouteKey = getScrollRouteKey('#', previousTab);
    const targetRouteKey = getScrollRouteKey('#', tab);
    const changedTab = previousTab && previousTab !== tab;
    let motionScrollReady = null;
    const restoreTabPosition = () => {
        if (!changedTab || !document.body.classList.contains('home-tab-motion-active')) {
            restoreScrollPosition(targetRouteKey);
            return;
        }
        // The viewport may reach its horizontal endpoint before the live
        // document has measured all cached rows. Present only after actual
        // anchor restoration settles; a superseding request releases this
        // wait without letting an obsolete animation remove the new layer.
        finishPendingTabRestore?.();
        motionScrollReady = new Promise(resolve => {
            const done = () => {
                if (finishPendingTabRestore === done) finishPendingTabRestore = null;
                signal?.removeEventListener('abort', done);
                resolve();
            };
            finishPendingTabRestore = done;
            signal?.addEventListener('abort', done, { once: true });
            restoreScrollPosition(targetRouteKey, done);
        });
    };

    resetSnapshotsForViewer(viewerId);
    // Save only the outgoing tab's committed rows. On a fast reversal a
    // cold destination may still be a skeleton; its previous anchor must
    // not be overwritten by the placeholder's current scroll coordinate.
    if (changedTab) {
        if (renderedTimelineKey) {
            if (!hadPendingRestore) saveScrollPosition(previousRouteKey);
            beginScrollRouteTransition({ skipOutgoingSave: true });
            rememberTimelineSnapshot(renderedTimelineSnapshotKey, renderedTimelineCache, previousTab);
        } else {
            beginScrollRouteTransition({ skipOutgoingSave: true });
        }
    }

    if (resetScroll) {
        clearSavedScrollPosition(targetRouteKey);
        restoreTabPosition();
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
    clearRealtimeTimelineUpdate(tab);

    if (getPostLoadObserver()) getPostLoadObserver().disconnect();
    if (forceRefresh) timelineSnapshots.delete(timelineSnapshotKey(tab));
    const followingMode = tab === 'following' ? getFollowingTimelineMode() : undefined;
    const groupMode = groupId ? getGroupTimelineMode(groupId) : undefined;
    const cacheKey = JSON.stringify([tab, followingMode, groupMode]);
    const canFetch = !isOffline() && document.documentElement.dataset.offlineSession !== 'true';
    if (!canFetch) {
        renderedTimelineKey = null;
        if (changedTab) scrollWindowTo(0);
        await renderOfflineTimeline(viewerId, cacheKey, isCurrent);
        if (isCurrent() && !resetScroll) restoreTabPosition();
        await motionScrollReady;
        return;
    }

    setRealtimeTimelineStream(timelineSubscribeStreamForTab(tab));
    const pageCache = getTimelinePageCache(
        followingMode ? `following:${followingMode}` : groupId ? `${tab}:${groupMode}` : tab,
        { forceRefresh },
    );
    const renderKey = JSON.stringify([viewerId, targetRouteKey, cacheKey]);
    const hasCachedHead = pageCache.pages.has(0);
    const keepPreviousView = returningToTimeline && !forceRefresh && !resetScroll
        && renderKey === renderedTimelineKey && hasCachedHead && canResumePostRows(DOM.timeline, pageCache);
    const restoredEarly = keepPreviousView && context?.earlyTimelineScrollKey === targetRouteKey;
    if (!restoredEarly && context) delete context.earlyTimelineScrollKey;
    // 同じタブへ戻る場合、キャッシュがあれば古い投稿を残したまま読み直す。
    // 先に空にすると描画完了までタイムラインが空に見える。
    const keepCachedPosts = !forceRefresh && previousTab === tab && hasCachedHead;
    let resumedTab = false;
    if (keepPreviousView) {
        if (!restoredEarly) restoreTabPosition();
    } else if (!keepCachedPosts) {
        renderedTimelineKey = null;
        const snapshot = !forceRefresh && changedTab ? getValidTimelineSnapshot(tab) : null;
        if (snapshot) {
            resumedTab = restoreRetainedPostRows(DOM.timeline, snapshot.retained, pageCache);
            timelineSnapshots.delete(timelineSnapshotKey(tab));
        }
        if (resumedTab) {
            // The new tab's rows are now in the document. Restore its own
            // scroll anchor synchronously, before the gesture layer starts
            // settling, rather than after async pagination.
            renderedTimelineKey = renderKey;
            renderedTimelineCache = pageCache;
            renderedTimelineSnapshotKey = timelineSnapshotKey(tab);
            syncRepostButtons(DOM.timeline);
            if (!resetScroll) restoreTabPosition();
        } else {
            DOM.timeline.replaceChildren();
            if (changedTab) {
                DOM.timeline.append(createTimelineSkeleton());
                scrollWindowTo(0);
            }
        }
    }
    if ((!getCurrentUser() || (returningToTimeline && context?.present)) && !DOM.timeline.childElementCount) {
        DOM.timeline.append(createTimelineSkeleton());
    }
    const loader = await loadPostsWithPagination(DOM.timeline, listId ? 'list_posts' : groupId ? 'group_posts' : 'timeline', {
        tab,
        followingMode,
        groupId,
        listId,
        mode: groupMode,
        pageCache,
        rememberRows: true,
        resumeRows: Boolean(keepPreviousView || resumedTab),
        freshRecommendation: tab === 'foryou' && forceRefresh,
        signal,
        isCurrent,
        onTimelineHead: (page) => {
            const saved = !forceRefresh && tab !== 'foryou' && getOfflineTimeline(viewerId, cacheKey);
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
            if (isCurrent() && !resetScroll) restoreTabPosition();
            await motionScrollReady;
            return true;
        },
    });

    if (!loader?.isActive()) return;
    if (tab === 'foryou' && viewerId) {
        foryouHistory ||= await import('../modules/foryouHistory.js');
        if (!isCurrent()) return;
        foryouHistory.trackForyouVisibility(DOM.timeline, isCurrent);
    }
    setTimelineOffline(false);
    renderedTimelineKey = renderKey;
    renderedTimelineCache = pageCache;
    renderedTimelineSnapshotKey = timelineSnapshotKey(tab);
    if (restoredEarly && !loader.resumed && context) delete context.earlyTimelineScrollKey;
    if (!resetScroll && !((restoredEarly || resumedTab) && loader.resumed)) restoreTabPosition();
    await motionScrollReady;
}

function createTimelineSkeleton() {
    const skeleton = document.createElement('div');
    skeleton.className = 'timeline-skeleton';
    skeleton.setAttribute('role', 'status');
    skeleton.setAttribute('aria-label', t('common.loading'));
    return skeleton;
}

function presentDetailBack(context) {
    if (!context?.present) return;
    const tab = getCurrentTimelineTab();
    const viewerId = getCurrentUser()?.id;
    const targetRouteKey = getScrollRouteKey('#', tab);
    // Group/list access is revalidated by their usual route loader before rows are reused.
    if (getSavedHomeTabs().includes(tab) && ['foryou', 'following', 'announce'].includes(tab)
        && (tab !== 'following' || viewerId != null)
        && !isOffline() && document.documentElement.dataset.offlineSession !== 'true') {
        const followingMode = tab === 'following' ? getFollowingTimelineMode() : undefined;
        const cacheKey = JSON.stringify([tab, followingMode, undefined]);
        const renderKey = JSON.stringify([viewerId, targetRouteKey, cacheKey]);
        const pageCache = getTimelinePageCache(followingMode ? `following:${followingMode}` : tab);
        if (renderKey === renderedTimelineKey && pageCache.pages.has(0) && canResumePostRows(DOM.timeline, pageCache)) {
            restoreScrollPosition(targetRouteKey);
            context.earlyTimelineScrollKey = targetRouteKey;
            context.present();
            return;
        }
    }
    renderedTimelineKey = null;
    DOM.timeline.replaceChildren(createTimelineSkeleton());
    scrollWindowTo(0);
    context.present();
}

export async function showMainScreen(showScreenFn) {
    renderHeader();
    const context = showScreenCompat('main-screen', showScreenFn);
    const returningToTimeline = isHistoryTraversalNavigation() || document.getElementById('main-screen')?.classList.contains('screen-enter-peer-push');
    presentDetailBack(context);

    const screenSignal = context?.signal;
    screenSignal?.addEventListener('abort', () => {
        for (const key of timelineSnapshots.keys()) {
            const stream = JSON.parse(key)[1];
            if (stream.startsWith('group:') || stream.startsWith('list:')) timelineSnapshots.delete(key);
        }
    }, { once: true });

    window.addEventListener('offline', () => {
        void switchTimelineTab(getCurrentTimelineTab());
    }, { signal: screenSignal });
    window.addEventListener('online', () => {
        if (document.documentElement.dataset.offlineSession !== 'true') {
            void switchTimelineTab(getCurrentTimelineTab(), { forceRefresh: true });
        }
    }, { signal: screenSignal });
    setupTimelinePullToRefresh(() => refreshTimeline({ tab: getCurrentTimelineTab() }));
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

    if (!screenSignal?.aborted) {
        await switchTimelineTab(getCurrentTimelineTab(), { returningToTimeline });
        showLoading(false);
        // The first real timeline is now usable. Load motion independently
        // of the startup budget and skip it altogether for reduced motion.
        if (!screenSignal?.aborted && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            void loadHomeTabMotion().catch(() => {});
        }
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
    const tab = getCurrentTimelineTab();
    if (activeTimelineReplacement(tab)) return;
    realtimeInsertLastRunAt = Date.now();
    const stream = timelineStreamForTab(tab);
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
    if (activeTimelineReplacement(getCurrentTimelineTab()) || realtimeInsertTimer) return;
    // 単発の新着は待たずに反映し、続けて届く分だけまとめる。
    const waitMs = REALTIME_INSERT_BATCH_MS - (Date.now() - realtimeInsertLastRunAt);
    if (waitMs <= 0) void runRealtimeInsert();
    else scheduleRealtimeInsert(waitMs);
}

// インジケーターの役割は先頭へ戻すことだけ。新しいポストの取り込みは
// イベント側で常に行われ、ここでは適用しない。
export function scrollToTimelineTop() {
    if (getCurrentTimelineTab() === 'foryou') clearRealtimeTimelineUpdate('foryou');
    smoothScrollWindowTo(0);
}


const loadTimelineInsertion = lazyModule(() => import('./timeline/insertPosts.js'));

async function insertPostsAtTimelineTop(posts, options) {
    const module = loadTimelineInsertion.current || await loadTimelineInsertion();
    return module.insertPostsAtTimelineTop(DOM.timeline, posts, options);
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
        const inserted = await insertPostsAtTimelineTop(visible, {
            isCurrent: () => request === timelineRequest && viewerId === getCurrentUser()?.id
                && getCurrentTimelineTab() === tabAtStart && (window.location.hash || '#') === '#'
                && !DOM.timeline.closest('[data-timeline-offline]'),
        });
        if (request !== timelineRequest || viewerId !== getCurrentUser()?.id
            || getCurrentTimelineTab() !== tabAtStart || (window.location.hash || '#') !== '#') return true;
        syncRealtimeTimelineCache(inserted, contextUsers, tabAtStart);
        removePendingRealtimeTimelinePostIds(stream, pendingIds);
        return true;
    } finally {
        realtimeInsertInFlight = false;
    }
}

// ForYou の更新合図を受け取った時点の一覧だけを対象にする。
export function handleRealtimeForyouSignal() {
    const request = timelineRequest;
    const viewer = getCurrentUser()?.id;
    const isCurrent = () => request === timelineRequest && viewer === getCurrentUser()?.id
        && getCurrentTimelineTab() === 'foryou' && (window.location.hash || '#') === '#'
        && document.body.dataset.activeScreen === 'main-screen';
    if (!isCurrent()) return;
    const replacement = activeTimelineReplacement('foryou');
    if (replacement) {
        replacement.pendingRealtime = true;
        return;
    }
    void import('../modules/foryouHistory.js').then(module => {
        if (!isCurrent()) return;
        foryouHistory = module;
        module.queueRealtimeForyouHead(isCurrent, () => {
            if (!isOffline() && !DOM.timeline?.closest('[data-timeline-offline]')
                && DOM.timeline?.querySelector(':scope > .post[data-post-id]')) {
                void prependTimelineUpdates({ tab: 'foryou' });
            }
        });
    });
}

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

// まだ表示していない新着だけを先頭に追加する。
async function prependTimelinePage(tabAtStart, signal) {
    const container = DOM.timeline;
    const request = timelineRequest;
    const viewerId = getCurrentUser()?.id;
    const { type, options } = timelineFetchTarget(tabAtStart);
    let page;
    try {
        if (tabAtStart === 'foryou') {
            foryouHistory ||= await import('../modules/foryouHistory.js');
            if (signal?.aborted || request !== timelineRequest || viewerId !== getCurrentUser()?.id) return false;
            foryouHistory.markForyouHeadRun();
            const data = await foryouHistory.fetchForyouHead(globalThis.NyaitterClientInstance, {
                limit: getPostsPerPage(), container, signal,
            });
            page = { posts: data?.posts || [], context: data?.context };
        } else page = await fetchOptimizedPostPage(
            type,
            { ...options, signal },
            0,
            null,
        );
    } catch (_) {
        return false;
    }
    if (request !== timelineRequest || signal?.aborted || viewerId !== getCurrentUser()?.id
        || getCurrentTimelineTab() !== tabAtStart || (window.location.hash || '#') !== '#'
        || document.body.dataset.activeScreen !== 'main-screen' || !container?.isConnected) {
        return false;
    }
    for (const user of page?.context?.users || []) cacheUser(user);
    const fresh = filterBlockedPosts(page?.posts || []);
    const { posts: newPosts, connected } = tabAtStart === 'foryou'
        ? { posts: foryouHistory.selectNovelForyouPosts(fresh, container), connected: true }
        : (await import('../utils/timelineMerge.js')).selectLeadingNewPosts(fresh, getTimelinePostIndex(container).postIds);
    if (signal?.aborted || request !== timelineRequest || viewerId !== getCurrentUser()?.id) return false;
    if (newPosts.length === 0) return true;

    const oldFirst = container.querySelector(':scope > .post[data-post-id]');
    const inserted = await insertPostsAtTimelineTop(newPosts, {
        createInsertionFilter: tabAtStart === 'foryou' ? foryouHistory.createForyouInsertionFilter : null,
        isCurrent: () => request === timelineRequest && !signal?.aborted && viewerId === getCurrentUser()?.id
            && getCurrentTimelineTab() === tabAtStart
            && (window.location.hash || '#') === '#'
            && document.body.dataset.activeScreen === 'main-screen',
    });
    if (request !== timelineRequest || signal?.aborted || viewerId !== getCurrentUser()?.id) return false;
    if (inserted.length > 0) {
        syncRealtimeTimelineCache(inserted, page?.context?.users || [], tabAtStart);
        if (tabAtStart === 'foryou') {
            if (window.scrollY > 1) markRealtimeForyouInserted(inserted);
        } else clearRealtimeTimelineUpdate(tabAtStart);
        if (!connected && page?.hasMore && page?.nextCursor && oldFirst?.parentElement === container) {
            const { createTimelineGapElement } = await import('../modules/timelineGap.js');
            if (request !== timelineRequest || signal?.aborted || viewerId !== getCurrentUser()?.id
                || oldFirst?.parentElement !== container) return false;
            const gap = createTimelineGapElement({
                cursor: page.nextCursor,
                tab: tabAtStart,
                type,
                options,
                viewerId,
                container,
                syncRealtimeTimelineCache,
            });
            oldFirst.before(gap);
        }
    }
    return true;
}

// A manual refresh means replacing the head for every Home tab. Realtime
// notices arriving after refresh starts are queued until that head commits.
function activeTimelineReplacement(tab) {
    const r = timelineReplacement;
    return r?.tab === tab && r.request === timelineRequest && r.viewerId === getCurrentUser()?.id
        && r.signal === getActiveScreenContext()?.signal && !r.signal?.aborted ? r : null;
}

export async function refreshTimeline({ tab = getCurrentTimelineTab() } = {}) {
    if (tab !== getCurrentTimelineTab() || document.body.dataset.activeScreen !== 'main-screen'
        || (window.location.hash || '#') !== '#') return false;
    const current = activeTimelineReplacement(tab);
    if (current) return current.promise;
    const viewerId = getCurrentUser()?.id;
    const signal = getActiveScreenContext()?.signal;
    const replacement = { tab, request: timelineRequest + 1, viewerId, signal, pendingRealtime: false, promise: null };
    timelineReplacement = replacement;
    replacement.promise = switchTimelineTab(tab, { forceRefresh: true, resetScroll: true }).finally(() => {
        if (timelineReplacement !== replacement) return;
        const active = activeTimelineReplacement(tab) && getCurrentTimelineTab() === tab
            && document.body.dataset.activeScreen === 'main-screen' && (window.location.hash || '#') === '#';
        timelineReplacement = null;
        if (!active) return;
        if (tab === 'foryou') {
            if (replacement.pendingRealtime) handleRealtimeForyouSignal();
        } else {
            const stream = timelineStreamForTab(tab);
            if (stream && getPendingRealtimeTimelinePostIds(stream).length) handleRealtimeTimelinePost(stream);
        }
    });
    return replacement.promise;
}

async function prependTimelineUpdates({ tab = getCurrentTimelineTab() } = {}) {
    const container = DOM.timeline;
    const onHome = document.body.dataset.activeScreen === 'main-screen'
        && (window.location.hash || '#') === '#';
    const hasExisting = Boolean(container?.querySelector(':scope > .post[data-post-id]'));
    if (!container || !onHome || !hasExisting || isOffline() || tab !== getCurrentTimelineTab()) {
        await switchTimelineTab(tab, { forceRefresh: true, resetScroll: false });
        return false;
    }
    const viewerId = getCurrentUser()?.id;
    const request = timelineRequest;
    if (timelinePrependJob?.request === request && timelinePrependJob.viewerId === viewerId
        && timelinePrependJob.tab === tab && !timelinePrependJob.controller.signal.aborted) {
        timelinePrependJob.queued = true;
        return timelinePrependJob.promise;
    }
    const routeSignal = getActiveScreenContext()?.signal;
    if (routeSignal?.aborted) return false;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    routeSignal?.addEventListener('abort', cancel, { once: true });
    const job = { tab, request, viewerId, controller, queued: false, promise: null };
    timelinePrependJob = job;
    const isCurrent = () => timelinePrependJob === job && request === timelineRequest
        && viewerId === getCurrentUser()?.id && tab === getCurrentTimelineTab() && !controller.signal.aborted;
    const run = async () => {
        let completed = true;
        do {
            job.queued = false;
            const ok = await prependTimelinePage(tab, controller.signal);
            completed = ok && completed;
        } while (job.queued && isCurrent());
        return completed;
    };
    job.promise = run().finally(() => {
        routeSignal?.removeEventListener('abort', cancel);
        if (timelinePrependJob === job) timelinePrependJob = null;
    });
    return job.promise;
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
