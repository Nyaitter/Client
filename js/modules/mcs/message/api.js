// Real app adapter for MCS Message: SDK calls, E2EE, attachments and typing.
// The UI modules only depend on the object returned here, never on the SDK.

import { getCurrentUser, getActiveDmMemberIds } from '../../../state.js';
import { cacheUser } from '../../cache.js';
import {
    fetchDmRoomPage,
    uploadDmAttachments,
    ensureDmConversationKey,
    createDmRequestId,
} from '../../dm.js';
import {
    dmE2EDecryptMessage,
    dmE2EEncryptContent,
    decryptDmAttachmentMeta,
    decryptDmAttachment,
    downloadDmEncryptedAttachment,
} from '../../dmCrypto.js';
import { prepareDmText } from '../../dmText.js';
import { ensureMentionedUsersCached } from '../../posts.js';
import { deleteFilesViaEdgeFunction } from '../../uploads.js';
import { getAttachmentImagePreviewUrl } from '../../../utils/deferredHelpers.js';
import { downloadUserFile, getSafeHttpUrl } from '../../../utils/helpers.js';

const sdk = () => globalThis.NyaitterClientInstance;

function rememberMembers(members) {
    for (const member of members || []) {
        if (member && typeof member === 'object') cacheUser(member);
    }
}

function attachmentTypeOf(file) {
    if (file.type.startsWith('image/')) return 'image';
    if (file.type.startsWith('video/')) return 'video';
    if (file.type.startsWith('audio/')) return 'audio';
    return 'file';
}

export function createMessageApi({ onUsersCached = null } = {}) {
    const remember = (members) => {
        rememberMembers(members);
        onUsersCached?.();
    };
    return {
        async listThreads({ limit = 50, offset = 0 } = {}) {
            const data = await sdk().dm.list({ limit, offset });
            remember(data?.members);
            return data || {};
        },

        async getConversation(dmId, { limit = 30, before = null, markRead = false } = {}) {
            const payload = await fetchDmRoomPage(dmId, { limit, before, markRead });
            remember(payload?.members);
            return payload || {};
        },

        async decryptMessage(dmId, message) {
            if (!message?.e2e) return message?.content ?? message?.message ?? '';
            try {
                const text = await dmE2EDecryptMessage(dmId, message, getCurrentUser()?.id);
                if (typeof text === 'string') {
                    await ensureMentionedUsersCached([text]).catch(() => {});
                    return text;
                }
                return null;
            } catch (_) {
                return null;
            }
        },

        async sendMessage(dmId, { content = '', files = [], replyTo = null, memberIds = [] } = {}) {
            const user = getCurrentUser();
            if (!user) throw new Error('login required');
            const members = Array.isArray(memberIds) && memberIds.length
                ? memberIds
                : (getActiveDmMemberIds() || []);
            const prepared = content ? await prepareDmText(content) : '';
            let ensured = null;
            let uploaded = { attachmentsData: [], uploadedFileIds: [] };
            try {
                if (members.length) ensured = await ensureDmConversationKey(dmId, members);
                if (files.length) uploaded = await uploadDmAttachments(dmId, files, members, ensured);
                const messageObject = {
                    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                    type: 'user',
                    userid: user.id,
                    content: prepared,
                    message: prepared,
                    attachments: uploaded.attachmentsData,
                    created_at: new Date().toISOString(),
                    ...(replyTo ? { reply_to: replyTo } : {}),
                };
                let wire = messageObject;
                if (ensured) {
                    const e2e = await dmE2EEncryptContent(dmId, prepared, members, ensured);
                    if (!e2e) {
                        const error = new Error('conversation key is not available');
                        error.code = 'dm-key-blocked';
                        throw error;
                    }
                    wire = { ...messageObject, content: '', message: '', e2e };
                }
                const data = await sdk().dm.sendMessage(String(dmId), {
                    message: wire,
                    requestId: createDmRequestId(),
                });
                return { message: data?.message || null, requestId: data?.message?.request_id };
            } catch (error) {
                if (uploaded.uploadedFileIds?.length) {
                    deleteFilesViaEdgeFunction(uploaded.uploadedFileIds).catch(() => {});
                }
                throw error;
            }
        },

        async editMessage(dmId, message, newText) {
            const prepared = await prepareDmText(newText);
            let payload = { content: prepared };
            if (message?.e2e) {
                let members = getActiveDmMemberIds() || [];
                if (!members.length) {
                    const dmPayload = await fetchDmRoomPage(dmId, { limit: 1 }).catch(() => null);
                    members = (dmPayload?.dm?.[0]?.member || []).map(Number);
                }
                const ensured = await ensureDmConversationKey(dmId, members);
                const e2e = await dmE2EEncryptContent(dmId, prepared, members, ensured);
                if (!e2e) {
                    const error = new Error('conversation key is not available');
                    error.code = 'dm-key-blocked';
                    throw error;
                }
                payload = { e2e };
            }
            return sdk().dm.editMessage(String(dmId), String(messageKeyOf(message)), payload);
        },

        async deleteMessage(dmId, messageId) {
            return sdk().dm.deleteMessage(String(dmId), String(messageId));
        },

        async addReaction(dmId, messageId, emoji) {
            return requestReaction('POST', dmId, messageId, emoji);
        },

        async removeReaction(dmId, messageId, emoji) {
            return requestReaction('DELETE', dmId, messageId, emoji);
        },

        async markRead(dmId) {
            return sdk().dm.markAsRead(String(dmId));
        },

        async sendTyping(dmId, active, streamId, seq) {
            const instance = sdk();
            const path = `/dm/${encodeURIComponent(String(dmId))}/typing`;
            const body = { active: Boolean(active), stream_id: streamId, seq: Number(seq) || 1 };
            if (typeof instance?.request === 'function') {
                return instance.request('POST', path, { body });
            }
            const url = globalThis.NyaitterClientConfig?.apiUrl?.(path);
            if (!url) return null;
            return fetch(url, {
                method: 'POST',
                credentials: 'include',
                cache: 'no-store',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify(body),
            });
        },

        async decryptAttachmentMeta(dmId, attachment) {
            try {
                return await decryptDmAttachmentMeta(dmId, attachment);
            } catch (_) {
                return null;
            }
        },

        async decryptAttachment(dmId, attachment) {
            try {
                const result = await decryptDmAttachment(dmId, attachment);
                if (!result?.url) return null;
                // dmCrypto は blob URL をキャッシュして再利用するため、こちらでは revoke しない。
                return { url: result.url, meta: result.meta || null, objectUrl: false };
            } catch (_) {
                return null;
            }
        },

        getAttachmentUrl(attachment) {
            const raw = globalThis.NyaitterClientConfig?.attachmentFileUrl?.(attachment?.id);
            return getSafeHttpUrl(raw) || '';
        },

        getAttachmentPreviewUrl(url) {
            return getAttachmentImagePreviewUrl(url) || url;
        },

        async downloadAttachment(dmId, attachment) {
            if (attachment?.e2e) {
                const ok = await downloadDmEncryptedAttachment(dmId, attachment);
                if (!ok) throw new Error('download failed');
                return true;
            }
            await downloadUserFile(
                String(attachment?.id || ''),
                String(attachment?.name || 'file').slice(0, 255),
            );
            return true;
        },

        async getCallState(dmId) {
            try {
                const info = await sdk().calls.getDmCall(String(dmId));
                return { active: Boolean(info?.active) };
            } catch (_) {
                return { active: false };
            }
        },

        attachmentTypeOf,
    };
}

function messageKeyOf(message) {
    return message?.id != null && message.id !== '' ? String(message.id) : String(message?._tempId ?? '');
}

async function requestReaction(method, dmId, messageId, emoji) {
    const path = `/dm/${encodeURIComponent(String(dmId))}/messages/${encodeURIComponent(String(messageId))}/reactions`;
    const body = { reaction: emoji };
    const instance = sdk();
    if (typeof instance?.request === 'function') {
        return instance.request(method, path, { body });
    }
    const url = globalThis.NyaitterClientConfig?.apiUrl?.(path);
    if (!url) {
        const error = new Error('Reaction service is unavailable');
        error.status = 0;
        throw error;
    }
    const response = await fetch(url, {
        method,
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        const error = new Error(data?.error || `HTTP ${response.status}`);
        error.status = response.status;
        error.code = data?.code;
        throw error;
    }
    return data;
}
