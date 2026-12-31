// Real app adapter for MCS Message: SDK calls, E2EE, attachments and typing.
// The UI modules only depend on the object returned here, never on the SDK.

import { getCurrentUser } from '../../../state.js';
import { cacheUser } from '../../cache.js';
import {
    fetchDmRoomPage,
    uploadDmAttachments,
    ensureDmConversationKey,
} from '../../dm.js';
import {
    dmE2EDecryptMessage,
    dmE2EEncryptContent,
    prepareDmTypingEncryption,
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

        async prepareMessage(dmId, { ownerId, content, files, replyTo, memberIds }) {
            const verifyAccount = () => {
                if (Number(getCurrentUser()?.id) !== Number(ownerId)) {
                    throw new Error('Account changed');
                }
            };
            verifyAccount();
            const [plaintext, ensured] = await Promise.all([
                prepareDmText(content),
                ensureDmConversationKey(dmId, memberIds),
            ]);
            verifyAccount();
            let e2e;
            if (ensured) {
                e2e = await dmE2EEncryptContent(dmId, plaintext, memberIds, ensured);
                if (!e2e) {
                    const error = new Error('conversation key is not available');
                    error.code = 'dm-key-blocked';
                    throw error;
                }
            }
            verifyAccount();
            let uploaded;
            try {
                if (files.length) uploaded = await uploadDmAttachments(dmId, files, ensured);
                verifyAccount();
            } catch (error) {
                const uploadedFileIds = uploaded?.uploadedFileIds || error?.uploadedFileIds;
                if (uploadedFileIds?.length && Number(getCurrentUser()?.id) === Number(ownerId)) {
                    void deleteFilesViaEdgeFunction(uploadedFileIds).catch(() => {});
                }
                throw error;
            }
            return {
                plaintext,
                message: {
                    content: e2e ? '' : plaintext,
                    ...(e2e ? { e2e } : {}),
                    ...(uploaded?.attachmentsData?.length ? { attachments: uploaded.attachmentsData } : {}),
                    ...(replyTo ? { reply_to: replyTo } : {}),
                },
            };
        },

        async sendMessage(dmId, { ownerId, requestId, message }) {
            if (Number(getCurrentUser()?.id) !== Number(ownerId)) throw new Error('Account changed');
            return sdk().request('POST', `/dm/${encodeURIComponent(String(dmId))}/messages`, {
                body: { message, request_id: requestId },
                signal: AbortSignal.timeout(30_000),
            });
        },

        async editMessage(dmId, message, newText, members = []) {
            const prepared = await prepareDmText(newText);
            let payload = { content: prepared };
            if (message?.e2e) {
                const ensured = await ensureDmConversationKey(dmId, members);
                const e2e = await dmE2EEncryptContent(dmId, prepared, members, ensured);
                if (!e2e) {
                    const error = new Error('conversation key is not available');
                    error.code = 'dm-key-blocked';
                    throw error;
                }
                payload = { e2e };
            }
            const result = await sdk().dm.editMessage(String(dmId), String(messageKeyOf(message)), payload);
            return { ...result, plaintext: prepared };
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

        async markRead(dmId, messageId) {
            return sdk().dm.markAsRead(String(dmId), { messageId });
        },

        prepareTypingEncryption(dmId) {
            return prepareDmTypingEncryption(dmId);
        },

        async encryptTypingPreview(dmId, text, key) {
            return key ? dmE2EEncryptContent(dmId, text, [], key) : null;
        },

        decryptTypingPreview(dmId, e2e, ownerId) {
            // Never resolve mentions in unpublished text.
            return dmE2EDecryptMessage(dmId, { e2e }, ownerId);
        },

        async sendTyping(dmId, body) {
            const instance = sdk();
            const path = `/dm/${encodeURIComponent(String(dmId))}/typing`;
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

        async getCallState(dmId, { signal } = {}) {
            return sdk().request('GET', `/calls/dm/${encodeURIComponent(String(dmId))}`, { signal });
        },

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
