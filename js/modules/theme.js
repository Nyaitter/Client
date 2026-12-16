import { getCurrentUser } from '../state.js';
import { matchesMedia } from '../utils/helpers.js';

export const POSTS_PER_PAGE = 30;
export const DATA_SAVER_POSTS_PER_PAGE = 12;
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

export function applyDataSaverButtonState(enabled = isDataSaverEnabled()) {
    const isDisabled = Boolean(enabled);
    const targets = [
        document.getElementById('settings-reset-network-usage'),
        document.querySelector('[data-action="refresh-realtime-timeline"]'),
    ];
    for (const target of targets) {
        if (!target) continue;
        target.disabled = isDisabled;
        target.toggleAttribute('disabled', isDisabled);
        target.setAttribute('aria-disabled', String(isDisabled));
        target.style.opacity = isDisabled ? '0.5' : '';
        target.style.cursor = isDisabled ? 'not-allowed' : '';
        target.classList.toggle('is-disabled-by-data-saver', isDisabled);
    }
}

export function getPostsPerPage() {
    return isDataSaverEnabled() ? DATA_SAVER_POSTS_PER_PAGE : POSTS_PER_PAGE;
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

export const UI_STYLE_KEY = 'nyaitter-ui-style';

export function normalizeUiStyle(value) {
    return value === 'modern' ? 'modern' : 'nyax';
}

export function getUiStyle() {
    try {
        return normalizeUiStyle(window.localStorage.getItem(UI_STYLE_KEY));
    } catch (_) {
        return 'nyax';
    }
}

export function applyUiStyle(style = getUiStyle()) {
    const normalized = normalizeUiStyle(style);
    try {
        window.localStorage.setItem(UI_STYLE_KEY, normalized);
    } catch (_) {}
    document.documentElement.dataset.uiStyle = normalized;
    applyModernAccentText();
    return normalized;
}

export const MODERN_ACCENT_TEXT_KEY = 'nyaitter-modern-accent-text';

export function normalizeModernAccentText(value) {
    return value === 'legacy' ? 'legacy' : 'gemini';
}

export function getModernAccentText() {
    try {
        return normalizeModernAccentText(window.localStorage.getItem(MODERN_ACCENT_TEXT_KEY));
    } catch (_) {
        return 'gemini';
    }
}

export function applyModernAccentText(value = getModernAccentText()) {
    const normalized = normalizeModernAccentText(value);
    try {
        window.localStorage.setItem(MODERN_ACCENT_TEXT_KEY, normalized);
    } catch (_) {}
    document.documentElement.dataset.accentText = normalized;
    return normalized;
}

export function applyInterfaceTheme(themePreference = null) {
    const preference = themePreference || getCurrentUser()?.settings?.theme || 'auto';
    const darkThemeMq = window.matchMedia('(prefers-color-scheme: dark)');
    const isDark =
        preference === 'dark' || (preference === 'auto' && darkThemeMq.matches);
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
    applyUiStyle();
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

export function getDynamicPtrHandlers() {
    return dynamicPtrHandlers;
}

let pullToRefreshModule = null;
let pullToRefreshPromise = null;
let pullToRefreshOnRefresh = null;
let pullToRefreshListenersBound = false;

function loadPullToRefresh() {
    if (!pullToRefreshPromise) {
        pullToRefreshPromise = import('./pullToRefresh.js').then(
            (module) => {
                pullToRefreshModule = module;
                return module;
            },
            (error) => {
                pullToRefreshPromise = null;
                throw error;
            },
        );
    }
    return pullToRefreshPromise;
}

export function updatePullToRefreshAvailability() {
    if (pullToRefreshModule) {
        pullToRefreshModule.updatePullToRefreshAvailability();
        return;
    }
    if (isPullToRefreshTouchCapable()) {
        void loadPullToRefresh().then(
            (module) => module.updatePullToRefreshAvailability(),
            (error) => console.error(error),
        );
        return;
    }
    const indicator = document.getElementById('pull-to-refresh-indicator');
    if (!indicator) return;
    document.documentElement.classList.remove('pull-to-refresh-enabled');
    document.body.classList.remove('pull-to-refresh-enabled');
    indicator.classList.remove('is-pulling', 'is-ready', 'is-refreshing');
    indicator.style.setProperty('--pull-distance', '0px');
    indicator.style.setProperty('--pull-opacity', '0');
    indicator.setAttribute('aria-hidden', 'true');
}

function handlePullToRefreshKeyboard(event) {
    if (pullToRefreshModule) return;
    const isRKey = event.code === 'KeyR'
        || String(event.key || '').toLowerCase() === 'r';
    if (event.repeat || !event.altKey || event.ctrlKey || event.metaKey || !isRKey) return;
    void loadPullToRefresh().then(
        (module) => {
            module.setupTimelinePullToRefresh(pullToRefreshOnRefresh);
            document.dispatchEvent(new KeyboardEvent('keydown', {
                code: 'KeyR',
                key: 'r',
                altKey: true,
                bubbles: true,
                cancelable: true,
            }));
        },
        (error) => console.error(error),
    );
}

// 引っ張って更新はタッチ操作のときだけ読み込む。キーボードでの更新は
// 押された時点で読み込んで、そのまま実行する。
export function setupTimelinePullToRefresh(onRefresh) {
    pullToRefreshOnRefresh = onRefresh;
    if (pullToRefreshModule) {
        pullToRefreshModule.setupTimelinePullToRefresh(onRefresh);
        return;
    }
    if (!pullToRefreshListenersBound) {
        pullToRefreshListenersBound = true;
        document.addEventListener('keydown', handlePullToRefreshKeyboard, true);
        window.addEventListener('resize', updatePullToRefreshAvailability, { passive: true });
    }
    if (isPullToRefreshTouchCapable()) {
        void loadPullToRefresh().then(
            (module) => module.setupTimelinePullToRefresh(pullToRefreshOnRefresh),
            (error) => console.error(error),
        );
    } else {
        updatePullToRefreshAvailability();
    }
}
