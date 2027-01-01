import { isNativeMediaControlTarget } from '../utils/nativeMedia.js';
import { t } from './i18n.js';
import { parseSearchHash } from '../utils/postSearchOptions.js';
import {
    auxiliaryPostPageCaches,
    userPageCaches,
    screenDataCaches,
    persistPageCaches,
} from './cache.js';
import { invalidateExploreTrends } from './exploreTrendsState.js';
import { getDynamicPtrHandlers, isPullToRefreshTouchCapable } from './theme.js';

function dockComposerOwnsGesture() {
    const root = document.documentElement.classList;
    return root.contains('modern-dock-composer-open') || root.contains('modern-dock-composer-closing');
}

export function getActivePullToRefreshContext() {
    if (dockComposerOwnsGesture()) return null;
    // Check if there is an active screen or tab with a dynamic handler
    for (const [key, handler] of getDynamicPtrHandlers().entries()) {
        const elem = document.getElementById(key) || document.querySelector(key);
        if (elem && !elem.classList.contains('hidden') && elem.offsetParent !== null) {
            return { type: 'dynamic', key, handler };
        }
    }

    const currentHash = window.location.hash || '#';
    if (currentHash === '#' || currentHash === '') {
        const mainScreen = document.getElementById('main-screen');
        if (mainScreen && !mainScreen.classList.contains('hidden')) {
            return { type: 'timeline', key: 'main' };
        }
    }
    if (currentHash === '#notifications') {
        const notificationsScreen = document.getElementById('notifications-screen');
        if (notificationsScreen && !notificationsScreen.classList.contains('hidden')) {
            return { type: 'notifications' };
        }
    }
    if (currentHash === '#dm' || currentHash.startsWith('#dm/')) {
        const dmScreen = document.getElementById('dm-screen');
        if (dmScreen && !dmScreen.classList.contains('hidden')) {
            return { type: 'dm' };
        }
    }
    if (currentHash === '#explore') {
        const exploreScreen = document.getElementById('explore-screen');
        if (exploreScreen && !exploreScreen.classList.contains('hidden')) {
            return { type: 'explore' };
        }
    }
    if (/^#lists(?:\/(?:user\/\d+|[\w-]+))?$/.test(currentHash)) {
        const listsScreen = document.getElementById('lists-screen');
        if (listsScreen && !listsScreen.classList.contains('hidden')) return { type: 'lists' };
    }
    if (currentHash === '#groups' || currentHash.startsWith('#group/')) {
        const groupScreen = document.getElementById('group-screen') || document.getElementById('groups-screen');
        if (groupScreen && !groupScreen.classList.contains('hidden')) {
            return { type: 'group' };
        }
    }
    const postActivityMatch = currentHash.match(/^#\/?post\/(\d+)\/activity(?:\/([^/]+))?/i);
    if (postActivityMatch) {
        const postActivityScreen = document.getElementById('post-activity-screen');
        if (postActivityScreen && !postActivityScreen.classList.contains('hidden')) {
            return {
                type: 'post-activity',
                postId: Number(postActivityMatch[1]),
                tab: postActivityMatch[2] || '',
            };
        }
    }
    const postDetailMatch = currentHash.match(/^#\/?post\/(\d+)/i);
    if (postDetailMatch) {
        const postDetailScreen = document.getElementById('post-detail-screen');
        if (postDetailScreen && !postDetailScreen.classList.contains('hidden')) {
            return { type: 'post-detail', postId: Number(postDetailMatch[1]) };
        }
    }
    const profileMatch = currentHash.match(/^#profile\/(\d+)(?:\/([^/]+))?$/);
    if (profileMatch) {
        const profileScreen = document.getElementById('profile-screen');
        if (profileScreen && !profileScreen.classList.contains('hidden')) {
            return {
                type: 'profile',
                userId: Number(profileMatch[1]),
                subpage: profileMatch[2] || '',
            };
        }
    }
    if (currentHash === '#likes') {
        const likesScreen = document.getElementById('likes-screen');
        if (likesScreen && !likesScreen.classList.contains('hidden')) {
            return { type: 'likes' };
        }
    }
    if (currentHash === '#bookmarks' || currentHash === '#stars') {
        const starsScreen = document.getElementById('stars-screen');
        if (starsScreen && !starsScreen.classList.contains('hidden')) {
            return { type: 'stars' };
        }
    }
    if (currentHash.startsWith('#search/')) {
        const searchScreen = document.getElementById('search-results-screen');
        if (searchScreen && !searchScreen.classList.contains('hidden')) {
            return { type: 'search', ...parseSearchHash(currentHash) };
        }
    }
    if (currentHash === '#admin/reports' || currentHash.startsWith('#admin/reports/')) {
        const reportDetailMatch = currentHash.match(/^#admin\/reports\/(.+)$/);
        return {
            type: 'admin-reports',
            reportId: reportDetailMatch ? reportDetailMatch[1] : null,
        };
    }
    if (currentHash === '#admin/logs') {
        const adminLogsScreen = document.getElementById('admin-logs-screen');
        if (adminLogsScreen && !adminLogsScreen.classList.contains('hidden')) {
            return { type: 'admin-logs' };
        }
    }
    return null;
}

export function updatePullToRefreshAvailability() {
    const indicator = document.getElementById('pull-to-refresh-indicator');
    if (!indicator) return;
    const available = Boolean(
        isPullToRefreshTouchCapable() && getActivePullToRefreshContext(),
    );
    document.documentElement.classList.toggle('pull-to-refresh-enabled', available);
    document.body.classList.toggle('pull-to-refresh-enabled', available);
    if (!available) {
        indicator.classList.remove('is-pulling', 'is-ready', 'is-refreshing');
        indicator.style.setProperty('--pull-distance', '0px');
        indicator.style.setProperty('--pull-opacity', '0');
        indicator.setAttribute('aria-hidden', 'true');
    }
}

let ptrInitialized = false;
let ptrOnRefresh = null;

// 一覧をページキャッシュから復元する画面は、そのまま再描画しても通信が
// 発生しない。PTR は明示的な再読込なので、対象画面のキャッシュを捨ててから
// 画面側の refresh を呼ぶ。
function invalidatePullToRefreshCaches(context) {
    if (context?.type === 'explore') invalidateExploreTrends();

    const scopeMarkers = [];
    if (context?.type === 'search') {
        scopeMarkers.push(':search:');
    } else if (context?.type === 'likes') {
        scopeMarkers.push(':likes:');
    } else if (context?.type === 'stars') {
        scopeMarkers.push(':stars:');
    }
    if (scopeMarkers.length === 0) return;

    let changed = false;
    for (const cache of [
        auxiliaryPostPageCaches,
        userPageCaches,
        screenDataCaches,
    ]) {
        for (const key of [...cache.keys()]) {
            if (scopeMarkers.some((marker) => key.includes(marker))) {
                cache.delete(key);
                changed = true;
            }
        }
    }
    if (changed) persistPageCaches();
}

export function setupTimelinePullToRefresh(onRefresh) {
    ptrOnRefresh = typeof onRefresh === 'function' ? onRefresh : null;
    if (ptrInitialized) {
        updatePullToRefreshAvailability();
        return;
    }
    ptrInitialized = true;

    const indicator = document.getElementById('pull-to-refresh-indicator');
    if (!indicator) return;

    let startX = 0;
    let startY = 0;
    let startScrollY = 0;
    let trackingPull = false;
    let pullActive = false;
    let refreshInProgress = false;
    let wasPullReady = false;

    const MAX_PULL_DISTANCE = 104;
    const PULL_THRESHOLD = 66;

    // 下方向のスワイプでまだスクロールできる内部スクロール領域があるか。
    // DMの会話は column-reverse のため、scrollTop は 0（最新）から負（過去）へ動く。
    const consumesPullScroll = (element) => {
        if (!(element instanceof HTMLElement)) return false;
        const style = getComputedStyle(element);
        if (!['auto', 'scroll', 'overlay'].includes(style.overflowY)) return false;
        const maxScroll = element.scrollHeight - element.clientHeight;
        if (maxScroll <= 1) return false;
        const reverse = style.display.includes('flex') && style.flexDirection === 'column-reverse';
        if (reverse) return element.scrollTop > -maxScroll + 1;
        return element.scrollTop > 1;
    };

    const hasScrollableAncestor = (target) => {
        for (let element = target; element && element !== document.documentElement; element = element.parentElement) {
            if (consumesPullScroll(element)) return true;
        }
        return false;
    };

    // Shadow DOM の中でスクロールするコンポーネントは、document からは
    // 内部のスクロール位置が見えない。ジェスチャの経路がホスト要素に届く前に
    // スクロール領域を通る場合は、そのコンポーネント側のスクロールを優先する。
    const startsInComponentScroller = (event, host) => {
        if (!event || typeof event.composedPath !== 'function') return false;
        for (const node of event.composedPath()) {
            if (node === host) break;
            if (!(node instanceof HTMLElement)) continue;
            const style = getComputedStyle(node);
            if (['auto', 'scroll', 'overlay'].includes(style.overflowY)
                && node.scrollHeight - node.clientHeight > 1) return true;
        }
        return false;
    };

    const CALL_OVERLAY_SELECTOR = [
        '.call-floating-bar',
        '.call-floating-bars',
        '#call-floating-bars',
        '#call-screen',
        '.call-panel',
        '.nyaitter-toast.is-call',
        '.mcs-dock',
        '[data-call-bar-action]',
        '[data-window-action]',
    ].join(', ');

    const startsInCallOverlay = (target) => Boolean(target?.closest?.(CALL_OVERLAY_SELECTOR));

    const canStartPull = (target, event) => {
        if (window.scrollY > 0 || isNativeMediaControlTarget(target)) return false;
        if (!getActivePullToRefreshContext()) return false;
        if (startsInCallOverlay(target)) return false;
        if (target && target.closest('#left-nav, .modal-overlay:not(.hidden), .post-menu, dialog[open], .nyaitter-toast, textarea, input[type="text"], input[type="search"], .post-form, #advanced-theme-editor, #advtheme-rotate-handle, .markdown-syntax-panel')) {
            return false;
        }
        if (target && startsInComponentScroller(event, target)) return false;
        // 会話・一覧などの内部スクロールをPTRより優先する。
        if (target && hasScrollableAncestor(target)) return false;
        return true;
    };

    const resetIndicator = () => {
        pullActive = false;
        wasPullReady = false;
        indicator.classList.remove('is-pulling', 'is-ready', 'is-refreshing');
        indicator.style.setProperty('--pull-distance', '0px');
        indicator.style.setProperty('--pull-opacity', '0');
        indicator.setAttribute('aria-hidden', 'true');
        const label = indicator.querySelector('.pull-to-refresh-label');
        if (label) label.textContent = t('timeline.pull_to_refresh');
    };

    const showPullProgress = (distance) => {
        const pullDistance = Math.min(distance, MAX_PULL_DISTANCE);
        const ready = pullDistance >= PULL_THRESHOLD;

        // 「離して更新」に切り替わった瞬間に短いバイブレーションを発火
        if (ready && !wasPullReady) {
            try {
                if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                    navigator.vibrate(15);
                }
            } catch (_) {}
        }
        wasPullReady = ready;

        indicator.classList.add('is-pulling');
        indicator.classList.remove('is-refreshing');
        indicator.classList.toggle('is-ready', ready);
        indicator.style.setProperty('--pull-distance', `${pullDistance}px`);
        indicator.style.setProperty('--pull-opacity', String(Math.min(1, pullDistance / 34)));
        indicator.setAttribute('aria-hidden', 'false');
        const label = indicator.querySelector('.pull-to-refresh-label');
        if (label) label.textContent = ready ? t('theme.refresh_release') : t('timeline.pull_to_refresh');
    };

    const runRefresh = async () => {
        if (refreshInProgress || !ptrOnRefresh) return;
        const context = getActivePullToRefreshContext();
        if (!context) return;
        refreshInProgress = true;
        indicator.classList.remove('is-pulling', 'is-ready');
        indicator.classList.add('is-refreshing');
        indicator.style.setProperty('--pull-distance', '0px');
        indicator.style.setProperty('--pull-opacity', '1');
        const label = indicator.querySelector('.pull-to-refresh-label');
        if (label) label.textContent = t('theme.refreshing');

        try {
            invalidatePullToRefreshCaches(context);
            await ptrOnRefresh(context);
        } finally {
            setTimeout(() => {
                refreshInProgress = false;
                resetIndicator();
            }, 220);
        }
    };

    document.addEventListener('touchstart', (event) => {
        updatePullToRefreshAvailability();
        if (refreshInProgress || !isPullToRefreshTouchCapable()) return;
        const target = event.target instanceof Element ? event.target : null;
        const touch = event.touches[0];
        if (!target || !touch || !canStartPull(target, event)) {
            trackingPull = false;
            if (pullActive) resetIndicator();
            return;
        }
        startX = touch.clientX;
        startY = touch.clientY;
        startScrollY = Math.max(0, window.scrollY || 0);
        trackingPull = true;
    }, { passive: true });

    document.addEventListener('touchmove', (event) => {
        if (!trackingPull || refreshInProgress) return;
        const target = event.target instanceof Element ? event.target : null;
        if (dockComposerOwnsGesture() || target?.closest('#left-nav') || startsInCallOverlay(target)) {
            trackingPull = false;
            resetIndicator();
            return;
        }
        const touch = event.touches[0];
        if (!touch) {
            trackingPull = false;
            resetIndicator();
            return;
        }

        const deltaX = touch.clientX - startX;
        const deltaY = touch.clientY - startY;
        if (deltaY <= 0 || Math.abs(deltaX) > deltaY) {
            if (pullActive) resetIndicator();
            return;
        }

        if (window.scrollY > 1) return;
        const pullDistance = Math.max(0, deltaY - startScrollY);
        const distance = Math.min(MAX_PULL_DISTANCE, pullDistance * 0.55);
        if (distance < 4) return;
        pullActive = true;
        showPullProgress(distance);
        if (event.cancelable) event.preventDefault();
    }, { passive: false });

    const finishPull = () => {
        if (!trackingPull) return;
        trackingPull = false;
        startScrollY = 0;
        const shouldRefresh =
            pullActive &&
            Number.parseFloat(indicator.style.getPropertyValue('--pull-distance')) >= PULL_THRESHOLD;
        if (!shouldRefresh) {
            resetIndicator();
            return;
        }
        void runRefresh();
    };

    document.addEventListener('touchend', finishPull, { passive: true });
    document.addEventListener('touchcancel', () => {
        trackingPull = false;
        startScrollY = 0;
        if (!refreshInProgress) resetIndicator();
    }, { passive: true });

    document.addEventListener('keydown', (event) => {
        const isRKey = event.code === 'KeyR'
            || String(event.key || '').toLowerCase() === 'r';
        if (event.repeat || !event.altKey || event.ctrlKey || event.metaKey || !isRKey) return;
        if (!getActivePullToRefreshContext()) return;
        event.preventDefault();
        void runRefresh();
    }, true);

    window.addEventListener('resize', updatePullToRefreshAvailability, { passive: true });
    updatePullToRefreshAvailability();
}
