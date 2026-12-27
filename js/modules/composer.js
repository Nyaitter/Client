import { readComposerPostOptions } from './composerPostOptions.js';
import { loadStylesheets } from './stylesheets.js';
import { isTimelineReadOnly } from './offlineTimeline.js';
import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import { getCurrentUser, getServerClientLimits } from '../state.js';
import { emoji_picker_create } from './format.js';
import { countEffectiveCharacters } from './nyarkdown.js';
import { setUserAvatarSource } from '../utils/userAvatar.js';
import {
    escapeHTML,
    formatScheduledTimestamp,
    getGroupIconUrl,
} from '../utils/helpers.js';
import { applyServerInputLimits, normalizeClientInputRange } from '../utils/inputLimits.js';
import { positionElementRelativeToAnchor } from '../utils/anchorPosition.js';
import {
    closePostModal,
    deleteFilesViaEdgeFunction,
    finalizePostSizes,
    markNotificationsReadForPost,
    renderPost,
    renderPostGroupMenuIcon,
    setActionCountAnimated,
    uploadFileViaEdgeFunction,
} from './posts.js';
import {
    MARKDOWN_ATTACH_DND_TYPE,
    attachMarkdownContentEditor,
    cancelMarkdownAttachDrop,
    commitMarkdownAttachDrop,
    getMarkdownEditorValue,
    insertMarkdownEditorBlockText,
    insertMarkdownEditorText,
    loadMarkdownEditor,
    markdownEditorModule,
    previewMarkdownAttachDrop,
    setMarkdownEditorAttachDropHandler,
    setMarkdownEditorAttachmentProvider,
    setMarkdownEditorValue,
    setupMarkdownEditorPreviewButton,
} from './markdownEditorShim.js';
import { getComposerFiles } from './composerFiles.js';
import { REPLY_CONTROL_OPTIONS } from './replyControlOptions.js';
import { setupHashtagSuggest } from './hashtagSuggest.js';
import { getJoinedGroups } from './joinedGroups.js';

function getPostingAccountId(container) {
    const selectedId = Number(container?.dataset.postAsUserId);
    if (Number.isInteger(selectedId) && selectedId > 0) return selectedId;
    return Number(getCurrentUser()?.id) || null;
}

function closePostAccountMenu(container) {
    const menu = container.querySelector('.post-account-menu');
    if (!menu) return;
    menu.classList.add('hidden');
    menu.innerHTML = '';
    container.querySelector('.post-account-selector')?.setAttribute('aria-expanded', 'false');
    if (container._postAccountMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postAccountMenuOutsideHandler, true);
        delete container._postAccountMenuOutsideHandler;
    }
}

function setPostingAccount(container, account) {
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
        if (container._composerDraftInitialized && isComposerDraftTarget(container)) {
            // 切り替え前の内容は前のアカウントの下書きへ残し、新しいアカウントの下書きを復元する。
            clearTimeout(container._composerDraftTimer);
            if (Number.isInteger(previousAccountId) && previousAccountId > 0) {
                const snapshot = composerDraftSnapshot(container);
                void saveComposerDraft(container, previousAccountId, snapshot)
                    .then(() => restoreComposerDraft(container, { clearWhenMissing: true }));
            } else {
                void restoreComposerDraft(container, { clearWhenMissing: true });
            }
        }
    }
}

let composerMenusModule = null;
let composerMenusPromise = null;
let attachSettingsGeneration = 0;
function loadComposerMenus() {
    if (!composerMenusPromise) {
        composerMenusPromise = import('./composerMenus.js').then(
            (module) => {
                module.registerComposerMenusDeps({
                    closePostAccountMenu,
                    getPostingAccountId,
                    setPostingAccount,
                    closePostScheduleMenu,
                    updatePostScheduleButton,
                    closePostGroupMenu,
                    closePostReplyControlMenu,
                    closePostMaskMenu,
                    closePostAttachPill,
                    bindPostMaskMenuOutsideHandler,
                    bindPostReplyControlMenuOutsideHandler,
                    bindPostGroupMenuOutsideHandler,
                    getPostingReplyControl,
                    setPostingReplyControl,
                    getMaskReason,
                    setPostMaskActive,
                    getPostingGroup,
                    setPostingGroup,
                    getPostingAccountGroups,
                    applyPostGroupSelection,
                    renderPostGroupMenuIcon,
                });
                composerMenusModule = module;
                return module;
            },
            (error) => {
                composerMenusPromise = null;
                throw error;
            },
        );
    }
    return composerMenusPromise;
}

function openPostAccountMenu(container) {
    if (composerMenusModule) return composerMenusModule.openPostAccountMenu(container);
    return loadComposerMenus().then(
        (module) => module.openPostAccountMenu(container),
        (error) => console.error(error),
    );
}

function togglePostScheduleMenu(container) {
    if (composerMenusModule) {
        composerMenusModule.togglePostScheduleMenu(container);
        return;
    }
    void loadComposerMenus().then(
        (module) => module.togglePostScheduleMenu(container),
        (error) => console.error(error),
    );
}

function togglePostMaskMenu(container) {
    if (composerMenusModule) {
        composerMenusModule.togglePostMaskMenu(container);
        return;
    }
    void loadComposerMenus().then(
        (module) => module.togglePostMaskMenu(container),
        (error) => console.error(error),
    );
}

export function togglePostReplyControlMenu(container) {
    if (composerMenusModule) {
        composerMenusModule.togglePostReplyControlMenu(container);
        return;
    }
    void loadComposerMenus().then(
        (module) => module.togglePostReplyControlMenu(container),
        (error) => console.error(error),
    );
}

function renderPostGroupMenu(container, groups) {
    if (composerMenusModule) {
        composerMenusModule.renderPostGroupMenu(container, groups);
        return;
    }
    void loadComposerMenus().then(
        (module) => module.renderPostGroupMenu(container, groups),
        (error) => console.error(error),
    );
}

function openPostGroupMenu(container) {
    if (composerMenusModule) return composerMenusModule.openPostGroupMenu(container);
    return loadComposerMenus().then(
        (module) => module.openPostGroupMenu(container),
        (error) => console.error(error),
    );
}

export function closeAttachSettings() {
    attachSettingsGeneration += 1;
    composerMenusModule?.closeAttachSettings();
}

export function openAttachSettings(anchor, options) {
    if (composerMenusModule) {
        composerMenusModule.openAttachSettings(anchor, options);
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

function closePostScheduleMenu(container) {
    const menu = container?.querySelector('.post-schedule-menu');
    const button = container?.querySelector('.post-schedule-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postScheduleOutsideHandler) {
        document.removeEventListener('pointerdown', container._postScheduleOutsideHandler, true);
        container._postScheduleOutsideHandler = null;
    }
}

function updatePostScheduleButton(container) {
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
}

// ポストボタンのアウトラインに制限に対する使用割合を示し、
// 残りが1割以下になったらボタンの文字列を残り文字数へ変える。
function applyPostLimitIndicator(button, editor, defaultLabel, isArticle = false) {
    if (!button) return;
    const range = normalizeClientInputRange(getServerClientLimits()?.input?.post_content_length);
    const max = isArticle ? 20000 : range?.max;
    if (!max) return;
    const content = editor ? getMarkdownEditorValue(editor) : '';
    const used = isArticle ? [...content.trim()].length : countEffectiveCharacters(content);
    const remaining = max - used;
    button.style.setProperty(
        '--post-limit-progress',
        String(Math.min(1, Math.max(0, used / max))),
    );
    button.classList.toggle('post-limit-over', remaining < 0);
    if (button.disabled) return;
    button.textContent = remaining <= max / 10
        ? String(remaining)
        : defaultLabel;
}

function updatePostLimitIndicator(container) {
    const isArticle = readComposerPostOptions(container).isArticle;
    if (container && (container.dataset.articleComposer === 'true') !== isArticle) {
        container.dataset.articleComposer = String(isArticle);
        applyServerInputLimits(container.querySelector('#post-content'));
    }
    applyPostLimitIndicator(
        container?.querySelector('#post-submit-button'),
        container?.querySelector('#post-content'),
        container?._scheduledAt ? t('composer.schedule') : t('composer.submit'),
        isArticle,
    );
}

export function updateEditPostLimitIndicator(container) {
    applyPostLimitIndicator(
        container?.querySelector('#update-post-button'),
        container?.querySelector('#edit-post-textarea'),
        t('common.save'),
    );
}

export function updatePostToolsOverflow(container) {
    if (!container) return;
    const actions = container.querySelector('.post-form-actions');
    const toolsRow = container.querySelector('.post-form-tools-row');
    const submitRow = container.querySelector('.post-form-submit-row');
    if (!actions || !toolsRow || !submitRow) return;

    const visibleToolButtons = Array.from(toolsRow.querySelectorAll('button:not(.hidden)'));
    let toolsRequiredWidth = 0;
    visibleToolButtons.forEach((btn) => {
        const w = Math.max(btn.getBoundingClientRect?.().width || btn.offsetWidth || 0, 36);
        toolsRequiredWidth += w + 6;
    });

    const submitBtn = submitRow.querySelector('#post-submit-button, #update-post-button');
    const submitRequiredWidth = Math.max(submitBtn?.getBoundingClientRect?.().width || submitBtn?.offsetWidth || 0, 72) + 8;
    const totalRequired = toolsRequiredWidth + submitRequiredWidth;

    const availableWidth = actions.clientWidth || container.clientWidth || 0;

    if (availableWidth > 0) {
        if (availableWidth < totalRequired) {
            actions.classList.add('post-form-stacked');
        } else if (availableWidth >= totalRequired + 10) {
            actions.classList.remove('post-form-stacked');
        }
    }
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
}

function closePostReplyControlMenu(container) {
    const menu = container?.querySelector('.post-reply-control-menu');
    const button = container?.querySelector('.post-reply-control-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postReplyControlMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postReplyControlMenuOutsideHandler, true);
        container._postReplyControlMenuOutsideHandler = null;
    }
}

function bindPostReplyControlMenuOutsideHandler(container) {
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

function setPostMaskActive(container, active) {
    const button = container?.querySelector('.post-mask-button');
    if (!button) return;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
}

function closePostMaskMenu(container) {
    const menu = container?.querySelector('.post-mask-menu');
    const button = container?.querySelector('.post-mask-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postMaskMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postMaskMenuOutsideHandler, true);
        container._postMaskMenuOutsideHandler = null;
    }
}

function bindPostMaskMenuOutsideHandler(container) {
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

function getPostingGroup(container) {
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
    const tools = container.querySelector('.post-form-tools-row');
    const rightGroup = tools?.querySelector('.post-tools-right-group');
    // 右寄せツール群は常にひとまとまりとして扱い、右寄せのままにする。
    rightGroup?.classList.add('post-tools-right-start');
    updatePostToolsOverflow(container);
}

function closePostGroupMenu(container) {
    const menu = container?.querySelector('.post-group-menu');
    const button = container?.querySelector('.post-group-button');
    menu?.classList.add('hidden');
    button?.setAttribute('aria-expanded', 'false');
    if (container?._postGroupMenuOutsideHandler) {
        document.removeEventListener('pointerdown', container._postGroupMenuOutsideHandler, true);
        container._postGroupMenuOutsideHandler = null;
    }
}

function bindPostGroupMenuOutsideHandler(container) {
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

async function getPostingAccountGroups(container) {
    const data = await getJoinedGroups();
    return Array.isArray(data?.groups) ? data.groups : [];
}

export async function applyPostGroupSelection(container, groupId, { timelineSyncVersion = null, postingAccountVersion = null } = {}) {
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
    if (timelineSyncVersion != null && container?._timelinePostingDestinationVersion !== timelineSyncVersion) return;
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
                positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
            }
        }
    } catch (_) {
        const menu = container.querySelector('.post-group-menu');
        if (container._postingAccountVersion === postingAccountVersion && menu && !menu.classList.contains('hidden')) {
            menu.innerHTML = `<p class="post-group-menu-empty">${t('post.groups_load_failed')}</p>`;
            const button = container.querySelector('.post-group-button');
            if (button) {
                positionElementRelativeToAnchor(menu, button, { placement: 'top-start', gap: 6, useFixed: true });
            }
        }
    }
}

export function syncPostFormDestinationWithTimeline(container, groupId = null, groupName = '') {
    if (!container || container._postGroupLocked) return;
    const timelineSyncVersion = Number(container._timelinePostingDestinationVersion || 0) + 1;
    container._timelinePostingDestinationVersion = timelineSyncVersion;
    if (!groupId) {
        setPostingGroup(container, null);
        return;
    }

    const postingAccountVersion = Number(container._postingAccountVersion || 0);
    setPostingGroup(container, {
        id: String(groupId),
        name: groupName || t('nav.groups'),
        canAnnounce: false,
    });
    void applyPostGroupSelection(container, groupId, { timelineSyncVersion, postingAccountVersion }).catch(() => {
        if (
            container._postingAccountVersion === postingAccountVersion
            && container._timelinePostingDestinationVersion === timelineSyncVersion
        ) {
            setPostingGroup(container, null);
        }
    });
}

let pollModalModule = null;
let pollModalPromise = null;
function loadPollModal() {
    if (!pollModalPromise) {
        void loadComposerAttach().catch(() => {});
        pollModalPromise = Promise.all([import('./pollModal.js'), loadStylesheets('poll')]).then(
            ([module]) => {
                module.registerPollModalDeps({
                    generateComposerAttachmentId,
                    renderPollAttachmentPreviews,
                });
                pollModalModule = module;
                return module;
            },
            (error) => {
                pollModalPromise = null;
                throw error;
            },
        );
    }
    return pollModalPromise;
}

export function openCreatePollModal(...args) {
    if (pollModalModule) {
        pollModalModule.openCreatePollModal(...args);
        return;
    }
    void loadPollModal().then(
        (module) => module.openCreatePollModal(...args),
        (error) => console.error(error),
    );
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
let composerAttachModule = null;
let composerAttachPromise = null;
export function loadComposerAttach() {
    if (!composerAttachPromise) {
        composerAttachPromise = import('./composerAttach.js').then(
            (module) => {
                module.registerComposerAttachDeps({
                    MARKDOWN_ATTACH_DND_TYPE,
                    cancelMarkdownAttachDrop,
                    closeAttachSettings,
                    commitMarkdownAttachDrop,
                    deleteFilesViaEdgeFunction,
                    generateComposerAttachmentId,
                    getMarkdownEditorValue,
                    insertMarkdownEditorBlockText,
                    isFileKeyInPostDrafts,
                    loadMarkdownEditor,
                    openAttachSettings,
                    openCreatePollModal,
                    previewMarkdownAttachDrop,
                    scheduleComposerDraftSave,
                    setMarkdownEditorAttachDropHandler,
                    setMarkdownEditorAttachmentProvider,
                    setMarkdownEditorValue,
                    uploadFileViaEdgeFunction,
                });
                composerAttachModule = module;
                return module;
            },
            (error) => {
                composerAttachPromise = null;
                throw error;
            },
        );
    }
    return composerAttachPromise;
}

function setupComposerAttach(container, editor) {
    if (composerAttachModule) {
        composerAttachModule.setupComposerAttach(container, editor);
        return;
    }
    void loadComposerAttach().then(
        (module) => module.setupComposerAttach(container, editor),
        (error) => console.error(error),
    );
}

export async function handleFileSelection(event, container) {
    const module = await loadComposerAttach();
    return module.handleFileSelection(event, container);
}

export function renderPollAttachmentPreviews(container) {
    if (composerAttachModule) {
        composerAttachModule.renderPollAttachmentPreviews(container);
        return;
    }
    void loadComposerAttach().then(
        (module) => module.renderPollAttachmentPreviews(container),
        (error) => console.error(error),
    );
}

function renderSelectedFilePreviews(container) {
    if (composerAttachModule) {
        composerAttachModule.renderSelectedFilePreviews(container);
        return;
    }
    void loadComposerAttach().then(
        (module) => module.renderSelectedFilePreviews(container),
        (error) => console.error(error),
    );
}

async function ensureFileAttachKey(file, asUserId) {
    const module = await loadComposerAttach();
    return module.ensureFileAttachKey(file, asUserId);
}

function revokeFilePreviewUrl(file) {
    if (composerAttachModule) {
        composerAttachModule.revokeFilePreviewUrl(file);
        return;
    }
    if (file?._previewUrl) {
        URL.revokeObjectURL(file._previewUrl);
        file._previewUrl = null;
    }
}

function closePostAttachPill(container) {
    if (container) container._attachPillHoverOpened = false;
    if (container?._postAttachPillOutsideHandler) {
        document.removeEventListener('pointerdown', container._postAttachPillOutsideHandler, true);
        container._postAttachPillOutsideHandler = null;
    }
    const pill = container?.querySelector('.post-attach-pill');
    if (!pill) return;
    pill.classList.remove('expanded');
    const reveal = pill.querySelector('.post-attach-pill-reveal');
    if (reveal) reveal.style.width = '0px';
    pill.querySelector('.attachment-button')?.setAttribute('aria-expanded', 'false');
    const pollButton = pill.querySelector('.post-poll-button');
    if (pollButton) pollButton.tabIndex = -1;
}

function expandPostAttachPill(container) {
    const pill = container?.querySelector('.post-attach-pill');
    if (!pill || pill.classList.contains('expanded')) return;
    closePostGroupMenu(container);
    closePostReplyControlMenu(container);
    closePostMaskMenu(container);
    closePostScheduleMenu(container);
    closePostAccountMenu(container);
    pill.classList.add('expanded');
    const reveal = pill.querySelector('.post-attach-pill-reveal');
    const pollButton = pill.querySelector('.post-poll-button');
    if (reveal) reveal.style.width = `${pill.offsetWidth + (pollButton?.offsetWidth || 0)}px`;
    pill.querySelector('.attachment-button')?.setAttribute('aria-expanded', 'true');
    if (pollButton) pollButton.tabIndex = 0;
    if (!container._postAttachPillOutsideHandler) {
        const handler = (event) => {
            if (pill.contains(event.target)) return;
            closePostAttachPill(container);
        };
        container._postAttachPillOutsideHandler = handler;
        document.addEventListener('pointerdown', handler, true);
    }
}

function setupPostAttachPillHover(container) {
    const pill = container?.querySelector('.post-attach-pill');
    if (!pill) return;
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    let closeTimer = null;
    pill.addEventListener('pointerenter', (event) => {
        if (event.pointerType === 'touch') return;
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        if (!pill.classList.contains('expanded')) {
            expandPostAttachPill(container);
            container._attachPillHoverOpened = true;
        }
    });
    pill.addEventListener('pointerleave', (event) => {
        if (event.pointerType === 'touch') return;
        if (!container._attachPillHoverOpened) return;
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
            closeTimer = null;
            closePostAttachPill(container);
        }, 300);
    });
}

export function attachPostFormListeners(container, onPostSuccess = null) {
    const currentUser = getCurrentUser();
    if (currentUser) setPostingAccount(container, currentUser);
    container.querySelector('.post-account-selector')?.addEventListener('click', () => {
        void openPostAccountMenu(container);
    });
    container.querySelector('.attachment-button')?.addEventListener('click', () => {
        const pill = container.querySelector('.post-attach-pill');
        if (pill && !pill.classList.contains('expanded')) {
            expandPostAttachPill(container);
            return;
        }
        if (pill && container._attachPillHoverOpened) {
            container._attachPillHoverOpened = false;
            return;
        }
        closePostAttachPill(container);
        container.querySelector('#file-input')?.click();
    });
    container.querySelector('.post-poll-button')?.addEventListener('click', () => {
        closePostAttachPill(container);
        openCreatePollModal(container);
    });
    setupPostAttachPillHover(container);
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
    container.querySelector('.post-options')?.addEventListener('input', () => {
        const { isArticle } = readComposerPostOptions(container);
        container.querySelector('.post-article-title').hidden = !isArticle;
        updatePostLimitIndicator(container);
        scheduleComposerDraftSave(container);
    });
    setupPostToolsOverflowObserver(container);
    container.querySelector('#post-submit-button')?.addEventListener('pointerdown', () => {
        preloadComposerSubmit();
    });
    container.querySelector('#post-submit-button')?.addEventListener('click', () => {
        void handlePostSubmit(container, onPostSuccess);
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
        const draftTarget = isComposerDraftTarget(container);
        const bindEditorEvents = (target) => {
            target.addEventListener('keydown', handleCtrlEnter);
            target.addEventListener('paste', handleEditorPaste);
            target.addEventListener('input', () => updatePostLimitIndicator(container));
            if (draftTarget) {
                target.addEventListener('input', () => scheduleComposerDraftSave(container));
            }
        };
        bindEditorEvents(editor);
        setupHashtagSuggest(container);
        updatePostLimitIndicator(container);
        if (draftTarget) {
            if (!container._composerPagehideHooked) {
                container._composerPagehideHooked = true;
                window.addEventListener('pagehide', () => {
                    void saveComposerDraft(container);
                });
            }
            container._composerDraftInitialized = true;
            void restoreComposerDraft(container).then(() => updatePostLimitIndicator(container));
        }
        // The textarea works as a plain textarea until the editor module
        // arrives; conversion replaces it, so events are bound again to the
        // converted element and focus is restored when the user is in it.
        let editorSetupPromise = null;
        let editorWantsFocus = false;
        ensureMarkdownEditor = () => {
            if (!editorSetupPromise) {
                editorSetupPromise = Promise.all([loadMarkdownEditor(), loadComposerAttach().catch(() => null)]).then(() => {
                    if (!editor.isConnected) return;
                    const hadFocus = editorWantsFocus
                        && (document.activeElement === editor || document.activeElement === document.body);
                    const attached = attachMarkdownContentEditor(editor) || editor;
                    if (attached !== editor) bindEditorEvents(attached);
                    setupMarkdownEditorPreviewButton(container, attached);
                    setupComposerAttach(container, attached);
                    updatePostLimitIndicator(container);
                    if (hadFocus) attached.focus();
                });
            }
            return editorSetupPromise;
        };
        if (!markdownEditorModule) {
            // モジュール到着まではプレーンな textarea として見せる。
            // 付けないと文字とプレースホルダが透明なままになる。
            editor.closest('.markdown-textarea-editor')?.classList.add('is-plain-textarea');
            editor.addEventListener('focus', () => {
                editorWantsFocus = true;
                preloadComposerSubmit();
                void ensureMarkdownEditor();
            });
            editor.addEventListener('pointerdown', () => {
                editorWantsFocus = true;
                preloadComposerSubmit();
                void ensureMarkdownEditor();
            });
            // 一覧の表示と競合しないよう、読み込みは手が空いてから始める。
            // 投稿欄への操作が先なら、その時点で読み込む。
            const loadWhenIdle = () => {
                if (editor.isConnected) void ensureMarkdownEditor();
            };
            if (typeof window.requestIdleCallback === 'function') {
                window.requestIdleCallback(loadWhenIdle, { timeout: 2000 });
            } else {
                window.setTimeout(loadWhenIdle, 1000);
            }
        } else {
            void ensureMarkdownEditor();
        }
    }

    const emojiButton = container.querySelector('.emoji-pic-button');
    if (emojiButton) {
        let pickerInstance = null;
        let pickerLoading = false;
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

// --- 新規投稿の下書き ---
// 作成中の内容をアカウントごとにローカルへ残し、画面を離れて戻っても復元できるようにする。
// 対象は新規投稿のコンポーザーだけ。返信や引用のモーダルと投稿の編集は対象外。
const COMPOSER_DRAFT_KEY_PREFIX = 'nyaitter-composer-draft:';

function composerDraftKey(accountId) {
    return `${COMPOSER_DRAFT_KEY_PREFIX}${accountId}`;
}

function isComposerDraftTarget(container) {
    if (!container || container.closest('.modal-overlay')) return false;
    if (!container.classList.contains('post-form-container')) return false;
    return Boolean(container.querySelector('#post-content'));
}

// 下書きの保存と復元は、入力や下書き操作が起きてから読み込む。
let composerDraftsModule = null;
let composerDraftsPromise = null;
function loadComposerDrafts() {
    if (!composerDraftsPromise) {
        composerDraftsPromise = Promise.all([
            import('./composerDrafts.js'),
            loadComposerAttach().catch(() => null),
        ]).then(
            ([module]) => {
                module.registerComposerDraftsDeps({
                    getPostingAccountId,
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
                    closePostAttachPill,
                    isComposerDraftTarget,
                    composerDraftKey,
                    readPostDrafts,
                    postDraftsKey,
                    clearComposerDraft,
                    hasComposerDraftInput,
                });
                composerDraftsModule = module;
                return module;
            },
            (error) => {
                composerDraftsPromise = null;
                throw error;
            },
        );
    }
    return composerDraftsPromise;
}

function scheduleComposerDraftSave(container) {
    if (composerDraftsModule) {
        composerDraftsModule.scheduleComposerDraftSave(container);
        return;
    }
    if (!isComposerDraftTarget(container)) return;
    if (isTimelineReadOnly(container)) {
        void saveComposerDraft(container);
        return;
    }
    clearTimeout(container._composerDraftTimer);
    container._composerDraftTimer = setTimeout(() => {
        void loadComposerDrafts()
            .then((module) => module.saveComposerDraft(container))
            .catch(() => {});
    }, 300);
}

function composerDraftSnapshot(container) {
    return composerDraftsModule ? composerDraftsModule.composerDraftSnapshot(container) : null;
}

function saveComposerDraft(container, accountId = getPostingAccountId(container), snapshot = null) {
    if (composerDraftsModule) {
        return composerDraftsModule.saveComposerDraft(container, accountId, snapshot);
    }
    return loadComposerDrafts()
        .then((module) => module.saveComposerDraft(container, accountId, snapshot))
        .catch(() => {});
}

async function restoreComposerDraft(container, { clearWhenMissing = false } = {}) {
    if (!composerDraftsModule && !clearWhenMissing) {
        if (!isComposerDraftTarget(container)) return;
        const accountId = getPostingAccountId(container);
        if (!accountId) return;
        let hasDraft = false;
        try {
            hasDraft = localStorage.getItem(composerDraftKey(accountId)) !== null;
        } catch (_) {}
        if (!hasDraft) return;
    }
    const module = await loadComposerDrafts().catch(() => null);
    if (module) await module.restoreComposerDraft(container, { clearWhenMissing });
}

function readComposerDraftStorage(container, accountId) {
    if (!isComposerDraftTarget(container)) return null;
    return localStorage.getItem(composerDraftKey(accountId));
}

function clearComposerDraft(container, expected) {
    if (!isComposerDraftTarget(container)) return;
    const accountId = getPostingAccountId(container);
    if (!accountId) return;
    clearTimeout(container._composerDraftTimer);
    if (expected !== undefined && readComposerDraftStorage(container, accountId) !== expected) return;
    localStorage.removeItem(composerDraftKey(accountId));
}

// --- 下書きの一覧 ---
// 投稿ボタンの右クリックか長押しで、作成中の内容を下書きとして残す。
// 空のときの同じ操作では、残した下書きの一覧から選んで戻せる。
const POST_DRAFTS_KEY_PREFIX = 'nyaitter-composer-drafts:';

function postDraftsKey(accountId) {
    return `${POST_DRAFTS_KEY_PREFIX}${accountId}`;
}

function readPostDrafts(accountId) {
    try {
        const parsed = JSON.parse(localStorage.getItem(postDraftsKey(accountId)) || 'null');
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((draft) => draft && typeof draft.id === 'string' && draft.id);
    } catch (_) {
        return [];
    }
}

// 下書きが参照している添付は、コンポーザー側の片付けで消さない。
function isFileKeyInPostDrafts(key, accountId) {
    if (!key || !accountId) return false;
    return readPostDrafts(accountId).some((draft) => (draft.files || []).some((file) => file.key === key));
}

function hasComposerDraftInput(container) {
    const editor = container?.querySelector('#post-content');
    return Boolean(editor && getMarkdownEditorValue(editor))
        || getComposerFiles(container).length > 0
        || (container?._attachedPolls || []).length > 0;
}

export function closeComposerDrafts(container) {
    return composerDraftsModule?.closePostDraftsMenu(container) ?? false;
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

function generateComposerAttachmentId(container) {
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
}

export function handlePostAnnouncement(container) {
    const button = container.querySelector('.post-announcement-button');
    if (!button) return;
    button.classList.toggle('active');
    button.setAttribute('aria-pressed', String(button.classList.contains('active')));
}

let composerSubmitPromise = null;
function loadComposerSubmit() {
    if (!composerSubmitPromise) {
        composerSubmitPromise = Promise.all([
            import('./composerSubmit.js'),
            loadComposerAttach().catch(() => null),
        ]).then(
            ([module]) => {
                module.registerComposerSubmitDeps({
                    clearComposerDraft,
                    closeAttachSettings,
                    closeComposerDrafts,
                    closePostMaskMenu,
                    closePostModal,
                    deleteFilesViaEdgeFunction,
                    ensureFileAttachKey,
                    finalizePostSizes,
                    getMarkdownEditorValue,
                    getMaskReason,
                    getPostingAccountId,
                    getPostingGroup,
                    getPostingReplyControl,
                    isFileKeyInPostDrafts,
                    markNotificationsReadForPost,
                    readComposerDraftStorage,
                    renderPost,
                    revokeFilePreviewUrl,
                    scheduleComposerDraftSave,
                    setActionCountAnimated,
                    setMarkdownEditorValue,
                    setPostMaskActive,
                    setPostingGroup,
                    setPostingReplyControl,
                    updatePostLimitIndicator,
                    updatePostScheduleButton,
                });
                return module;
            },
            (error) => {
                composerSubmitPromise = null;
                throw error;
            },
        );
    }
    return composerSubmitPromise;
}

export function preloadComposerSubmit() {
    void loadComposerSubmit().catch(() => {});
}

export async function handlePostSubmit(...args) {
    const module = await loadComposerSubmit();
    return module.handlePostSubmit(...args);
}

export async function handleSimpleRepost(...args) {
    const module = await loadComposerSubmit();
    return module.handleSimpleRepost(...args);
}
