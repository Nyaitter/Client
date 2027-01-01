import { getCurrentUser, getCurrentTimelineTab } from '../state.js';
import { scheduleNextFrame } from '../utils/helpers.js';
import {
    findScrollAnchor,
    findPostAnchorElement,
    getAnchorViewportTop,
    getLayoutTop,
    startScrollAnchorSession,
    stopScrollAnchorSession,
    isScrollAnchorSessionActive,
} from './scrollAnchor.js';

export const MAX_SAVED_SCROLL_POSITIONS = 50;
export const SCROLL_STORAGE_KEY = 'nyaitter_scroll_positions';
export const SCROLL_ANCHOR_STORAGE_KEY = 'nyaitter_scroll_anchors';

let activeScrollRouteKey = null;
let pendingScrollSaveTimer = null;
let explicitSmoothScroll = null;
let savedScrollMemory = new Map();
let savedAnchorMemory = new Map();
let scrollRestoreInProgress = false;
let lastObservedScrollY = null;
let lastObservedAnchor = null;
let activeScrollHash = null;
let navigationIsTraversal = false;
let currentEntrySeq = null;
let currentEntryHash = null;
let navSeqCounter = 0;
try {
    navSeqCounter = Number(sessionStorage.getItem('nyaitter_nav_seq')) || 0;
} catch (_) {}
// 戻る・進むの位置はこのアプリが合わせる。ブラウザにも任せると、
// 移動先の位置が先に適用されて、出ていく画面の位置として保存されてしまう。
try {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
} catch (_) {}

// 履歴エントリに連番を付け、今いるエントリと違うエントリへ移ったときだけ
// 「戻る・進むで戻ってきた」とみなす。ハッシュの代入でも popstate が発火する
// 環境があるため、popstate では判定しない。
function updateNavigationKind() {
    currentEntryHash = window.location.hash;
    let entrySeq = null;
    try {
        const state = window.history.state;
        if (state && Number.isInteger(state.__nyaitterNavSeq)) {
            entrySeq = state.__nyaitterNavSeq;
        }
    } catch (_) {}
    if (entrySeq === null) {
        navSeqCounter += 1;
        try {
            sessionStorage.setItem('nyaitter_nav_seq', String(navSeqCounter));
        } catch (_) {}
        try {
            window.history.replaceState(
                { ...(window.history.state || {}), __nyaitterNavSeq: navSeqCounter },
                '',
            );
            entrySeq = navSeqCounter;
        } catch (_) {}
        navigationIsTraversal = false;
        currentEntrySeq = entrySeq;
        return;
    }
    if (entrySeq > navSeqCounter) {
        navSeqCounter = entrySeq;
        try {
            sessionStorage.setItem('nyaitter_nav_seq', String(navSeqCounter));
        } catch (_) {}
    }
    if (currentEntrySeq === null) {
        // ページ読み込み直後は、今いるエントリを基準にする。
        currentEntrySeq = entrySeq;
        navigationIsTraversal = false;
        return;
    }
    navigationIsTraversal = entrySeq !== currentEntrySeq;
    currentEntrySeq = entrySeq;
}

// 現在の画面を一番上までスクロールする。ウィンドウがスクロールしている画面では
// ウィンドウを、固定レイアウトの画面では画面内のスクロール領域を対象にする。
export function scrollActiveScreenToTop() {
    if ((window.scrollY || 0) > 0) {
        smoothScrollWindowTo(0);
        return;
    }
    const screen = document.querySelector('.screen:not(.hidden):not([inert])');
    let scroller = null;
    if (screen) {
        for (const element of screen.querySelectorAll('*')) {
            const style = getComputedStyle(element);
            if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') continue;
            if (element.scrollHeight <= element.clientHeight + 1) continue;
            if (!scroller || element.clientHeight > scroller.clientHeight) scroller = element;
        }
    }
    if (scroller) {
        // column-reverse の領域では、表示上の先頭はスクロール範囲の反対側にある。
        const reversed = getComputedStyle(scroller).flexDirection === 'column-reverse';
        scroller.scrollTo({ top: reversed ? -scroller.scrollHeight : 0, behavior: 'smooth' });
        return;
    }
    smoothScrollWindowTo(0);
}

// scrollY is the persisted visual coordinate. Calibrate scrollTo's input
// coordinate against the browser's measured result instead of assuming they match.
function finishExplicitSmoothScroll() {
    const operation = explicitSmoothScroll;
    if (!operation) return;
    explicitSmoothScroll = null;
    operation.controller.abort();
    if (operation.frame !== null) cancelAnimationFrame(operation.frame);
}

// Deliberate navigation (e.g. the new-post indicator) owns native smooth
// scrolling until it reaches the destination or actually settles. Scroll
// saving stays enabled; only passive anchor setup is deferred.
export function smoothScrollWindowTo(visualY) {
    finishExplicitSmoothScroll();
    stopScrollAnchorSession();
    const target = Math.max(0, Number(visualY) || 0);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(window.scrollY-target)<=1) {
        scrollWindowTo(target);
        return;
    }
    const operation = { controller: new AbortController(), frame: null };
    explicitSmoothScroll = operation;
    const { signal } = operation.controller;
    const completed = () => {
        if (explicitSmoothScroll === operation) finishExplicitSmoothScroll();
    };
    const atTarget = () => {
        if (Math.abs((window.scrollY || 0) - target) <= 1) completed();
    };
    window.addEventListener('scroll', atTarget, { passive: true, signal });
    if ('onscrollend' in document) {
        document.addEventListener('scrollend', completed, { signal });
    } else {
        // Older browsers without scrollend can detect native completion
        // from successive rendered coordinates without a fixed duration.
        let previous = window.scrollY, steady = 0, moved = false;
        const frame = () => {
            if (signal.aborted) return;
            const y = window.scrollY;
            if (Math.abs(y-previous) > .1) { moved = true; steady = 0; }
            else steady++;
            previous = y;
            if (Math.abs(y-target)<=1 || steady >= (moved ? 4 : 8)) completed();
            else operation.frame = requestAnimationFrame(frame);
        };
        operation.frame = requestAnimationFrame(frame);
    }
    window.scrollTo({ top: target, left: 0, behavior: 'smooth' });
    atTarget();
}

export function scrollWindowTo(visualY) {
    const targetY = Math.max(0, Number(visualY) || 0);
    let inputY = targetY;
    let lastActualY = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
        window.scrollTo({ top: inputY, left: 0, behavior: 'instant' });
        const actualY = window.scrollY || 0;
        if (Math.abs(actualY - targetY) <= 2) return actualY;
        if (actualY <= 0 || actualY === lastActualY) return actualY;
        lastActualY = actualY;
        inputY *= targetY / actualY;
        if (!Number.isFinite(inputY) || inputY <= 0) return actualY;
    }
    return window.scrollY || 0;
}

const SEARCH_TABS = new Set(['posts', 'users', 'groups']);

export function getSearchHistoryTab(hash = window.location.hash) {
    const saved = window.history.state?.__nyaitterSearchTab;
    return saved?.hash === hash && SEARCH_TABS.has(saved.tab) ? saved.tab : 'posts';
}

function isProfileHash(hash) {
    return hash.startsWith('#profile/');
}

function isHistoryScopedHash(hash) {
    return hash.startsWith('#search/') || isProfileHash(hash);
}

export function isSameScrollHashHistoryTraversal() {
    const hash = window.location.hash;
    if (hash !== currentEntryHash || !isHistoryScopedHash(hash)) return false;
    const entry = window.history.state?.__nyaitterNavSeq;
    return Number.isInteger(entry) && entry !== currentEntrySeq;
}

export function replaceSearchHistoryTab(tab) {
    // 検索の URL と履歴の件数を変えず、同じ履歴項目に選択を控える。
    const hash = window.location.hash;
    if (!hash.startsWith('#search/') || !SEARCH_TABS.has(tab)) return;
    try {
        window.history.replaceState({
            ...window.history.state,
            __nyaitterSearchTab: { hash, tab },
        }, '');
    } catch (_) {
        // 履歴を更新できない場合もタブの切替は続ける。
    }
}

export function getScrollRouteKey(hash = window.location.hash || '#', tab = null) {
    const userScope = getCurrentUser()?.id ?? 'guest';
    const normalizedHash = (!hash || hash === '#') ? '#' : hash;
    if (normalizedHash === '#') {
        const timelineTab = tab || getCurrentTimelineTab() || 'foryou';
        return `${userScope}:#:${timelineTab}`;
    }
    if (normalizedHash.startsWith('#search/')) {
        const searchTab = tab ?? getSearchHistoryTab(normalizedHash);
        const entry = normalizedHash === window.location.hash ? window.history.state?.__nyaitterNavSeq : null;
        return `${userScope}:${normalizedHash}:${searchTab}:${entry ?? ''}`;
    }
    if (isProfileHash(normalizedHash)) {
        const entry = window.history.state?.__nyaitterNavSeq ?? '';
        return `${userScope}:${normalizedHash}:${entry}`;
    }
    if (normalizedHash === '#dm' && tab) {
        return `${userScope}:#dm:${tab}`;
    }
    const postActivityMatch = normalizedHash.match(/^#\/?post\/(\d+)\/activity(?:\/([^/]+))?/i);
    if (postActivityMatch) {
        const currentTab = tab || postActivityMatch[2] || 'quotes';
        return `${userScope}:#post/${postActivityMatch[1]}/activity:${currentTab}`;
    }
    return `${userScope}:${normalizedHash}`;
}

export function getSavedScrollPositions() {
    try {
        const raw = sessionStorage.getItem(SCROLL_STORAGE_KEY);
        if (!raw) return new Map(savedScrollMemory);
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
            return new Map(savedScrollMemory);
        }
        return new Map(Object.entries(parsed));
    } catch (_) {
        return new Map(savedScrollMemory);
    }
}

// 保存件数の上限は全ての書き込み経路で同じ。古いものから落とす。
function writeSavedScrollPositions(positions) {
    while (positions.size > MAX_SAVED_SCROLL_POSITIONS) {
        const oldest = positions.keys().next().value;
        if (oldest === undefined) break;
        positions.delete(oldest);
        savedScrollMemory.delete(oldest);
    }
    try {
        sessionStorage.setItem(
            SCROLL_STORAGE_KEY,
            JSON.stringify(Object.fromEntries(positions)),
        );
    } catch (_) {}
}

export function getSavedScrollAnchors() {
    try {
        const raw = sessionStorage.getItem(SCROLL_ANCHOR_STORAGE_KEY);
        if (!raw) return new Map(savedAnchorMemory);
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return new Map(savedAnchorMemory);
        return new Map(Object.entries(parsed));
    } catch (_) {
        return new Map(savedAnchorMemory);
    }
}

function writeSavedScrollAnchors(anchors) {
    while (anchors.size > MAX_SAVED_SCROLL_POSITIONS) {
        const oldest = anchors.keys().next().value;
        if (oldest === undefined) break;
        anchors.delete(oldest);
        savedAnchorMemory.delete(oldest);
    }
    try {
        sessionStorage.setItem(SCROLL_ANCHOR_STORAGE_KEY, JSON.stringify(Object.fromEntries(anchors)));
    } catch (_) {}
}

export function getSavedScrollAnchor(routeKey = getScrollRouteKey()) {
    const value = getSavedScrollAnchors().get(routeKey);
    if (!value || typeof value !== 'object') return null;
    if (value.id === null || value.id === undefined || value.id === '') return null;
    const top = Number(value.top);
    if (!Number.isFinite(top)) return null;
    return { id: String(value.id), top };
}

function updateSavedScrollAnchor(routeKey, anchor) {
    const anchors = getSavedScrollAnchors();
    if (!anchor) {
        anchors.delete(routeKey);
        savedAnchorMemory.delete(routeKey);
    } else {
        anchors.delete(routeKey);
        anchors.set(routeKey, anchor);
        savedAnchorMemory.set(routeKey, anchor);
    }
    writeSavedScrollAnchors(anchors);
}

function activePostList() {
    const screen = document.body?.dataset.activeScreen;
    if (screen === 'main-screen') return document.getElementById('timeline');
    if (screen === 'profile-screen') return document.getElementById('profile-content');
    return null;
}

function outerPostInList(preferred, list) {
    if (!list || !preferred || !list.contains(preferred)) return null;
    let row = preferred;
    while (row && row.parentElement !== list) row = row.parentElement;
    return row?.matches('.post[data-post-id]') ? row : null;
}

function capturePostScrollAnchor(preferred = null) {
    const list = activePostList();
    preferred = outerPostInList(preferred, list);
    if (preferred) {
        if (list.id === 'profile-content') rememberRetainedAnchorRows(preferred);
        return { element: preferred, id: preferred.dataset.postId,
            top: getAnchorViewportTop(preferred), list };
    }
    // Normal profile tab/history entries retain their numeric positions.
    // Only an explicit detail navigation has a retained post anchor.
    const anchor = list?.id === 'timeline' ? findScrollAnchor(list) : null;
    return anchor ? { ...anchor, list } : null;
}

export function getSavedScrollTargetY(routeKey = getScrollRouteKey()) {
    const positions = getSavedScrollPositions();
    const value = Number(positions.get(routeKey));
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.max(0, Math.floor(value));
}

export function updateSavedScrollPosition(routeKey, currentY) {
    const positions = getSavedScrollPositions();
    if (currentY <= 0) {
        positions.delete(routeKey);
        savedScrollMemory.delete(routeKey);
        updateSavedScrollAnchor(routeKey, null);
    } else {
        positions.set(routeKey, currentY);
        savedScrollMemory.set(routeKey, currentY);
    }
    writeSavedScrollPositions(positions);
}

export function clearSavedScrollPosition(routeKey = getScrollRouteKey()) {
    const positions = getSavedScrollPositions();
    if (!positions.has(routeKey)) return;
    positions.delete(routeKey);
    savedScrollMemory.delete(routeKey);
    writeSavedScrollPositions(positions);
    updateSavedScrollAnchor(routeKey, null);
}

export function saveScrollPosition(targetRouteKey = null, preferredAnchor = null) {
    preferredAnchor = outerPostInList(preferredAnchor, activePostList());
    if (scrollRestoreInProgress && !preferredAnchor) return;
    if (preferredAnchor) {
        // Selecting a visible post supersedes a still-settling saved position.
        // The outgoing viewport, not the old restore target, is now authoritative.
        scrollRestoreVersion += 1;
        scrollRestoreInProgress = false;
        stopScrollAnchorSession();
        lastObservedScrollY = window.scrollY || 0;
    }
    const routeKey = targetRouteKey || activeScrollRouteKey;
    if (!routeKey) return;
    const currentY = Math.max(0, Math.floor(window.scrollY || 0));
    updateSavedScrollPosition(routeKey, currentY);
    if (currentY > 0) {
        const anchor = capturePostScrollAnchor(preferredAnchor);
        if (anchor?.id != null) {
            const savedAnchor = { id: String(anchor.id), top: Math.round(anchor.top * 100) / 100 };
            updateSavedScrollAnchor(routeKey, savedAnchor);
            lastObservedAnchor = savedAnchor;
        }
        return anchor;
    }
}

export function scheduleScrollPositionSave() {
    if (scrollRestoreInProgress) return;
    if (pendingScrollSaveTimer) return;
    pendingScrollSaveTimer = setTimeout(() => {
        pendingScrollSaveTimer = null;
        const anchor = saveScrollPosition();
        // A correction also emits a scroll event. Persist its latest
        // position, but never replace the explicit session with a newly
        // measured intermediate anchor. User movement releases that
        // session; the next save then starts ordinary passive following.
        if (anchor && !explicitSmoothScroll && !isScrollAnchorSessionActive()) {
            startScrollAnchorSession(anchor.element, anchor.top, {
                watch: [anchor.list],
                timeoutMs: 4000,
            });
        }
    }, 100);
}

export function beginScrollRouteTransition({ skipOutgoingSave = false, preferredAnchor = null } = {}) {
    finishExplicitSmoothScroll();
    stopScrollAnchorSession();
    const wasRestoring = scrollRestoreInProgress;
    const isSameHashTraversal = isSameScrollHashHistoryTraversal();
    scrollRestoreVersion += 1;
    scrollRestoreInProgress = false;
    updateNavigationKind();
    // hashchange runs after the browser may reset scrollY to 0. Do not let
    // that navigation reset erase the outgoing route's previously saved position.
    if (activeScrollRouteKey && !skipOutgoingSave) {
        const currentY = window.scrollY || 0;
        if (activeScrollHash && isHistoryScopedHash(activeScrollHash)) {
            // 復元途中で離れる場合は、元の位置を残す。
            if (!wasRestoring) {
                if (activeScrollHash !== window.location.hash || isSameHashTraversal) {
                    // ブラウザーがすでに移動先の位置を適用した場合も、旧位置を使う。
                    if (lastObservedScrollY !== null) {
                        const observedY = Math.floor(lastObservedScrollY);
                        const changedSinceSave = observedY !== getSavedScrollTargetY(activeScrollRouteKey);
                        updateSavedScrollPosition(activeScrollRouteKey, observedY);
                        // The browser may have jumped to the incoming location already.
                        // Never reuse an anchor measured for a different scroll position.
                        if (changedSinceSave) {
                            const anchor = Math.abs(window.scrollY - lastObservedScrollY) < 1
                                ? capturePostScrollAnchor() : null;
                            updateSavedScrollAnchor(activeScrollRouteKey, anchor?.id == null ? null
                                : { id: String(anchor.id), top: Math.round(anchor.top * 100) / 100 });
                        }
                    }
                } else {
                    saveScrollPosition(activeScrollRouteKey, preferredAnchor);
                }
            }
        } else if (currentY > 0 || (currentY === 0 && (lastObservedScrollY === 0 || lastObservedScrollY === null))) {
            saveScrollPosition(activeScrollRouteKey, preferredAnchor);
        } else if (lastObservedScrollY > 0) {
            // ハッシュの移動でブラウザーが先に位置を 0 に戻した場合も、
            // 最後に観測した位置とアンカーを残す。
            updateSavedScrollPosition(activeScrollRouteKey, Math.floor(lastObservedScrollY));
            updateSavedScrollAnchor(activeScrollRouteKey, lastObservedAnchor || null);
        }
    }
    lastObservedAnchor = null;
    activeScrollRouteKey = null;
    activeScrollHash = null;
    if (pendingScrollSaveTimer) {
        clearTimeout(pendingScrollSaveTimer);
        pendingScrollSaveTimer = null;
    }
}

let scrollRestoreVersion = 0;
// 画面側が初期スクロール位置を確定させた遷移では、復元処理が先頭へ戻さない。
let claimedInitialScroll = null;

export function claimInitialScrollPosition(routeKey = getScrollRouteKey()) {
    claimedInitialScroll = { routeKey, at: Date.now() };
}

// Only the near rows preceding the navigation anchor can shift its
// restored position when intrinsic estimates change.
function retainedAnchorRows(anchor) {
    if (!anchor?.isConnected) return [];
    const rows = [anchor];
    const budget = (window.innerHeight || 800) * 1.25;
    let distance = 0;
    for (let row = anchor.previousElementSibling; row && rows.length < 16 && distance < budget; row = row.previousElementSibling) {
        if (!row.matches('.post[data-post-id]')) continue;
        rows.push(row);
        distance += row.offsetHeight || 144;
    }
    return rows;
}

function postContentBlockSize(row) {
    const style = getComputedStyle(row);
    const edges = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth']
        .reduce((sum, key) => sum + (parseFloat(style[key]) || 0), 0);
    return row.getBoundingClientRect().height - edges;
}

const retainedMeasuredRows = new WeakSet();
function rememberRetainedAnchorRows(anchor) {
    // Capture only sizes of rows already being rendered on the outgoing
    // screen. Read all sizes before changing any intrinsic fallback.
    const measured = retainedAnchorRows(anchor)
        .filter(row => typeof row.checkVisibility === 'function'
            && row.checkVisibility({ contentVisibilityAuto: true }))
        .map(row => {
            const height = postContentBlockSize(row);
            // Some engines report checkVisibility=true for a skipped
            // content-visibility:auto row. A default estimate is not a
            // measured size; leave it to the bounded restore pass.
            const fallback = parseFloat((getComputedStyle(row).containIntrinsicBlockSize || '').replace('auto', ''));
            return [row, Math.abs(height - fallback) < 1 && !row.style.containIntrinsicBlockSize ? null : height];
        });
    for (const [row, height] of measured) {
        if (height > 0) {
            row.style.containIntrinsicBlockSize = `auto ${height}px`;
            retainedMeasuredRows.add(row);
        }
    }
}

function primeRetainedPostViewport(anchor) {
    // The browser may forget intrinsic sizes while the screen is hidden.
    // Resolve only the uncaptured neighboring rows, never the whole list.
    const previous = retainedAnchorRows(anchor).filter(row => !retainedMeasuredRows.has(row))
        .map(row => [row, row.style.contentVisibility]);
    for (const [row] of previous) row.style.contentVisibility = 'visible';
    const measured = previous.map(([row, value]) => [row, value, postContentBlockSize(row)]);
    for (const [row, value, height] of measured) {
        if (height > 0) row.style.containIntrinsicBlockSize = `auto ${height}px`;
        row.style.contentVisibility = value;
    }
    // Freshly capture the sizes on each departure: edits and width changes
    // while visible must not be masked by a previous visit's measurements.
    for (const row of retainedAnchorRows(anchor)) retainedMeasuredRows.delete(row);
}

export function restoreScrollPosition(targetRouteKey = null, onSettled = null, { retainedViewport = false } = {}) {
    const routeKey = targetRouteKey || getScrollRouteKey();
    activeScrollRouteKey = routeKey;
    activeScrollHash = window.location.hash;
    currentEntryHash = activeScrollHash;
    if (claimedInitialScroll) {
        const claimed = claimedInitialScroll;
        claimedInitialScroll = null;
        if (claimed.routeKey === routeKey && Date.now() - claimed.at < 10000) {
            scrollRestoreVersion += 1;
            scrollRestoreInProgress = false;
            lastObservedScrollY = window.scrollY || 0;
            if (pendingScrollSaveTimer) {
                clearTimeout(pendingScrollSaveTimer);
                pendingScrollSaveTimer = null;
            }
            stopScrollAnchorSession();
            onSettled?.();
            return;
        }
    }
    lastObservedScrollY = null;
    const positions = getSavedScrollPositions();
    const hasSavedValue = positions.has(routeKey);
    const targetY = getSavedScrollTargetY(routeKey);
    const savedAnchor = getSavedScrollAnchor(routeKey);
    const version = ++scrollRestoreVersion;
    scrollRestoreInProgress = targetY > 0;
    stopScrollAnchorSession();
    if (pendingScrollSaveTimer) {
        clearTimeout(pendingScrollSaveTimer);
        pendingScrollSaveTimer = null;
    }

    if (!hasSavedValue || targetY <= 0) {
        if (!hasSavedValue) {
            // SSに値がないときは0にセットして保存
            positions.set(routeKey, 0);
            savedScrollMemory.set(routeKey, 0);
            writeSavedScrollPositions(positions);
        }
        scrollRestoreInProgress = false;
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        onSettled?.();
        return;
    }

    const activeList = activePostList();
    const postListRoot = activeList?.id === 'timeline' || retainedViewport ? activeList : null;
    const resolveAnchorElement = () => {
        if (!savedAnchor || !postListRoot) return null;
        return findPostAnchorElement(savedAnchor.id, postListRoot);
    };
    if (retainedViewport) primeRetainedPostViewport(resolveAnchorElement());
    // 戻り先のポストが画面上端にあった位置を基準に、目標のスクロール位置を求める。
    // 対象のポストがなければ保存した数値の位置を使う。
    const desiredTarget = () => {
        const anchorEl = resolveAnchorElement();
        if (anchorEl) return { anchorEl, y: Math.max(0, getLayoutTop(anchorEl) - savedAnchor.top) };
        return { anchorEl: null, y: targetY };
    };

    // まず同期で即時適用を試行
    try {
        scrollWindowTo(desiredTarget().y);
    } catch (error) {
        if (version === scrollRestoreVersion) scrollRestoreInProgress = false;
        throw error;
    }

    // 描画遅延や画像の読み込み・高さ変動に備えて追従する。
    // アンカーがある場合は画面の上端にあったポストの位置を基準に補正し、
    // 位置が安定した後も遅れて届く高さの変化を見張る。
    const followDeadline = Date.now() + 3000;
    let lastHeight = -1;
    let stableChecks = 0;
    let userInterrupted = false;
    const markUserInterrupt = () => {
        // While the Home viewport is being horizontally moved, the live
        // document is hidden and its current scrollY may still be a
        // temporary content-visibility estimate. A new tab gesture must not
        // save that invisible estimate over the destination's own anchor.
        if (!document.body.classList.contains('home-tab-motion-active')) userInterrupted = true;
    };
    window.addEventListener('wheel', markUserInterrupt, { passive: true });
    window.addEventListener('touchstart', markUserInterrupt, { passive: true });
    window.addEventListener('keydown', markUserInterrupt);
    const removeInterruptListeners = () => {
        window.removeEventListener('wheel', markUserInterrupt);
        window.removeEventListener('touchstart', markUserInterrupt);
        window.removeEventListener('keydown', markUserInterrupt);
    };
    const releaseRestore = () => {
        if (version !== scrollRestoreVersion) return;
        scrollRestoreInProgress = false;
        saveScrollPosition(routeKey);
    };
    const finishPolling = () => {
        removeInterruptListeners();
        if (version !== scrollRestoreVersion || activeScrollRouteKey !== routeKey) return;
        onSettled?.();
        if (userInterrupted) {
            releaseRestore();
            return;
        }
        const anchor = resolveAnchorElement()
            || (postListRoot
                ? findScrollAnchor(postListRoot)?.element || null
                : null);
        if (anchor?.isConnected) {
            const anchorTop = getAnchorViewportTop(anchor);
            startScrollAnchorSession(anchor, anchorTop, {
                watch: [postListRoot, document.body].filter(Boolean),
                timeoutMs: Math.max(0, followDeadline - Date.now()) + 3500,
                onAdjust: () => {
                    if (version === scrollRestoreVersion) {
                        updateSavedScrollPosition(routeKey, Math.floor(window.scrollY || 0));
                    }
                },
                onRelease: () => {
                    if (version !== scrollRestoreVersion) return;
                    scrollRestoreInProgress = false;
                    saveScrollPosition(routeKey);
                },
            });
        } else {
            releaseRestore();
        }
    };
    const tryScroll = () => {
        try {
            scheduleNextFrame(() => {
                if (version !== scrollRestoreVersion || activeScrollRouteKey !== routeKey) {
                    removeInterruptListeners();
                    return;
                }
                try {
                    if (userInterrupted) {
                        finishPolling();
                        return;
                    }
                    const target = desiredTarget();
                    const currentY = window.scrollY || 0;
                    if (Math.abs(currentY - target.y) > 2) {
                        scrollWindowTo(target.y);
                    }
                    const height = document.documentElement.scrollHeight || 0;
                    const settled = Math.abs((window.scrollY || 0) - target.y) <= 2;
                    if (settled && height === lastHeight) {
                        stableChecks += 1;
                    } else {
                        stableChecks = 0;
                        lastHeight = height;
                    }
                    if (stableChecks >= 3 || Date.now() >= followDeadline) {
                        finishPolling();
                    } else {
                        setTimeout(tryScroll, 30);
                    }
                } catch (error) {
                    finishPolling();
                    throw error;
                }
            });
        } catch (error) {
            finishPolling();
            throw error;
        }
    };

    tryScroll();
}

export function isHistoryTraversalNavigation() {
    return navigationIsTraversal;
}

// ユーザーがスクロールした際にリアルタイムで最新位置をデバウンス保存
if (typeof window !== 'undefined') {
    window.addEventListener(
        'scroll',
        () => {
            // A hash navigation can reset scroll before the router runs.
            // That event belongs to neither the outgoing route nor its save timer.
            if (
                !activeScrollRouteKey || window.location.hash !== activeScrollHash ||
                isSameScrollHashHistoryTraversal()
            ) return;
            lastObservedScrollY = window.scrollY || 0;
            scheduleScrollPositionSave();
        },
        { passive: true },
    );
}
