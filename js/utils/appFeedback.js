import { t } from '../modules/i18n.js';
import { trackModalOpen, trackModalClose } from '../modules/modalHistory.js';
import { cancelModalClose } from '../modules/modalAnimate.js';
import { ICONS } from '../icons.js';
import { matchesMedia, normalizeToastDurationSeconds } from './helpers.js';
import { getCurrentUser } from '../state.js';
import { applyServerInputLimits } from './inputLimits.js';
import { ensureModalsShell } from '../appShell.js';
import { beginQuickSpaceToastNavigation, endQuickSpaceToastNavigation } from '../modules/quickspaceBridge.js';
import '../iconsExtra.js';

export function getToastDurationMs() {
    return Math.round(normalizeToastDurationSeconds(getCurrentUser()?.settings?.toast_duration) * 1000);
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
    const promptLabel = String(message || t('helpers.dialog_input'));
    appDialog.title.textContent = isAlert
        ? t('nav.notifications')
        : isConfirm
          ? t('helpers.dialog_confirm')
          : promptLabel;
    appDialog.message.textContent = isPrompt ? '' : String(message || '');
    appDialog.message.classList.toggle('hidden', isPrompt);

    if (isPrompt) {
        appDialog.inputGroup?.classList.remove('hidden');
        const label = appDialog.inputGroup?.querySelector('label');
        if (label) {
            label.textContent = promptLabel;
            label.classList.add('hidden');
        }
        if (appDialog.input) {
            appDialog.input.value = defaultValue;
            appDialog.input.setAttribute('aria-label', promptLabel);
            applyServerInputLimits(appDialog.input);
        }
    } else {
        appDialog.inputGroup?.classList.add('hidden');
    }

    appDialog.cancelButton?.classList.toggle('hidden', isAlert);
    appDialog.submitButton.textContent = isAlert ? t('common.close') : t('common.ok');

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

    cancelModalClose(appDialog.modal);
    trackModalOpen('app-dialog', () => onCancel(), { reuse: true });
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
        if (isAppDialogActive) return;
        if (document.getElementById('app-dialog-modal')) {
            showNextAppDialog();
            return;
        }
        isAppDialogActive = true;
        void ensureModalsShell().then(showNextAppDialog, showNextAppDialog);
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
        const response = await fetch(downloadUrl, { credentials: 'include', cache: 'no-store' });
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
    const call = toastContainer.querySelector('.is-call:not(.is-leaving)');
    toastContainer.classList.toggle('has-call', Boolean(call));
    for (const entry of activeToasts) entry.el.hidden = Boolean(call && entry.el !== call);
    const toasts = [...toastContainer.children].filter(el => !el.hidden && !el.classList.contains('is-leaving'));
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

function runToastNavigation(handler) {
    beginQuickSpaceToastNavigation();
    try {
        handler();
    } finally {
        // hashchange は代入直後ではなく後続タスクで届く。
        window.setTimeout(() => endQuickSpaceToastNavigation(), 250);
    }
}

function dismissToast(entry) {
    if (entry.leaving) return;
    entry.leaving = true;
    activeToasts.delete(entry);
    entry.el.classList.add('is-leaving');
    entry.el.inert = true;
    if (entry.el.classList.contains('is-call')) {
        entry.el.remove();
        layoutToasts();
        return;
    }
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
    const front = toastContainer?.querySelector('.is-front');
    for (const entry of [...activeToasts]) {
        if (entry.leaving || entry.dragging || entry.el.hidden) continue;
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
        if (event.target.closest('.nyaitter-toast-close, .nyaitter-toast-actions')) return;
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
export function showToast(message, { title, body, items, duration, onClick, onInteract, actions = null, variant = '' } = {}) {
    if (typeof document === 'undefined') return;
    const effectiveDuration = duration ?? getToastDurationMs();
    const container = ensureToastContainer();
    const el = document.createElement('div');
    el.className = 'nyaitter-toast';
    if (variant) el.classList.add(`is-${variant}`);
    el.setAttribute('role', 'status');

    const bar = document.createElement('div');
    bar.className = 'nyaitter-toast-bar';
    const barFill = document.createElement('span');
    barFill.className = 'nyaitter-toast-bar-fill';
    bar.appendChild(barFill);
    el.appendChild(bar);

    const row = document.createElement('div');
    row.className = 'nyaitter-toast-row';
    const actionList = Array.isArray(actions) ? actions.filter((action) => action && typeof action.onClick === 'function') : [];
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
        dismiss() {
            dismissToast(entry);
        },
    };
    activeToasts.add(entry);
    if (actionList.length > 0) {
        // 通常の × の位置に、左から渡された順のボタンを並べる。
        closeButton.remove();
        const actionsEl = document.createElement('div');
        actionsEl.className = 'nyaitter-toast-actions';
        for (const action of actionList) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `nyaitter-toast-action${action.tone ? ` is-${action.tone}` : ''}`;
            if (action.id) button.dataset.toastAction = action.id;
            if (action.label) {
                button.setAttribute('aria-label', action.label);
                button.title = action.label;
            }
            button.innerHTML = action.icon || '';
            if (variant === 'call' && action.label) {
                const label = document.createElement('span');
                label.textContent = action.label;
                button.append(label);
            }
            button.addEventListener('click', (event) => {
                event.stopPropagation();
                entry.markInteracted();
                dismissToast(entry);
                try { action.onClick(); } catch (_) {}
            });
            actionsEl.appendChild(button);
        }
        row.appendChild(actionsEl);
    } else {
        closeButton.addEventListener('click', (event) => {
            event.stopPropagation();
            dismissToast(entry);
        });
    }
    el.addEventListener('pointerenter', () => { entry.hovered = true; entry.markInteracted(); });
    el.addEventListener('pointerleave', () => { entry.hovered = false; });
    if (entry.onClick) el.classList.add('is-clickable');
    el.addEventListener('click', () => {
        if (entry.dragMoved || typeof entry.onClick !== 'function') return;
        const handler = entry.onClick;
        dismissToast(entry);
        runToastNavigation(handler);
    });
    if (variant !== 'call') bindToastSwipe(entry);
    layoutToasts();
    requestAnimationFrame(() => {
        el.classList.add('is-visible');
        if (!el.hidden && !entry.leaving) vibrateForToast(el);
        layoutToasts();
    });
    startToastLoop();
    return entry;
}
