import { t } from './i18n.js';
import { escapeHTML, showAppAlert, showToast } from '../utils/helpers.js';
import { getSelectedFiles, setSelectedFiles } from '../state.js';
import { findAttachReferences, createAttachElementRegex, resolveStandaloneTagName } from './nyarkdown.js';

let D = {};

export function registerComposerDraftsDeps(nextDeps) {
    D = nextDeps;
}

let composerDraftRestoring = false;

export function scheduleComposerDraftSave(container) {
    if (composerDraftRestoring || !D.isComposerDraftTarget(container)) return;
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
            composerDraftRestoring = true;
            try {
                const editor = container.querySelector('#post-content');
                setSelectedFiles([]);
                container._attachedPolls = [];
                if (editor) D.setMarkdownEditorValue(editor, '');
                D.renderSelectedFilePreviews(container);
            } finally {
                composerDraftRestoring = false;
            }
        }
        return;
    }
    await applyComposerDraft(container, draft, accountId);
}

// 保存済みの下書きデータ（本文・添付・投票）をコンポーザーへ戻す。
async function applyComposerDraft(container, draft, accountId = D.getPostingAccountId(container)) {
    composerDraftRestoring = true;
    try {
        const restoredFiles = [];
        for (const entry of draft.files || []) {
            if (!entry?.key || !entry?.id) continue;
            try {
                // ファイル配信先は別オリジンで読めないことがあるため、API 経由を先に試す。
                const config = globalThis.NyaitterClientConfig;
                let blob = null;
                for (const url of [config?.userFileDownloadUrl?.(entry.key), config?.userFileUrl?.(entry.key)]) {
                    if (!url) continue;
                    try {
                        const response = await fetch(url);
                        if (!response.ok) continue;
                        blob = await response.blob();
                        break;
                    } catch (_) {}
                }
                if (!blob) continue;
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
    } finally {
        composerDraftRestoring = false;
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
    composerDraftRestoring = true;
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
        composerDraftRestoring = false;
    }
    D.clearComposerDraft(container);
    D.updatePostLimitIndicator(container);
}

export async function savePostDraftFromComposer(container) {
    const accountId = D.getPostingAccountId(container);
    if (!accountId) return;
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
    clearComposerAfterPostDraftSave(container);
    showToast(t('composer.draft_saved'));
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

function closePostDraftsMenu(container) {
    const menu = container?.querySelector('.post-drafts-menu');
    if (!menu) return;
    menu.classList.add('hidden');
    container?.querySelector('#post-submit-button')?.setAttribute('aria-expanded', 'false');
    if (container?._postDraftsOutsideHandler) {
        document.removeEventListener('pointerdown', container._postDraftsOutsideHandler, true);
        container._postDraftsOutsideHandler = null;
    }
}

function renderPostDraftsMenu(container, drafts) {
    const menu = container?.querySelector('.post-drafts-menu');
    if (!menu) return;
    if (drafts.length === 0) {
        menu.innerHTML = `<p class="post-drafts-menu-empty">${t('composer.drafts_empty')}</p>`;
        return;
    }
    menu.innerHTML = drafts.map((draft) => {
        const summary = postDraftSummary(draft);
        return `<button type="button" class="post-drafts-menu-item" data-draft-id="${escapeHTML(draft.id)}">
            <span class="post-drafts-menu-date">${escapeHTML(formatPostDraftDate(draft.savedAt))}</span>
            ${summary ? `<span class="post-drafts-menu-summary">${escapeHTML(summary)}</span>` : ''}
        </button>`;
    }).join('');
    menu.querySelectorAll('[data-draft-id]').forEach((item) => {
        item.addEventListener('click', () => {
            void restorePostDraft(container, item.dataset.draftId);
        });
    });
}

function positionPostDraftsMenu(menu, x, y) {
    const zoom = D.getPageZoom() || 1;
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
    menu.style.left = `${left / zoom}px`;
    menu.style.top = `${top / zoom}px`;
}

export function openPostDraftsMenu(container, x, y) {
    const menu = container?.querySelector('.post-drafts-menu');
    const button = container?.querySelector('#post-submit-button');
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
    positionPostDraftsMenu(menu, x, y);
    const handler = (event) => {
        if (menu.contains(event.target) || button?.contains(event.target)) return;
        closePostDraftsMenu(container);
    };
    container._postDraftsOutsideHandler = handler;
    document.addEventListener('pointerdown', handler, true);
}

async function restorePostDraft(container, draftId) {
    const accountId = D.getPostingAccountId(container);
    if (!accountId) return;
    const drafts = D.readPostDrafts(accountId);
    const draft = drafts.find((entry) => entry.id === draftId);
    closePostDraftsMenu(container);
    if (!draft) return;
    writePostDrafts(accountId, drafts.filter((entry) => entry.id !== draftId));
    await applyComposerDraft(container, draft, accountId);
    D.updatePostLimitIndicator(container);
    void saveComposerDraft(container);
}
