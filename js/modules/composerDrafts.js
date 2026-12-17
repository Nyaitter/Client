import { t } from './i18n.js';
import { escapeHTML, showAppAlert, showToast } from '../utils/helpers.js';
import { getSelectedFiles, setSelectedFiles } from '../state.js';
import { findAttachReferences, createAttachElementRegex, resolveStandaloneTagName } from './nyarkdown.js';

let D = {};

export function registerComposerDraftsDeps(nextDeps) {
    D = nextDeps;
}

const restoringComposers = new WeakSet();

export function scheduleComposerDraftSave(container) {
    if (restoringComposers.has(container) || !D.isComposerDraftTarget(container)) return;
    clearTimeout(container._composerDraftTimer);
    container._composerDraftTimer = setTimeout(() => {
        void saveComposerDraft(container);
    }, 300);
}

export function composerDraftSnapshot(container) {
    const editor = container.querySelector('#post-content');
    return {
        content: editor ? D.getMarkdownEditorValue(editor) : '',
        files: [...getSelectedFiles()],
        polls: (container._attachedPolls || []).map((poll) => ({ ...poll })),
    };
}

// 添付はアップロード済みのキーで表し、下書きからそのまま戻せるようにする。
async function serializeComposerDraftFiles(state, accountId, { retryFailed = false } = {}) {
    const files = [];
    let skipped = 0;
    for (const file of state.files) {
        // 先行アップロード済みのキーで復元する。まだならここで上げる。
        // アップロードに失敗した直後は、下書き保存のたびに再試行しない。
        if (!retryFailed && !file._attachKey && file._attachKeyFailedAt && Date.now() - file._attachKeyFailedAt < 30000) {
            skipped += 1;
            continue;
        }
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

export async function saveComposerDraft(container, accountId = D.getPostingAccountId(container), snapshot = null) {
    if (!D.isComposerDraftTarget(container) || !accountId) return;
    const state = snapshot || composerDraftSnapshot(container);
    const { files } = await serializeComposerDraftFiles(state, accountId);
    if (!state.content && files.length === 0 && state.polls.length === 0) {
        localStorage.removeItem(D.composerDraftKey(accountId));
        return;
    }
    try {
        localStorage.setItem(D.composerDraftKey(accountId), JSON.stringify({
            content: state.content,
            files,
            polls: state.polls,
        }));
    } catch (_) {}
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
    for (const id of findAttachReferences(content)) {
        if (validIds.has(id)) continue;
        const pattern = createAttachElementRegex();
        next = next.replace(pattern, (match, name, attachId) =>
            resolveStandaloneTagName(name) === 'attach' && attachId === id ? '' : match);
    }
    return next;
}

export async function restoreComposerDraft(container, { clearWhenMissing = false } = {}) {
    if (!D.isComposerDraftTarget(container)) return;
    const accountId = D.getPostingAccountId(container);
    if (!accountId) return;
    let draft = null;
    try {
        draft = JSON.parse(localStorage.getItem(D.composerDraftKey(accountId)) || 'null');
    } catch (_) {
        draft = null;
    }
    if (!draft) {
        if (clearWhenMissing) {
            restoringComposers.add(container);
            try {
                const editor = container.querySelector('#post-content');
                setSelectedFiles([]);
                container._attachedPolls = [];
                if (editor) D.setMarkdownEditorValue(editor, '');
                D.renderSelectedFilePreviews(container);
            } finally {
                restoringComposers.delete(container);
            }
        }
        return;
    }
    await applyComposerDraft(container, draft, accountId);
}

// 保存済みの下書きデータ（本文・添付・投票）をコンポーザーへ戻す。
function canApplyTo(container, form, accountId) {
    return form?.isConnected && !container.closest('[inert]') && D.getPostingAccountId(container) === accountId;
}

async function applyComposerDraft(container, draft, accountId = D.getPostingAccountId(container), { requireEmpty = false } = {}) {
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
    if (!canApplyTo(container, form, accountId) || (requireEmpty && D.hasComposerDraftInput(container))) {
        return false;
    }
    restoringComposers.add(container);
    try {
        // 参照できなかったアタッチメントの要素は本文に残さない。
        const content = stripUnresolvedAttachElements(String(draft.content || ''), validIds);
        setSelectedFiles(restoredFiles);
        container._attachedPolls = restoredPolls;
        const editor = container.querySelector('#post-content');
        if (editor) D.setMarkdownEditorValue(editor, content);
        const fileInput = container.querySelector('#file-input');
        if (fileInput && typeof DataTransfer !== 'undefined') {
            const list = new DataTransfer();
            restoredFiles.forEach((file) => list.items.add(file));
            fileInput.files = list.files;
        }
        D.renderSelectedFilePreviews(container);
        return true;
    } finally {
        restoringComposers.delete(container);
    }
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
    restoringComposers.add(container);
    try {
        for (const file of getSelectedFiles()) D.revokeFilePreviewUrl(file);
        setSelectedFiles([]);
        container._attachedPolls = [];
        if (editor) D.setMarkdownEditorValue(editor, '');
        const fileInput = container.querySelector('#file-input');
        if (fileInput && typeof DataTransfer !== 'undefined') {
            fileInput.files = new DataTransfer().files;
        }
        D.renderSelectedFilePreviews(container);
    } finally {
        restoringComposers.delete(container);
    }
    D.clearComposerDraft(container);
    D.updatePostLimitIndicator(container);
}

export async function savePostDraftFromComposer(container) {
    const accountId = D.getPostingAccountId(container);
    if (!accountId) return;
    const form = container.querySelector('.post-form');
    const state = composerDraftSnapshot(container);
    if (!state.content && state.files.length === 0 && state.polls.length === 0) return;
    const { files, skipped } = await serializeComposerDraftFiles(state, accountId, { retryFailed: true });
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
    return true;
}

function formatPostDraftDate(savedAt) {
    const date = new Date(savedAt);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function postDraftSummary(draft) {
    for (const line of String(draft.content || '').split('\n')) {
        const text = line.replace(createAttachElementRegex(), '').trim();
        if (text) return text;
    }
    return draft.files?.[0]?.name || '';
}

function getDraftMenuButton(container) {
    return container?.querySelector('.post-drafts-toggle') || container?.querySelector('#post-submit-button');
}

export function closePostDraftsMenu(container) {
    const menu = container?.querySelector('.post-drafts-menu');
    if (!menu) return;
    menu.classList.add('hidden');
    getDraftMenuButton(container)?.setAttribute('aria-expanded', 'false');
    if (container?._postDraftsOutsideHandler) {
        document.removeEventListener('pointerdown', container._postDraftsOutsideHandler, true);
        container._postDraftsOutsideHandler = null;
    }
}

function renderPostDraftsMenu(container, drafts) {
    const menu = container?.querySelector('.post-drafts-menu');
    if (!menu) return;
    const inline = getDraftMenuButton(container)?.classList.contains('post-drafts-toggle');
    const hasInput = inline && D.hasComposerDraftInput(container);
    const save = hasInput ? `<button type="button" class="post-drafts-menu-item" data-save-draft>${t('composer.draft_save')}</button>` : '';
    const empty = `<p class="post-drafts-menu-empty">${t('composer.drafts_empty')}</p>`;
    menu.innerHTML = save + (drafts.length ? drafts.map((draft) => {
        const summary = postDraftSummary(draft);
        return `<button type="button" class="post-drafts-menu-item" data-draft-id="${escapeHTML(draft.id)}"${hasInput ? ' disabled' : ''}>
            <span class="post-drafts-menu-date">${escapeHTML(formatPostDraftDate(draft.savedAt))}</span>
            ${summary ? `<span class="post-drafts-menu-summary">${escapeHTML(summary)}</span>` : ''}
        </button>`;
    }).join('') : empty);
    menu.querySelector('[data-save-draft]')?.addEventListener('click', async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
            if (await savePostDraftFromComposer(container) && button.isConnected) closePostDraftsMenu(container);
        } catch (error) {
            console.error(error);
            if (button.isConnected) showAppAlert(t('composer.draft_save_failed'));
        } finally {
            button.disabled = false;
        }
    });
    menu.querySelectorAll('[data-draft-id]').forEach((item) => {
        item.addEventListener('click', () => {
            void restorePostDraft(container, item.dataset.draftId).catch((error) => console.error(error));
        });
    });
}

function positionPostDraftsMenu(menu, x, y) {
    const rect = menu.getBoundingClientRect();
    const menuWidth = rect.width || 0;
    const menuHeight = rect.height || 0;
    // 固定ヘッダーの裏に回らないよう、上に開くとヘッダーへ食い込む場合は下に開く。
    let headerBottom = 8;
    for (const headerEl of document.querySelectorAll('#page-header, .timeline-tabs-sticky-container')) {
        const headerRect = headerEl.getBoundingClientRect();
        if (headerRect.height > 0) headerBottom = Math.max(headerBottom, headerRect.bottom);
    }
    let left = x - 12;
    let top = y - menuHeight - 10;
    if (top < headerBottom) top = y + 18;
    left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - menuHeight - 8));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
}

export function openPostDraftsMenu(container, x, y) {
    const menu = container?.querySelector('.post-drafts-menu');
    const button = getDraftMenuButton(container);
    if (!menu) return;
    if (!menu.classList.contains('hidden')) {
        closePostDraftsMenu(container);
        return;
    }
    D.closePostGroupMenu(container);
    D.closePostReplyControlMenu(container);
    D.closePostMaskMenu(container);
    D.closePostAccountMenu(container);
    D.closePostScheduleMenu(container);
    D.closePostAttachPill(container);
    const accountId = D.getPostingAccountId(container);
    renderPostDraftsMenu(container, accountId ? D.readPostDrafts(accountId) : []);
    menu.classList.remove('hidden');
    button?.setAttribute('aria-expanded', 'true');
    if (Number.isFinite(x) && Number.isFinite(y)) positionPostDraftsMenu(menu, x, y);
    const handler = (event) => {
        if (menu.contains(event.target) || button?.contains(event.target)) return;
        closePostDraftsMenu(container);
    };
    container._postDraftsOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

async function restorePostDraft(container, draftId) {
    const accountId = D.getPostingAccountId(container);
    const inline = getDraftMenuButton(container)?.classList.contains('post-drafts-toggle');
    if (!accountId || (inline && D.hasComposerDraftInput(container))) return;
    const drafts = D.readPostDrafts(accountId);
    const draft = drafts.find((entry) => entry.id === draftId);
    closePostDraftsMenu(container);
    if (!draft) return;
    if (!await applyComposerDraft(container, draft, accountId, { requireEmpty: inline })) return;
    D.updatePostLimitIndicator(container);
    // モーダルやドックは作業中の内容を自動保存しない。閉じただけで保存した下書きが
    // 消えないよう、明示的に保存した元の項目は残しておく。
    if (!inline) {
        writePostDrafts(accountId, D.readPostDrafts(accountId).filter((entry) => entry.id !== draftId));
        void saveComposerDraft(container);
    }
}
