import { getCurrentUser, getCurrentTimelineTab } from '../state.js';
import { scheduleNextFrame } from '../utils/helpers.js';

export const MAX_SAVED_SCROLL_POSITIONS = 50;
export const SCROLL_STORAGE_KEY = 'nyaitter_scroll_positions';

let activeScrollRouteKey = null;
let pendingScrollSaveTimer = null;
let savedScrollMemory = new Map();
let scrollRestoreInProgress = false;
let lastObservedScrollY = null;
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
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
    }
    const screen = document.querySelector('.screen:not(.hidden)');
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
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// scrollY is the persisted visual coordinate. Calibrate scrollTo's input
// coordinate against the browser's measured result instead of assuming they match.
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

export function isSameSearchHashHistoryTraversal() {
    const hash = window.location.hash;
    if (hash !== currentEntryHash || !hash.startsWith('#search/')) return false;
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
}

export function saveScrollPosition(targetRouteKey = null) {
    if (scrollRestoreInProgress) return;
    const routeKey = targetRouteKey || activeScrollRouteKey;
    if (!routeKey) return;
    const currentY = Math.max(0, Math.floor(window.scrollY || 0));
    updateSavedScrollPosition(routeKey, currentY);
}

export function scheduleScrollPositionSave() {
    if (scrollRestoreInProgress) return;
    if (pendingScrollSaveTimer) return;
    pendingScrollSaveTimer = setTimeout(() => {
        pendingScrollSaveTimer = null;
        saveScrollPosition();
    }, 100);
}

export function beginScrollRouteTransition() {
    const wasRestoring = scrollRestoreInProgress;
    const isSameHashTraversal = isSameSearchHashHistoryTraversal();
    scrollRestoreVersion += 1;
    scrollRestoreInProgress = false;
    updateNavigationKind();
    // hashchange runs after the browser may reset scrollY to 0. Do not let
    // that navigation reset erase the outgoing route's previously saved position.
    if (activeScrollRouteKey) {
        const currentY = window.scrollY || 0;
        if (activeScrollHash?.startsWith('#search/')) {
            // 復元途中で離れる場合は、元の位置を残す。
            if (!wasRestoring) {
                if (activeScrollHash !== window.location.hash || isSameHashTraversal) {
                    // ブラウザーがすでに移動先の位置を適用した場合も、旧位置を使う。
                    if (lastObservedScrollY !== null) {
                        updateSavedScrollPosition(activeScrollRouteKey, Math.floor(lastObservedScrollY));
                    }
                } else {
                    saveScrollPosition(activeScrollRouteKey);
                }
            }
        } else if (currentY > 0 || (currentY === 0 && lastObservedScrollY === 0)) {
            saveScrollPosition(activeScrollRouteKey);
        }
    }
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

export function restoreScrollPosition(targetRouteKey = null) {
    const routeKey = targetRouteKey || getScrollRouteKey();
    activeScrollRouteKey = routeKey;
    activeScrollHash = window.location.hash;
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
            return;
        }
    }
    lastObservedScrollY = null;
    const positions = getSavedScrollPositions();
    const hasSavedValue = positions.has(routeKey);
    const targetY = getSavedScrollTargetY(routeKey);
    const version = ++scrollRestoreVersion;
    scrollRestoreInProgress = targetY > 0;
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
        return;
    }

    // まず同期で即時適用を試行
    try {
        scrollWindowTo(targetY);
    } catch (error) {
        if (version === scrollRestoreVersion) scrollRestoreInProgress = false;
        throw error;
    }

    // 描画遅延や画像の読み込み・高さ変動に備えて追従する。固定回数で打ち切ると、
    // 高さが後から伸びた際にブラウザのスクロールアンカリングでずれた位置が
    // そのまま保存されてしまうため、高さと位置が安定するまで適用し直す。
    // 追従中は scrollRestoreInProgress が立ち、ずれた値の保存も抑止される。
    const followDeadline = Date.now() + 3000;
    let lastHeight = -1;
    let stableChecks = 0;
    let userInterrupted = false;
    const markUserInterrupt = () => { userInterrupted = true; };
    window.addEventListener('wheel', markUserInterrupt, { passive: true });
    window.addEventListener('touchstart', markUserInterrupt, { passive: true });
    const removeInterruptListeners = () => {
        window.removeEventListener('wheel', markUserInterrupt);
        window.removeEventListener('touchstart', markUserInterrupt);
    };
    const finishFollowUp = () => {
        removeInterruptListeners();
        if (version === scrollRestoreVersion) scrollRestoreInProgress = false;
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
                        finishFollowUp();
                        return;
                    }
                    const currentY = window.scrollY || 0;
                    if (Math.abs(currentY - targetY) > 2) {
                        scrollWindowTo(targetY);
                    }
                    const height = document.documentElement.scrollHeight || 0;
                    const settled = Math.abs((window.scrollY || 0) - targetY) <= 2;
                    if (settled && height === lastHeight) {
                        stableChecks += 1;
                    } else {
                        stableChecks = 0;
                        lastHeight = height;
                    }
                    if (stableChecks >= 3 || Date.now() >= followDeadline) {
                        finishFollowUp();
                    } else {
                        setTimeout(tryScroll, 30);
                    }
                } catch (error) {
                    finishFollowUp();
                    throw error;
                }
            });
        } catch (error) {
            finishFollowUp();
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
                isSameSearchHashHistoryTraversal()
            ) return;
            lastObservedScrollY = window.scrollY || 0;
            scheduleScrollPositionSave();
        },
        { passive: true },
    );
}
