import { setupComposerUrlAttachments, renderComposerUrlAttachment } from './composerUrlAttachment.js';
import { t } from './i18n.js';
import { getComposerFiles, setComposerFiles } from './composerFiles.js';
import {
    getAttachDragItem,
    setAttachDragItem,
    clearAttachDragItem,
    attachTrayClickSuppressed,
    suppressAttachTrayClick,
    isAttachTrayDragWired,
    markAttachTrayDragWired,
} from './attachDragState.js';
import { getEmoji } from './format.js';
import { findAttachReferences, resolveStandaloneTagName, createAttachElementRegex } from './nyarkdown.js';
import { escapeHTML, showAppAlert } from '../utils/helpers.js';

import {
    MARKDOWN_ATTACH_DND_TYPE,
    cancelMarkdownAttachDrop,
    commitMarkdownAttachDrop,
    getMarkdownEditorValue,
    insertMarkdownEditorBlockText,
    loadMarkdownEditor,
    previewMarkdownAttachDrop,
    setMarkdownEditorAttachDropHandler,
    setMarkdownEditorAttachmentProvider,
    setMarkdownEditorValue,
} from './markdownEditorShim.js';
import {
    closeAttachSettings,
    generateComposerAttachmentId,
    isFileKeyInPostDrafts,
    openAttachSettings,
    openCreatePollModal,
    scheduleComposerDraftSave,
} from './composer.js';
import { deleteFilesViaEdgeFunction, uploadFileViaEdgeFunction } from './posts.js';

// 投票アタッチメントの表示は、トレイでも本文への挿入でも同じ形にする。
export function pollAttachmentCardHtml(poll) {
    let durationLabel = t('post.poll_no_expiry');
    if (poll.expires_at) {
        durationLabel = t('post.poll_expires', { date: new Date(poll.expires_at).toLocaleString() });
    }
    const metaTags = [
        `<span class="poll-preview-tag">${escapeHTML(durationLabel)}</span>`,
        poll.allow_multiple ? `<span class="poll-preview-tag">${t('post.poll_multiple')}</span>` : `<span class="poll-preview-tag">${t('post.poll_single')}</span>`,
        poll.allow_other ? `<span class="poll-preview-tag">${t('post.poll_other_allowed')}</span>` : '',
        poll.show_results_before_voting ? `<span class="poll-preview-tag">${t('post.poll_results_visible')}</span>` : `<span class="poll-preview-tag">${t('post.poll_results_after')}</span>`,
    ].filter(Boolean).join(' ');
    const options = Array.isArray(poll.options) ? poll.options : [];
    // 要素の間に空白を入れない。本文の編集領域は空白をそのまま表示するため、
    // 改行や字下げがあるとトレイ側の表示と高さがずれる。
    return `<span class="poll-attachment-preview-header"><span class="poll-attachment-preview-title">${escapeHTML(poll.title || t('post.poll_fallback'))}</span></span>`
        + `<span class="poll-attachment-preview-options">${options.map((opt, i) => `<span class="poll-attachment-preview-opt">${i + 1}. ${escapeHTML(typeof opt === 'string' ? opt : (opt.text || ''))}</span>`).join('')}${poll.allow_other ? `<span class="poll-attachment-preview-opt">${t('post.poll_other')}</span>` : ''}</span>`
        + `<span class="poll-attachment-preview-meta">${metaTags}</span>`;
}

export function renderPollAttachmentPreviews(container) {
    const previewContainer = container?.querySelector('.file-preview-container');
    if (!previewContainer) return;

    previewContainer.querySelectorAll('.poll-attachment-preview').forEach((el) => el.remove());

    for (const poll of container._attachedPolls || []) {
        const pollPreview = document.createElement('div');
        pollPreview.className = 'poll-attachment-preview nui-card';
        pollPreview.dataset.attachId = poll.id;
        pollPreview.draggable = true;
        previewContainer.appendChild(pollPreview);

        pollPreview.innerHTML = pollAttachmentCardHtml(poll);

        pollPreview.addEventListener('click', () => {
            if (attachTrayClickSuppressed()) return;
            openAttachSettings(pollPreview, {
                onEdit: () => openCreatePollModal(container, poll.id),
                onRemove: () => {
                    container._attachedPolls = (container._attachedPolls || []).filter((entry) => entry.id !== poll.id);
                    const editor = container.querySelector('#post-content');
                    if (editor) removeAttachElements(editor, poll.id);
                    renderPollAttachmentPreviews(container);
                    renderSelectedFilePreviews(container);
                },
            });
        });
    }

    wireComposerTrayHandlers(container, previewContainer);
    setupComposerTrayDrag(container, previewContainer);
    const editor = container.querySelector('#post-content');
    if (editor) syncAttachTray(container, editor);
    scheduleComposerDraftSave(container);
}

export function setupComposerAttach(container, editor) {
    setMarkdownEditorAttachmentProvider(editor, createAttachProvider((id) => {
        const file = getComposerFiles(container).find((entry) => entry._attachId === id);
        if (file) {
            return {
                type: attachFileType(file),
                name: file.name,
                url: getAttachFilePreviewUrl(file),
                mask: Boolean(file._nyaitterMask),
            };
        }
        const poll = (container._attachedPolls || []).find((entry) => entry.id === id);
        if (poll) {
            return { ...poll, type: 'poll' };
        }
        return null;
    }, editor));
    setupComposerUrlAttachments(editor, openAttachSettings);
    const dropInsert = () => {
        const dragItem = getAttachDragItem();
        if (!dragItem) return;
        clearAttachDragItem();
        // ドラッグ元のフォームが違うものや、既に外されたものは挿入しない。
        if (dragItem.source && dragItem.source !== container) return;
        if (dragItem.kind === 'new' && !getComposerFiles(container).includes(dragItem.file)) return;
        if (dragItem.kind === 'poll' && !(container._attachedPolls || []).includes(dragItem.poll)) return;
        void insertAttachItem(container, editor, dragItem, {
            onInserted: () => renderSelectedFilePreviews(container),
        });
    };
    setMarkdownEditorAttachDropHandler(editor, dropInsert);
    editor.addEventListener('input', () => syncAttachTray(container, editor));
    editor.addEventListener('nyaitter-attach-dragstart', (event) => {
        closeAttachSettings();
        if (event.detail?.id) markAttachTrayDropTarget(container);
    });
    editor.addEventListener('nyaitter-attach-dragout', (event) => {
        // 本文の外へ持ち出したアタッチメントは、トレイの上で離したら本文から外す。
        const { id, clientX, clientY } = event.detail || {};
        if (!id) return;
        const tray = container.querySelector('.file-preview-container');
        const rect = tray?.getBoundingClientRect();
        if (!rect || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
        removeAttachElements(editor, id);
        renderSelectedFilePreviews(container);
        syncAttachTray(container, editor);
    });
    editor.addEventListener('nyaitter-attach-action', (event) => {
        const id = event.detail?.id || '';
        const block = event.detail?.block;
        if (!block) return;
        const file = getComposerFiles(container).find((entry) => entry._attachId === id);
        if (file) {
            openAttachSettings(block, {
                masked: Boolean(file._nyaitterMask),
                onToggleMask: () => {
                    file._nyaitterMask = !file._nyaitterMask;
                    block.classList.toggle('is-masked', Boolean(file._nyaitterMask));
                    renderSelectedFilePreviews(container);
                },
                onRemove: () => {
                    removeAttachElements(editor, id);
                    removeComposerFile(container, file);
                    syncAttachTray(container, editor);
                },
            });
            return;
        }
        const poll = (container._attachedPolls || []).find((entry) => entry.id === id);
        if (!poll) return;
        openAttachSettings(block, {
            onRemove: () => {
                removeAttachElements(editor, id);
                container._attachedPolls = container._attachedPolls.filter((entry) => entry.id !== id);
                renderPollAttachmentPreviews(container);
                renderSelectedFilePreviews(container);
                syncAttachTray(container, editor);
            },
        });
    });
    syncAttachTray(container, editor);
}

// --- アタッチメントの本文挿入 ---

export function revokeFilePreviewUrl(file) {
    if (file?._previewUrl) {
        URL.revokeObjectURL(file._previewUrl);
        file._previewUrl = null;
    }
}

function attachElementSource(id) {
    return `[attach=${id} /]`;
}

// トレイの並べ替えと、長押しからのポインタドラッグを担う。
// マウスの本文へのドラッグは既存の HTML5 ドラッグが担い、ここでは壊さない。
export function setupAttachTrayDrag(containerEl, { getEditor, resolveDragItem, commitOrder, restoreOrder }) {
    if (!containerEl || isAttachTrayDragWired(containerEl)) return;
    markAttachTrayDragWired(containerEl);
    containerEl.classList.add('attach-drag-tray');
    const itemSelector = '.file-preview-item, .poll-attachment-preview';
    const findItem = (target) => {
        const item = target instanceof Element ? target.closest(itemSelector) : null;
        return item && containerEl.contains(item) ? item : null;
    };
    const domOrderIds = () => Array.from(containerEl.querySelectorAll(itemSelector))
        .map((el) => el.dataset.attachId || '')
        .filter(Boolean);
    const pointInRect = (rect, x, y) => Boolean(rect) && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    const moveItemBeside = (dragEl, overEl, clientX) => {
        if (!overEl || overEl === dragEl) return;
        const rect = overEl.getBoundingClientRect();
        const before = clientX < rect.left + rect.width / 2;
        if (before) {
            if (overEl.previousElementSibling !== dragEl) containerEl.insertBefore(dragEl, overEl);
        } else if (overEl.nextElementSibling !== dragEl) {
            containerEl.insertBefore(dragEl, overEl.nextElementSibling);
        }
    };

    // HTML5 ドラッグでの並べ替え。
    let html5DragEl = null;
    let html5Dropped = false;
    containerEl.addEventListener('dragstart', (e) => {
        html5DragEl = findItem(e.target);
        html5Dropped = false;
    });
    containerEl.addEventListener('dragover', (e) => {
        if (!html5DragEl) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        moveItemBeside(html5DragEl, findItem(e.target), e.clientX);
    });
    containerEl.addEventListener('drop', (e) => {
        if (!html5DragEl) return;
        e.preventDefault();
        html5Dropped = true;
        commitOrder(domOrderIds());
    });
    document.addEventListener('dragend', () => {
        if (html5DragEl && !html5Dropped) restoreOrder();
        html5DragEl = null;
        html5Dropped = false;
    });

    // 長押しを移動開始に使うため、ブラウザ側のメニューは出さない。
    containerEl.addEventListener('contextmenu', (e) => {
        if (findItem(e.target)) e.preventDefault();
    });

    // 長押しからのポインタドラッグ。本文への挿入と並べ替えに使う。
    let watch = null;
    function cancelWatch() {
        if (!watch) return;
        clearTimeout(watch.timer);
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('pointerup', onPointerUp, true);
        document.removeEventListener('pointercancel', onPointerUp, true);
        watch.ghost?.remove();
        watch.itemEl.classList.remove('is-drag-source');
        watch.itemEl.draggable = true;
        watch = null;
    }
    function positionGhost(x, y) {
        if (!watch?.ghost) return;
        watch.ghost.style.left = `${x}px`;
        watch.ghost.style.top = `${y}px`;
    }
    function activateWatch() {
        if (!watch) return;
        watch.activated = true;
        watch.itemEl.draggable = false;
        watch.itemEl.classList.add('is-drag-source');
        const ghost = watch.itemEl.cloneNode(true);
        ghost.classList.add('attach-drag-ghost');
        const rect = watch.itemEl.getBoundingClientRect();
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        document.body.appendChild(ghost);
        watch.ghost = ghost;
        positionGhost(watch.startX, watch.startY);
    }
    function onPointerMove(e) {
        if (!watch) return;
        if (!watch.activated) {
            if (Math.hypot(e.clientX - watch.startX, e.clientY - watch.startY) > 10) cancelWatch();
            return;
        }
        e.preventDefault();
        positionGhost(e.clientX, e.clientY);
        const editor = getEditor();
        if (editor && pointInRect(editor.getBoundingClientRect(), e.clientX, e.clientY)) {
            watch.overEditor = previewMarkdownAttachDrop(editor, e.clientX, e.clientY);
        } else {
            if (watch.overEditor) cancelMarkdownAttachDrop(editor);
            watch.overEditor = false;
        }
    }
    function onPointerUp(e) {
        if (!watch) return;
        const wasActivated = watch.activated;
        const data = watch.data;
        const itemEl = watch.itemEl;
        const editor = getEditor();
        const x = e.clientX;
        const y = e.clientY;
        cancelWatch();
        if (!wasActivated) return;
        suppressAttachTrayClick();
        if (editor && pointInRect(editor.getBoundingClientRect(), x, y)) {
            setAttachDragItem(data);
            commitMarkdownAttachDrop(editor, x, y);
            clearAttachDragItem();
            return;
        }
        if (editor) cancelMarkdownAttachDrop(editor);
        const over = findItem(document.elementFromPoint(x, y));
        if (!over || over === itemEl) return;
        const dragId = itemEl.dataset.attachId || '';
        const overId = over.dataset.attachId || '';
        if (!dragId || !overId) return;
        const rect = over.getBoundingClientRect();
        const before = x < rect.left + rect.width / 2;
        const next = domOrderIds().filter((id) => id !== dragId);
        let index = next.indexOf(overId);
        if (index < 0) return;
        if (!before) index += 1;
        next.splice(index, 0, dragId);
        commitOrder(next);
    }
    containerEl.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        const itemEl = findItem(e.target);
        if (!itemEl) return;
        const data = resolveDragItem(itemEl);
        if (!data) return;
        cancelWatch();
        watch = {
            itemEl,
            data,
            startX: e.clientX,
            startY: e.clientY,
            activated: false,
            overEditor: false,
            ghost: null,
            timer: setTimeout(activateWatch, 380),
        };
        document.addEventListener('pointermove', onPointerMove, true);
        document.addEventListener('pointerup', onPointerUp, true);
        document.addEventListener('pointercancel', onPointerUp, true);
    });
    // Let a normal touch pan the composer body; after a deliberate long
    // press the same gesture belongs to attachment drag instead.
    containerEl.addEventListener('touchmove', (e) => {
        if (watch?.activated && e.cancelable) e.preventDefault();
    }, { passive: false });
    containerEl.addEventListener('dragstart', () => {
        if (watch && !watch.activated) cancelWatch();
    }, true);
    window.addEventListener('hashchange', cancelWatch);
}

// 画像のプレビューは blob: が CSP の img-src に含まれないため、トレイと同じ data URL で出す。
export function ensureAttachPreviewDataUrl(file) {
    if (!file.type?.startsWith('image/') || file._previewDataUrl || file._previewDataUrlLoading) return;
    file._previewDataUrlLoading = true;
    const reader = new FileReader();
    reader.onload = (e) => { file._previewDataUrl = e.target.result; };
    reader.onerror = () => { file._previewDataUrlLoading = false; };
    reader.readAsDataURL(file);
}

export function getAttachFilePreviewUrl(file) {
    ensureAttachPreviewDataUrl(file);
    if (file._previewDataUrl) return file._previewDataUrl;
    if (!file._previewUrl) file._previewUrl = URL.createObjectURL(file);
    return file._previewUrl;
}

export function attachFileType(file) {
    if (file.type.startsWith('image/')) return 'image';
    if (file.type.startsWith('video/')) return 'video';
    if (file.type.startsWith('audio/')) return 'audio';
    return 'file';
}

function attachMediaHtml({ type, name, url }, forEditor) {
    const safeUrl = escapeHTML(url);
    const safeName = escapeHTML(name || '');
    if (type === 'image') {
        return `<img class="${forEditor ? 'markdown-attach-media' : 'attachment-image'}" src="${safeUrl}" alt="${safeName}" loading="lazy" decoding="async">`;
    }
    if (type === 'video') {
        return forEditor
            ? `<video class="markdown-attach-media" src="${safeUrl}" preload="metadata"></video>`
            : `<video src="${safeUrl}" controls playsinline preload="metadata"></video>`;
    }
    if (type === 'audio') {
        return forEditor
            ? `<span class="markdown-attach-file">🎵 ${safeName}</span>`
            : `<audio src="${safeUrl}" controls></audio>`;
    }
    return `<span class="markdown-attach-file">📄 ${safeName}</span>`;
}

// エディタとプレビュー向けのアタッチメント描画。getItem(id) は
// ファイルなら { type, name, url, mask }、投票なら { type: 'poll', title, options }、
// どちらでもなければ null を返す。
export { setupComposerUrlAttachments };

export function createAttachProvider(getItem, editor) {
    return (id, source, forEditor, card) => {
        if (card && editor) return renderComposerUrlAttachment(editor, card, forEditor);
        const item = getItem(id);
        if (!item) return null;
        if (item.type === 'poll') {
            const card = `<span class="poll-attachment-preview nui-card markdown-attach-poll-card">${pollAttachmentCardHtml(item)}</span>`;
            if (forEditor) {
                return `<span class="markdown-attach-block" contenteditable="false" data-attach-id="${escapeHTML(id)}" data-attach-source="${escapeHTML(source)}">${card}</span>`;
            }
            return `<span class="attachment-item markdown-attach-inline">${card}</span>`;
        }
        if (!item.url) return null;
        const media = attachMediaHtml(item, forEditor);
        if (forEditor) {
            return `<span class="markdown-attach-block${item.mask ? ' is-masked' : ''}" contenteditable="false" data-attach-id="${escapeHTML(id)}" data-attach-source="${escapeHTML(source)}">${media}</span>`;
        }
        return `<span class="attachment-item markdown-attach-inline${item.mask ? ' attachment-item-masked' : ''}">${media}</span>`;
    };
}

// ファイルをアップロードし、保存先キーをファイルに覚えさせる。
export async function ensureFileAttachKey(file, asUserId) {
    const accountId = Number(asUserId);
    const normalizedId = Number.isInteger(accountId) && accountId > 0 ? accountId : null;
    if (file._attachKey && file._attachUserId === normalizedId) return file._attachKey;
    // A selected image may still be compressed. The pending draft and submit
    // both wait for the same prepared File and share its upload promise.
    if (file._draftPreparation) {
        const prepared=await file._draftPreparation;
        if(prepared!==file){
            const key=await ensureFileAttachKey(prepared,asUserId);
            file._attachKey=key;
            file._attachUserId=normalizedId;
            file._attachWidth=prepared._attachWidth;
            file._attachHeight=prepared._attachHeight;
            return key;
        }
    }
    // 進行中のアップロードは共有し、同じファイルを多重に上げない。
    if (file._attachPromise && file._attachPromiseUserId === normalizedId) return file._attachPromise;
    if (file._attachKey) {
        if (!isFileKeyInPostDrafts(file._attachKey, file._attachUserId)) {
            void deleteFilesViaEdgeFunction([file._attachKey], { asUserId: file._attachUserId });
        }
        file._attachKey = null;
        file._attachUserId = null;
    }
    const promise = (async () => {
        const key = await uploadFileViaEdgeFunction(file, { asUserId: normalizedId });
        file._attachKey = key;
        file._attachUserId = normalizedId;
        file._attachKeyFailedAt = 0;
        return key;
    })();
    file._attachPromise = promise;
    file._attachPromiseUserId = normalizedId;
    try {
        return await promise;
    } catch (error) {
        file._attachKeyFailedAt = Date.now();
        throw error;
    } finally {
        if (file._attachPromise === promise) {
            file._attachPromise = null;
            file._attachPromiseUserId = null;
        }
    }
}

// ドラッグ中はトレイを落下先として示し、空でも高さを持たせる。
// 解除は dragout の判定が終わった後に回すため、ポインタを離した直後には行わない。
export function markAttachTrayDropTarget(container) {
    const tray = container?.querySelector('.file-preview-container');
    if (!tray) return;
    tray.classList.add('attach-drop-target');
    const onEnd = () => {
        document.removeEventListener('pointerup', onEnd, true);
        document.removeEventListener('pointercancel', onEnd, true);
        setTimeout(() => tray.classList.remove('attach-drop-target'), 0);
    };
    document.addEventListener('pointerup', onEnd, true);
    document.addEventListener('pointercancel', onEnd, true);
}

// 本文が参照しているアタッチメントは、トレイに出さない。
export function syncAttachTray(container, editor) {
    if (!container || !editor) return;
    const referenced = new Set(findAttachReferences(getMarkdownEditorValue(editor)));
    container.querySelectorAll('.file-preview-item, .poll-attachment-preview').forEach((item) => {
        const id = item.dataset.attachId;
        item.classList.toggle('hidden', Boolean(id && referenced.has(id)));
        item.classList.toggle('is-media', Boolean(item.querySelector(':scope > img, :scope > video')));
    });
}

export async function insertAttachItem(container, editor, dragItem, { onInserted = null } = {}) {
    try {
        await loadMarkdownEditor();
        let id;
        if (dragItem.kind === 'existing') {
            id = String(dragItem.attachment.id);
        } else if (dragItem.kind === 'poll') {
            id = dragItem.poll.id;
        } else {
            if (!dragItem.file._attachId) {
                dragItem.file._attachId = generateComposerAttachmentId(container);
            }
            id = dragItem.file._attachId;
        }
        insertMarkdownEditorBlockText(editor, attachElementSource(id));
        if (typeof onInserted === 'function') onInserted(id);
        syncAttachTray(container, editor);
    } catch (error) {
        console.error('アタッチメントの挿入に失敗しました:', error);
        showAppAlert(t('post.upload_failed', { message: error.message || t('post.unknown_error') }));
    }
}

export function removeAttachElements(editor, id) {
    const value = getMarkdownEditorValue(editor);
    const pattern = createAttachElementRegex();
    let next = '';
    let lastIndex = 0;
    let changed = false;
    for (const match of value.matchAll(pattern)) {
        if (resolveStandaloneTagName(match[1]) !== 'attach' || match[2] !== id) continue;
        next += value.slice(lastIndex, match.index);
        lastIndex = match.index + match[0].length;
        changed = true;
    }
    if (!changed) return;
    next += value.slice(lastIndex);
    setMarkdownEditorValue(editor, next);
}

export async function handleFileSelection(event, container) {
    const form = container.querySelector('.post-form');
    const previewContainer = form?.querySelector('.file-preview-container');
    if (!previewContainer || form.closest('[inert]')) return;
    previewContainer.innerHTML = '<div class="spinner" style="margin: 1rem;"></div>';

    const files = Array.from(event.target.files);
    if(!files.length){renderSelectedFilePreviews(container);return;}
    // Reserve selected files and IDs immediately. A close during compression
    // keeps the file snapshot in the shared draft model, not parked DOM.
    setComposerFiles(container,[...getComposerFiles(container),...files]);
    const compressor=import('../utils/imageFile.js').then(module=>module.compressImage).catch(()=>null);
    for(const file of files){
        if(!file._attachId)file._attachId=generateComposerAttachmentId(container);
        file._draftPreparation=compressor.then(async compress=>{
            let prepared=file;
            try{if(compress)prepared=await compress(file);}catch(error){console.error('ファイル処理エラー:',error);}
            if(prepared!==file){
                prepared._attachId=file._attachId;
                prepared._nyaitterMask=Boolean(file._nyaitterMask);
                prepared._draftPendingIds=file._draftPendingIds;
            }
            return prepared;
        });
    }
    scheduleComposerDraftSave(container);
    const compressedFiles=await Promise.all(files.map(file=>file._draftPreparation));
    if(!form.isConnected||form.closest('[inert]')||container.querySelector('.post-form')!==form)return;
    const replacement=new Map(files.map((file,index)=>[file,compressedFiles[index]]));
    setComposerFiles(container,getComposerFiles(container).map(file=>{
        const prepared=replacement.get(file)||file;
        if(prepared!==file){
            prepared._nyaitterMask=Boolean(file._nyaitterMask);
            prepared._draftPendingIds=file._draftPendingIds;
            revokeFilePreviewUrl(file);
        }
        return prepared;
    }));
    const fileInput = container.querySelector('#file-input');
    if (fileInput && typeof DataTransfer !== 'undefined') {
        const selectedFileList = new DataTransfer();
        getComposerFiles(container).forEach((file) => selectedFileList.items.add(file));
        fileInput.files = selectedFileList.files;
    }

    renderSelectedFilePreviews(container);
}

function removeComposerFile(container, file) {
    const index = getComposerFiles(container).indexOf(file);
    if (index < 0) return;
    getComposerFiles(container).splice(index, 1);
    revokeFilePreviewUrl(file);
    if (file._attachKey) {
        if (!isFileKeyInPostDrafts(file._attachKey, file._attachUserId)) {
            void deleteFilesViaEdgeFunction([file._attachKey], { asUserId: file._attachUserId });
        }
        file._attachKey = null;
        file._attachUserId = null;
    }
    renderSelectedFilePreviews(container);
    const fileInput = container.querySelector('#file-input');
    if (fileInput && typeof DataTransfer !== 'undefined') {
        const newFiles = new DataTransfer();
        getComposerFiles(container).forEach((entry) => newFiles.items.add(entry));
        fileInput.files = newFiles.files;
    }
}

// トレイのドラッグ開始と単押しの配線。ファイルと投票のどちらの描画からでも必ず張る。
function wireComposerTrayHandlers(container, previewContainer) {
    previewContainer.ondragstart = (e) => {
        const pollItem = e.target.closest?.('.poll-attachment-preview');
        if (pollItem) {
            const poll = (container._attachedPolls || []).find((entry) => entry.id === pollItem.dataset.attachId);
            if (!poll) return;
            setAttachDragItem({ kind: 'poll', poll, source: container });
            e.dataTransfer?.setData(MARKDOWN_ATTACH_DND_TYPE, 'attach');
            e.dataTransfer?.setData('text/plain', '');
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
            return;
        }
        const item = e.target.closest?.('.file-preview-item');
        if (!item) return;
        const file = getComposerFiles(container).find((entry) => entry._attachId === item.dataset.attachId);
        if (!file) return;
        setAttachDragItem({ kind: 'new', file, source: container });
        e.dataTransfer?.setData(MARKDOWN_ATTACH_DND_TYPE, 'attach');
        e.dataTransfer?.setData('text/plain', '');
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
    };

    previewContainer.onclick = (e) => {
        if (attachTrayClickSuppressed()) return;
        const item = e.target.closest?.('.file-preview-item');
        if (!item || !previewContainer.contains(item)) return;
        const file = getComposerFiles(container).find((entry) => entry._attachId === item.dataset.attachId);
        if (!file) return;
        const maskable = file.type.startsWith('image/') || file.type.startsWith('video/');
        openAttachSettings(item, {
            masked: Boolean(file._nyaitterMask),
            onToggleMask: maskable ? () => {
                file._nyaitterMask = !file._nyaitterMask;
                renderSelectedFilePreviews(container);
            } : null,
            onRemove: () => removeComposerFile(container, file),
        });
    };
}

function setupComposerTrayDrag(container, previewContainer) {
    setupAttachTrayDrag(previewContainer, {
        getEditor: () => container.querySelector('#post-content'),
        resolveDragItem: (itemEl) => {
            if (itemEl.classList.contains('poll-attachment-preview')) {
                const poll = (container._attachedPolls || []).find((entry) => entry.id === itemEl.dataset.attachId);
                return poll ? { kind: 'poll', poll, source: container } : null;
            }
            const file = getComposerFiles(container).find((entry) => entry._attachId === itemEl.dataset.attachId);
            return file ? { kind: 'new', file, source: container } : null;
        },
        commitOrder: (orderedIds) => {
            const byId = new Map();
            for (const file of getComposerFiles(container)) byId.set(file._attachId, { kind: 'file', file });
            for (const poll of container._attachedPolls || []) byId.set(poll.id, { kind: 'poll', poll });
            const seen = new Set(orderedIds);
            const nextFiles = [];
            const nextPolls = [];
            for (const id of orderedIds) {
                const entry = byId.get(id);
                if (!entry) continue;
                if (entry.kind === 'file') nextFiles.push(entry.file);
                else nextPolls.push(entry.poll);
            }
            for (const file of getComposerFiles(container)) if (!seen.has(file._attachId)) nextFiles.push(file);
            for (const poll of container._attachedPolls || []) if (!seen.has(poll.id)) nextPolls.push(poll);
            setComposerFiles(container, nextFiles);
            container._attachedPolls = nextPolls;
            renderSelectedFilePreviews(container);
        },
        restoreOrder: () => renderSelectedFilePreviews(container),
    });
}

export function renderSelectedFilePreviews(container) {
    const previewContainer = container.querySelector('.file-preview-container');
    if (!previewContainer) return;
    const syncTray = () => {
        const editor = container.querySelector('#post-content');
        if (editor) syncAttachTray(container, editor);
    };
    previewContainer.innerHTML = '';
    getComposerFiles(container).forEach((file) => {
        const previewItem = document.createElement('div');
        previewItem.className = 'file-preview-item';
        if (file._attachId) previewItem.dataset.attachId = file._attachId;
        if (file._nyaitterMask) previewItem.classList.add('is-masked');
        previewItem.draggable = true;
        // Reserve the item's only slot now, in file order. Reads may finish
        // out of order or after another render has replaced this item.
        previewContainer.appendChild(previewItem);

        if (file.type.startsWith('image/')) {
            if (typeof file._previewDataUrl === 'string' && file._previewDataUrl.startsWith('data:image/')) {
                previewItem.innerHTML = `<img src="${file._previewDataUrl}" alt="${escapeHTML(file.name)}">`;
                syncTray();
                return;
            }
            const reader = new FileReader();
            reader.onload = (e) => {
                if (previewItem.parentElement !== previewContainer || !getComposerFiles(container).includes(file)) return;
                file._previewDataUrl = e.target.result;
                previewItem.innerHTML = `<img src="${e.target.result}" alt="${escapeHTML(file.name)}">`;
                syncTray();
            };
            reader.readAsDataURL(file);
        } else if (file.type.startsWith('video/')) {
            const reader = new FileReader();
            reader.onload = (e) => {
                if (previewItem.parentElement !== previewContainer || !getComposerFiles(container).includes(file)) return;
                previewItem.innerHTML = `<video src="${e.target.result}" preload="metadata"></video>`;
                syncTray();
            };
            reader.readAsDataURL(file);
        } else if (file.type.startsWith('audio/')) {
            previewItem.innerHTML = `<span>${getEmoji('🎵')} ${getEmoji(escapeHTML(file.name))}</span>`;
            syncTray();
        } else {
            previewItem.innerHTML = `<span>${getEmoji('📄')} ${getEmoji(escapeHTML(file.name))}</span>`;
            syncTray();
        }
    });

    wireComposerTrayHandlers(container, previewContainer);
    setupComposerTrayDrag(container, previewContainer);

    renderPollAttachmentPreviews(container);
    syncTray();
}
