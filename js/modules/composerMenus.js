import { loadStylesheets } from './stylesheets.js';
import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import { getCurrentUser } from '../state.js';
import { getAccountList, refreshAccountList } from './auth.js';
import { getEmoji } from './format.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getUserDisplayId,
    formatScheduledTimestamp,
    showAppAlert,
} from '../utils/helpers.js';
import { positionElementRelativeToAnchor } from '../utils/anchorPosition.js';
import { REPLY_CONTROL_OPTIONS } from './replyControlOptions.js';
import '../iconsExtra.js';

let D = {};

export function registerComposerMenusDeps(nextDeps) {
    D = nextDeps;
}

export async function openPostAccountMenu(container) {
    const menu = container.querySelector('.post-account-menu');
    const selector = container.querySelector('.post-account-selector');
    const form = container.querySelector('.post-form');
    if (!menu || !selector || !form) return;
    if (!menu.classList.contains('hidden')) {
        D.closePostAccountMenu(container);
        return;
    }

    menu.classList.remove('hidden');
    menu.innerHTML = '<div class="post-account-menu-loading"><span class="spinner" aria-label="' + t('composer.loading_accounts') + '"></span></div>';
    selector.setAttribute('aria-expanded', 'true');
    const outsideHandler = (event) => {
        if (!form.contains(event.target)) D.closePostAccountMenu(container);
    };
    container._postAccountMenuOutsideHandler = outsideHandler;
    document.addEventListener('pointerdown', outsideHandler, true);

    try {
        let accounts = getAccountList();
        if (accounts.length === 0) {
            accounts = await refreshAccountList();
            if (menu.classList.contains('hidden')) return;
        }
        if (accounts.length === 0 && getCurrentUser()) {
            accounts = [getCurrentUser()];
        }
        const selectedId = D.getPostingAccountId(container);
        if (accounts.length === 0) {
            menu.innerHTML = `<p class="post-account-menu-empty">${t('post.no_accounts_available')}</p>`;
            return;
        }

        menu.innerHTML = '';
        accounts.forEach((account) => {
            const accountId = Number(account.id);
            if (!Number.isInteger(accountId) || accountId <= 0) return;
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'post-account-menu-item';
            item.classList.toggle('active', accountId === selectedId);
            item.setAttribute('aria-pressed', String(accountId === selectedId));
            item.innerHTML = `
                <img ${userAvatarAttributes(account)} alt="" class="post-account-menu-icon">
                <span class="post-account-menu-user">
                    <strong>${getEmoji(escapeHTML(account.name || t('composer.account_unknown')))}</strong>
                    <small>${escapeHTML(getUserDisplayId(account))}</small>
                </span>
                ${account.is_imposter ? `<span class="settings-session-current">${t('post.imposter_badge')}</span>` : ''}
                ${accountId === selectedId ? `<span class="post-menu-check" aria-hidden="true">${ICONS.check}</span>` : ''}
            `;
            item.addEventListener('click', () => {
                D.setPostingAccount(container, account);
                D.closePostAccountMenu(container);
            });
            menu.appendChild(item);
        });
    } catch (error) {
        if (!menu.classList.contains('hidden')) {
            menu.innerHTML = `<p class="post-account-menu-empty">${t('post.accounts_load_failed')}</p>`;
        }
    }
}

export function renderPostScheduleMenu(container) {
    const menu = container?.querySelector('.post-schedule-menu');
    if (!menu) return;
    const now = new Date();
    const defaultAbsolute = new Date(Math.ceil((now.getTime() + 10 * 60 * 1000) / 60000) * 60000);
    const localAbsolute = new Date(defaultAbsolute.getTime() - defaultAbsolute.getTimezoneOffset() * 60000)
        .toISOString().slice(0, 16);
    const currentSchedule = container?._scheduledAt
        ? formatScheduledTimestamp(container._scheduledAt)
        : null;
    menu.innerHTML = `
        <div class="post-schedule-header">
            <div class="post-schedule-heading">
                <span class="post-schedule-heading-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="5" width="18" height="16" rx="2"></rect>
                        <path d="M7 2v6m10-6v6M3 10h18"></path>
                        <path d="M12 13v4l3 1"></path>
                    </svg>
                </span>
                <span>
                    <strong>${t('composer.schedule')}</strong>
                    <small>${t('post.schedule_hint')}</small>
                </span>
            </div>
            ${currentSchedule ? `<div class="post-schedule-current">${t('post.schedule_set')} <strong>${escapeHTML(currentSchedule)}</strong></div>` : ''}
        </div>

        <div class="post-schedule-tabs" role="tablist" aria-label="${t('post.schedule_method_label')}">
            <button type="button" class="active" data-schedule-mode="relative" role="tab" aria-selected="true">${t('post.schedule_relative')}</button>
            <button type="button" data-schedule-mode="absolute" role="tab" aria-selected="false">${t('post.schedule_absolute')}</button>
        </div>

        <div class="post-schedule-panel" data-schedule-panel="relative">
            <label class="post-schedule-field">
                <span class="post-schedule-field-label">${t('post.schedule_until')}</span>
                <span class="post-schedule-relative-control">
                    <input type="number" min="1" step="1" value="10" data-schedule-relative-value>
                    <select data-schedule-relative-unit>
                        <option value="minute">${t('post.schedule_unit_minute')}</option>
                        <option value="hour">${t('post.schedule_unit_hour')}</option>
                        <option value="day">${t('post.schedule_unit_day')}</option>
                    </select>
                </span>
            </label>
        </div>
        <div class="post-schedule-panel hidden" data-schedule-panel="absolute">
            <label class="post-schedule-field">
                <span class="post-schedule-field-label">${t('post.schedule_datetime')}</span>
                <input type="datetime-local" value="${localAbsolute}" data-schedule-absolute>
            </label>
        </div>
        <div class="post-schedule-actions">
            <button type="button" class="post-schedule-clear">${t('post.schedule_clear')}</button>
            <button type="button" class="post-schedule-apply">${t('post.schedule_apply')}</button>
        </div>`;

    let mode = 'relative';
    const setMode = (nextMode) => {
        mode = nextMode === 'absolute' ? 'absolute' : 'relative';
        menu.querySelectorAll('[data-schedule-mode]').forEach((button) => {
            const selected = button.dataset.scheduleMode === mode;
            button.classList.toggle('active', selected);
            button.setAttribute('aria-selected', String(selected));
        });
        menu.querySelectorAll('[data-schedule-panel]').forEach((panel) => {
            panel.classList.toggle('hidden', panel.dataset.schedulePanel !== mode);
        });
    };
    menu.querySelectorAll('[data-schedule-mode]').forEach((button) => {
        button.addEventListener('click', () => setMode(button.dataset.scheduleMode));
    });
    menu.querySelector('.post-schedule-clear')?.addEventListener('click', () => {
        container._scheduledAt = null;
        D.updatePostScheduleButton(container);
        D.closePostScheduleMenu(container);
    });
    menu.querySelector('.post-schedule-apply')?.addEventListener('click', () => {
        let targetTime = null;
        if (mode === 'absolute') {
            const value = menu.querySelector('[data-schedule-absolute]')?.value;
            targetTime = value ? new Date(value).getTime() : NaN;
        } else {
            const amount = Number(menu.querySelector('[data-schedule-relative-value]')?.value);
            const unit = menu.querySelector('[data-schedule-relative-unit]')?.value || 'minute';
            const unitMs = unit === 'day' ? 86400000 : unit === 'hour' ? 3600000 : 60000;
            targetTime = Date.now() + amount * unitMs;
        }
        if (!Number.isFinite(targetTime) || targetTime <= Date.now()) {
            showAppAlert(t('post.schedule_future_required'));
            return;
        }
        container._scheduledAt = new Date(targetTime).toISOString();
        D.updatePostScheduleButton(container);
        D.closePostScheduleMenu(container);
    });
}

export async function togglePostScheduleMenu(container) {
    await loadStylesheets('postSchedule').catch(console.error);
    const menu = container?.querySelector('.post-schedule-menu');
    const button = container?.querySelector('.post-schedule-button');
    if (!menu || !button) return;
    D.closePostGroupMenu(container);
    D.closePostReplyControlMenu(container);
    D.closePostMaskMenu(container);
    D.closePostAccountMenu(container);
    D.closePostAttachPill(container);
    const willOpen = menu.classList.contains('hidden');
    if (!willOpen) {
        D.closePostScheduleMenu(container);
        return;
    }
    renderPostScheduleMenu(container);
    menu.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'true');
    positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
    const handler = (event) => {
        if (menu.contains(event.target) || button.contains(event.target)) return;
        D.closePostScheduleMenu(container);
    };
    container._postScheduleOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

export function renderPostReplyControlMenu(container) {
    const menu = container?.querySelector('.post-reply-control-menu');
    if (!menu) return;
    const current = D.getPostingReplyControl(container);
    menu.innerHTML = REPLY_CONTROL_OPTIONS.map((opt) => {
        const selected = opt.id === current;
        return `<button type="button" class="post-reply-control-menu-item ${selected ? 'active' : ''}" data-reply-control="${opt.id}" aria-pressed="${String(selected)}">
            <span class="post-reply-control-menu-icon" aria-hidden="true">${opt.icon}</span>
            <span class="post-reply-control-menu-copy">
                <strong>${escapeHTML(opt.title)}</strong>
                <small>${escapeHTML(opt.description)}</small>
            </span>
            ${selected ? `<span class="post-menu-check" aria-hidden="true">${ICONS.check}</span>` : ''}
        </button>`;
    }).join('');
    menu.querySelectorAll('[data-reply-control]').forEach((item) => item.addEventListener('click', () => {
        const control = item.dataset.replyControl;
        D.setPostingReplyControl(container, control);
        D.closePostReplyControlMenu(container);
    }));
}

export function renderPostMaskMenu(container) {
    const menu = container?.querySelector('.post-mask-menu');
    if (!menu) return;
    const active = container.querySelector('.post-mask-button')?.classList.contains('active') || false;
    menu.innerHTML = `
        <div class="post-mask-menu-row">
            <span class="post-mask-menu-label">${t('composer.mask')}</span>
            <label class="nui-toggle">
                <input type="checkbox" class="nui-toggle-input post-mask-toggle" role="switch" ${active ? 'checked' : ''}>
                <span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span>
            </label>
        </div>
        <input type="text" class="post-mask-reason-input" maxlength="100" placeholder="${t('composer.mask_reason')}" value="${escapeHTML(D.getMaskReason(container))}" ${active ? '' : 'disabled'}>
    `;
    const toggle = menu.querySelector('.post-mask-toggle');
    const input = menu.querySelector('.post-mask-reason-input');
    toggle?.addEventListener('change', () => {
        D.setPostMaskActive(container, toggle.checked);
        if (input) {
            input.disabled = !toggle.checked;
            if (toggle.checked) input.focus();
        }
    });
    input?.addEventListener('input', () => {
        container._maskReason = input.value;
    });
}

export function togglePostMaskMenu(container) {
    const menu = container?.querySelector('.post-mask-menu');
    const button = container?.querySelector('.post-mask-button');
    if (!menu || !button) return;
    D.closePostGroupMenu(container);
    D.closePostReplyControlMenu(container);
    D.closePostAccountMenu(container);
    D.closePostAttachPill(container);
    const willOpen = menu.classList.contains('hidden');
    if (willOpen) {
        renderPostMaskMenu(container);
        menu.classList.remove('hidden');
        button.setAttribute('aria-expanded', 'true');
        D.bindPostMaskMenuOutsideHandler(container);
        positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        window.requestAnimationFrame(() => {
            positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        });
    } else {
        D.closePostMaskMenu(container);
    }
}

export function togglePostReplyControlMenu(container) {
    const menu = container?.querySelector('.post-reply-control-menu');
    const button = container?.querySelector('.post-reply-control-button');
    if (!menu || !button) return;
    D.closePostGroupMenu(container);
    D.closePostMaskMenu(container);
    D.closePostAccountMenu(container);
    D.closePostAttachPill(container);
    const willOpen = menu.classList.contains('hidden');
    if (willOpen) {
        renderPostReplyControlMenu(container);
        menu.classList.remove('hidden');
        button.setAttribute('aria-expanded', 'true');
        D.bindPostReplyControlMenuOutsideHandler(container);
        positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        window.requestAnimationFrame(() => {
            positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        });
    } else {
        D.closePostReplyControlMenu(container);
    }
}

function renderNyaitterPostMenuIcon() {
    return '<picture class="post-group-menu-icon post-group-menu-nyaitter-logo"><source srcset="logo.webp" type="image/webp"><img src="logo.png" srcset="nyaitter-logo-final-192.png 1x, logo.png 2x" alt="" width="22" height="22"></picture>';
}

export function renderPostGroupMenu(container, groups) {
    const menu = container?.querySelector('.post-group-menu');
    if (!menu) return;
    const nyaitterItem = `<button type="button" class="post-group-menu-item ${!D.getPostingGroup(container) ? 'active' : ''}" data-group-id="" aria-pressed="${String(!D.getPostingGroup(container))}">${renderNyaitterPostMenuIcon()}<span class="post-group-menu-copy"><strong>Nyaitter</strong><small>${t('post.group_menu_normal')}</small></span>${!D.getPostingGroup(container) ? `<span class="post-menu-check" aria-hidden="true">${ICONS.check}</span>` : ''}</button>`;
    const groupItems = groups.map((group) => {
        const selected = String(group.id) === String(D.getPostingGroup(container)?.id);
        return `<button type="button" class="post-group-menu-item ${selected ? 'active' : ''}" data-group-id="${escapeHTML(String(group.id))}" aria-pressed="${String(selected)}">${D.renderPostGroupMenuIcon(group)}<span class="post-group-menu-copy"><strong>${escapeHTML(group.name || t('post.group_untitled'))}</strong><small>${t('post.group_menu_group_post')}</small></span>${selected ? `<span class="post-menu-check" aria-hidden="true">${ICONS.check}</span>` : ''}</button>`;
    }).join('');
    menu.innerHTML = `${nyaitterItem}${groupItems || `<p class="post-group-menu-empty">${t('post.no_groups_joined')}</p>`}`;
    menu.querySelectorAll('[data-group-id]').forEach((item) => item.addEventListener('click', async () => {
        try {
            container._timelinePostingDestinationVersion = Number(container._timelinePostingDestinationVersion || 0) + 1;
            const groupId = item.dataset.groupId;
            if (groupId) await D.applyPostGroupSelection(container, groupId);
            else D.setPostingGroup(container, null);
            D.closePostGroupMenu(container);
        } catch (error) {
            showAppAlert(error.message || t('post.group_select_failed'));
        }
    }));
}

export async function openPostGroupMenu(container) {
    const menu = container?.querySelector('.post-group-menu');
    const button = container?.querySelector('.post-group-button');
    if (!menu || !button || container?._postGroupLocked) return;
    if (!menu.classList.contains('hidden')) {
        D.closePostGroupMenu(container);
        return;
    }
    D.closePostReplyControlMenu(container);
    D.closePostMaskMenu(container);
    D.closePostAccountMenu(container);
    D.closePostAttachPill(container);
    const postingAccountVersion = Number(container._postingAccountVersion || 0);
    menu.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'true');
    D.bindPostGroupMenuOutsideHandler(container);
    menu.innerHTML = '<div class="post-group-menu-loading"><div class="spinner"></div></div>';
    positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
    try {
        const groups = await D.getPostingAccountGroups(container);
        if (container._postingAccountVersion !== postingAccountVersion || menu.classList.contains('hidden')) return;
        container._postingAccountGroups = groups;
        renderPostGroupMenu(container, groups);
        positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        window.requestAnimationFrame(() => {
            positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
        });
    } catch (_) {
        if (container._postingAccountVersion === postingAccountVersion) {
            menu.innerHTML = `<p class="post-group-menu-empty">${t('post.groups_load_failed')}</p>`;
            positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
            window.requestAnimationFrame(() => {
                positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
            });
        }
    }
}

let attachSettingsPopover = null;
let attachSettingsDismiss = null;

export function closeAttachSettings() {
    attachSettingsPopover?.remove();
    attachSettingsPopover = null;
    if (attachSettingsDismiss) {
        document.removeEventListener('pointerdown', attachSettingsDismiss, true);
        document.removeEventListener('keydown', attachSettingsDismiss, true);
        attachSettingsDismiss = null;
    }
}

window.addEventListener('hashchange', () => closeAttachSettings());

// アタッチメントの設定を、押して直接開く。本文中のものもトレイのものも同じ形にする。
// マスク切替はファイルのアタッチメントだけにあり、onToggleMask がある場合だけ出す。
// 編集は投票のトレイ表示だけにあり、onEdit がある場合だけ出す。
export function openAttachSettings(anchor, { masked, onToggleMask, onEdit, onRemove, alt, onAltChange }) {
    closeAttachSettings();
    const popover = document.createElement('div');
    popover.className = 'attach-settings-popover';
    if (onAltChange) {
        const label = document.createElement('label');
        label.className = 'attach-settings-alt';
        label.textContent = t('composer.image_alt');
        const input = document.createElement('textarea');
        input.maxLength = 1000;
        input.rows = 2;
        input.placeholder = t('composer.image_alt_placeholder');
        input.value = alt || '';
        input.addEventListener('input', () => onAltChange(input.value));
        label.append(input);
        popover.append(label);
    }
    if (typeof onToggleMask === 'function') {
        const maskButton = document.createElement('button');
        maskButton.type = 'button';
        maskButton.className = `attach-settings-item attach-settings-mask${masked ? ' active' : ''}`;
        maskButton.setAttribute('aria-pressed', String(Boolean(masked)));
        const maskIcon = document.createElement('span');
        maskIcon.className = 'attach-settings-icon';
        maskIcon.innerHTML = ICONS.eyeOff;
        const maskLabel = document.createElement('span');
        maskLabel.textContent = t('composer.mask');
        maskButton.append(maskIcon, maskLabel);
        maskButton.addEventListener('click', () => {
            closeAttachSettings();
            onToggleMask();
        });
        popover.appendChild(maskButton);
    }
    if (typeof onEdit === 'function') {
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'attach-settings-item attach-settings-edit';
        const editIcon = document.createElement('span');
        editIcon.className = 'attach-settings-icon';
        editIcon.innerHTML = ICONS.edit;
        const editLabel = document.createElement('span');
        editLabel.textContent = t('post.edit');
        editButton.append(editIcon, editLabel);
        editButton.addEventListener('click', () => {
            closeAttachSettings();
            onEdit();
        });
        popover.appendChild(editButton);
    }
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'attach-settings-item attach-settings-remove';
    const removeIcon = document.createElement('span');
    removeIcon.className = 'attach-settings-icon';
    removeIcon.innerHTML = ICONS.trash;
    const removeLabel = document.createElement('span');
    removeLabel.textContent = t('post.delete');
    removeButton.append(removeIcon, removeLabel);
    removeButton.addEventListener('click', () => {
        closeAttachSettings();
        onRemove();
    });
    popover.append(removeButton);
    document.body.appendChild(popover);
    const rect = anchor.getBoundingClientRect();
    popover.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - popover.offsetWidth - 8))}px`;
    const below = rect.bottom + 8;
    popover.style.top = below + popover.offsetHeight <= window.innerHeight
        ? `${below}px`
        : `${Math.max(8, rect.top - popover.offsetHeight - 8)}px`;
    attachSettingsPopover = popover;
    attachSettingsDismiss = (event) => {
        if (event.type === 'keydown' && event.key !== 'Escape') return;
        if (event.type === 'pointerdown' && popover.contains(event.target)) return;
        closeAttachSettings();
    };
    document.addEventListener('pointerdown', attachSettingsDismiss, true);
    document.addEventListener('keydown', attachSettingsDismiss, true);
}
