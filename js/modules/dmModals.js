import { t } from './i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { rankAvatarAttributes } from './rankAvatarIntegration.js';
import { getCurrentUser } from '../state.js';
import {
    getEmoji,
    emoji_picker_create,
} from './format.js';
import {
    cacheUser,
    getCachedUser,
    cacheUsers,
    invalidateDmCaches,
    getDmCacheKey,
} from './cache.js';
import { getScreenDataCache } from './auxiliaryCaches.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getUserDisplayId,
    showAppAlert,
    showLoading,
} from '../utils/helpers.js';
import { trackModalOpen, trackModalClose } from './modalHistory.js';
import { dmE2EDecryptMessage } from './dmCrypto.js';

let D = {};

export function registerDmModalsDeps(nextDeps) {
    D = nextDeps;
}

// The markdown editor is only needed once a message is edited, so it is
// imported on first use instead of during initial page load.
let markdownEditorModule = null;
let markdownEditorPromise = null;
function loadMarkdownEditor() {
    if (!markdownEditorPromise) {
        markdownEditorPromise = import('./editor.js').then(
            (module) => {
                markdownEditorModule = module;
                return module;
            },
            (error) => {
                markdownEditorPromise = null;
                throw error;
            },
        );
    }
    return markdownEditorPromise;
}

function getMarkdownEditorValue(editor) {
    if (markdownEditorModule) return markdownEditorModule.getMarkdownEditorValue(editor);
    if (editor instanceof HTMLTextAreaElement) {
        return String(editor.value ?? '').replace(/\r\n?/g, '\n');
    }
    if (editor instanceof HTMLElement) {
        void loadMarkdownEditor();
        return String(editor.textContent || '').replace(/\r\n?/g, '\n');
    }
    return '';
}

function insertMarkdownEditorText(editor, value) {
    if (markdownEditorModule) {
        markdownEditorModule.insertMarkdownEditorText(editor, value);
        return;
    }
    void loadMarkdownEditor().then((module) => module.insertMarkdownEditorText(editor, value));
}

function attachMarkdownContentEditor(editor) {
    return markdownEditorModule ? markdownEditorModule.attachMarkdownContentEditor(editor) : editor;
}

function setupMarkdownEditorPreviewButton(container, editor) {
    if (markdownEditorModule) {
        markdownEditorModule.setupMarkdownEditorPreviewButton(container, editor);
        return;
    }
    void loadMarkdownEditor().then((module) => module.setupMarkdownEditorPreviewButton(container, editor));
}

function closeDmManageModal() {
    D.hideDmManageModal();
    trackModalClose('dm-manage');
}

export async function openDmManageModal(dmId, onComplete = null) {
    const modal = DOM.dmManageModal;
    const content = DOM.dmManageModalContent;
    if (!modal || !content) return;
    showLoading(true);

    try {
        const dm = await D.fetchDmRoom(dmId, { limit: 1 });
        if (!dm) throw new Error(t('dm.info_fetch_failed'));

        const currentUserId = getCurrentUser()?.id;
        const isHost = Number(dm.host_id ?? dm.host) === Number(currentUserId);
        const memberIds = (dm.member || dm.users || []).map(Number);

        const batchData = await globalThis.NyaitterClientInstance.users.getBatch(memberIds).catch(() => null);
        const members = Array.isArray(batchData?.users) ? batchData.users : null;
        if (members) {
            for (const u of members) {
                if (u && Number.isInteger(Number(u.id))) cacheUser(u);
            }
            cacheUsers(members);
        }
        const previewUsers = (members || memberIds.map((uid) => getCachedUser(uid)).filter(Boolean))
            .filter((u) => Number(u.id) !== Number(currentUserId));

        content.innerHTML = `
            <div class="dm-modal-body nui-modal-body">
                <div class="modal-heading">
                    <h3 id="dm-manage-modal-title" class="nui-modal-title">${t('dm.manage_title')}</h3>
                </div>
                ${isHost ? `
                <div class="nui-field">
                    <label for="dm-manage-title-input">${t('dm.group_name_label')}</label>
                    <input id="dm-manage-title-input" class="nui-input" type="text" value="${escapeHTML(dm.title || '')}" placeholder="${t('dm.title_unset_placeholder')}">
                </div>` : (dm.title ? `
                <div class="nui-field">
                    <label>${t('dm.group_name_label')}</label>
                    <p class="dm-manage-title-text">${getEmoji(escapeHTML(dm.title))}</p>
                </div>` : '')}
                ${isHost ? `
                <div class="dm-manage-section">
                    <h4 class="nui-section-title">${t('dm.icon_heading')}</h4>
                    <div class="dm-manage-icon-row">
                        <button type="button" class="dm-manage-icon-preview" id="dm-manage-icon-pick-btn" title="${t('group.icon_select_title')}" aria-label="${t('group.icon_select_title')}">${D.getDmRoomAvatarHtml(dm, previewUsers, getCurrentUser())}</button>
                        ${dm.icon_data ? `<div class="dm-manage-icon-actions"><button type="button" id="dm-manage-icon-remove-btn" class="nui-button-secondary" data-nui="button-secondary">${t('dm.icon_remove')}</button></div>` : ''}
                        <input type="file" id="dm-manage-icon-input" accept="image/*" hidden>
                    </div>
                </div>` : ''}
                <div class="dm-manage-section">
                    <h4 class="nui-section-title">${t('dm.members_heading', { count: memberIds.length })}</h4>
                    <div class="dm-manage-member-list nui-list" data-nui="list"></div>
                </div>
                ${isHost ? `
                <div class="dm-manage-section">
                    <div class="nui-field">
                        <label for="dm-manage-add-input">${t('dm.add_member_label')}</label>
                        <input id="dm-manage-add-input" class="nui-input" type="text" placeholder="${t('dmscreen.search_placeholder')}">
                    </div>
                    <div class="dm-manage-add-results nui-list" data-nui="list"></div>
                </div>` : ''}
                <div class="dm-manage-actions-footer nui-actions">
                    <button type="button" id="dm-manage-leave-btn" class="nui-button-danger" data-nui="button-danger">${t('dm.leave_group_button')}</button>
                    ${isHost ? `<button type="button" id="dm-manage-disband-btn" class="nui-button-danger" data-nui="button-danger">${t('dm.disband_button')}</button>` : ''}
                </div>
            </div>
        `;

        const listEl = content.querySelector('.dm-manage-member-list');
        memberIds.forEach((uid) => {
            const user = getCachedUser(uid) || { id: uid, name: `user${uid}` };
            const isUserHost = Number(dm.host_id ?? dm.host) === Number(uid);
            const isMe = Number(uid) === Number(currentUserId);
            const item = document.createElement('div');
            item.className = 'dm-manage-member-item nui-list-item nui-row';
            item.setAttribute('data-nui', 'list-item');
            item.innerHTML = `
                <img ${rankAvatarAttributes(user)} ${userAvatarAttributes(user)} class="user-icon nui-avatar" alt="">
                <div class="nui-list-copy">
                    <span class="nui-list-title">${getEmoji(escapeHTML(user.name))}</span>
                    <span class="nui-list-meta">${escapeHTML(getUserDisplayId(user))}</span>
                </div>
                ${isUserHost ? `<span class="nui-badge nui-badge-accent">${t('dm.host_badge')}</span>` : ''}
                ${isHost && !isMe ? `
                <div class="dm-manage-member-actions">
                    <button type="button" class="set-host-btn nui-button-secondary" data-nui="button-secondary" data-uid="${uid}">${t('dm.make_host_button')}</button>
                    <button type="button" class="remove-member-btn nui-button-danger" data-nui="button-danger" data-uid="${uid}">${t('post.delete')}</button>
                </div>` : ''}
            `;
            listEl.appendChild(item);
        });

        const addInput = content.querySelector('#dm-manage-add-input');
        const addResults = content.querySelector('.dm-manage-add-results');
        if (addInput && addResults) {
            let searchTimeout;
            addInput.addEventListener('input', () => {
                clearTimeout(searchTimeout);
                searchTimeout = setTimeout(async () => {
                    const query = addInput.value.trim();
                    if (query.length < 1) {
                        addResults.innerHTML = '';
                        return;
                    }
                    const searchData = await globalThis.NyaitterClientInstance.users
                        .search({ query, limit: 8 })
                        .catch(() => null);
                    const users = Array.isArray(searchData?.users) ? searchData.users : [];
                    for (const u of users) {
                        if (u && Number.isInteger(Number(u.id))) cacheUser(u);
                    }
                    const candidates = (users || []).filter((u) => !memberIds.includes(Number(u.id)));
                    if (candidates.length > 0) {
                        cacheUsers(candidates);
                        addResults.innerHTML = candidates
                            .map(
                                (u) => `
                        <div class="dm-search-user-item nui-list-item" data-nui="list-item" data-user-id="${escapeHTML(String(u.id))}">
                            <img ${rankAvatarAttributes(u)} ${userAvatarAttributes(u)} class="user-icon dm-search-user-icon nui-avatar" alt="">
                            <div class="dm-search-user-info nui-list-copy">
                                <span class="dm-search-user-name nui-list-title">${getEmoji(escapeHTML(u.name))}</span>
                                <span class="dm-search-user-handle nui-list-meta">${escapeHTML(getUserDisplayId(u))}</span>
                            </div>
                        </div>`,
                            )
                            .join('');
                    } else {
                        addResults.innerHTML = `<div class="dm-search-empty nui-empty-text">${t('dmscreen.no_matching_users')}</div>`;
                    }
                }, 250);
            });
            addResults.addEventListener('click', (e) => {
                const userDiv = e.target.closest('[data-user-id]');
                if (userDiv) {
                    void D.handleAddDmMember(dmId, userDiv.dataset.userId, onComplete);
                }
            });
        }

        content.querySelectorAll('.set-host-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                void D.handleSetHostDmMember(dmId, btn.dataset.uid, onComplete);
            });
        });

        content.querySelectorAll('.remove-member-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                void D.handleRemoveDmMember(dmId, btn.dataset.uid, onComplete);
            });
        });

        content.querySelector('#dm-manage-leave-btn')?.addEventListener('click', () => {
            void D.handleLeaveDm(dmId, onComplete);
        });

        content.querySelector('#dm-manage-disband-btn')?.addEventListener('click', () => {
            void D.handleDisbandDm(dmId, onComplete);
        });

        const titleInput = content.querySelector('#dm-manage-title-input');
        if (titleInput) {
            let savedTitle = dm.title || '';
            const saveTitle = async () => {
                const next = titleInput.value.trim();
                if (!next || next === savedTitle) return;
                if (await D.handleUpdateDmTitle(dmId, next, onComplete)) savedTitle = next;
            };
            titleInput.addEventListener('blur', () => { void saveTitle(); });
            titleInput.addEventListener('keydown', (event) => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    titleInput.blur();
                }
            });
        }

        const iconInput = content.querySelector('#dm-manage-icon-input');
        const refreshListItemAvatar = (updatedDm) => {
            if (!updatedDm) return;
            const wrap = document.querySelector(`.dm-list-item[data-dm-id="${CSS.escape(String(dmId))}"] .dm-list-item-avatar-wrap`);
            if (!wrap) return;
            const badge = wrap.querySelector('.dm-avatar-unread-badge');
            wrap.innerHTML = D.getDmRoomAvatarHtml({ ...dm, icon_data: updatedDm.icon_data }, previewUsers, getCurrentUser());
            if (badge) wrap.appendChild(badge);
        };
        content.querySelector('#dm-manage-icon-pick-btn')?.addEventListener('click', () => iconInput?.click());
        iconInput?.addEventListener('change', () => {
            const file = iconInput.files?.[0];
            if (!file || !file.type.startsWith('image/')) return;
            const reader = new FileReader();
            reader.onload = (event) => {
                const img = new Image();
                img.onload = async () => {
                    const MAX_DIMENSION = 300;
                    let { width, height } = img;
                    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
                        if (width > height) {
                            height = Math.round((height * MAX_DIMENSION) / width);
                            width = MAX_DIMENSION;
                        } else {
                            width = Math.round((width * MAX_DIMENSION) / height);
                            height = MAX_DIMENSION;
                        }
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                    try {
                        const result = await globalThis.NyaitterClientInstance.dm.updateRoom(dmId, { iconData: canvas.toDataURL(file.type) });
                        refreshListItemAvatar(result?.dm);
                        invalidateDmCaches(dmId);
                        await openDmManageModal(dmId, onComplete);
                        if (typeof onComplete === 'function') await onComplete();
                    } catch (e) {
                        showAppAlert(e.message || t('dm.icon_update_failed'));
                    }
                };
                img.src = event.target.result;
            };
            reader.readAsDataURL(file);
        });
        content.querySelector('#dm-manage-icon-remove-btn')?.addEventListener('click', async () => {
            try {
                const result = await globalThis.NyaitterClientInstance.dm.updateRoom(dmId, { iconData: '' });
                refreshListItemAvatar(result?.dm);
                invalidateDmCaches(dmId);
                await openDmManageModal(dmId, onComplete);
                if (typeof onComplete === 'function') await onComplete();
            } catch (e) {
                showAppAlert(e.message || t('dm.icon_update_failed'));
            }
        });

        modal.querySelector('.modal-close-btn')?.addEventListener('click', () => {
            closeDmManageModal();
        });

        modal.classList.remove('hidden');
        trackModalOpen('dm-manage', closeDmManageModal);
    } catch (e) {
        showAppAlert(e.message || t('dm.manage_show_failed'));
    } finally {
        showLoading(false);
    }
}

export async function openDmEditModal(dmId, messageId, onComplete = null, messageArg = null) {
    const modal = DOM.editDmMessageModal;
    const content = DOM.editDmMessageModalContent;
    if (!modal || !content) return;
    showLoading(true);

    try {
        let message = messageArg && String(messageArg.id) === String(messageId) ? messageArg : null;
        const dmConversationCacheKey = getDmCacheKey('conversation', String(dmId));
        if (!message) {
            const cachedPayload = getScreenDataCache(dmConversationCacheKey);
            const cachedDm = Array.isArray(cachedPayload?.dm) ? cachedPayload.dm[0] : cachedPayload?.dm;
            const cachedPosts = Array.isArray(cachedDm?.post) ? cachedDm.post : (Array.isArray(cachedDm?.messages) ? cachedDm.messages : []);
            message = cachedPosts.find((m) => String(m.id) === String(messageId));
        }

        if (!message) {
            let before = null;
            for (let page = 0; page < 10 && !message; page += 1) {
                const pageData = await D.fetchDmRoomPage(dmId, { limit: 100, before }).catch(() => null);
                if (!D.isActiveDmConversation(dmId)) return;
                if (!pageData) throw new Error(t('dm.messages_fetch_failed'));
                const fetchedDm = Array.isArray(pageData.dm) ? pageData.dm[0] : null;
                const fetchedPosts = Array.isArray(fetchedDm?.post) ? fetchedDm.post : [];
                message = fetchedPosts.find((m) => String(m.id) === String(messageId));
                if (message || !fetchedDm?.has_more_messages || fetchedPosts.length === 0) break;
                before = fetchedPosts[0].id;
            }
        }

        if (!message) throw new Error(t('dm.message_not_found'));
        if (Number(message.userid) !== Number(getCurrentUser()?.id) || message.type !== 'user' || message.deleted || message.deleted_at) {
            throw new Error(t('dm.message_not_editable'));
        }
        let initialText = message.content || message.message || '';
        if (message.e2e) {
            const decrypted = await dmE2EDecryptMessage(dmId, message, getCurrentUser()?.id);
            if (decrypted === null) throw new Error(t('dm.message_not_editable'));
            initialText = decrypted;
        }

        content.innerHTML = `
            <div class="dm-modal-body nui-modal-body">
                <div class="modal-heading">
                    <h3 id="edit-dm-modal-title" class="nui-modal-title">${t('dm.edit_message_title')}</h3>
                </div>
                <div class="dm-edit-content">
                    <div class="markdown-textarea-editor dm-edit-editor">
                        <textarea id="edit-dm-textarea" class="markdown-content-editor dm-edit-textarea" rows="4" spellcheck="true" data-markdown-content-editor data-server-input-limit="dm_content_length">${escapeHTML(initialText)}</textarea>
                        <div class="markdown-editor-paint" aria-hidden="true">
                            <div class="markdown-editor-placeholder"></div>
                            <div class="markdown-editor-preview hidden"></div>
                            <div class="markdown-editor-selection"></div>
                            <div class="markdown-editor-composition"></div>
                            <div class="markdown-editor-caret"></div>
                        </div>
                    </div>
                    <div class="dm-edit-footer">
                        <div class="dm-edit-tools">
                            <button type="button" class="emoji-pic-button dm-edit-tool-btn" title="${t('dm.emoji_select_title')}">${ICONS.emoji}</button>
                            <div id="emoji-picker" class="hidden"></div>
                        </div>
                        <div class="dm-edit-actions">
                            <button type="button" class="login-secondary-button dm-edit-cancel-btn nui-button-secondary" data-nui="button-secondary">${t('common.cancel')}</button>
                            <button type="button" id="update-dm-btn" class="settings-primary-button nui-button" data-nui="button">${t('common.save')}</button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const closeEditDmModal = () => {
            modal.classList.add('hidden');
            trackModalClose('edit-dm-message');
        };

        const editDmEmojiBtn = content.querySelector('.emoji-pic-button');
        if (editDmEmojiBtn) {
            let editDmPickerInstance = null;
            let editDmPickerLoading = false;
            editDmEmojiBtn.addEventListener('click', async (event) => {
                event.stopPropagation();
                const existingPicker = content.querySelector('#emoji-picker');
                if (existingPicker && !existingPicker.classList.contains('hidden')) {
                    existingPicker.classList.add('hidden');
                    return;
                }
                if (existingPicker && editDmPickerInstance) {
                    existingPicker.classList.remove('hidden');
                    return;
                }
                if (editDmPickerLoading) return;
                editDmPickerLoading = true;
                try {
                    editDmPickerInstance = await emoji_picker_create({
                        triggerButton: editDmEmojiBtn,
                        onEmojiSelect: (value) => {
                            const targetEditor = content.querySelector('#edit-dm-textarea');
                            if (targetEditor && value) {
                                insertMarkdownEditorText(targetEditor, value);
                            }
                            content.querySelector('#emoji-picker')?.classList.add('hidden');
                        },
                        onClickOutside: () => {
                            content.querySelector('#emoji-picker')?.classList.add('hidden');
                        },
                    });
                    const pickerPlaceholder = content.querySelector('#emoji-picker');
                    if (pickerPlaceholder) {
                        pickerPlaceholder.replaceWith(editDmPickerInstance);
                        editDmPickerInstance.classList.remove('hidden');
                    } else {
                        content.querySelector('.dm-edit-tools')?.appendChild(editDmPickerInstance);
                    }
                } catch (error) {
                    console.error('絵文字ピッカーの初期化に失敗しました:', error);
                } finally {
                    editDmPickerLoading = false;
                }
            });
        }
        await loadMarkdownEditor();
        let editDmEditor = content.querySelector('#edit-dm-textarea');
        editDmEditor = attachMarkdownContentEditor(editDmEditor) || editDmEditor;
        setupMarkdownEditorPreviewButton(content, editDmEditor);

        content.querySelector('#update-dm-btn')?.addEventListener('click', async () => {
            const updatedText = getMarkdownEditorValue(content.querySelector('#edit-dm-textarea')).trim();
            const hasAttachments = Array.isArray(message.attachments) && message.attachments.length > 0;
            if (!updatedText && !(message.e2e && hasAttachments)) return showAppAlert(t('dm.message_required'));
            closeEditDmModal();
            await D.handleUpdateDmMessage(dmId, messageId, updatedText, onComplete, message);
        });

        content.querySelector('.dm-edit-cancel-btn')?.addEventListener('click', () => {
            closeEditDmModal();
        });

        modal.querySelector('.modal-close-btn')?.addEventListener('click', () => {
            closeEditDmModal();
        });

        modal.classList.remove('hidden');
        trackModalOpen('edit-dm-message', closeEditDmModal);
    } catch (e) {
        showAppAlert(e.message || t('post.edit_load_failed'));
    } finally {
        showLoading(false);
    }
}
