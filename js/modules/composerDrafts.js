import { positionElementRelativeToAnchor, trackAnchoredElement } from '../utils/anchorPosition.js';
import { getUrlAttachments } from '../utils/urlAttachment.js';
import { t } from './i18n.js';
import { getActiveScreenContext } from '../screenManager.js';
import { escapeHTML, showAppAlert, showToast } from '../utils/helpers.js';
import { getComposerFiles, setComposerFiles } from './composerFiles.js';
import { findAttachReferences, createAttachElementRegex, resolveStandaloneTagName } from './nyarkdown.js';

let D = {};

export function registerComposerDraftsDeps(nextDeps) {
    D = nextDeps;
}

const latestDraftSelections = new WeakMap();

function composerDraftSnapshot(container) {
    const editor = container.querySelector('#post-content');
    return {
        content: editor ? D.getMarkdownEditorValue(editor) : '',
        files: [...getComposerFiles(container)],
        polls: (container._attachedPolls || []).map((poll) => ({ ...poll })),
    };
}

// 添付はアップロード済みのキーで表し、下書きからそのまま戻せるようにする。
async function serializeComposerDraftFiles(state, accountId) {
    const files = [];
    let skipped = 0;
    for (const file of state.files) {
        try {
            await D.ensureFileAttachKey(file, accountId);
        } catch (_) {
            skipped += 1;
            continue;
        }
        if (!file._attachKey || !file._attachId) {
            skipped += 1;
            continue;
        }
        files.push({
            id: file._attachId,
            key: file._attachKey,
            name: file.name,
            type: file.type,
            mask: Boolean(file._nyaitterMask),
            ...(Number.isInteger(file._attachWidth) && file._attachWidth > 0 ? { width: file._attachWidth } : {}),
            ...(Number.isInteger(file._attachHeight) && file._attachHeight > 0 ? { height: file._attachHeight } : {}),
        });
    }
    return { files, skipped };
}

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('read failed'));
        reader.readAsDataURL(blob);
    });
}

function stripUnresolvedAttachElements(content, validIds) {
    let next = content;
    const urlIds = new Set(getUrlAttachments(content).flatMap(card => findAttachReferences(card.source)));
    for (const id of findAttachReferences(content)) {
        if (urlIds.has(id)) continue;
        if (validIds.has(id)) continue;
        const pattern = createAttachElementRegex();
        next = next.replace(pattern, (match, name, attachId) =>
            resolveStandaloneTagName(name) === 'attach' && attachId === id ? '' : match);
    }
    return next;
}

// 保存済みの下書きデータ（本文・添付・投票）をコンポーザーへ戻す。
function canApplyTo(container, form, accountId) {
    return form?.isConnected && !form.closest('[inert]') && D.getPostingAccountId(container) === accountId;
}

async function applyComposerDraft(container, draft, accountId, selection) {
    const form = container.querySelector('.post-form');

    const restoredFiles = [];
    for (const entry of draft.files || []) {
        if (!entry?.key || !entry?.id) continue;
        try {
            const url = globalThis.NyaitterClientConfig?.userFileDownloadUrl?.(entry.key);
            if (!url) continue;
            const response = await fetch(url, { credentials: 'include', cache: 'no-store' });
            if (!response.ok) continue;
            const blob = await response.blob();
            const file = new File([blob], entry.name || 'file', { type: entry.type || blob.type });
            file._attachId = entry.id;
            file._attachKey = entry.key;
            file._attachUserId = accountId;
            if (Number.isInteger(entry.width) && entry.width > 0) file._attachWidth = entry.width;
            if (Number.isInteger(entry.height) && entry.height > 0) file._attachHeight = entry.height;
            file._nyaitterMask = Boolean(entry.mask);
            if (file.type.startsWith('image/')) {
                file._previewDataUrl = await blobToDataUrl(blob);
            }
            restoredFiles.push(file);
        } catch (_) {
            continue;
        }
    }
    const restoredPolls = Array.isArray(draft.polls)
        ? draft.polls.filter((poll) => poll && poll.id)
        : [];
    const validIds = new Set([
        ...restoredFiles.map((file) => file._attachId),
        ...restoredPolls.map((poll) => poll.id),
    ]);
    if (!canApplyTo(container, form, accountId)) return false;
    if (latestDraftSelections.get(container) !== selection || selection.signal?.aborted
        || D.hasComposerDraftInput(container)) return false;
    if (restoredFiles.length !== (draft.files?.length ?? 0)) {
        showAppAlert(t('post.attachment_download_failed'));
        return false;
    }
    // 参照できなかったアタッチメントの要素は本文に残さない。
    const content = stripUnresolvedAttachElements(String(draft.content || ''), validIds);
    setComposerFiles(container, restoredFiles);
    container._attachedPolls = restoredPolls;
    const editor = container.querySelector('#post-content');
    if (editor) {
        editor.setAttribute?.('data-composer-draft-restored', 'true');
        D.setMarkdownEditorValue(editor, content);
    }
    const fileInput = container.querySelector('#file-input');
    if (fileInput && typeof DataTransfer !== 'undefined') {
        const list = new DataTransfer();
        restoredFiles.forEach((file) => list.items.add(file));
        fileInput.files = list.files;
    }
    D.renderSelectedFilePreviews(container);
    return true;
}

function writePostDrafts(accountId, drafts) {
    try {
        localStorage.setItem(D.postDraftsKey(accountId), JSON.stringify(drafts));
        return true;
    } catch (_) {
        return false;
    }
}

function clearComposerAfterPostDraftSave(container) {
    const editor = container.querySelector('#post-content');
    for (const file of getComposerFiles(container)) D.revokeFilePreviewUrl(file);
    setComposerFiles(container, []);
    container._attachedPolls = [];
    if (editor) D.setMarkdownEditorValue(editor, '');
    const fileInput = container.querySelector('#file-input');
    if (fileInput && typeof DataTransfer !== 'undefined') {
        fileInput.files = new DataTransfer().files;
    }
    D.renderSelectedFilePreviews(container);
    D.updatePostLimitIndicator(container);
}

export async function savePostDraftFromComposer(container) {
    const accountId = D.getPostingAccountId(container);
    if (!accountId) return;
    const form = container.querySelector('.post-form');
    const state = composerDraftSnapshot(container);
    if (!state.content && state.files.length === 0 && state.polls.length === 0) return;
    const { files, skipped } = await serializeComposerDraftFiles(state, accountId);
    if (skipped > 0) {
        showAppAlert(t('composer.draft_save_failed'));
        return;
    }
    const drafts = D.readPostDrafts(accountId);
    const draft = {
        id: D.createAttachmentId(new Set(drafts.map((entry) => entry.id))),
        savedAt: Date.now(),
        content: state.content,
        files,
        polls: state.polls,
    };
    if (!writePostDrafts(accountId, [draft, ...drafts])) {
        showAppAlert(t('composer.draft_save_failed'));
        return;
    }
    if (canApplyTo(container, form, accountId)) {
        const current = composerDraftSnapshot(container);
        // 添付の準備を待っている間に書き足した内容は消さない。
        if (current.content === state.content
            && current.files.length === state.files.length
            && current.files.every((file, index) => file === state.files[index])
            && JSON.stringify(current.polls) === JSON.stringify(state.polls)) {
            clearComposerAfterPostDraftSave(container);
        }
    }
    showToast(t('composer.draft_saved'));
}

function formatPostDraftDate(savedAt) {
    const date = new Date(savedAt);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function postDraftSummary(draft, attachPattern) {
    const content = String(draft.content || '');
    const lines = /[^\n]+/g;
    let match;
    while ((match = lines.exec(content))) {
        const line = match[0];
        const text = (line.includes('[') ? line.replace(attachPattern, '') : line).trim();
        if (text) return text;
    }
    return draft.files?.[0]?.name || '';
}

let activeDraftMenu = null;

export function closePostDraftsMenu(container, { restoreFocus = false } = {}) {
    if (activeDraftMenu?.container !== container) return false;
    const { menu, button, controller } = activeDraftMenu;
    activeDraftMenu = null;
    controller.abort();
    button.setAttribute('aria-expanded', 'false');
    menu.classList.add('hidden');
    if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
    return true;
}

function renderPostDraftsMenu(menu, drafts) {
    if (!drafts.length) {
        menu.innerHTML = `<p class="post-drafts-menu-empty">${t('composer.drafts_empty')}</p>`;
        return;
    }
    const attachPattern = createAttachElementRegex();
    menu.innerHTML = drafts.map((draft) => {
        const summary = postDraftSummary(draft, attachPattern);
        return `<button type="button" class="post-drafts-menu-item" data-draft-id="${escapeHTML(draft.id)}">
            <span class="post-drafts-menu-date">${escapeHTML(formatPostDraftDate(draft.savedAt))}</span>
            ${summary ? `<span class="post-drafts-menu-summary">${escapeHTML(summary)}</span>` : ''}
        </button>`;
    }).join('');
}

export function openPostDraftsMenu(container, { keyboard = false } = {}) {
    if (activeDraftMenu) {
        const sameComposer = activeDraftMenu.container === container;
        closePostDraftsMenu(activeDraftMenu.container);
        if (sameComposer) return;
    }
    const menu = container.querySelector('.post-drafts-menu');
    const button = container.querySelector('#post-submit-button');
    if (!menu || !button) return;
    D.closePostGroupMenu(container);
    D.closePostReplyControlMenu(container);
    D.closePostMaskMenu(container);
    D.closePostAccountMenu(container);
    D.closePostScheduleMenu(container);
    const accountId = D.getPostingAccountId(container);
    renderPostDraftsMenu(menu, accountId ? D.readPostDrafts(accountId) : []);

    const controller = new AbortController();
    const { signal } = controller;
    activeDraftMenu = { container, menu, button, controller };
    menu.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'true');

    trackAnchoredElement(() => positionElementRelativeToAnchor(menu, button, {
        useFixed: true,
        useVisualViewport: true,
        avoidAnchor: true,
        gap: 10,
    }), signal, { defer: true, ignoreScrollWithin: menu, anchor: button });
    menu.addEventListener('click', (event) => {
        const item = event.target.closest('[data-draft-id]');
        if (item) void restorePostDraft(container, item.dataset.draftId).catch((error) => console.error(error));
    }, { signal });
    const dismiss = () => closePostDraftsMenu(container);
    document.addEventListener('pointerdown', (event) => {
        if (event.target === container.closest('.modal-overlay')) return;
        if (!menu.contains(event.target) && !button.contains(event.target)) dismiss();
    }, { capture: true, signal });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || event.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        closePostDraftsMenu(container, { restoreFocus: true });
    }, { capture: true, signal });
    window.addEventListener('hashchange', dismiss, { signal });
    getActiveScreenContext()?.signal.addEventListener('abort', dismiss, { once: true, signal });
    if (keyboard && activeDraftMenu?.container === container) menu.querySelector('button')?.focus({ preventScroll: true });
}

async function restorePostDraft(container, draftId) {
    const accountId = D.getPostingAccountId(container);
    if (activeDraftMenu?.container !== container) return;
    const { menu } = activeDraftMenu;
    if (!accountId || D.hasComposerDraftInput(container)) return;
    const drafts = D.readPostDrafts(accountId);
    const draft = drafts.find((entry) => entry.id === draftId);
    closePostDraftsMenu(container, { restoreFocus: menu.contains(document.activeElement) });
    if (!draft) return;
    const selection = { signal: getActiveScreenContext()?.signal };
    latestDraftSelections.set(container, selection);
    if (!await applyComposerDraft(container, draft, accountId, selection)) return;
    D.updatePostLimitIndicator(container);
}
