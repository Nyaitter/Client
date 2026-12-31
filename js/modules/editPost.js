import { splitUrlAttachmentMode, serializeUrlAttachments } from '../utils/urlAttachment.js';
import { DOM } from '../dom.js';
import { t } from './i18n.js';
import {
    getAttachDragItem,
    setAttachDragItem,
    clearAttachDragItem,
    attachTrayClickSuppressed,
} from './attachDragState.js';
import { getCurrentUser } from '../state.js';
import { withRequestTimeout } from '../utils/requestTimeout.js';
import { postEditEchoes } from './postEditEcho.js';
import { emoji_picker_create } from './format.js';
import { ICONS } from '../icons.js';
import { trackModalOpen, trackModalClose } from './modalHistory.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getSafeHttpUrl,
    showAppAlert,
    showLoading,
    showToast,
} from '../utils/helpers.js';

import {
    MARKDOWN_ATTACH_DND_TYPE,
    attachMarkdownContentEditor,
    autoResizeMarkdownEditor,
    getMarkdownEditorValue,
    insertMarkdownEditorText,
    loadMarkdownEditor,
    setMarkdownEditorAttachDropHandler,
    setMarkdownEditorAttachmentProvider,
    setupMarkdownEditorPreviewButton,
} from './markdownEditorShim.js';
import {
    attachFileType,
    createAttachProvider,
    ensureAttachPreviewDataUrl,
    getAttachFilePreviewUrl,
    insertAttachItem,
    markAttachTrayDropTarget,
    pollAttachmentCardHtml,
    removeAttachElements,
    revokeFilePreviewUrl,
    setupAttachTrayDrag,
    setupComposerUrlAttachments,
    syncAttachTray,
} from './composerAttach.js';
import {
    closeAttachSettings,
    closePostOptions,
    createAttachmentId,
    getMaskReason,
    getPostingReplyControl,
    handlePostLock,
    handlePostMask,
    openAttachSettings,
    setPostingReplyControl,
    setupPostOptions,
    setupPostToolsOverflowObserver,
    togglePostReplyControlMenu,
    updateEditPostLimitIndicator,
    updatePostToolsOverflow,
} from './composer.js';
import { applySavedPostEdit, refreshDisplayedPost, deleteFilesViaEdgeFunction, uploadFileViaEdgeFunction } from './posts.js';

function hideEditPostModal() {
    closePostOptions(DOM.editPostModalContent);
    DOM.editPostModal.classList.add('hidden');
}

function closeEditPostModal() {
    hideEditPostModal();
    trackModalClose('edit-post');
}

export async function openEditPostModal(postId, onSaved = null) {
    showLoading(true);
    try {
        let post = null;
        try {
            ({ post } = await globalThis.NyaitterClientInstance.posts.get(postId));
        } catch (_) {
            post = null;
        }
        if (!post) throw new Error(t('post.fetch_failed'));

        const isReply = Boolean(post.reply_id || post.replyTo || post.reply_to || post.reply_to_post);
        const original = splitUrlAttachmentMode(String(post.content || ''));
        let currentAttachments = post.attachments || [];
        DOM.editPostModalContent._maskReason = post.mask_reason || '';
        let filesToDelete = new Set();
        let filesToAdd = [];
        // トレイの表示順。既存と新規をまたいだ並べ替えを保存順へ反映するための並び。
        let attachmentOrder = currentAttachments.map((attachment) => String(attachment.id));

        const renderAttachments = () => {
            let html = '';
            for (const id of attachmentOrder) {
                const attachment = currentAttachments.find((entry) => String(entry.id) === id);
                if (attachment) {
                    if (filesToDelete.has(String(attachment.id))) continue;
                    const fileUrl = getSafeHttpUrl(globalThis.NyaitterClientConfig.attachmentFileUrl(attachment.key));
                    let mediaHTML;
                    if (attachment.type === 'poll') {
                        mediaHTML = `<span class="poll-attachment-preview nui-card markdown-attach-poll-card">${pollAttachmentCardHtml(attachment.poll || { title: attachment.name || '' })}</span>`;
                    } else if (attachment.type === 'image' && fileUrl) {
                        mediaHTML = `<img src="${escapeHTML(fileUrl)}" alt="${escapeHTML(attachment.name || '')}">`;
                    } else if (attachment.type === 'video' && fileUrl) {
                        mediaHTML = `<video src="${escapeHTML(fileUrl)}" preload="metadata"></video>`;
                    } else {
                        mediaHTML = `<span>${attachment.type === 'audio' ? '🎵' : '📄'} ${escapeHTML(attachment.name)}</span>`;
                    }
                    html += `
                        <div class="file-preview-item${attachment.mask ? ' is-masked' : ''}" data-attach-id="${escapeHTML(String(attachment.id))}" draggable="true">
                            ${mediaHTML}
                        </div>`;
                    continue;
                }
                const file = filesToAdd.find((entry) => entry._attachId === id);
                if (!file) continue;
                let mediaHTML;
                if (file.type.startsWith('image/') || file.type.startsWith('video/')) {
                    if (!file._previewUrl) file._previewUrl = URL.createObjectURL(file);
                    mediaHTML = file.type.startsWith('image/')
                        ? `<img src="${file._previewUrl}" alt="${escapeHTML(file.name)}">`
                        : `<video src="${file._previewUrl}" preload="metadata"></video>`;
                } else {
                    mediaHTML = `<span>${file.type.startsWith('audio/') ? '🎵' : '📄'} ${escapeHTML(file.name)}</span>`;
                }
                html += `
                    <div class="file-preview-item${file._nyaitterMask ? ' is-masked' : ''}" data-attach-id="${escapeHTML(file._attachId)}" draggable="true">
                        ${mediaHTML}
                    </div>`;
            }
            return html;
        };

        const updatePreview = () => {
            const container = DOM.editPostModalContent.querySelector('.file-preview-container');
            if (container) {
                container.innerHTML = renderAttachments();
                setupAttachTrayDrag(container, {
                    getEditor: () => editPostEditor,
                    resolveDragItem: (itemEl) => {
                        const id = itemEl.dataset.attachId || '';
                        const attachment = currentAttachments.find(
                            (a) => String(a.id) === id && !filesToDelete.has(String(a.id)),
                        );
                        if (attachment) return { kind: 'existing', attachment, source: DOM.editPostModalContent };
                        const file = filesToAdd.find((entry) => entry._attachId === id);
                        return file ? { kind: 'new', file, source: DOM.editPostModalContent } : null;
                    },
                    commitOrder: (orderedIds) => {
                        const known = new Set(attachmentOrder);
                        const next = orderedIds.filter((id) => known.has(id));
                        for (const id of attachmentOrder) {
                            if (!next.includes(id)) next.push(id);
                        }
                        attachmentOrder = next;
                        updatePreview();
                    },
                    restoreOrder: () => updatePreview(),
                });
            }
            const editorEl = DOM.editPostModalContent.querySelector('#edit-post-textarea');
            if (editorEl) syncAttachTray(DOM.editPostModalContent, editorEl);
        };

        DOM.editPostModalContent.innerHTML = `
            <div class="post-form">
                <img ${userAvatarAttributes(getCurrentUser())} class="user-icon nui-avatar" alt="your icon">
                <button type="button" class="modal-close-btn" aria-label="${t('common.close')}">×</button>
                <div class="form-content">
                    <div class="markdown-textarea-editor post-content-editor"><textarea id="edit-post-textarea" class="markdown-content-editor" rows="5" spellcheck="true" data-markdown-content-editor data-server-input-limit="post_content_length">${escapeHTML(original.content)}</textarea><div class="markdown-editor-paint" aria-hidden="true"><div class="markdown-editor-placeholder"></div><div class="markdown-editor-preview hidden"></div><div class="markdown-editor-selection"></div><div class="markdown-editor-composition"></div><div class="markdown-editor-caret"></div></div></div>
                    <div class="file-preview-container">${renderAttachments()}</div>
                    <div class="post-form-actions post-composer-actions">
                        <div class="post-form-tools-row">
                            <div class="post-edit-tools">
                                <div class="post-tool-subgroup post-insert-tools">
                                    <button type="button" class="attachment-button" title="${t('post.add_file')}" aria-label="${t('post.add_file')}">${ICONS.attachment}</button>
                                    <button type="button" class="emoji-pic-button" title="${t('composer.emoji')}" aria-label="${t('composer.emoji')}">${ICONS.emoji}</button>
                                </div>
                                <div class="post-tool-subgroup post-editor-mode-tools"></div>
                            </div>
                            <div class="post-tools-group post-tools-right-start post-composer-options" role="group" aria-label="${t('composer.options')}">
                                <div class="post-tool-subgroup post-audience-tools">
                                    <button type="button" class="post-tool-btn post-lock-button ${post.lock ? 'active' : ''}" title="${post.lock ? t('composer.private') : t('group.visibility.open')}" aria-label="${post.lock ? t('composer.private') : t('group.visibility.open')}" aria-pressed="${post.lock ? 'true' : 'false'}">${ICONS.lock}</button>
                                    ${!isReply ? `<button type="button" class="post-tool-btn post-reply-control-button" title="${t('composer.reply_control.everyone')}" aria-label="${t('composer.reply_control.everyone')}" aria-haspopup="menu" aria-expanded="false">${ICONS.reply_control}</button>` : ''}
                                </div>
                                <div class="post-tool-subgroup post-attribute-tools">
                                    <button type="button" class="post-tool-btn post-mask-button ${post.mask ? 'active' : ''}" title="${t('post.mask_title')}" aria-label="${t('post.mask_title')}" aria-haspopup="menu" aria-expanded="false">${ICONS.mask}</button>
                                </div>
                            </div>
                        </div>
                        <div class="post-form-submit-row">
                            <button id="update-post-button" class="nui-button" data-nui="button">${t('common.save')}</button>
                        </div>
                        <input type="file" id="edit-file-input" class="hidden" multiple>
                        <div id="emoji-picker" class="hidden"></div>
                        <div class="post-reply-control-menu hidden" role="menu"></div>
                        <div class="post-mask-menu hidden" role="menu"></div>
                    </div>
                </div>
            </div>
        `;

        setPostingReplyControl(DOM.editPostModalContent, post.reply_control || post.replyControl || 'everyone');
        const editEmojiBtn = DOM.editPostModalContent.querySelector('.emoji-pic-button');
        if (editEmojiBtn) {
            let editPickerInstance = null;
            let editPickerLoading = false;
            editEmojiBtn.addEventListener('click', async (event) => {
                event.stopPropagation();
                const existingPicker = DOM.editPostModalContent.querySelector('#emoji-picker');
                if (existingPicker && !existingPicker.classList.contains('hidden')) {
                    existingPicker.classList.add('hidden');
                    return;
                }
                if (existingPicker && editPickerInstance) {
                    existingPicker.classList.remove('hidden');
                    return;
                }
                if (editPickerLoading) return;
                editPickerLoading = true;
                try {
                    editPickerInstance = await emoji_picker_create({
                        triggerButton: editEmojiBtn,
                        onEmojiSelect: (value) => {
                            const targetEditor = DOM.editPostModalContent.querySelector('#edit-post-textarea');
                            if (targetEditor && value) {
                                insertMarkdownEditorText(targetEditor, value);
                            }
                            DOM.editPostModalContent.querySelector('#emoji-picker')?.classList.add('hidden');
                        },
                        onClickOutside: () => {
                            DOM.editPostModalContent.querySelector('#emoji-picker')?.classList.add('hidden');
                        },
                    });
                    const pickerPlaceholder = DOM.editPostModalContent.querySelector('#emoji-picker');
                    if (pickerPlaceholder) {
                        pickerPlaceholder.replaceWith(editPickerInstance);
                        editPickerInstance.classList.remove('hidden');
                    } else {
                        DOM.editPostModalContent.querySelector('.post-form-actions')?.appendChild(editPickerInstance);
                    }
                } catch (error) {
                    console.error('絵文字ピッカーの初期化に失敗しました:', error);
                } finally {
                    editPickerLoading = false;
                }
            });
        }
        await loadMarkdownEditor();
        let editPostEditor = DOM.editPostModalContent.querySelector('#edit-post-textarea');
        editPostEditor = attachMarkdownContentEditor(editPostEditor) || editPostEditor;
        setupMarkdownEditorPreviewButton(DOM.editPostModalContent, editPostEditor);
        if (editPostEditor) {
            editPostEditor.dataset.explicitUrlAttachments = String(original.explicit);
            setMarkdownEditorAttachmentProvider(editPostEditor, createAttachProvider((id) => {
                const attachment = currentAttachments.find(
                    (a) => String(a.id) === id && !filesToDelete.has(a.id) && !filesToDelete.has(String(a.id)),
                );
                if (attachment) {
                    if (attachment.type === 'poll') {
                        return {
                            ...(attachment.poll || {}),
                            type: 'poll',
                            title: attachment.poll?.title || attachment.name || '',
                            options: attachment.poll?.options || [],
                        };
                    }
                    return {
                        type: attachment.type,
                        name: attachment.name || '',
                        url: getSafeHttpUrl(globalThis.NyaitterClientConfig.attachmentFileUrl(attachment.key)),
                        mask: Boolean(attachment.mask),
                    };
                }
                const file = filesToAdd.find((entry) => entry._attachId === id);
                if (file) {
                    return {
                        type: attachFileType(file),
                        name: file.name,
                        url: getAttachFilePreviewUrl(file),
                        mask: Boolean(file._nyaitterMask),
                    };
                }
                return null;
            }, editPostEditor));
            setupComposerUrlAttachments(editPostEditor, openAttachSettings, { legacy: !original.explicit });
            const editDropInsert = () => {
                const dragItem = getAttachDragItem();
                if (!dragItem) return;
                clearAttachDragItem();
                // ドラッグ元のフォームが違うものや、既に外されたものは挿入しない。
                if (dragItem.source && dragItem.source !== DOM.editPostModalContent) return;
                if (dragItem.kind === 'existing') {
                    const stillAttached = currentAttachments.some(
                        (a) => String(a.id) === String(dragItem.attachment.id) && !filesToDelete.has(String(a.id)),
                    );
                    if (!stillAttached) return;
                }
                if (dragItem.kind === 'new' && !filesToAdd.includes(dragItem.file)) return;
                void insertAttachItem(DOM.editPostModalContent, editPostEditor, dragItem, { onInserted: () => updatePreview() });
            };
            setMarkdownEditorAttachDropHandler(editPostEditor, editDropInsert);
            editPostEditor.addEventListener('input', () => syncAttachTray(DOM.editPostModalContent, editPostEditor));
            editPostEditor.addEventListener('input', () => updateEditPostLimitIndicator?.(DOM.editPostModalContent));
            updateEditPostLimitIndicator?.(DOM.editPostModalContent);
            editPostEditor.addEventListener('nyaitter-attach-action', (event) => {
                const id = event.detail?.id || '';
                const block = event.detail?.block;
                if (!block) return;
                const attachment = currentAttachments.find(
                    (a) => String(a.id) === id && !filesToDelete.has(a.id) && !filesToDelete.has(String(a.id)),
                );
                if (attachment) {
                    openAttachSettings(block, {
                        masked: Boolean(attachment.mask),
                        onToggleMask: attachment.type === 'poll' ? null : () => {
                            attachment.mask = !attachment.mask;
                            block.classList.toggle('is-masked', Boolean(attachment.mask));
                            updatePreview();
                        },
                        onRemove: () => {
                            filesToDelete.add(String(attachment.id));
                            attachmentOrder = attachmentOrder.filter((entry) => entry !== String(attachment.id));
                            removeAttachElements(editPostEditor, id);
                            updatePreview();
                        },
                    });
                    return;
                }
                const file = filesToAdd.find((entry) => entry._attachId === id);
                if (!file) return;
                openAttachSettings(block, {
                    masked: Boolean(file._nyaitterMask),
                    onToggleMask: () => {
                        file._nyaitterMask = !file._nyaitterMask;
                        block.classList.toggle('is-masked', Boolean(file._nyaitterMask));
                        updatePreview();
                    },
                    onRemove: () => {
                        removeAttachElements(editPostEditor, id);
                        const index = filesToAdd.indexOf(file);
                        if (index >= 0) filesToAdd.splice(index, 1);
                        attachmentOrder = attachmentOrder.filter((entry) => entry !== file._attachId);
                        revokeFilePreviewUrl(file);
                        if (file._attachKey) {
                            void deleteFilesViaEdgeFunction([file._attachKey], { asUserId: file._attachUserId });
                            file._attachKey = null;
                            file._attachUserId = null;
                        }
                        updatePreview();
                    },
                });
            });
            editPostEditor.addEventListener('nyaitter-attach-dragstart', () => {
                closeAttachSettings();
                markAttachTrayDropTarget(DOM.editPostModalContent);
            });
            editPostEditor.addEventListener('nyaitter-attach-dragout', (event) => {
                // 本文の外へ持ち出したアタッチメントは、トレイの上で離したら本文から外す。
                const { id, clientX, clientY } = event.detail || {};
                if (!id) return;
                const tray = DOM.editPostModalContent.querySelector('.file-preview-container');
                const rect = tray?.getBoundingClientRect();
                if (!rect || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
                removeAttachElements(editPostEditor, id);
                updatePreview();
            });
            updatePreview();
        }
        DOM.editPostModalContent.querySelector('.post-reply-control-button')?.addEventListener('click', () => {
            togglePostReplyControlMenu(DOM.editPostModalContent);
        });
        DOM.editPostModalContent.querySelector('.post-mask-button')?.addEventListener('click', () => {
            handlePostMask(DOM.editPostModalContent);
        });
        DOM.editPostModalContent.querySelector('.post-lock-button')?.addEventListener('click', () => {
            handlePostLock(DOM.editPostModalContent);
        });
        setupPostOptions(DOM.editPostModalContent);
        setupPostToolsOverflowObserver(DOM.editPostModalContent);

        DOM.editPostModal.querySelector('#update-post-button').onclick = () =>
            handleUpdatePost(postId, currentAttachments, filesToAdd, Array.from(filesToDelete), onSaved, attachmentOrder, original);
        DOM.editPostModal.querySelector('.modal-close-btn').onclick = () =>
            closeEditPostModal();

        DOM.editPostModal.querySelector('.attachment-button').onclick = () => {
            DOM.editPostModal.querySelector('#edit-file-input').click();
        };

        DOM.editPostModal.querySelector('#edit-file-input').onchange = (e) => {
            const files = Array.from(e.target.files);
            const usedIds = new Set([
                ...currentAttachments.map((attachment) => String(attachment.id)),
                ...filesToAdd.map((file) => file._attachId).filter(Boolean),
            ]);
            files.forEach((file) => {
                ensureAttachPreviewDataUrl(file);
                if (!file._attachId) file._attachId = createAttachmentId(usedIds);
            });
            filesToAdd.push(...files);
            attachmentOrder.push(...files.map((file) => file._attachId).filter(Boolean));
            updatePreview();
        };

        DOM.editPostModalContent.querySelector('.file-preview-container').onclick = (e) => {
            if (attachTrayClickSuppressed()) return;
            const item = e.target.closest?.('.file-preview-item');
            if (!item) return;
            const id = item.dataset.attachId || '';
            const attachment = currentAttachments.find(
                (a) => String(a.id) === id && !filesToDelete.has(String(a.id)),
            );
            if (attachment) {
                openAttachSettings(item, {
                    masked: Boolean(attachment.mask),
                    onToggleMask: attachment.type === 'poll' ? null : () => {
                        attachment.mask = !attachment.mask;
                        updatePreview();
                    },
                    onRemove: () => {
                        filesToDelete.add(String(attachment.id));
                        attachmentOrder = attachmentOrder.filter((entry) => entry !== String(attachment.id));
                        removeAttachElements(editPostEditor, String(attachment.id));
                        updatePreview();
                    },
                });
                return;
            }
            const file = filesToAdd.find((entry) => entry._attachId === id);
            if (!file) return;
            openAttachSettings(item, {
                masked: Boolean(file._nyaitterMask),
                onToggleMask: () => {
                    file._nyaitterMask = !file._nyaitterMask;
                    updatePreview();
                },
                onRemove: () => {
                    const index = filesToAdd.indexOf(file);
                    if (index >= 0) filesToAdd.splice(index, 1);
                    attachmentOrder = attachmentOrder.filter((entry) => entry !== file._attachId);
                    removeAttachElements(editPostEditor, file._attachId);
                    revokeFilePreviewUrl(file);
                    if (file._attachKey) {
                        void deleteFilesViaEdgeFunction([file._attachKey], { asUserId: file._attachUserId });
                        file._attachKey = null;
                        file._attachUserId = null;
                    }
                    updatePreview();
                },
            });
        };

        DOM.editPostModalContent.querySelector('.file-preview-container').ondragstart = (e) => {
            const item = e.target.closest?.('.file-preview-item');
            if (!item) return;
            const id = item.dataset.attachId || '';
            const attachment = currentAttachments.find(
                (a) => String(a.id) === id && !filesToDelete.has(String(a.id)),
            );
            if (attachment) {
                setAttachDragItem({ kind: 'existing', attachment, source: DOM.editPostModalContent });
            } else {
                const file = filesToAdd.find((entry) => entry._attachId === id);
                if (!file) return;
                setAttachDragItem({ kind: 'new', file, source: DOM.editPostModalContent });
            }
            e.dataTransfer?.setData(MARKDOWN_ATTACH_DND_TYPE, 'attach');
            e.dataTransfer?.setData('text/plain', '');
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
        };

        DOM.editPostModal.classList.remove('hidden');
        trackModalOpen('edit-post', hideEditPostModal);
        updatePostToolsOverflow(DOM.editPostModalContent);
        if (editPostEditor) {
            autoResizeMarkdownEditor(editPostEditor);
            editPostEditor.focus();
        }
    } catch (error) {
        console.error(error);
        showAppAlert(error.message || t('post.edit_load_failed'));
    } finally {
        showLoading(false);
    }
}

export async function handleUpdatePost(postId, originalAttachments, filesToAdd, filesToDeleteIds, onSaved = null, attachmentOrder = [], original = null) {
    const viewer = getCurrentUser();
    const client = globalThis.NyaitterClientInstance;
    if (!viewer || !client) return;
    const isCurrent = () => getCurrentUser() === viewer && globalThis.NyaitterClientInstance === client;
    const newContent = getMarkdownEditorValue(
        DOM.editPostModal.querySelector('#edit-post-textarea'),
    ).trim();
    const maskActive = DOM.editPostModal.querySelector('.post-mask-button')?.classList.contains('active') || false;
    const lockActive = DOM.editPostModal.querySelector('.post-lock-button')?.classList.contains('active') || false;
    const replyControlValue = getPostingReplyControl(DOM.editPostModalContent);

    if (!newContent) return showAppAlert(t('post.edit_content_required'));

    const button = DOM.editPostModal.querySelector('#update-post-button');
    if (button?.disabled) return;
    if (button) {
        button.disabled = true;
        button.textContent = t('common.saving');
    }
    showLoading(true);

    let confirmed = false;
    let echo;
    let echoHandled = false;
    try {
        let newUploadedAttachments = [];
        if (filesToAdd.length > 0) {
            for (const file of filesToAdd) {
                if (!isCurrent()) return;
                const key = file._attachKey ? file._attachKey : await uploadFileViaEdgeFunction(file);
                file._attachKey = key;
                const fileType = file.type.startsWith('image/')
                    ? 'image'
                    : file.type.startsWith('video/')
                      ? 'video'
                      : file.type.startsWith('audio/')
                        ? 'audio'
                        : 'file';
                newUploadedAttachments.push({
                    type: fileType,
                    id: file._attachId,
                    key,
                    name: file.name,
                    ...(fileType === 'image' && Number.isInteger(file._attachWidth) && file._attachWidth > 0
                        && Number.isInteger(file._attachHeight) && file._attachHeight > 0
                        ? { width: file._attachWidth, height: file._attachHeight }
                        : {}),
                    ...(file._nyaitterMask ? { mask: true } : {}),
                });
            }
        }

        let finalAttachments = originalAttachments
            .filter((att) => !filesToDeleteIds.includes(String(att.id)))
            .map((att) => (att.type === 'poll'
                ? { id: att.id, type: 'poll', poll_id: att.poll_id }
                : att));
        finalAttachments.push(...newUploadedAttachments);
        if (Array.isArray(attachmentOrder) && attachmentOrder.length > 0) {
            const orderIndex = new Map(attachmentOrder.map((id, index) => [String(id), index]));
            finalAttachments = finalAttachments
                .map((att, index) => ({ att, index }))
                .sort((a, b) => {
                    const aOrder = orderIndex.has(String(a.att.id)) ? orderIndex.get(String(a.att.id)) : Number.MAX_SAFE_INTEGER;
                    const bOrder = orderIndex.has(String(b.att.id)) ? orderIndex.get(String(b.att.id)) : Number.MAX_SAFE_INTEGER;
                    return aOrder - bOrder || a.index - b.index;
                })
                .map(({ att }) => att);
        }

        const maskReasonValue = maskActive ? getMaskReason(DOM.editPostModalContent).trim() || null : null;
        if (!isCurrent()) return;
        echo = postEditEchoes.begin(postId, viewer, client);
        const result = await withRequestTimeout(12000, signal => client.request(
            'PUT', `/posts/${encodeURIComponent(postId)}`, {
                signal,
                body: {
                    content: original?.explicit || newContent.includes('[attach=@url')
                        ? serializeUrlAttachments(newContent) : newContent,
                    attachments: finalAttachments,
                    mask: maskActive,
                    mask_reason: maskReasonValue,
                    lock: lockActive,
                    reply_control: replyControlValue,
                    wait_for_save: true,
                    edit_request_id: echo?.id,
                },
            },
        ));
        if (!isCurrent()) return;
        if (result?.queued === true) {
            showToast(t('post.edit_save_unconfirmed'));
            return;
        }
        const saved = result?.post;
        if (result?.success !== true || result.queued !== false || !saved || Number(saved.id) !== Number(postId)
            || typeof saved.content !== 'string' || !Array.isArray(saved.attachments)) {
            showToast(t('post.edit_save_unconfirmed'));
            return;
        }
        confirmed = true;
        try {
            if (!echo || echo.canApply()) {
                await applySavedPostEdit(saved, () => isCurrent() && (!echo || echo.canApply()));
            }
            echoHandled = true;
        } catch (error) {
            console.error('Saved post could not be redrawn', error);
        }
        if (!isCurrent() || DOM.editPostModal.querySelector('#update-post-button') !== button) return;

        closeEditPostModal();
        if (typeof onSaved === 'function') {
            await onSaved();
        }
    } catch (e) {
        console.error(e);
        if (confirmed || !isCurrent()) return;
        if (e.name === 'TimeoutError' || e.name === 'AbortError' || e instanceof TypeError) {
            showToast(t('post.edit_save_unconfirmed'));
        } else {
            showAppAlert(t('post.update_failed'));
        }
    } finally {
        if (echo?.finish(echoHandled) && isCurrent()) {
            void refreshDisplayedPost(postId).catch(error => console.error(error));
        }
        if (button) {
            button.disabled = false;
            button.textContent = t('common.save');
            updateEditPostLimitIndicator?.(DOM.editPostModalContent);
        }
        showLoading(false);
    }
}

