import { t } from './i18n.js';
import { DOM } from '../dom.js';
import { getCurrentUser, getIsDarkmode, setIsDarkmode } from '../state.js';
import { matchesMedia } from '../utils/helpers.js';
import {
    auxiliaryPostPageCaches,
    userPageCaches,
    screenDataCaches,
    persistPageCaches,
} from './cache.js';
import { invalidateExploreTrends } from '../screens/explore/controller.js';

export const POSTS_PER_PAGE = 30;
export const DATA_SAVER_POSTS_PER_PAGE = 12;
export const DATA_SAVER_USERS_PER_PAGE = 10;
export const DATA_SAVER_MEDIA_PER_PAGE = 6;
export const DATA_SAVER_NOTIFICATIONS_PER_PAGE = 12;

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const COLOR_THEME_PRESETS = Object.freeze({
    nyaitter: Object.freeze({
        primary_color: '#ff9900',
        primary_hover_color: '#e88b00',
        light_primary_color: '#ffebcc',
        dark_light_primary_color: '#8f5600',
        light_background_color: '#f9f9f9',
        light_surface_color: '#ffffff',
        dark_background_color: '#18191d',
        dark_surface_color: '#1c1d21',
    }),
    nyax: Object.freeze({
        primary_color: '#1d9bf0',
        primary_hover_color: '#1a8cd8',
        light_primary_color: '#cce6ff',
        dark_light_primary_color: '#004a8f',
        light_background_color: '#f9f9f9',
        light_surface_color: '#ffffff',
        dark_background_color: '#18191d',
        dark_surface_color: '#1c1d21',
    }),
});

export const COLOR_THEME_CSS_VARIABLES = Object.freeze({
    primary_color: '--primary-color',
    primary_hover_color: '--primary-hover-color',
    light_primary_color: '--l-light-primary-color',
    dark_light_primary_color: '--d-light-primary-color',
    light_background_color: '--l-bg-color',
    light_surface_color: '--l-main-bg-color',
    dark_background_color: '--d-bg-color',
    dark_surface_color: '--d-main-bg-color',
});

export function isDataSaverEnabled() {
    return Boolean(getCurrentUser()?.settings?.data_saver);
}

export function getPostsPerPage() {
    return isDataSaverEnabled() ? DATA_SAVER_POSTS_PER_PAGE : POSTS_PER_PAGE;
}

export function getUsersPerPage() {
    return isDataSaverEnabled() ? DATA_SAVER_USERS_PER_PAGE : 20;
}

export function getMediaPerPage() {
    return isDataSaverEnabled() ? DATA_SAVER_MEDIA_PER_PAGE : 12;
}

export function getNotificationsPerPage() {
    return isDataSaverEnabled() ? DATA_SAVER_NOTIFICATIONS_PER_PAGE : 30;
}

export function normalizeColorTheme(value) {
    return ['nyaitter', 'nyax', 'custom'].includes(value)
        ? value
        : 'nyaitter';
}

export function getSafeColorPalette(colorTheme, customColors = {}) {
    const theme = normalizeColorTheme(colorTheme);
    const basePalette = COLOR_THEME_PRESETS.nyaitter;
    if (theme !== 'custom') return COLOR_THEME_PRESETS[theme];

    return Object.fromEntries(
        Object.entries(basePalette).map(([key, fallback]) => [
            key,
            typeof customColors?.[key] === 'string' &&
            HEX_COLOR_PATTERN.test(customColors[key])
                ? customColors[key].toLowerCase()
                : fallback,
        ]),
    );
}

export function applyColorTheme(settings = {}) {
    const colorTheme = normalizeColorTheme(settings?.color_theme);
    const palette = getSafeColorPalette(colorTheme, settings?.custom_colors);
    const rootStyle = document.documentElement.style;
    for (const [key, cssVariable] of Object.entries(COLOR_THEME_CSS_VARIABLES)) {
        rootStyle.setProperty(cssVariable, palette[key]);
    }
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = palette.primary_color;
    return { colorTheme, palette };
}

export function getCustomColorsFromInputs(root = document) {
    const requestedColors = {};
    root.querySelectorAll('.settings-color-code[data-color-key]').forEach((input) => {
        requestedColors[input.dataset.colorKey] = input.value.trim();
    });
    return getSafeColorPalette('custom', requestedColors);
}

export function applyInterfaceTheme(themePreference = null) {
    const preference = themePreference || getCurrentUser()?.settings?.theme || 'auto';
    const darkThemeMq = window.matchMedia('(prefers-color-scheme: dark)');
    const isDark =
        preference === 'dark' || (preference === 'auto' && darkThemeMq.matches);
    setIsDarkmode(isDark);
    document.documentElement.setAttribute(
        'data-theme',
        isDark ? 'dark' : 'light',
    );
    // NyaitterUI 付属 CSS のトークン ([data-nui-theme]) もアプリのテーマに合わせる。
    // これで nui-* コンポーネントが、OS 設定ではなくアプリの選択テーマに追随する。
    document.documentElement.setAttribute(
        'data-nui-theme',
        isDark ? 'dark' : 'light',
    );
    document.body.classList.toggle('dark', isDark);
    document.body.classList.toggle('light', !isDark);
    applyColorTheme(getCurrentUser()?.settings || {});
}

// Pull to refresh support
const dynamicPtrHandlers = new Map();

export function registerDynamicPtrHandler(key, handler) {
    if (typeof handler === 'function') {
        dynamicPtrHandlers.set(key, handler);
        updatePullToRefreshAvailability();
    }
}

export function unregisterDynamicPtrHandler(key) {
    dynamicPtrHandlers.delete(key);
    updatePullToRefreshAvailability();
}

export function isPullToRefreshTouchCapable() {
    return Number(globalThis.navigator?.maxTouchPoints || 0) > 0
        || matchesMedia('(any-pointer: coarse)');
}

export function getActivePullToRefreshContext() {
    // Check if there is an active screen or tab with a dynamic handler
    for (const [key, handler] of dynamicPtrHandlers.entries()) {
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
    if (currentHash === '#stars') {
        const starsScreen = document.getElementById('stars-screen');
        if (starsScreen && !starsScreen.classList.contains('hidden')) {
            return { type: 'stars' };
        }
    }
    const searchMatch = currentHash.match(/^#search\/(.+)$/);
    if (searchMatch) {
        const searchScreen = document.getElementById('search-results-screen');
        if (searchScreen && !searchScreen.classList.contains('hidden')) {
            return { type: 'search', query: decodeURIComponent(searchMatch[1]) };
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
    } else if (context?.type === 'dm') {
        scopeMarkers.push(':dm:');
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

// 固定配置の浮動レイヤーの中かどうか。メニューやパネルなど画面の上に
// 浮く面の中の操作は、その面のものとして扱う。
// 下部メニューだけは常設の画面要素なので対象にしない。
export function isInFloatingLayer(element) {
    for (let el = element; el && el !== document.documentElement; el = el.parentElement) {
        if (el instanceof HTMLElement && el.id !== 'left-nav' && getComputedStyle(el).position === 'fixed') {
            return true;
        }
    }
    return false;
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

    // スクロール領域の中の操作は、その領域のものとして扱う。
    // 端まで来ていても背後へは渡さない（連鎖自体も CSS 側で止めている）。
    const isPullScrollRegion = (element) => {
        if (!(element instanceof HTMLElement)) return false;
        const style = getComputedStyle(element);
        if (!['auto', 'scroll', 'overlay'].includes(style.overflowY)) return false;
        return element.scrollHeight - element.clientHeight > 1;
    };

    const hasPullScrollAncestor = (target) => {
        for (let element = target; element && element !== document.body; element = element.parentElement) {
            // メッセージ一覧は、先頭まで戻っているときだけ PTR に譲る。
            if (element.id === 'dm-list-container' && element.scrollTop <= 0) continue;
            if (isPullScrollRegion(element)) return true;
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

    const canStartPull = (target, event) => {
        if (window.scrollY > 0) return false;
        if (!getActivePullToRefreshContext()) return false;
        if (target && target.closest('textarea, input[type="text"], input[type="search"], .post-form')) {
            return false;
        }
        if (target && startsInComponentScroller(event, target)) return false;
        // スクロール領域と浮動レイヤーの中の操作は背後の画面へ渡さない。
        if (target && hasPullScrollAncestor(target)) return false;
        if (target && isInFloatingLayer(target)) return false;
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
        if (!target || !touch || !canStartPull(target, event)) return;
        startX = touch.clientX;
        startY = touch.clientY;
        startScrollY = Math.max(0, window.scrollY || 0);
        trackingPull = true;
    }, { passive: true });

    document.addEventListener('touchmove', (event) => {
        if (!trackingPull || refreshInProgress) return;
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
