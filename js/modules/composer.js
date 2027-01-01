import { lazyModule, lazyAction, dispatchLazy } from '../utils/lazyModule.js';
import { serializePostUrlAttachments, serializeUrlAttachments } from '../utils/urlAttachment.js';
import { t } from './i18n.js';
import { getCurrentUser, getServerClientLimits } from '../state.js';
import { emoji_picker_create } from './format.js';
import { countEffectiveCharacters } from './nyarkdown.js';
import { setUserAvatarSource } from '../utils/userAvatar.js';
import { formatScheduledTimestamp, showAppAlert } from '../utils/helpers.js';
import { normalizeClientInputRange } from '../utils/inputLimits.js';
import { positionElementRelativeToAnchor, trackAnchoredElement, clearAnchoredElementPosition } from '../utils/anchorPosition.js';
import {
    attachMarkdownContentEditor,
    getMarkdownEditorValue,
    insertMarkdownEditorText,
    loadMarkdownEditor,
    setMarkdownEditorValue,
    setupMarkdownEditorPreviewButton,
} from './markdownEditorShim.js';
import { getComposerFiles } from './composerFiles.js';
import { REPLY_CONTROL_OPTIONS } from './replyControlOptions.js';
import { getActiveScreenContext } from '../screenManager.js';
import { getJoinedGroups } from './joinedGroups.js';
import { postDraftsKey, readPostDrafts } from './postDraftStorage.js';
import * as composerDrafts from './composerDrafts.js';

export function getPostingAccountId(container) {
    const selectedId = Number(container?.dataset.postAsUserId);
    if (Number.isInteger(selectedId) && selectedId > 0) return selectedId;
    return Number(getCurrentUser()?.id) || null;
}

export function positionPostOptionsMenu(menu, button, margin = 8, signal = null) {
    if (!menu || !button || menu.classList.contains('hidden')) return;
    positionElementRelativeToAnchor(menu, button, {
        placement: 'bottom-end',
        margin,
        useFixed: true,
        useVisualViewport: true,
        avoidAnchor: true,
        signal,
    });
}

const postMenuPositions = new WeakMap();
function stopPostMenuPosition(menu) {
    if (!menu) return;
    postMenuPositions.get(menu)?.abort();
    postMenuPositions.delete(menu);
}

export function trackPostOptionMenu(menu, button, margin = 8) {
    stopPostMenuPosition(menu);
    const controller = new AbortController();
    const { signal } = controller;
    postMenuPositions.set(menu, controller);
    const position = () => {
        if (!menu.isConnected || menu.classList.contains('hidden')) {
            stopPostMenuPosition(menu);
            return;
        }
        positionPostOptionsMenu(menu, button, margin, signal);
    };
    trackAnchoredElement(position, signal, { defer: true, ignoreScrollWithin: menu, anchor: button });
    if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(position);
        observer.observe(menu);
        observer.observe(button);
        signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    }
    getActiveScreenContext()?.signal.addEventListener('abort', () => stopPostMenuPosition(menu), { once: true, signal });
}

export function closePostAccountMenu(container) {
    const menu = container.querySelector('.post-account-menu');
    stopPostMenuPosition(menu);
    if (!menu) return;
    menu.classList.add('hidden');
    menu.innerHTML = '';
    container.querySelector('.post-account-selector')?.setAttribute('aria-expanded', 'false');
    if (container._postAccountMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postAccountMenuOutsideHandler, true);
        delete container._postAccountMenuOutsideHandler;
    }
}

export function setPostingAccount(container, account) {
    const accountId = Number(account?.id);
    if (!Number.isInteger(accountId) || accountId <= 0) return;
    const previousAccountId = Number(container?.dataset.postAsUserId);
    const accountChanged = !Number.isInteger(previousAccountId) || previousAccountId !== accountId;
    container.dataset.postAsUserId = String(accountId);
    container._postingAccount = account;
    const selector = container.querySelector('.post-account-selector');
    const icon = selector?.querySelector('.user-icon');
    if (icon) {
        setUserAvatarSource(icon, account);
        icon.alt = t('composer.account_icon_alt', { name: account.name || t('composer.account_fallback') });
    }
    if (selector) {
        selector.title = t('post.posting_account', { name: account.name || t('composer.account_unknown') });
        selector.setAttribute('aria-label', selector.title);
    }
    const announcementButton = container.querySelector('.post-announcement-button');
    if (announcementButton && !getPostingGroup(container)) {
        announcementButton.hidden = !account.admin;
        announcementButton.classList.toggle('hidden', !account.admin);
        announcementButton.title = t('composer.announcement');
        announcementButton.setAttribute('aria-label', announcementButton.title);
    }
    if (accountChanged) {
        const postingAccountVersion = Number(container._postingAccountVersion || 0) + 1;
        container._postingAccountVersion = postingAccountVersion;
        void syncPostGroupDestinationsForPostingAccount(container, postingAccountVersion);
        if (container._autoDraftInitialized && Number.isInteger(previousAccountId) && previousAccountId > 0) {
            composerDrafts.switchAutomaticComposerAccount(container, previousAccountId);
        }
    }
}

let attachSettingsGeneration = 0;
const loadComposerMenus = lazyModule(() => import('./composerMenus.js'));

function openPostAccountMenu(container) {
    return dispatchLazy(loadComposerMenus, 'openPostAccountMenu', container);
}

function togglePostScheduleMenu(container) {
    void dispatchLazy(loadComposerMenus, 'togglePostScheduleMenu', container);
}

function togglePostMaskMenu(container) {
    void dispatchLazy(loadComposerMenus, 'togglePostMaskMenu', container);
}

export function togglePostReplyControlMenu(container) {
    void dispatchLazy(loadComposerMenus, 'togglePostReplyControlMenu', container);
}

function renderPostGroupMenu(container, groups) {
    void dispatchLazy(loadComposerMenus, 'renderPostGroupMenu', container, groups);
}

function openPostGroupMenu(container) {
    return dispatchLazy(loadComposerMenus, 'openPostGroupMenu', container);
}

export function closeAttachSettings() {
    attachSettingsGeneration += 1;
    loadComposerMenus.current?.closeAttachSettings();
}

export function openAttachSettings(anchor, options) {
    if (loadComposerMenus.current) {
        loadComposerMenus.current.openAttachSettings(anchor, options);
        return;
    }
    const generation = attachSettingsGeneration;
    void loadComposerMenus().then(
        (module) => {
            if (generation === attachSettingsGeneration) module.openAttachSettings(anchor, options);
        },
        (error) => console.error(error),
    );
}

export function closePostScheduleMenu(container) {
    const menu = container?.querySelector('.post-schedule-menu');
    const button = container?.querySelector('.post-schedule-button');
    if (menu?.hasAttribute('popover')) menu.hidePopover();
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    container?._postScheduleMenuController?.abort();
    if (container) container._postScheduleMenuController = null;
}

export function updatePostScheduleButton(container) {
    const button = container?.querySelector('.post-schedule-button');
    if (!button) return;
    const active = Boolean(container?._scheduledAt);
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    button.title = active
        ? t('post.scheduled_colon', { date: formatScheduledTimestamp(container._scheduledAt) })
        : t('composer.schedule');
    const submitButton = container?.querySelector('#post-submit-button');
    if (submitButton && !submitButton.disabled) {
        submitButton.textContent = active ? t('composer.schedule') : t('composer.submit');
    }
    updatePostLimitIndicator(container);
    scheduleComposerDraftSave(container);
}

// ポストボタンのアウトラインに制限に対する使用割合を示し、
// 残りが1割以下になったらボタンの文字列を残り文字数へ変える。
function applyPostLimitIndicator(button, editor, defaultLabel, isEdit = false) {
    if (!button) return;
    const range = normalizeClientInputRange(getServerClientLimits()?.input?.post_content_length);
    if (!range?.max) return;
    const content = editor ? getMarkdownEditorValue(editor).trim() : '';
    const serialized = isEdit
        ? (editor?.dataset.explicitUrlAttachments === 'true' || content.includes('[attach=@url')
            ? serializeUrlAttachments(content) : content)
        : serializePostUrlAttachments(content);
    const used = countEffectiveCharacters(serialized);
    const remaining = range.max - used;
    const progress = String(Math.min(1, Math.max(0, used / range.max)));
    if (button.style.getPropertyValue('--post-limit-progress') !== progress) {
        button.style.setProperty('--post-limit-progress', progress);
    }
    button.classList.toggle('post-limit-over', remaining < 0);
    if (button.disabled) return;
    const label = remaining <= range.max / 10 ? String(remaining) : defaultLabel;
    if (button.textContent !== label) button.textContent = label;
}

export function updatePostLimitIndicator(container) {
    applyPostLimitIndicator(
        container?.querySelector('#post-submit-button'),
        container?.querySelector('#post-content'),
        container?._scheduledAt ? t('composer.schedule') : t('composer.submit'),
    );
}

export function updateEditPostLimitIndicator(container) {
    applyPostLimitIndicator(
        container?.querySelector('#update-post-button'),
        container?.querySelector('#edit-post-textarea'),
        t('common.save'),
        true,
    );
}

// The same edit-tool and publication-tool groups exist in every composer.
// Fullscreen changes only the placement of the publication group, not its
// contents or the live editor/controls.
export function updatePostToolsOverflow(container) {
    if (!container) return;
    const actions = container.querySelector('.post-form-actions');
    const toolsRow = container.querySelector('.post-form-tools-row');
    const options = container.querySelector('.post-composer-options');
    if (!actions || !toolsRow || !options) return;
    const form = actions.closest('.post-form');
    const close = form?.querySelector('.modal-close-btn');
    let header = form?.querySelector('.post-composer-header');
    const full = Boolean(close && container.closest('#post-modal') && window.matchMedia('(max-width: 544px)').matches);
    if (full !== Boolean(header)) {
        const focused = document.activeElement;
        const restoreFocus = options.contains(focused) || focused === close;
        closePostOptions(container);
        clearAnchoredElementPosition(options);
        if (full) {
            header = document.createElement('div');
            header.className = 'post-composer-header';
            form.prepend(header);
            header.append(close, options);
        } else {
            form.insertBefore(close, form.querySelector('.form-content'));
            toolsRow.append(options);
            header.remove();
        }
        if (restoreFocus) focused.focus({ preventScroll: true });
    }
    actions.classList.remove('post-form-stacked');
}

const postToolsOverflowContainers = new Set();
let postToolsResizeListenerBound = false;

function prunePostToolsOverflowContainers(except = null) {
    for (const container of [...postToolsOverflowContainers]) {
        if (container === except || container.isConnected) continue;
        container._postToolsResizeObserver?.disconnect();
        container._postToolsResizeObserver = null;
        postToolsOverflowContainers.delete(container);
    }
}

function schedulePostToolsOverflowUpdate(container) {
    if (container._postToolsUpdateScheduled) return;
    container._postToolsUpdateScheduled = true;
    window.requestAnimationFrame(() => {
        container._postToolsUpdateScheduled = false;
        updatePostToolsOverflow(container);
    });
}

function ensurePostToolsResizeListener() {
    if (postToolsResizeListenerBound) return;
    postToolsResizeListenerBound = true;
    window.addEventListener('resize', () => {
        prunePostToolsOverflowContainers();
        for (const container of postToolsOverflowContainers) {
            schedulePostToolsOverflowUpdate(container);
        }
    });
}

export function setupPostToolsOverflowObserver(container) {
    if (!container || container._postToolsResizeObserver) return;
    const actions = container.querySelector('.post-form-actions');
    if (!actions) return;
    prunePostToolsOverflowContainers(container);

    const runUpdate = () => {
        schedulePostToolsOverflowUpdate(container);
    };

    if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(() => {
            runUpdate();
        });
        observer.observe(actions);
        observer.observe(container);
        container._postToolsResizeObserver = observer;
    }

    postToolsOverflowContainers.add(container);
    ensurePostToolsResizeListener();
    setTimeout(runUpdate, 0);
    setTimeout(runUpdate, 50);
    setTimeout(runUpdate, 150);
}

export function getPostingReplyControl(container) {
    return container?._replyControl || 'everyone';
}

export function setPostingReplyControl(container, control = 'everyone') {
    if (!container) return;
    const normalized = ['everyone', 'following', 'mentioned'].includes(control) ? control : 'everyone';
    container._replyControl = normalized;
    const button = container.querySelector('.post-reply-control-button');
    const option = REPLY_CONTROL_OPTIONS.find((opt) => opt.id === normalized) || REPLY_CONTROL_OPTIONS[0];
    if (button) {
        button.title = option.buttonTitle;
        button.setAttribute('aria-label', option.buttonTitle);
        button.classList.toggle('active', normalized !== 'everyone');
    }
    scheduleComposerDraftSave(container);
}

export function closePostReplyControlMenu(container) {
    const menu = container?.querySelector('.post-reply-control-menu');
    stopPostMenuPosition(menu);
    const button = container?.querySelector('.post-reply-control-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postReplyControlMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postReplyControlMenuOutsideHandler, true);
        container._postReplyControlMenuOutsideHandler = null;
    }
}

export function bindPostReplyControlMenuOutsideHandler(container) {
    if (!container || container._postReplyControlMenuOutsideHandler) return;
    const handler = (event) => {
        if (!container.isConnected) {
            closePostReplyControlMenu(container);
            return;
        }
        const menu = container.querySelector('.post-reply-control-menu');
        const button = container.querySelector('.post-reply-control-button');
        if (!menu || menu.classList.contains('hidden') || menu.contains(event.target) || button?.contains(event.target)) return;
        closePostReplyControlMenu(container);
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    container._postReplyControlMenuOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

export function getMaskReason(container) {
    return typeof container?._maskReason === 'string' ? container._maskReason : '';
}

export function setPostMaskActive(container, active) {
    const button = container?.querySelector('.post-mask-button');
    if (!button) return;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    scheduleComposerDraftSave(container);
}

export function closePostMaskMenu(container) {
    const menu = container?.querySelector('.post-mask-menu');
    stopPostMenuPosition(menu);
    const button = container?.querySelector('.post-mask-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postMaskMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postMaskMenuOutsideHandler, true);
        container._postMaskMenuOutsideHandler = null;
    }
}

export function bindPostMaskMenuOutsideHandler(container) {
    if (!container || container._postMaskMenuOutsideHandler) return;
    const handler = (event) => {
        if (!container.isConnected) {
            closePostMaskMenu(container);
            return;
        }
        const menu = container.querySelector('.post-mask-menu');
        const button = container.querySelector('.post-mask-button');
        if (!menu || menu.classList.contains('hidden') || menu.contains(event.target) || button?.contains(event.target)) return;
        closePostMaskMenu(container);
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    container._postMaskMenuOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

export function getPostingGroup(container) {
    return container?._postingGroup || null;
}

export function setPostingGroup(container, group = null, { locked = false } = {}) {
    if (!container) return;
    container._postingGroup = group;
    container._postGroupLocked = locked;
    const destinationButton = container.querySelector('.post-group-button');
    const lockButton = container.querySelector('.post-lock-button');
    const announcementButton = container.querySelector('.post-announcement-button');
    const groupName = group?.name || 'Nyaitter';
    if (destinationButton) {
        destinationButton.disabled = locked;
        destinationButton.title = locked
            ? t('post.reply_group', { name: groupName })
            : t('post.posting_group', { name: groupName });
        destinationButton.setAttribute('aria-label', destinationButton.title);
        destinationButton.classList.toggle('active', Boolean(group));
    }
    if (lockButton) {
        lockButton.disabled = Boolean(group);
        lockButton.classList.toggle('hidden', Boolean(group));
        if (group) {
            lockButton.classList.remove('active');
            updatePostLockButton(lockButton);
        }
    }
    if (announcementButton) {
        const visible = group ? Boolean(group.canAnnounce) : Boolean(container?._postingAccount?.admin ?? getCurrentUser()?.admin);
        announcementButton.hidden = !visible;
        announcementButton.classList.toggle('hidden', !visible);
        announcementButton.title = group ? t('post.group_announcement') : t('composer.announcement');
        announcementButton.setAttribute('aria-label', announcementButton.title);
        announcementButton.classList.remove('active');
        announcementButton.setAttribute('aria-pressed', 'false');
    }
    scheduleComposerDraftSave(container);
}

export function closePostGroupMenu(container) {
    const menu = container?.querySelector('.post-group-menu');
    stopPostMenuPosition(menu);
    const button = container?.querySelector('.post-group-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postGroupMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postGroupMenuOutsideHandler, true);
        container._postGroupMenuOutsideHandler = null;
    }
}

export function bindPostGroupMenuOutsideHandler(container) {
    if (!container || container._postGroupMenuOutsideHandler) return;
    const handler = (event) => {
        if (!container.isConnected) {
            closePostGroupMenu(container);
            return;
        }
        const menu = container.querySelector('.post-group-menu');
        const button = container.querySelector('.post-group-button');
        if (!menu || menu.classList.contains('hidden') || menu.contains(event.target) || button?.contains(event.target)) return;
        closePostGroupMenu(container);
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    container._postGroupMenuOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

export async function getPostingAccountGroups(container) {
    const data = await getJoinedGroups();
    return Array.isArray(data?.groups) ? data.groups : [];
}

export async function applyPostGroupSelection(container, groupId, { postingAccountVersion = null } = {}) {
    const requestedAccountVersion = postingAccountVersion ?? Number(container?._postingAccountVersion || 0);
    const postingAccountId = getPostingAccountId(container);
    let data = null;
    let error = null;
    try {
        data = await globalThis.NyaitterClientInstance.groups.get(groupId, { postAsUserId: postingAccountId ?? undefined });
    } catch (e) {
        error = e;
    }
    if (error || !data?.group?.membership || data.group.membership.status !== 'active') {
        throw error || new Error(t('post.groups_check_failed'));
    }
    if (container?._postingAccountVersion !== requestedAccountVersion) return;
    const group = data.group;
    const role = (group.roles || []).find((candidate) => String(candidate.id) === String(group.membership.role_id));
    const permissions = role?.permissions || [];
    setPostingGroup(container, {
        id: group.id,
        name: group.name || t('nav.groups'),
        canAnnounce: Number(group.owner_id) === Number(getPostingAccountId(container))
            || permissions.includes('admin')
            || permissions.includes('announce'),
    }, { locked: Boolean(container?._postGroupLocked) });
}

async function syncPostGroupDestinationsForPostingAccount(container, postingAccountVersion) {
    if (!container || container._postGroupLocked) return;
    // 選択中のグループも開いているメニューもなければ、取得しても表示は
    // 変わらない。メニューを開く時点で改めて取得する。
    const menu = container.querySelector('.post-group-menu');
    if (!getPostingGroup(container) && (!menu || menu.classList.contains('hidden'))) return;
    try {
        const groups = await getPostingAccountGroups(container);
        if (container._postingAccountVersion !== postingAccountVersion) return;
        container._postingAccountGroups = groups;
        const selectedGroup = getPostingGroup(container);
        if (selectedGroup && !groups.some((group) => String(group.id) === String(selectedGroup.id))) {
            setPostingGroup(container, null);
        } else if (selectedGroup) {
            try {
                await applyPostGroupSelection(container, selectedGroup.id, { postingAccountVersion });
            } catch (_) {
                if (container._postingAccountVersion === postingAccountVersion) setPostingGroup(container, null);
            }
        }
        if (!container.querySelector('.post-group-menu')?.classList.contains('hidden')) {
            renderPostGroupMenu(container, groups);
            const button = container.querySelector('.post-group-button');
            const menu = container.querySelector('.post-group-menu');
            if (menu && button) {
                positionPostOptionsMenu(menu, button);
            }
        }
    } catch (_) {
        const menu = container.querySelector('.post-group-menu');
        if (container._postingAccountVersion === postingAccountVersion && menu && !menu.classList.contains('hidden')) {
            menu.innerHTML = `<p class="post-group-menu-empty">${t('post.groups_load_failed')}</p>`;
            const button = container.querySelector('.post-group-button');
            if (button) {
                positionPostOptionsMenu(menu, button);
            }
        }
    }
}

const loadPollModal = lazyModule(() => {
    void loadComposerAttach().catch(console.error);
    return import('./pollModal.js');
});

export function openCreatePollModal(...args) {
    void dispatchLazy(loadPollModal, 'openCreatePollModal', ...args);
}

export function handleCtrlEnter(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.ctrlKey && e.key === 'Enter') {
        e.target
            .closest('.post-form')
            ?.querySelector('button[id^="post-submit-button"]')
            ?.click();
    }
}

// 添付トレイと本文への挿入は、エディタの読み込みやファイルの選択、
// 下書きの復元など、添付を扱う操作が起きてから読み込む。
export const loadComposerAttach = lazyModule(() => import('./composerAttach.js'));

function setupComposerAttach(container, editor) {
    void dispatchLazy(loadComposerAttach, 'setupComposerAttach', container, editor);
}

export async function handleFileSelection(event, container) {
    const module = await loadComposerAttach();
    return module.handleFileSelection(event, container);
}

export function renderPollAttachmentPreviews(container) {
    void dispatchLazy(loadComposerAttach, 'renderPollAttachmentPreviews', container);
}

function renderSelectedFilePreviews(container) {
    void dispatchLazy(loadComposerAttach, 'renderSelectedFilePreviews', container);
}

export async function ensureFileAttachKey(file, asUserId) {
    const module = await loadComposerAttach();
    return module.ensureFileAttachKey(file, asUserId);
}

export function revokeFilePreviewUrl(file) {
    if (loadComposerAttach.current) {
        loadComposerAttach.current.revokeFilePreviewUrl(file);
        return;
    }
    if (file?._previewUrl) {
        URL.revokeObjectURL(file._previewUrl);
        file._previewUrl = null;
    }
}

function closePostOptionChildren(container, restoreFocus = false) {
    const button = container?.querySelector(':is(.post-group-button, .post-reply-control-button, .post-mask-button, .post-schedule-button)[aria-expanded="true"]');
    closePostGroupMenu(container);
    closePostReplyControlMenu(container);
    closePostMaskMenu(container);
    closePostScheduleMenu(container);
    if (restoreFocus) button?.focus({ preventScroll: true });
    return Boolean(button);
}

function closePostAttachmentExpansion(container, restoreFocus = false) {
    const menu = container?.querySelector('.post-attachment-expansion');
    const button = container?.querySelector('.attachment-button');
    if (!menu || menu.classList.contains('hidden')) return false;
    container._postAttachmentExpansionController?.abort();
    container._postAttachmentExpansionController = null;
    menu.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    button?.removeAttribute('data-expand-direction');
    if (restoreFocus) button?.focus({ preventScroll: true });
    return true;
}

export function closePostOptions(container) {
    closePostAttachmentExpansion(container);
    closePostOptionChildren(container);
    if (container) closePostAccountMenu(container);
}

export function setupPostOptions(container) {
    const form = container.querySelector('.post-form');
    form?.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
        if (closePostAttachmentExpansion(container, true) || closePostOptionChildren(container, true)) {
            event.preventDefault();
        } else if (!container.querySelector('.post-account-menu')?.classList.contains('hidden') && container.querySelector('.post-account-menu')) {
            closePostAccountMenu(container);
            container.querySelector('.post-account-selector')?.focus({ preventScroll: true });
            event.preventDefault();
        }
    });
}

function setupPostAttachmentExpansion(container) {
    const button = container.querySelector('.attachment-button');
    const reveal = container.querySelector('.post-attachment-expansion');
    const poll = reveal?.querySelector('.post-poll-button');
    if (!button || !poll) return;
    let hoverOpened = false;
    const isOpen = () => !reveal.classList.contains('hidden');
    const open = () => {
        hoverOpened = false;
        if (isOpen()) return;
        closePostOptionChildren(container);
        closePostAccountMenu(container);
        closeComposerDrafts(container);
        const controller = new AbortController();
        container._postAttachmentExpansionController = controller;
        const { signal } = controller;
        reveal.classList.remove('hidden');
        button.setAttribute('aria-expanded', 'true');
        const position = () => {
            if (signal.aborted) return;
            // Exactly one extra icon, contiguous with the original trigger.
            // The shared positioner measures both sides of the usable viewport.
            reveal.style.width = button.offsetWidth + 'px';
            reveal.style.height = button.offsetHeight + 'px';
            positionElementRelativeToAnchor(reveal, button, {
                placement: 'bottom-start', useFixed: true, useVisualViewport: true, avoidAnchor: true,
                matchAnchorSize: true, gap: 0, margin: 4, signal,
            });
            const direction = reveal.getBoundingClientRect().top < button.getBoundingClientRect().top ? 'up' : 'down';
            reveal.dataset.expandDirection = direction;
            button.dataset.expandDirection = direction;
        };
        trackAnchoredElement(position, signal, { defer: true, ignoreScrollWithin: reveal, anchor: button });
        requestAnimationFrame(position);
        document.addEventListener('pointerdown', event => {
            if (!button.contains(event.target) && !reveal.contains(event.target)) closePostAttachmentExpansion(container);
        }, { capture: true, signal });
        getActiveScreenContext()?.signal.addEventListener('abort', () => closePostAttachmentExpansion(container), { once: true, signal });
    };
    button.addEventListener('click', () => {
        if (!isOpen()) {
            open();
            return;
        }
        if (hoverOpened) {
            hoverOpened = false;
            return;
        }
        closePostAttachmentExpansion(container, true);
        container.querySelector('#file-input')?.click();
    });
    // Mouse users can reveal the extra tool by hovering; touch and keyboard
    // use the same first-activation/second-activation behavior.
    const hover = window.matchMedia('(hover: hover) and (pointer: fine)');
    button.addEventListener('pointerenter', event => {
        if (hover.matches && event.pointerType !== 'touch' && !isOpen()) {
            open();
            hoverOpened = true;
        }
    });
    const leave = event => {
        if (!hover.matches || event.pointerType === 'touch' || !hoverOpened) return;
        const next = event.relatedTarget;
        if (!button.contains(next) && !reveal.contains(next) && document.activeElement !== poll) closePostAttachmentExpansion(container);
    };
    button.addEventListener('pointerleave', leave);
    reveal.addEventListener('pointerleave', leave);
    button.addEventListener('keydown', event => {
        if ((event.key === 'Tab' && !event.shiftKey && isOpen()) || ['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault();
            open();
            poll.focus({ preventScroll: true });
        }
    });
    poll.addEventListener('keydown', event => {
        if (['ArrowUp', 'ArrowDown'].includes(event.key) || (event.key === 'Tab' && event.shiftKey)) {
            event.preventDefault();
            button.focus({ preventScroll: true });
        }
    });
    poll.addEventListener('click', () => {
        closePostAttachmentExpansion(container, true);
        openCreatePollModal(container);
    });
}

export function attachPostFormListeners(container, onPostSuccess = null, onPostConfirmed = null) {
    initializeComposerDrafts();
    const currentUser = getCurrentUser();
    if (currentUser) setPostingAccount(container, currentUser);
    container.querySelector('.post-account-selector')?.addEventListener('click', () => {
        void openPostAccountMenu(container);
    });
    setupPostOptions(container);
    setupPostAttachmentExpansion(container);
    container.querySelector('#file-input')?.addEventListener('change', (e) => {
        handleFileSelection(e, container);
    });
    container.querySelector('.post-mask-button')?.addEventListener('click', () => {
        handlePostMask(container);
    });
    container.querySelector('.post-lock-button')?.addEventListener('click', () => {
        handlePostLock(container);
    });
    container.querySelector('.post-announcement-button')?.addEventListener('click', () => {
        handlePostAnnouncement(container);
    });
    container.querySelector('.post-group-button')?.addEventListener('click', () => {
        void openPostGroupMenu(container);
    });
    container.querySelector('.post-reply-control-button')?.addEventListener('click', () => {
        togglePostReplyControlMenu(container);
    });
    container.querySelector('.post-schedule-button')?.addEventListener('click', () => {
        togglePostScheduleMenu(container);
    });
    container.querySelector('#post-submit-button')?.addEventListener('pointerdown', () => {
        preloadComposerSubmit();
    });
    container.querySelector('#post-submit-button')?.addEventListener('click', () => {
        void handlePostSubmit(container, onPostSuccess, onPostConfirmed);
    });
    setupPostDraftButton(container);

    const editor = container.querySelector('#post-content');
    let ensureMarkdownEditor = null;
    if (editor) {
        const handleEditorPaste = (event) => {
            const clipboardFiles = [];
            const items = Array.from(event.clipboardData?.items || []);
            items.forEach((item, index) => {
                if (item.kind !== 'file') return;
                const file = item.getAsFile();
                if (!file) return;
                if (file.name) {
                    clipboardFiles.push(file);
                    return;
                }
                const extension = item.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin';
                clipboardFiles.push(new File(
                    [file],
                    `pasted-file-${Date.now()}-${index}.${extension}`,
                    { type: item.type },
                ));
            });
            if (clipboardFiles.length === 0) {
                Array.from(event.clipboardData?.files || []).forEach((file, index) => {
                    if (!file.name) {
                        const extension = file.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin';
                        clipboardFiles.push(new File(
                            [file],
                            `pasted-file-${Date.now()}-${index}.${extension}`,
                            { type: file.type },
                        ));
                        return;
                    }
                    clipboardFiles.push(file);
                });
            }

            if (clipboardFiles.length > 0) {
                void handleFileSelection(
                    { target: { files: clipboardFiles } },
                    container,
                );
            }
        };
        const bindEditorEvents = (target) => {
            target.addEventListener('keydown', handleCtrlEnter);
            target.addEventListener('paste', handleEditorPaste);
            target.addEventListener('input', () => updatePostLimitIndicator(container));
        };
        bindEditorEvents(editor);
        if (container._ordinaryComposer) {
            container.addEventListener('input', () => scheduleComposerDraftSave(container));
        }
        let hashtagSuggestLoading = false;
        const ensureHashtagSuggest = () => {
            if (hashtagSuggestLoading) return;
            hashtagSuggestLoading = true;
            void import('./hashtagSuggest.js').then(
                (module) => module.setupHashtagSuggest(container),
                (error) => {
                    hashtagSuggestLoading = false;
                    console.error(error);
                },
            );
        };
        container.addEventListener('focusin', ensureHashtagSuggest, { once: true });
        container.addEventListener('pointerdown', ensureHashtagSuggest, { once: true });
        container.addEventListener('input', ensureHashtagSuggest, { once: true });
        if (document.activeElement === editor) ensureHashtagSuggest();
        updatePostLimitIndicator(container);
        // The textarea works as a plain textarea until the editor module
        // arrives; conversion replaces it, so events are bound again to the
        // converted element and focus is restored when the user is in it.
        let editorSetupPromise = null;
        ensureMarkdownEditor = () => {
            if (!editorSetupPromise) {
                editorSetupPromise = Promise.all([loadMarkdownEditor(), loadComposerAttach().catch(() => null)]).then(async () => {
                    // Do not replace the native composition range while the
                    // optional rich-editor bundle arrives.
                    if (editor._earlyCompositionFinished) await editor._earlyCompositionFinished;
                    if (!editor.isConnected || editor.closest('[inert]')) return;
                    const hadFocus = document.activeElement === editor;
                    const attached = attachMarkdownContentEditor(editor) || editor;
                    if (attached !== editor) {
                        bindEditorEvents(attached);
                        if (hadFocus && document.activeElement === document.body) attached.focus({ preventScroll: true });
                    }
                    setupMarkdownEditorPreviewButton(container, attached);
                    updatePostToolsOverflow(container);
                    setupComposerAttach(container, attached);
                    updatePostLimitIndicator(container);
                    if (container._ordinaryComposer && !container._autoDraftInitialized) {
                        const restored = await composerDrafts.restoreAutomaticComposerDraft(container);
                        if (!container.isConnected || container.closest('[inert]')) return;
                        container._autoDraftInitialized = true;
                        if (restored && container._resumePendingDraftUpload) {
                            container._resumePendingDraftUpload = false;
                            scheduleComposerDraftSave(container,{immediate:true});
                        }
                        if (!restored && hasComposerDraftInput(container)) {
                            container._draftWorkingExpected = null;
                            scheduleComposerDraftSave(container,{immediate:true});
                        }
                    }
                });
            }
            return editorSetupPromise;
        };
        if (!loadMarkdownEditor.current) {
            // モジュール到着まではプレーンな textarea として見せる。
            // 付けないと文字とプレースホルダが透明なままになる。
            if (editor instanceof HTMLTextAreaElement) editor.closest('.markdown-textarea-editor')?.classList.add('is-plain-textarea');
            editor.addEventListener('focus', () => {
                preloadComposerSubmit();
                void ensureMarkdownEditor();
            });
            editor.addEventListener('pointerdown', () => {
                preloadComposerSubmit();
                void ensureMarkdownEditor();
            });
            editor.addEventListener('input', () => {
                void ensureMarkdownEditor();
            });
            // リスナー登録より先にフォーカスされていた場合も、そのまま編集を始められるようにする。
            if (document.activeElement === editor) {
                void ensureMarkdownEditor();
            }
        } else {
            void ensureMarkdownEditor();
        }
    }

    const emojiButton = container.querySelector('.emoji-pic-button');
    if (emojiButton) {
        let pickerInstance = null;
        let pickerLoading = false;
        emojiButton.addEventListener('pointerdown', event => {
            if (document.activeElement === container.querySelector('#post-content')) event.preventDefault();
        });
        emojiButton.addEventListener('click', async (event) => {
            event.stopPropagation();
            const existingPicker = container.querySelector('#emoji-picker');
            if (existingPicker && !existingPicker.classList.contains('hidden')) {
                existingPicker.classList.add('hidden');
                return;
            }
            if (existingPicker && pickerInstance) {
                existingPicker.classList.remove('hidden');
                return;
            }
            if (pickerLoading) return;
            pickerLoading = true;
            try {
                pickerInstance = await emoji_picker_create({
                    triggerButton: emojiButton,
                    onEmojiSelect: (value) => {
                        const targetEditor = container.querySelector('#post-content');
                        if (targetEditor && value) {
                            insertMarkdownEditorText(targetEditor, value);
                        }
                        container.querySelector('#emoji-picker')?.classList.add('hidden');
                    },
                    onClickOutside: () => {
                        container.querySelector('#emoji-picker')?.classList.add('hidden');
                    },
                });
                const pickerPlaceholder = container.querySelector('#emoji-picker');
                if (pickerPlaceholder) {
                    pickerPlaceholder.replaceWith(pickerInstance);
                    pickerInstance.classList.remove('hidden');
                } else {
                    container.querySelector('.post-form-actions')?.appendChild(pickerInstance);
                }
            } catch (error) {
                console.error('絵文字ピッカーの初期化に失敗しました:', error);
            } finally {
                pickerLoading = false;
            }
        });
    }
    return ensureMarkdownEditor;
}

// One draft module for both compose surfaces and both lifecycles.
function initializeComposerDrafts() {
    composerDrafts.registerComposerDraftsDeps({
        getCurrentUser,
        getPostingAccountId,
        captureDraftSettings,
        restoreDraftSettings,
        getMarkdownEditorValue,
        setMarkdownEditorValue,
        renderSelectedFilePreviews,
        updatePostLimitIndicator,
        ensureFileAttachKey,
        createAttachmentId,
        revokeFilePreviewUrl,
        closePostGroupMenu,
        closePostReplyControlMenu,
        closePostMaskMenu,
        closePostAccountMenu,
        closePostScheduleMenu,
        readPostDrafts,
        postDraftsKey,
        hasComposerDraftInput,
    });
}
const loadComposerDrafts = lazyModule(async () => {
    await loadComposerAttach().catch(console.error);
    return composerDrafts;
});
export function scheduleComposerDraftSave(container,{immediate=false}={}) {
    if (!container?._autoDraftInitialized) {
        if (!immediate || !container?._ordinaryComposer || !hasComposerDraftInput(container)) return null;
        // An input made before the cloud GET completes is a distinct working
        // revision, not permission to replace the remote one.
        container._draftWorkingExpected = null;
        container._autoDraftInitialized = true;
    }
    return composerDrafts.saveAutomaticComposerDraft(container,{immediate});
}
export function saveAutomaticDraftBeforeSubmit(container) {
    return scheduleComposerDraftSave(container,{immediate:true});
}
export function clearSubmittedAutomaticDraft(container,submission) {
    composerDrafts.clearSubmittedAutomaticDraft(container,submission);
}
export function promoteQuickAutomaticDraft(container) {
    return composerDrafts.promoteQuickAutomaticComposerDraft(container);
}
function captureDraftSettings(container) {
    const active = selector => Boolean(container.querySelector(selector)?.classList.contains('active'));
    const group = getPostingGroup(container);
    return {
        lock:active('.post-lock-button'),mask:active('.post-mask-button'),maskReason:getMaskReason(container),
        announcement:active('.post-announcement-button'),group:group ? {id:group.id,name:group.name} : null,
        replyControl:getPostingReplyControl(container),scheduledAt:container._scheduledAt || null,
    };
}
async function restoreDraftSettings(container,settings) {
    // Preserve destination ID even when membership lookup fails. Never
    // silently send a restored group draft as public.
    setPostingGroup(container,settings.group?.id ? {...settings.group,canAnnounce:false} : null);
    const lock=container.querySelector('.post-lock-button');
    if(lock&&!settings.group){lock.classList.toggle('active',Boolean(settings.lock));updatePostLockButton(lock);}
    setPostMaskActive(container,Boolean(settings.mask));
    container._maskReason=typeof settings.maskReason==='string'?settings.maskReason:'';
    setPostingReplyControl(container,settings.replyControl);
    container._scheduledAt=settings.scheduledAt||null;
    updatePostScheduleButton(container);
    if(settings.group?.id)try{await applyPostGroupSelection(container,settings.group.id);}catch(_){}
    const announcement=container.querySelector('.post-announcement-button');
    if(announcement&&!announcement.hidden) {
        announcement.classList.toggle('active',Boolean(settings.announcement));
        announcement.setAttribute('aria-pressed',String(Boolean(settings.announcement)));
    }
}

// --- 下書きの一覧 ---
// 投稿ボタンの右クリックか長押しで、作成中の内容を下書きとして残す。
// 空のときの同じ操作では、残した下書きの一覧から選んで戻せる。
// 下書きが参照している添付は、コンポーザー側の片付けで消さない。
export function isFileKeyInPostDrafts(key, accountId) {
    if (!key || !accountId) return false;
    return composerDrafts.isReferencedDraftFile(key,accountId);
}

function hasComposerDraftInput(container) {
    const editor = container?.querySelector('#post-content');
    return Boolean(editor && getMarkdownEditorValue(editor))
        || getComposerFiles(container).length > 0
        || (container?._attachedPolls || []).length > 0;
}

export function closeComposerDrafts(container) {
    return loadComposerDrafts.current?.closePostDraftsMenu(container) ?? false;
}

function setupPostDraftButton(container) {
    const button = container?.querySelector('#post-submit-button');
    const menu = container?.querySelector('.post-drafts-menu');
    if (!button || !menu) return;
    button.setAttribute('aria-expanded', 'false');
    if (menu.id) button.setAttribute('aria-controls', menu.id);
    button.setAttribute('aria-keyshortcuts', 'Shift+F10');
    button.setAttribute('aria-description', `${t('composer.drafts')} / ${t('composer.draft_save')} (Shift+F10)`);

    let pending = false;
    const runAction = async (keyboard = false) => {
        if (pending || button.disabled) return;
        const accountId = getPostingAccountId(container);
        pending = true;
        try {
            const module = await loadComposerDrafts();
            if (!button.isConnected || button.closest('[inert]') || button.disabled
                || accountId !== getPostingAccountId(container)) return;
            closePostOptions(container);
            if (hasComposerDraftInput(container)) {
                module.closePostDraftsMenu(container);
                await module.savePostDraftFromComposer(container);
            } else {
                module.openPostDraftsMenu(container, { keyboard });
            }
        } catch (error) {
            console.error(error);
        } finally {
            pending = false;
        }
    };

    button.addEventListener('keydown', (event) => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        event.preventDefault();
        if (event.repeat) return;
        void runAction(true);
    });

    // 長押しと端末の contextmenu を同じ押下につき一度だけ扱う。
    let cancelPress = null;
    let held = false;
    button.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        if (held) return;
        if (cancelPress) {
            cancelPress();
            held = true;
        }
        void runAction();
    });
    button.addEventListener('pointerdown', (event) => {
        cancelPress?.();
        held = false;
        if (event.button !== 0 || event.isPrimary === false) return;
        const { pointerId, clientX, clientY } = event;
        const cleanup = () => {
            clearTimeout(timer);
            document.removeEventListener('pointermove', onMove, true);
            document.removeEventListener('pointerup', onUp, true);
            document.removeEventListener('pointercancel', onUp, true);
            cancelPress = null;
        };
        const onMove = (moveEvent) => {
            if (moveEvent.pointerId === pointerId && Math.hypot(moveEvent.clientX - clientX, moveEvent.clientY - clientY) > 10) cleanup();
        };
        const onUp = (upEvent) => {
            if (upEvent.pointerId === pointerId) cleanup();
        };
        const timer = setTimeout(() => {
            cleanup();
            held = true;
            void runAction();
        }, 380);
        cancelPress = cleanup;
        document.addEventListener('pointermove', onMove, true);
        document.addEventListener('pointerup', onUp, true);
        document.addEventListener('pointercancel', onUp, true);
    });
    // 長押しの指を離したときだけ投稿を止める。次のタップやキー操作は通す。
    button.addEventListener('click', (event) => {
        if (!held || event.detail === 0) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
}

// アタッチメントIDはポスト内で一意な短い文字列。ファイルと投票で共通の採番を使う。
export function createAttachmentId(usedIds = new Set()) {
    let id = '';
    do {
        id = `${Math.random().toString(36).slice(2, 8)}${Math.random().toString(36).slice(2, 6)}`;
    } while (!id || usedIds.has(id));
    usedIds.add(id);
    return id;
}

function composerUsedAttachmentIds(container) {
    const used = new Set();
    for (const file of getComposerFiles(container)) {
        if (file._attachId) used.add(file._attachId);
    }
    for (const poll of container?._attachedPolls || []) {
        if (poll.id) used.add(poll.id);
    }
    return used;
}

export function generateComposerAttachmentId(container) {
    return createAttachmentId(composerUsedAttachmentIds(container));
}

export function handlePostMask(container) {
    togglePostMaskMenu(container);
}

export function updatePostLockButton(button) {
    if (!button) return;
    const active = button.classList.contains('active');
    button.setAttribute('aria-pressed', String(active));
    const label = active ? t('composer.private') : t('group.visibility.open');
    button.title = label;
    button.setAttribute('aria-label', label);
}

export function handlePostLock(container) {
    const button = container.querySelector('.post-lock-button');
    if (!button) return;
    button.classList.toggle('active');
    updatePostLockButton(button);
    scheduleComposerDraftSave(container);
}

export function handlePostAnnouncement(container) {
    const button = container.querySelector('.post-announcement-button');
    if (!button) return;
    button.classList.toggle('active');
    button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    scheduleComposerDraftSave(container);
}

const loadComposerSubmit = lazyModule(async () => {
    const [module] = await Promise.all([
        import('./composerSubmit.js'),
        loadComposerAttach().catch(console.error),
    ]);
    return module;
});

export function preloadComposerSubmit() {
    void loadComposerSubmit().catch(() => {});
}

export const handlePostSubmit = lazyAction(loadComposerSubmit, 'handlePostSubmit');

export const handleSimpleRepost = lazyAction(loadComposerSubmit, 'handleSimpleRepost');
