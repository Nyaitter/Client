import { t } from './i18n.js';
import { DOM } from '../dom.js';
import { rankAvatarAttributes } from './rankAvatarIntegration.js';
import { getCurrentUser } from '../state.js';
import { getEmoji } from './format.js';
import { cacheUser, getCachedUser, cacheUsers } from './cache.js';
import { avatarImageAttributes, userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getUserDisplayId,
    showAppAlert,
    showAppConfirm,
    showLoading,
} from '../utils/helpers.js';
import { trackModalOpen, trackModalClose, trackModalForget } from './modalHistory.js';
import { ensureConversationKey } from './dmCrypto.js';
import { fetchDmRoomPage } from './dm.js';
import { router } from '../router.js';

async function fetchDmRoom(dmId) {
    const data = await fetchDmRoomPage(dmId, { limit: 1 });
    return data?.dm?.[0];
}

async function refreshRoom(dmId, onComplete) {
    await openDmManageModal(dmId, onComplete);
    await onComplete?.();
}

async function updateRoom(dmId, changes, onComplete, failureKey) {
    try {
        await globalThis.NyaitterClientInstance.dm.updateRoom(dmId, changes);
        await refreshRoom(dmId, onComplete);
    } catch (error) {
        showAppAlert(error.message || t(failureKey));
    }
}

async function changeMember(dmId, memberId, add, onComplete) {
    const id = Number(memberId);
    if (add && (!Number.isSafeInteger(id) || id <= 0)) {
        return showAppAlert(t('dm.valid_id_required'));
    }
    try {
        const dm = await fetchDmRoom(dmId);
        if (!dm) return;
        const current = (dm.member || dm.users || []).map(Number);
        if (add && current.includes(id)) return showAppAlert(t('dm.already_member'));
        const member = add ? [...new Set([...current, id])] : current.filter(value => value !== id);
        await globalThis.NyaitterClientInstance.dm.updateRoom(dmId, { member });
        await ensureConversationKey(dmId, member).catch(error => console.error(error));
        await refreshRoom(dmId, onComplete);
    } catch (error) {
        showAppAlert(error.message || t(add ? 'dm.member_add_failed' : 'dm.member_remove_failed'));
    }
}

async function leaveRoom(dmId, disband, onComplete) {
    if (!await showAppConfirm(t(disband ? 'dm.disband_confirm' : 'dm.leave_group_confirm'))) return;
    try {
        const rooms = globalThis.NyaitterClientInstance.dm;
        if (disband) await rooms.delete(dmId);
        else await rooms.leave(dmId);
        DOM.dmManageModal.classList.add('hidden');
        trackModalForget('dm-manage');
        window.location.hash = '#dm';
        await router();
        await onComplete?.();
    } catch (error) {
        showAppAlert(error.message || t(disband ? 'dm.disband_failed' : 'dm.leave_group_failed'));
    }
}

function getDmRoomAvatarHtml(dm, otherUsers, currentUser) {
    const roomIcon = typeof dm?.icon_data === 'string' && dm.icon_data.trim() !== '' ? dm.icon_data.trim() : null;
    if (roomIcon) {
        return `<img ${avatarImageAttributes(roomIcon)} class="dm-list-item-avatar nui-avatar" alt="">`;
    }
    const users = Array.isArray(otherUsers) ? otherUsers.filter(Boolean) : [];
    if (users.length === 0) {
        if (!currentUser) return '';
        return `<img ${rankAvatarAttributes(currentUser)} ${userAvatarAttributes(currentUser)} class="dm-list-item-avatar nui-avatar" alt="">`;
    }
    if (users.length === 1) {
        return `<img ${rankAvatarAttributes(users[0])} ${userAvatarAttributes(users[0])} class="dm-list-item-avatar nui-avatar" alt="">`;
    }
    const usersById = new Map(users.map((u) => [Number(u.id), u]));
    const orderedIds = Array.isArray(dm?.icon_member_ids) && dm.icon_member_ids.length > 0
        ? dm.icon_member_ids
        : users.map((u) => u.id);
    const picked = orderedIds.map((id) => usersById.get(Number(id))).filter(Boolean).slice(0, 3);
    // グループの合成アイコンには重ね表示を付けない。
    if (picked.length <= 1) {
        const user = picked[0] || users[0];
        return `<img ${userAvatarAttributes(user)} class="dm-list-item-avatar nui-avatar" alt="">`;
    }
    const subs = picked.slice(1);
    const subHtml = subs.length === 1
        ? `<img ${userAvatarAttributes(subs[0])} class="dm-composite-sub dm-composite-sub-right" alt="">`
        : `<img ${userAvatarAttributes(subs[0])} class="dm-composite-sub dm-composite-sub-center" alt="">
            <img ${userAvatarAttributes(subs[1])} class="dm-composite-sub dm-composite-sub-right" alt="">`;
    return `<div class="dm-group-avatar-composite">
            <img ${userAvatarAttributes(picked[0])} class="dm-composite-main" alt="">
            ${subHtml}
        </div>`;
}

function closeDmManageModal() {
    DOM.dmManageModal.classList.add('hidden');
    trackModalClose('dm-manage');
}

export async function openDmManageModal(dmId, onComplete = null) {
    const modal = DOM.dmManageModal;
    const content = DOM.dmManageModalContent;
    if (!modal || !content) return;
    showLoading(true);

    try {
        const dm = await fetchDmRoom(dmId);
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
                        <button type="button" class="dm-manage-icon-preview" id="dm-manage-icon-pick-btn" title="${t('group.icon_select_title')}" aria-label="${t('group.icon_select_title')}">${getDmRoomAvatarHtml(dm, previewUsers, getCurrentUser())}</button>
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
                    void changeMember(dmId, userDiv.dataset.userId, true, onComplete);
                }
            });
        }

        content.querySelectorAll('.set-host-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                void updateRoom(dmId, { hostId: Number(btn.dataset.uid) }, onComplete, 'dm.host_change_failed');
            });
        });

        content.querySelectorAll('.remove-member-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                void changeMember(dmId, btn.dataset.uid, false, onComplete);
            });
        });

        content.querySelector('#dm-manage-leave-btn')?.addEventListener('click', () => {
            void leaveRoom(dmId, false, onComplete);
        });

        content.querySelector('#dm-manage-disband-btn')?.addEventListener('click', () => {
            void leaveRoom(dmId, true, onComplete);
        });

        const titleInput = content.querySelector('#dm-manage-title-input');
        if (titleInput) {
            let savedTitle = dm.title || '';
            const saveTitle = async () => {
                const next = titleInput.value.trim();
                if (!next || next === savedTitle) return;
                try {
                    await globalThis.NyaitterClientInstance.dm.updateRoom(dmId, { title: next });
                    await onComplete?.();
                    savedTitle = next;
                } catch (error) {
                    showAppAlert(error.message || t('dm.title_update_failed'));
                }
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
                    await updateRoom(dmId, { iconData: canvas.toDataURL(file.type) }, onComplete, 'dm.icon_update_failed');
                };
                img.src = event.target.result;
            };
            reader.readAsDataURL(file);
        });
        content.querySelector('#dm-manage-icon-remove-btn')?.addEventListener('click', () => {
            void updateRoom(dmId, { iconData: '' }, onComplete, 'dm.icon_update_failed');
        });

        modal.querySelector('.modal-close-btn')?.addEventListener('click', closeDmManageModal);
        modal.classList.remove('hidden');
        trackModalOpen('dm-manage', closeDmManageModal);
    } catch (e) {
        showAppAlert(e.message || t('dm.manage_show_failed'));
    } finally {
        showLoading(false);
    }
}
