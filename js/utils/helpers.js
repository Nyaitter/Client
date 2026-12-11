import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { trackModalOpen, trackModalClose } from '../modules/modalHistory.js';
import { ICONS } from '../icons.js';
import { getCurrentUser, getServerClientLimits, setServerClientLimits } from '../state.js';

// ルート直下絶対パス (/emoji/neko.svg) ではなく、このモジュール (js/utils/) からの
// 相対で解決する。プロキシ配下のパス接頭辞を保つ。
const NEKO_EMOJI_URL = new URL('../../emoji/neko.svg', import.meta.url).href;

export { getServerClientLimits, setServerClientLimits };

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

export function normalizeClientInputRange(range) {
    if (!range || typeof range !== 'object') return null;
    const min = Number.isInteger(range.min) && range.min >= 0 ? range.min : null;
    const max = Number.isInteger(range.max) && range.max >= 0 ? range.max : null;
    if (min === null && max === null) return null;
    if (min !== null && max !== null && min > max) return null;
    return { min, max };
}

/**
 * 要素の属性やクラス・IDから、対応するサーバー制限キーを自動判定します。
 * @param {HTMLInputElement|HTMLTextAreaElement} element
 * @returns {string|null}
 */
export function inferServerInputLimitKey(element) {
    if (!element) return null;
    if (element.dataset?.serverInputLimit) {
        return element.dataset.serverInputLimit;
    }

    const id = (element.id || '').toLowerCase();
    const name = (element.name || '').toLowerCase();

    // ポスト本文
    if (
        id === 'post-content' ||
        id === 'edit-post-textarea' ||
        element.classList.contains('post-content-editor') ||
        element.closest?.('.post-content-editor') ||
        element.closest?.('.post-form-textarea')
    ) {
        return 'post_content_length';
    }

    // DMメッセージ本文
    if (
        id === 'dm-message-input' ||
        id === 'edit-dm-textarea' ||
        element.classList.contains('dm-edit-textarea') ||
        element.classList.contains('dm-message-input')
    ) {
        return 'dm_content_length';
    }

    // ユーザー名・表示名
    if (
        id === 'setting-username' ||
        id === 'login-email-name-input' ||
        id === 'settings-imposter-name' ||
        name === 'username' ||
        name === 'display_name' ||
        name === 'user_name'
    ) {
        return 'user_name_length';
    }

    // プロフィール自己紹介文
    if (
        id === 'setting-me' ||
        name === 'me' ||
        name === 'bio' ||
        name === 'profile_bio'
    ) {
        return 'profile_bio_length';
    }

    // Scratch ユーザー名
    if (
        id === 'username-input' ||
        name === 'scratch_id' ||
        name === 'scratch_username' ||
        name === 'scid'
    ) {
        return 'scratch_username_length';
    }

    return null;
}

/**
 * サーバーから取得した制限情報に基づいて、DOM内のすべてのinput/textareaに
 * 自動で minlength / maxlength 制限を設定します。
 * @param {Element|Document} [root=document]
 */
export function applyServerInputLimits(root = document) {
    const limits = getServerClientLimits()?.input;
    if (!limits) return;

    const elements = [];
    if (
        root instanceof HTMLInputElement ||
        root instanceof HTMLTextAreaElement
    ) {
        elements.push(root);
    }
    if (root?.querySelectorAll) {
        elements.push(
            ...root.querySelectorAll(
                'input:not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([type="color"]):not([type="range"]):not([type="hidden"]), textarea, [data-server-input-limit]',
            ),
        );
    }

    elements.forEach((element) => {
        if (
            !(element instanceof HTMLInputElement) &&
            !(element instanceof HTMLTextAreaElement)
        ) {
            return;
        }

        const limitKey = inferServerInputLimitKey(element);
        if (!limitKey) return;

        const range = normalizeClientInputRange(limits[limitKey]);
        if (!range) return;

        if (range.min === null) {
            element.removeAttribute('minlength');
        } else {
            element.minLength = range.min;
        }

        if (range.max === null) {
            element.removeAttribute('maxlength');
        } else {
            element.maxLength = range.max;
        }
    });
}

let serverLimitsObserver = null;

export function initServerInputLimitsObserver() {
    if (serverLimitsObserver || typeof MutationObserver === 'undefined') return;
    serverLimitsObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            for (const node of mutation.addedNodes) {
                if (node.nodeType !== 1) continue;
                // ポストの中には制限対象の入力欄が入らない。編集画面などは
                // ポストの外で差し込まれるため、その差し込みで走査される。
                if (node.classList.contains('post')) continue;
                applyServerInputLimits(node);
            }
        }
    });
    if (document.body) {
        serverLimitsObserver.observe(document.body, {
            childList: true,
            subtree: true,
        });
    }
}

export async function loadServerClientLimits() {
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
            DOM.connectionErrorOverlay?.classList.remove('hidden');
            return false;
        }
        globalThis.NyaitterServerStatus = data;
        // 公開UI設定を NyaitterUI に渡す。設定が無くても既定値で動作する。
        globalThis.NyaitterUI?.resetConfig?.();
        globalThis.NyaitterUI?.configure?.(data?.client_config?.ui);
        setServerClientLimits(data.client_limits);
        applyServerInputLimits(document);
        initServerInputLimitsObserver();
        return true;
    } catch (err) {
        globalThis.__nyaitterStatusPromise = null;
        console.error('[startup] status request failed:', err);
        DOM.loadingOverlay?.classList.add('hidden');
        DOM.connectionErrorOverlay?.classList.remove('hidden');
        return false;
    }
}

export async function copyTextToClipboard(text) {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return;
        } catch (_) {
            // Fall through to the execCommand path below.
        }
    }

    const textArea = document.createElement('textarea');
    textArea.value = String(text);
    textArea.setAttribute('readonly', '');
    textArea.style.cssText =
        'position:fixed;top:0;left:0;opacity:0;pointer-events:none;';
    document.body.appendChild(textArea);
    textArea.select();
    const copied =
        typeof document.execCommand === 'function' &&
        document.execCommand('copy');
    textArea.remove();
    if (!copied) throw new Error('Clipboard API is not available');
}

// App Dialog System
const appDialog = {
    get modal() { return document.getElementById('app-dialog-modal'); },
    get title() { return document.getElementById('app-dialog-title'); },
    get message() { return document.getElementById('app-dialog-message'); },
    get inputGroup() { return document.getElementById('app-dialog-input-group'); },
    get input() { return document.getElementById('app-dialog-input'); },
    get closeButton() { return document.getElementById('app-dialog-close-btn'); },
    get cancelButton() { return document.getElementById('app-dialog-cancel-btn'); },
    get submitButton() { return document.getElementById('app-dialog-submit-btn'); },
};
const appDialogQueue = [];
let isAppDialogActive = false;

function showNextAppDialog() {
    const current = appDialogQueue.shift();
    if (!current) {
        isAppDialogActive = false;
        return;
    }

    const { type, message, defaultValue = '', resolve } = current;
    const isPrompt = type === 'prompt';
    const isConfirm = type === 'confirm';
    const isAlert = !isPrompt && !isConfirm;

    if (!appDialog.modal || !appDialog.message || !appDialog.submitButton) {
        if (isAlert) window.alert(message);
        if (isConfirm) resolve(window.confirm(message));
        if (isPrompt) resolve(window.prompt(message, defaultValue));
        showNextAppDialog();
        return;
    }

    isAppDialogActive = true;
    appDialog.title.textContent = isAlert
        ? t('nav.notifications')
        : isConfirm
          ? t('helpers.dialog_confirm')
          : t('helpers.dialog_input');
    appDialog.message.textContent = String(message || '');

    if (isPrompt) {
        appDialog.inputGroup?.classList.remove('hidden');
        if (appDialog.input) {
            appDialog.input.value = defaultValue;
            applyServerInputLimits(appDialog.input);
        }
    } else {
        appDialog.inputGroup?.classList.add('hidden');
    }

    appDialog.cancelButton?.classList.toggle('hidden', isAlert);
    appDialog.submitButton.textContent = isAlert ? t('common.close') : 'OK';

    let cleanup = null;
    const closeDialog = (value) => {
        if (cleanup) cleanup();
        appDialog.modal?.classList.add('hidden');
        trackModalClose('app-dialog');
        resolve(value);
        showNextAppDialog();
    };

    const onSubmit = (event) => {
        event?.preventDefault?.();
        if (isPrompt) {
            closeDialog(appDialog.input?.value ?? '');
            return;
        }
        closeDialog(true);
    };
    const onCancel = (event) => {
        event?.preventDefault?.();
        closeDialog(isAlert ? true : isConfirm ? false : null);
    };
    const onBackdropClick = (event) => {
        if (event.target === appDialog.modal) onCancel(event);
    };
    const onInputKeyDown = (event) => {
        if (event.key === 'Enter') onSubmit(event);
    };
    const onKeyDown = (event) => {
        if (event.key === 'Escape') onCancel(event);
    };

    cleanup = () => {
        appDialog.closeButton?.removeEventListener('click', onCancel);
        appDialog.cancelButton?.removeEventListener('click', onCancel);
        appDialog.submitButton?.removeEventListener('click', onSubmit);
        appDialog.modal?.removeEventListener('click', onBackdropClick);
        appDialog.input?.removeEventListener('keydown', onInputKeyDown);
        document.removeEventListener('keydown', onKeyDown);
    };

    appDialog.closeButton?.addEventListener('click', onCancel);
    appDialog.cancelButton?.addEventListener('click', onCancel);
    appDialog.submitButton?.addEventListener('click', onSubmit);
    appDialog.modal?.addEventListener('click', onBackdropClick);
    appDialog.input?.addEventListener('keydown', onInputKeyDown);
    document.addEventListener('keydown', onKeyDown);

    trackModalOpen('app-dialog', () => onCancel());
    appDialog.modal.classList.remove('hidden');
    if (isPrompt && appDialog.input) {
        appDialog.input.focus();
        appDialog.input.select();
    } else {
        appDialog.submitButton.focus();
    }
}

export function openAppDialog(type, message, defaultValue = '') {
    return new Promise((resolve) => {
        appDialogQueue.push({ type, message, defaultValue, resolve });
        if (!isAppDialogActive) showNextAppDialog();
    });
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
    const downloadUrl = globalThis.NyaitterClientConfig?.userFileDownloadUrl?.(key);
    if (!downloadUrl) {
        showAppAlert(t('post.attachment_download_failed'));
        return;
    }
    try {
        const response = await fetch(downloadUrl);
        if (!response.ok) throw new Error(`Download failed: ${response.status}`);
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        a.download = String(fileName || '').trim() || 'file';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    } catch (error) {
        console.error('ダウンロードエラー:', error);
        showAppAlert(t('post.attachment_download_failed'));
    }
}

let toastContainer = null;
const activeToasts = new Set();
let toastLoopId = null;
let toastLastTick = 0;
const TOAST_VIBRATE_MS = 20;

function vibrateForToast(el) {
    if (isToastDeckMode() && toastContainer?.firstElementChild !== el) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    try {
        navigator.vibrate(TOAST_VIBRATE_MS);
    } catch (_) {}
}

function isToastDeckMode() {
    return matchesMedia('(max-width: 544px)');
}

function ensureToastContainer() {
    if (!toastContainer || !toastContainer.isConnected) {
        toastContainer = document.createElement('div');
        toastContainer.className = 'nyaitter-toast-container';
        document.body.appendChild(toastContainer);
    }
    return toastContainer;
}

function layoutToasts() {
    if (!toastContainer) return;
    const toasts = [...toastContainer.children].filter((el) => !el.classList.contains('is-leaving'));
    const deck = isToastDeckMode();
    toastContainer.classList.toggle('is-deck', deck);
    if (deck) {
        toasts.forEach((el, index) => {
            el.style.zIndex = String(toasts.length - index);
            el.dataset.stack = index === 0 ? 'front' : index === 1 ? 'behind-1' : index === 2 ? 'behind-2' : 'behind-deep';
            el.classList.toggle('is-front', index === 0);
        });
        const front = toasts[0];
        toastContainer.style.height = front ? `${front.offsetHeight + 22}px` : '';
    } else {
        toasts.forEach((el) => {
            el.style.zIndex = '';
            delete el.dataset.stack;
            el.classList.remove('is-front');
        });
        toastContainer.style.height = '';
    }
}

function dismissToast(entry) {
    if (entry.leaving) return;
    entry.leaving = true;
    activeToasts.delete(entry);
    entry.el.classList.add('is-leaving');
    setTimeout(() => {
        entry.el.remove();
        layoutToasts();
    }, 260);
    layoutToasts();
}

function tickToasts(now) {
    const dt = Math.min(100, now - toastLastTick);
    toastLastTick = now;
    const deck = isToastDeckMode();
    const front = toastContainer?.firstElementChild;
    for (const entry of [...activeToasts]) {
        if (entry.leaving || entry.dragging) continue;
        if (deck && entry.el !== front) continue;
        entry.remaining -= entry.hovered ? dt / 2 : dt;
        if (entry.barFill) {
            entry.barFill.style.width = `${Math.max(0, (entry.remaining / entry.duration) * 100)}%`;
        }
        if (entry.remaining <= 0) dismissToast(entry);
    }
    if (activeToasts.size > 0) {
        toastLoopId = requestAnimationFrame(tickToasts);
    } else {
        toastLoopId = null;
    }
}

function startToastLoop() {
    if (toastLoopId !== null) return;
    toastLastTick = performance.now();
    toastLoopId = requestAnimationFrame(tickToasts);
}

function bindToastSwipe(entry) {
    const el = entry.el;
    let startX = 0;
    let startY = 0;
    el.addEventListener('pointerdown', (event) => {
        if (!isToastDeckMode() || !el.classList.contains('is-front')) return;
        if (event.target.closest('.nyaitter-toast-close')) return;
        entry.dragging = true;
        entry.dragMoved = false;
        entry.markInteracted?.();
        startX = event.clientX;
        startY = event.clientY;
        el.setPointerCapture?.(event.pointerId);
        el.classList.add('is-dragging');
    });
    el.addEventListener('pointermove', (event) => {
        if (!entry.dragging) return;
        const dx = event.clientX - startX;
        const dy = event.clientY - startY;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) entry.dragMoved = true;
        el.style.translate = `${dx}px ${dy}px`;
    });
    const finish = (event) => {
        if (!entry.dragging) return;
        entry.dragging = false;
        el.classList.remove('is-dragging');
        const dx = event.clientX - startX;
        const dy = event.clientY - startY;
        el.style.translate = '';
        if (dy < -56 || Math.abs(dx) > 72) dismissToast(entry);
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
}

/**
 * 画面右上（モバイルでは上部）に表示するトースト通知。
 * タイトルと本文のほか、項目のリストも渡せる。
 */
export function showToast(message, { title, body, items, duration, onClick, onInteract } = {}) {
    if (typeof document === 'undefined') return;
    const effectiveDuration = duration ?? getToastDurationMs();
    const container = ensureToastContainer();
    const el = document.createElement('div');
    el.className = 'nyaitter-toast';
    el.setAttribute('role', 'status');

    const bar = document.createElement('div');
    bar.className = 'nyaitter-toast-bar';
    const barFill = document.createElement('span');
    barFill.className = 'nyaitter-toast-bar-fill';
    bar.appendChild(barFill);
    el.appendChild(bar);

    const row = document.createElement('div');
    row.className = 'nyaitter-toast-row';
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'nyaitter-toast-close';
    closeButton.setAttribute('aria-label', t('common.close'));
    closeButton.innerHTML = ICONS.close;

    const content = document.createElement('div');
    content.className = 'nyaitter-toast-content';
    const titleEl = document.createElement('div');
    titleEl.className = 'nyaitter-toast-title';
    titleEl.textContent = title ?? message ?? '';
    content.appendChild(titleEl);
    const bodyText = body ?? (title !== undefined && message !== title ? message : undefined);
    if (bodyText) {
        const bodyEl = document.createElement('div');
        bodyEl.className = 'nyaitter-toast-body';
        bodyEl.textContent = bodyText;
        content.appendChild(bodyEl);
    }
    if (Array.isArray(items) && items.length > 0) {
        const list = document.createElement('ul');
        list.className = 'nyaitter-toast-items';
        for (const item of items) {
            const li = document.createElement('li');
            li.textContent = String(item);
            list.appendChild(li);
        }
        content.appendChild(list);
    }
    row.appendChild(content);
    row.appendChild(closeButton);
    el.appendChild(row);
    container.appendChild(el);

    const entry = {
        el,
        barFill,
        duration: Math.max(1, effectiveDuration),
        remaining: Math.max(1, effectiveDuration),
        hovered: false,
        dragging: false,
        dragMoved: false,
        leaving: false,
        interacted: false,
        markInteracted() {
            if (entry.interacted) return;
            entry.interacted = true;
            if (typeof onInteract === 'function') {
                try { onInteract(); } catch (_) {}
            }
        },
        onClick: typeof onClick === 'function' ? onClick : null,
        setOnClick(handler) {
            entry.onClick = typeof handler === 'function' ? handler : null;
            el.classList.toggle('is-clickable', entry.onClick !== null);
        },
    };
    activeToasts.add(entry);
    closeButton.addEventListener('click', (event) => {
        event.stopPropagation();
        dismissToast(entry);
    });
    el.addEventListener('pointerenter', () => { entry.hovered = true; entry.markInteracted(); });
    el.addEventListener('pointerleave', () => { entry.hovered = false; });
    if (entry.onClick) el.classList.add('is-clickable');
    el.addEventListener('click', () => {
        if (entry.dragMoved || typeof entry.onClick !== 'function') return;
        const handler = entry.onClick;
        dismissToast(entry);
        handler();
    });
    bindToastSwipe(entry);
    layoutToasts();
    requestAnimationFrame(() => {
        el.classList.add('is-visible');
        vibrateForToast(el);
        layoutToasts();
    });
    startToastLoop();
    return entry;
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

export function getToastDurationMs() {
    return Math.round(normalizeToastDurationSeconds(getCurrentUser()?.settings?.toast_duration) * 1000);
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

export function formatSecurityTimestamp(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return t('helpers.unknown_datetime');
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${year}/${month}/${day} ${hours}:${minutes}:${seconds}`;
}

export function formatModerationDate(value) {
    if (!value) return t('settings.common.unknown_date');
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? t('settings.common.unknown_date') : date.toLocaleString();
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

export function getAttachmentImagePreviewUrl(url) {
    const safeUrl = getSafeHttpUrl(url);
    if (!safeUrl) return '';
    return safeUrl;
}

export function configureAttachmentImage(img, previewUrl, originalUrl) {
    if (!img) return;
    const safeOriginal = getSafeHttpUrl(originalUrl);
    const safePreview = getSafeHttpUrl(previewUrl) || safeOriginal;
    if (!safeOriginal && !safePreview) return;

    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = safePreview || safeOriginal;
    if (safeOriginal && safePreview && safeOriginal !== safePreview) {
        img.addEventListener(
            'error',
            () => {
                if (img.src !== safeOriginal) img.src = safeOriginal;
            },
            { once: true },
        );
    }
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

export function getUserHeaderImageUrl(user) {
    const headerData =
        typeof user?.header_image === 'string' ? user.header_image.trim() : '';
    if (headerData) {
        const imageDataUrl = getSafeImageDataUrl(headerData);
        if (imageDataUrl) return imageDataUrl;
        if (/^https?:\/\//i.test(headerData)) {
            return getSafeHttpUrl(headerData) || '';
        }
        const configuredUrl = /^data:/i.test(headerData)
            ? null
            : globalThis.NyaitterClientConfig?.userFileUrl?.(headerData);
        const safeConfiguredUrl = getSafeConfiguredFileUrl(configuredUrl);
        if (safeConfiguredUrl) return safeConfiguredUrl;
    }
    return '';
}

let loadingScreenHoldCount = 0;

export function holdLoadingScreen() {
    loadingScreenHoldCount += 1;
    showLoading(true);
    let released = false;

    return () => {
        if (released) return;
        released = true;
        loadingScreenHoldCount = Math.max(0, loadingScreenHoldCount - 1);
        if (loadingScreenHoldCount === 0) showLoading(false);
    };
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

function groupBadgesFor(user, all) {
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

export function getGroupBadgesHtml(user, { maxCount = 5, all = false } = {}) {
    if (!user) return '';
    const badges = groupBadgesFor(user, all);
    const validBadges = badges
        .filter((b) => b && (maxCount === Infinity || getGroupIconUrl(b)))
        .slice(0, maxCount);
    if (validBadges.length === 0) return '';
    return `<span class="user-group-badges">${validBadges
        .map((b) => `<a href="#group/${encodeURIComponent(b.id)}" class="user-group-badge-link" title="${escapeHTML(b.name || t('helpers.joined_group'))}" onclick="event.stopPropagation();">${getGroupIconUrl(b) ? `<img src="${escapeHTML(getGroupIconUrl(b))}" class="user-group-badge" alt="${escapeHTML(b.name || t('nav.groups'))}">` : `<span class="user-group-badge user-group-badge-default" aria-label="${escapeHTML(b.name || t('nav.groups'))}">${ICONS.group}</span>`}</a>`)
        .join('')}</span>`;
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
