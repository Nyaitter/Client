import { t, getLanguage } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { getCurrentUser, setServerClientLimits } from '../state.js';

// ルート直下絶対パス (/emoji/neko.svg) ではなく、このモジュール (js/utils/) からの
// 相対で解決する。プロキシ配下のパス接頭辞を保つ。
const NEKO_EMOJI_URL = new URL('../../emoji/neko.svg', import.meta.url).href;

export function scheduleNextFrame(callback) {
    if (typeof window.requestAnimationFrame === 'function') {
        return window.requestAnimationFrame(callback);
    }
    return window.setTimeout(callback, 0);
}

export function matchesMedia(query) {
    return (
        typeof window.matchMedia === 'function' &&
        window.matchMedia(query).matches
    );
}

// 入力欄の制限は、サーバー状態の取得と並行して読み込む。
let inputLimitsModule = null;
let inputLimitsPromise = null;

function loadInputLimits() {
    if (!inputLimitsPromise) {
        inputLimitsPromise = import('./inputLimits.js').then(
            (module) => {
                inputLimitsModule = module;
                return module;
            },
            (error) => {
                inputLimitsPromise = null;
                throw error;
            },
        );
    }
    return inputLimitsPromise;
}

export function applyServerInputLimits(root = document) {
    if (inputLimitsModule) return inputLimitsModule.applyServerInputLimits(root);
    void loadInputLimits().then(
        (module) => module.applyServerInputLimits(root),
        (error) => console.error(error),
    );
    return undefined;
}

export async function loadServerClientLimits() {
    const inputLimitsLoad = loadInputLimits().catch(() => null);
    try {
        if (!globalThis.__nyaitterStatusPromise) {
            globalThis.__nyaitterStatusPromise = globalThis.NyaitterClientInstance.system
                .getStatus()
                .then(
                    (data) => ({ data, error: null }),
                    (error) => ({ data: null, error }),
                );
        }
        const { data, error } = await globalThis.__nyaitterStatusPromise;
        if (error || !data?.client_limits) {
            globalThis.__nyaitterStatusPromise = null;
            DOM.loadingOverlay?.classList.add('hidden');
            // 接続できないときは、凍結画面など他の面を出したままにしない。
            DOM.freezeOverlay?.classList.add('hidden');
            DOM.connectionErrorOverlay?.classList.remove('hidden');
            return false;
        }
        globalThis.NyaitterServerStatus = data;
        // 公開UI設定を NyaitterUI に渡す。設定が無くても既定値で動作する。
        globalThis.NyaitterUI?.resetConfig?.();
        globalThis.NyaitterUI?.configure?.(data?.client_config?.ui);
        setServerClientLimits(data.client_limits);
        const inputLimits = await inputLimitsLoad;
        if (inputLimits) {
            inputLimits.applyServerInputLimits(document);
            inputLimits.initServerInputLimitsObserver();
        }
        return true;
    } catch (err) {
        globalThis.__nyaitterStatusPromise = null;
        console.error('[startup] status request failed:', err);
        DOM.loadingOverlay?.classList.add('hidden');
        DOM.freezeOverlay?.classList.add('hidden');
        DOM.connectionErrorOverlay?.classList.remove('hidden');
        return false;
    }
}

// ダイアログ・トースト・コピー・ダウンロードは操作のときにだけ読み込む。
let appFeedbackModule = null;
let appFeedbackPromise = null;

function loadAppFeedback() {
    if (!appFeedbackPromise) {
        appFeedbackPromise = import('./appFeedback.js').then(
            (module) => {
                appFeedbackModule = module;
                return module;
            },
            (error) => {
                appFeedbackPromise = null;
                throw error;
            },
        );
    }
    return appFeedbackPromise;
}

export async function copyTextToClipboard(text) {
    const module = appFeedbackModule || (await loadAppFeedback());
    return module.copyTextToClipboard(text);
}

export async function openAppDialog(type, message, defaultValue = '') {
    const module = appFeedbackModule || (await loadAppFeedback());
    return module.openAppDialog(type, message, defaultValue);
}

export function showAppAlert(message) {
    return openAppDialog('alert', message);
}

export function showAppPrompt(message, defaultValue = '') {
    return openAppDialog('prompt', message, defaultValue);
}

export function showAppConfirm(message) {
    return openAppDialog('confirm', message);
}

export async function downloadUserFile(key, fileName) {
    const module = appFeedbackModule || (await loadAppFeedback());
    return module.downloadUserFile(key, fileName);
}

export function updateFollowButtonState(button, isFollowing, isLock = false) {
    if (!button) return;
    button.classList.toggle('follow-button-following', isFollowing);
    button.classList.toggle('follow-button-not-following', !isFollowing);
    button.textContent = isFollowing ? t('timeline.tab.following') : isLock ? t('post.follow_request') : t('nav.follow');
}

export function showToast(message, options = {}) {
    if (appFeedbackModule) return appFeedbackModule.showToast(message, options);
    if (typeof document === 'undefined') return undefined;
    // 読み込み前に渡されたクリック処理を、表示後にそのまま付ける。
    let entry = null;
    let pendingOnClick = null;
    const proxy = {
        setOnClick(handler) {
            if (entry) entry.setOnClick(handler);
            else pendingOnClick = handler;
        },
        markInteracted() {
            entry?.markInteracted();
        },
    };
    void loadAppFeedback().then(
        (module) => {
            entry = module.showToast(message, options);
            if (pendingOnClick) entry?.setOnClick(pendingOnClick);
        },
        (error) => console.error(error),
    );
    return proxy;
}


export async function showLoginGuidance() {
    showToast(t('common.login_required'));
    const { openLoginModal } = await import('../modules/auth.js');
    openLoginModal();
}

export function formatNyaitterId(user) {
    const sourceId = String(user?.nyaitter_id ?? user?.id ?? '')
        .trim()
        .replace(/^#/, '')
        .split('@', 1)[0];
    const rawId = Number(sourceId);
    if (!Number.isSafeInteger(rawId) || rawId < 0) return '#?';
    return `#${String(rawId).padStart(4, '0')}`;
}

export function getNyaitterId(user) {
    return formatNyaitterId(user);
}

export function getUserDisplayId(user) {
    if (!user) return '';
    return user.handle_id ? `@${user.handle_id}${getNyaitterId(user)}` : getNyaitterId(user);
}

const POST_TIMESTAMP_UNITS = [
    ['helpers.unit_years', 365 * 24 * 60 * 60],
    ['helpers.unit_months', 30 * 24 * 60 * 60],
    ['helpers.unit_days', 24 * 60 * 60],
    ['helpers.unit_hours', 60 * 60],
    ['helpers.unit_minutes', 60],
    ['helpers.unit_seconds', 1],
];

const POST_TIMESTAMP_FORMATS = new Set([
    'relative',
    'relative_detailed',
    'absolute_24',
    'absolute_12',
]);

export function normalizeToastDurationSeconds(value, fallback) {
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds > 0) return seconds;
    const fallbackSeconds = Number(fallback);
    return Number.isFinite(fallbackSeconds) && fallbackSeconds > 0 ? fallbackSeconds : 5;
}

export function normalizePostTimestampFormat(value) {
    return POST_TIMESTAMP_FORMATS.has(value) ? value : 'relative';
}

export function getPostTimestampFormat() {
    return normalizePostTimestampFormat(
        getCurrentUser()?.settings?.post_timestamp_format,
    );
}

export function formatPostTimestamp(post, format = getPostTimestampFormat()) {
    const value = post?.created_at;
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return t('settings.common.unknown_date');

    if (format === 'absolute_24' || format === 'absolute_12') {
        const pad = (number) => String(number).padStart(2, '0');
        const year = date.getFullYear();
        const month = pad(date.getMonth() + 1);
        const day = pad(date.getDate());
        const hour = date.getHours();
        const minute = pad(date.getMinutes());
        const second = pad(date.getSeconds());
        if (format === 'absolute_24') {
            return `${year}/${month}/${day} ${pad(hour)}:${minute}:${second}`;
        }
        const period = hour < 12 ? t('helpers.am') : t('helpers.pm');
        const hour12 = hour % 12 || 12;
        return `${year}/${month}/${day} ${period} ${pad(hour12)}:${minute}:${second}`;
    }

    const elapsedSeconds = Math.max(
        0,
        Math.floor((Date.now() - date.getTime()) / 1000),
    );
    let remaining = elapsedSeconds;
    const parts = [];
    for (const [labelKey, seconds] of POST_TIMESTAMP_UNITS) {
        const amount = Math.floor(remaining / seconds);
        remaining %= seconds;
        if (amount > 0) {
            parts.push(`${amount}${t(labelKey)}`);
            if (format === 'relative') break;
        }
    }
    return t('helpers.time_ago', { duration: parts.length > 0 ? parts.join('') : t('helpers.zero_seconds') });
}

// 詳細表示の注目ポスト用。12時間表記の時刻と日付を出す。
export function formatDetailedPostTimestamp(value) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return t('settings.common.unknown_date');
    const language = getLanguage();
    const time = new Intl.DateTimeFormat(language, {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
    }).format(date);
    const day = new Intl.DateTimeFormat(language, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    }).format(date);
    return `${time} · ${day}`;
}

export function formatDurationUntil(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    let remaining = Math.max(0, Math.floor((date.getTime() - Date.now()) / 1000));
    const units = [
        [t('helpers.unit_days'), 24 * 60 * 60],
        [t('helpers.unit_hours'), 60 * 60],
        [t('helpers.unit_minutes'), 60],
        [t('helpers.unit_seconds'), 1],
    ];
    const parts = [];
    for (const [label, seconds] of units) {
        const amount = Math.floor(remaining / seconds);
        remaining %= seconds;
        if (amount > 0 || parts.length > 0) {
            parts.push(`${amount}${label}`);
        }
    }
    return t('helpers.time_later', { duration: parts.length > 0 ? parts.join('') : t('helpers.zero_seconds') });
}

export function formatScheduledTimestamp(value, format = getPostTimestampFormat()) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return t('settings.common.unknown_date');
    if (format === 'absolute_24' || format === 'absolute_12') {
        return formatPostTimestamp({ created_at: value }, format);
    }
    return formatDurationUntil(value);
}

const HTML_ESCAPES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

export function escapeHTML(str) {
    const text = String(str ?? '');
    return /[&<>"']/.test(text)
        ? text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char])
        : text;
}

// SVG 絵文字の画像に、文字色を効かせるための印を付ける。
export function svgEmojiAttr(format) {
    return String(format || '').toLowerCase() === 'svg' ? ' data-svg-emoji' : '';
}

export function decodeHtmlEntities(value) {
    const source = String(value ?? '');
    if (!source.includes('&')) return source;
    const decoder = document.createElement('textarea');
    decoder.innerHTML = source;
    return decoder.value;
}

export function getSafeHttpUrl(value) {
    const raw = decodeHtmlEntities(value);
    if (
        /[\u0000-\u001F\u007F]/.test(raw) ||
        /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(raw)
    )
        return '';
    try {
        const parsed = new URL(raw);
        if (
            !['http:', 'https:'].includes(parsed.protocol) ||
            parsed.username ||
            parsed.password
        )
            return '';
        return parsed.href;
    } catch (_) {
        return '';
    }
}

const IMAGE_DATA_URL_PATTERN = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

export function getSafeImageDataUrl(value) {
    if (typeof value !== 'string') return '';
    const normalized = value.trim();
    if (normalized.length > 2_500_000) return '';
    return IMAGE_DATA_URL_PATTERN.test(normalized) ? normalized : '';
}

export function getSafeConfiguredFileUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    const normalized = value.trim();
    if (/^https?:\/\//i.test(normalized)) return getSafeHttpUrl(normalized);
    if (
        normalized.startsWith('/') &&
        !normalized.startsWith('//') &&
        !normalized.includes('..') &&
        !/[\u0000-\u001F\u007F"'<>]/.test(normalized)
    ) {
        return normalized;
    }
    return '';
}

let urlCardModule = null;
let urlCardPromise = null;

function loadUrlCard() {
    if (!urlCardPromise) {
        urlCardPromise = import('../modules/urlCard.js').then(
            (module) => {
                urlCardModule = module;
                return module;
            },
            (error) => {
                urlCardPromise = null;
                throw error;
            },
        );
    }
    return urlCardPromise;
}

// URLカードと埋め込みプレイヤーは、URLを含む本文が出てきた時点で読み込む。
// 読み込み中も追加位置がずれないよう、置き場所を先に確保する。
export function appendUrlCard(container, content, contextOptions = {}) {
    if (!container || contextOptions.hasExistingQuote) return;
    if (!String(content || '').includes('https://')) return;
    if (urlCardModule) {
        urlCardModule.appendUrlCard(container, content, contextOptions);
        return;
    }
    const anchor = document.createElement('div');
    anchor.style.display = 'none';
    container.appendChild(anchor);
    void loadUrlCard().then(
        (module) => {
            const fragment = document.createDocumentFragment();
            module.appendUrlCard(fragment, content, contextOptions);
            anchor.replaceWith(fragment);
        },
        (error) => {
            anchor.remove();
            console.error(error);
        },
    );
}

export function getUserIconUrl(user) {
    if (user?.icon_available === false) {
        return NEKO_EMOJI_URL;
    }

    const iconData =
        typeof user?.icon_data === 'string' ? user.icon_data.trim() : '';
    if (iconData) {
        const imageDataUrl = getSafeImageDataUrl(iconData);
        if (imageDataUrl) return imageDataUrl;
        if (/^https?:\/\//i.test(iconData)) {
            return getSafeHttpUrl(iconData) || NEKO_EMOJI_URL;
        }
        const configuredUrl = /^data:/i.test(iconData)
            ? null
            : globalThis.NyaitterClientConfig?.userFileUrl?.(iconData);
        const safeConfiguredUrl = getSafeConfiguredFileUrl(configuredUrl);
        if (safeConfiguredUrl) return safeConfiguredUrl;
    }

    const userId = Number(user?.id);
    if (Number.isSafeInteger(userId) && userId > 0) {
        const fallbackUrl = globalThis.NyaitterClientConfig?.apiUrl?.(
            `/server/api/users/${encodeURIComponent(String(userId))}/icon`,
        );
        // apiUrlが解決できない場合は同一オリジンのAPIへ直書きせず、同梱のプレースホルダーを使う。
        return fallbackUrl || NEKO_EMOJI_URL;
    }

    return NEKO_EMOJI_URL;
}

let loadingScreenHoldCount = 0;

export function adjustLoadingScreenHold(delta) {
    loadingScreenHoldCount = Math.max(0, loadingScreenHoldCount + delta);
    return loadingScreenHoldCount;
}

export function showLoading(show) {
    if (!DOM.loadingOverlay) return;
    const visible = loadingScreenHoldCount > 0 || Boolean(show);
    DOM.loadingOverlay.classList.toggle('hidden', !visible);
    DOM.loadingOverlay.setAttribute('aria-hidden', String(!visible));
    DOM.loadingOverlay.setAttribute('aria-busy', String(visible));
}

export function getGroupIconUrl(value) {
    const icon = typeof value === 'object' && value !== null
        ? (value.icon_data || value.iconData || '')
        : value;
    const image = typeof icon === 'string' ? icon.trim() : '';
    if (image) {
        const imageDataUrl = getSafeImageDataUrl(image);
        if (imageDataUrl) return imageDataUrl;
        if (/^https?:\/\//i.test(image)) {
            return getSafeHttpUrl(image) || '';
        }
        const configuredUrl = /^data:/i.test(image)
            ? null
            : globalThis.NyaitterClientConfig?.userFileUrl?.(image);
        const safeConfiguredUrl = getSafeConfiguredFileUrl(configuredUrl);
        if (safeConfiguredUrl) return safeConfiguredUrl;
    }
    return '';
}

export function groupBadgesFor(user, all) {
    if (all) {
        return Array.isArray(user.group_badges)
            ? user.group_badges
            : (Array.isArray(user.groupBadges) ? user.groupBadges : []);
    }
    if (Array.isArray(user.post_group_badges)) return user.post_group_badges;
    if (Array.isArray(user.postGroupBadges)) return user.postGroupBadges;
    const badges = Array.isArray(user.group_badges) ? user.group_badges
        : (Array.isArray(user.groupBadges) ? user.groupBadges : []);
    return badges.length <= 5 ? badges : badges.slice(0, 5);
}

export function renderGroupBadgesElement(user, { maxCount = 5, all = false } = {}) {
    if (!user) return null;
    const badges = groupBadgesFor(user, all);
    let span = null;
    let count = 0;
    for (const b of badges) {
        if (count >= maxCount) break;
        if (!b) continue;
        const iconUrl = getGroupIconUrl(b);
        if (!iconUrl) continue;
        if (!span) {
            span = document.createElement('span');
            span.className = 'user-group-badges';
        }
        const link = document.createElement('a');
        link.href = `#group/${encodeURIComponent(b.id)}`;
        link.className = 'user-group-badge-link';
        link.title = b.name || t('helpers.joined_group');
        link.addEventListener('click', (e) => {
            e.stopPropagation();
        });
        const img = document.createElement('img');
        img.src = iconUrl;
        img.className = 'user-group-badge';
        img.alt = b.name || t('nav.groups');
        link.appendChild(img);
        span.appendChild(link);
        count++;
    }
    return span;
}
