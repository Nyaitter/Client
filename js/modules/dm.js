import { t } from './i18n.js';
import { getCurrentUser } from '../state.js';
import { ensureConversationKey, encryptDmAttachment, seedDmAttachment } from './dmCrypto.js';
import { uploadFileViaEdgeFunction } from './uploads.js';
import { showAppAlert, showAppConfirm, showLoading } from '../utils/helpers.js';

export async function fetchDmRoomPage(dmId, { limit = 30, before = null, markRead = false } = {}) {
    return globalThis.NyaitterClientInstance.dm.get(String(dmId), {
        limit,
        before: before != null && before !== '' ? before : undefined,
        markRead: markRead ? true : undefined,
    });
}

export async function uploadDmAttachments(dmId, files, ensured) {
    const attachmentsData = [];
    const uploadedFileIds = [];
    const viewerId = getCurrentUser()?.id;
    try {
        for (const file of files) {
            if (ensured) {
                const { file: containerFile, meta } = await encryptDmAttachment(file, ensured);
                const fileId = await uploadFileViaEdgeFunction(containerFile);
                uploadedFileIds.push(fileId);
                const attachment = { id: fileId, e2e: { v: 1, kv: ensured.version } };
                if (viewerId === getCurrentUser()?.id) seedDmAttachment(dmId, attachment, meta, file);
                attachmentsData.push(attachment);
            } else {
                const fileId = await uploadFileViaEdgeFunction(file);
                uploadedFileIds.push(fileId);
                const fileType = file.type.startsWith('image/')
                    ? 'image'
                    : file.type.startsWith('video/')
                      ? 'video'
                      : file.type.startsWith('audio/')
                        ? 'audio'
                        : 'file';
                attachmentsData.push({ type: fileType, id: fileId, name: file.name });
            }
        }
    } catch (error) {
        error.uploadedFileIds = uploadedFileIds;
        throw error;
    }
    return { attachmentsData, uploadedFileIds };
}

export async function ensureDmConversationKey(dmId, memberIds) {
    if (!memberIds || memberIds.length === 0) return null;
    const ensured = await ensureConversationKey(dmId, memberIds);
    if (ensured?.blocked) {
        const error = new Error('conversation key is not available');
        error.code = 'dm-key-blocked';
        throw error;
    }
    return ensured;
}

export async function handleDmButtonClick(targetUserId, onOpenConversation = null) {
    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    showLoading(true);

    try {
        const normalizedTargetUserId = Number(targetUserId);
        if (!Number.isInteger(normalizedTargetUserId) || normalizedTargetUserId < 0) {
            throw new Error(t('dm.partner_check_failed'));
        }

        let data = null;
        let error = null;
        try {
            data = await globalThis.NyaitterClientInstance.dm.create({ members: [normalizedTargetUserId] });
        } catch (e) {
            error = e;
        }
        const dmId = data?.dm?.id || data?.id || null;

        if (error || !dmId) throw new Error(error?.message || t('dm.start_failed'));

        if (typeof onOpenConversation === 'function') {
            onOpenConversation(dmId);
        } else {
            window.location.hash = `#dm/${encodeURIComponent(String(dmId))}`;
        }
    } catch (e) {
        console.error('DM開始エラー:', e);
        showAppAlert(e.message || t('dm.could_not_start'));
    } finally {
        showLoading(false);
    }
}

export async function handleAcceptDmRequest(dmId, onComplete = null) {
    showLoading(true);
    try {
        await globalThis.NyaitterClientInstance.dm.accept(dmId);

        if (typeof onComplete === 'function') await onComplete();
    } catch (e) {
        showAppAlert(e.message || t('dm.approve_failed'));
    } finally {
        showLoading(false);
    }
}

export async function handleDeclineDmRequest(dmId, onComplete = null) {
    const confirm = await showAppConfirm(t('dm.request_delete_confirm'));
    if (!confirm) return;
    showLoading(true);

    try {
        await globalThis.NyaitterClientInstance.dm.decline(dmId);

        if (typeof onComplete === 'function') await onComplete();
        else window.location.hash = '#dm';
    } catch (e) {
        showAppAlert(e.message || t('dm.request_delete_failed'));
    } finally {
        showLoading(false);
    }
}
