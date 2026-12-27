import { readComposerPostOptions, setComposerPostOptions } from './composerPostOptions.js';
import { isTimelineReadOnly } from './offlineTimeline.js';
import { t } from './i18n.js';
import { getActiveScreenContext } from '../screenManager.js';
import { escapeHTML, showAppAlert, showToast } from '../utils/helpers.js';
import { getComposerFiles, setComposerFiles } from './composerFiles.js';
import { findAttachReferences, createAttachElementRegex, resolveStandaloneTagName } from './nyarkdown.js';

let D = {};

export function registerComposerDraftsDeps(nextDeps) {
    D = nextDeps;
}

const restoringComposers = new WeakSet();
const latestDraftSelections = new WeakMap();

export function scheduleComposerDraftSave(container) {
    if (restoringComposers.has(container) || !D.isComposerDraftTarget(container)) return;
    clearTimeout(container._composerDraftTimer);
    if (isTimelineReadOnly(container)) {
        void saveComposerDraft(container);
        return;
    }
    container._composerDraftTimer = setTimeout(() => {
        void saveComposerDraft(container);
    }, 300);
}

export function composerDraftSnapshot(container) {
    const editor = container.querySelector('#post-content');
    const postOptions = readComposerPostOptions(container);
    return {
        postOptions: postOptions.isArticle || postOptions.visibility !== 'public' ? postOptions : undefined,
        content: editor ? D.getMarkdownEditorValue(editor) : '',
        files: [...getComposerFiles(container)],
        polls: (container._attachedPolls || []).map((poll) => ({ ...poll })),
    };
}

// 添付はアップロード済みのキーで表し、下書きからそのまま戻せるようにする。
async function serializeComposerDraftFiles(state, accountId, { retryFailed = false, upload = true } = {}) {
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
            if (upload) await D.ensureFileAttachKey(file, accountId);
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
            ...(file._attachAlt ? { alt: file._attachAlt } : {}),
            ...(Number.isInteger(file._attachWidth) && file._attachWidth > 0 ? { width: file._attachWidth } : {}),
            ...(Number.isInteger(file._attachHeight) && file._attachHeight > 0 ? { height: file._attachHeight } : {}),
        });
    }
    return { files, skipped };
}

export async function saveComposerDraft(container, accountId = D.getPostingAccountId(container), snapshot = null) {
    if (!D.isComposerDraftTarget(container) || !accountId) return;
    const form = container.querySelector('.post-form');
    if (!snapshot && (!form || form.inert)) return;
    const draftVersion = container._composerDraftSnapshotVersion;
    const state = snapshot || composerDraftSnapshot(container);
    const offline = isTimelineReadOnly(container);
    // 通信を待つ間に後から入力した内容を上書きしない。
    const revision = (container._composerDraftSaveRevision || 0) + 1;
    container._composerDraftSaveRevision = revision;
    const files = state.files.length
        ? (await serializeComposerDraftFiles(state, accountId, { upload: !offline })).files
        : [];
    if (!snapshot && (!canApplyTo(container, form, accountId)
        || container._composerDraftSnapshotVersion !== draftVersion
        || container._composerDraftSaveRevision !== revision)) return;
    try {
        if (!state.content && files.length === 0 && state.polls.length === 0 && !state.postOptions) {
            localStorage.removeItem(D.composerDraftKey(accountId));
            return;
        }
        localStorage.setItem(D.composerDraftKey(accountId), JSON.stringify({
            postOptions: state.postOptions,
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
                setComposerFiles(container, []);
                container._attachedPolls = [];
                setComposerPostOptions(container);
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
    return form?.isConnected && !form.closest('[inert]') && D.getPostingAccountId(container) === accountId;
}

async function applyComposerDraft(container, draft, accountId = D.getPostingAccountId(container), selection = null) {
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
            if (entry.alt) file._attachAlt = entry.alt;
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
    if (selection) {
        if (latestDraftSelections.get(container) !== selection || selection.signal?.aborted
            || D.hasComposerDraftInput(container)) return false;
        // 明示的に選んだ下書きは、すべての添付が揃うまで入力欄にも保存先にも反映しない。
        if (restoredFiles.length !== (draft.files?.length ?? 0)) {
            showAppAlert(t('post.attachment_download_failed'));
            return false;
        }
    }
    restoringComposers.add(container);
    try {
        // 参照できなかったアタッチメントの要素は本文に残さない。
        const content = stripUnresolvedAttachElements(String(draft.content || ''), validIds);
        setComposerFiles(container, restoredFiles);
        container._attachedPolls = restoredPolls;
        setComposerPostOptions(container, draft.postOptions);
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
        for (const file of getComposerFiles(container)) D.revokeFilePreviewUrl(file);
        setComposerFiles(container, []);
        container._attachedPolls = [];
        setComposerPostOptions(container);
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
        postOptions: state.postOptions,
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
        if (JSON.stringify(current.postOptions) === JSON.stringify(state.postOptions)
            && current.content === state.content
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

function postDraftSummary(draft) {
    for (const line of String(draft.content || '').split('\n')) {
        const text = line.replace(createAttachElementRegex(), '').trim();
        if (text) return text;
    }
    return draft.files?.[0]?.name || '';
}

let activeDraftMenu = null;

export function closePostDraftsMenu(container, { restoreFocus = false } = {}) {
    if (activeDraftMenu?.container !== container) return false;
    const { menu, button, parent, controller } = activeDraftMenu;
    activeDraftMenu = null;
    controller.abort();
    button.setAttribute('aria-expanded', 'false');
    menu.classList.add('hidden');
    parent.append(menu);
    if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
    return true;
}

function renderPostDraftsMenu(container, drafts) {
    const menu = container?.querySelector('.post-drafts-menu');
    if (!menu) return;
    if (!drafts.length) {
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
            void restorePostDraft(container, item.dataset.draftId).catch((error) => console.error(error));
        });
    });
}

function positionPostDraftsMenu(menu, button) {
    const viewport = window.visualViewport;
    const margin = 8;
    const gap = 6;
    const left = (viewport?.offsetLeft ?? 0) + margin;
    const top = (viewport?.offsetTop ?? 0) + margin;
    const right = left + (viewport?.width || window.innerWidth) - margin * 2;
    const bottom = top + (viewport?.height || window.innerHeight) - margin * 2;
    const anchor = button.getBoundingClientRect();
    if (anchor.bottom <= top - margin || anchor.top >= bottom + margin
        || anchor.right <= left - margin || anchor.left >= right + margin) return false;
    const above = Math.max(0, anchor.top - gap - top);
    const below = Math.max(0, bottom - anchor.bottom - gap);
    menu.style.setProperty('--draft-menu-width', `${Math.max(0, right - left)}px`);
    menu.style.setProperty('--draft-menu-height', `${Math.max(0, bottom - top)}px`);
    const placeAbove = above >= Math.min(menu.offsetHeight, 96) || above >= below;
    const space = placeAbove ? above : below;
    if (space >= 44) menu.style.setProperty('--draft-menu-height', `${space}px`);
    const y = placeAbove ? anchor.top - gap - menu.offsetHeight : anchor.bottom + gap;
    menu.style.top = `${Math.max(top, Math.min(y, bottom - menu.offsetHeight))}px`;
    menu.style.left = `${Math.max(left, Math.min(anchor.right - menu.offsetWidth, right - menu.offsetWidth))}px`;
    return true;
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
    D.closePostAttachPill(container);
    const accountId = D.getPostingAccountId(container);
    renderPostDraftsMenu(container, accountId ? D.readPostDrafts(accountId) : []);

    // 投稿欄の transform やクリップから外し、モーダル内ではフォーカスの範囲を保つ。
    const parent = menu.parentElement;
    const layer = container.closest('.modal-overlay') || document.body;
    const controller = new AbortController();
    const { signal } = controller;
    activeDraftMenu = { container, menu, button, parent, controller };
    layer.append(menu);
    menu.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'true');

    let frame = null;
    let anchorWasOutside = false;
    const update = () => {
        frame = null;
        if (!button.isConnected || button.closest('[inert]') || !button.getClientRects().length) {
            closePostDraftsMenu(container);
            return;
        }
        if (positionPostDraftsMenu(menu, button)) {
            anchorWasOutside = false;
        } else if (anchorWasOutside) {
            closePostDraftsMenu(container);
        } else {
            // キーボードのビューポートとドックの位置は同じフレームに変わるとは限らない。
            anchorWasOutside = true;
            schedule();
        }
    };
    const schedule = () => {
        if (frame === null) frame = requestAnimationFrame(update);
    };
    const dismiss = () => closePostDraftsMenu(container);
    document.addEventListener('pointerdown', (event) => {
        // モーダルの背景は click で一覧だけを閉じる。
        if (layer !== document.body && event.target === layer) return;
        if (!menu.contains(event.target) && !button.contains(event.target)) dismiss();
    }, { capture: true, signal });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || event.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        closePostDraftsMenu(container, { restoreFocus: true });
    }, { capture: true, signal });
    window.addEventListener('hashchange', dismiss, { signal });
    window.addEventListener('resize', schedule, { signal });
    const formSurface = button.closest('.modal-content, #left-nav, #main-screen');
    formSurface?.addEventListener('transitionend', schedule, { signal });
    formSurface?.addEventListener('animationend', schedule, { signal });
    document.addEventListener('scroll', (event) => {
        if (event.target !== menu) schedule();
    }, { capture: true, passive: true, signal });
    window.visualViewport?.addEventListener('resize', schedule, { signal });
    window.visualViewport?.addEventListener('scroll', schedule, { signal });
    const observer = new ResizeObserver(schedule);
    observer.observe(button);
    observer.observe(container.querySelector('.post-form'));
    const dock = menu.dataset.draftScope === 'dock' ? button.closest('#left-nav') : null;
    const dockOffsetObserver = dock ? new MutationObserver(schedule) : null;
    dockOffsetObserver?.observe(dock, { attributes: true, attributeFilter: ['style'] });
    signal.addEventListener('abort', () => {
        if (frame !== null) cancelAnimationFrame(frame);
        observer.disconnect();
        dockOffsetObserver?.disconnect();
    }, { once: true });
    update();
    if (keyboard && activeDraftMenu?.container === container) menu.querySelector('button')?.focus({ preventScroll: true });
}

async function restorePostDraft(container, draftId) {
    const accountId = D.getPostingAccountId(container);
    if (activeDraftMenu?.container !== container) return;
    const { menu } = activeDraftMenu;
    const quick = Boolean(menu.dataset.draftScope);
    if (!accountId || D.hasComposerDraftInput(container)) return;
    const drafts = D.readPostDrafts(accountId);
    const draft = drafts.find((entry) => entry.id === draftId);
    closePostDraftsMenu(container, { restoreFocus: menu.contains(document.activeElement) });
    if (!draft) return;
    const selection = { signal: getActiveScreenContext()?.signal };
    latestDraftSelections.set(container, selection);
    if (!await applyComposerDraft(container, draft, accountId, selection)) return;
    D.updatePostLimitIndicator(container);
    // モーダルやドックは作業中の内容を自動保存しない。閉じただけで保存した下書きが
    // 消えないよう、明示的に保存した元の項目は残しておく。
    if (!quick) {
        writePostDrafts(accountId, D.readPostDrafts(accountId).filter((entry) => entry.id !== draftId));
        void saveComposerDraft(container);
    }
}
