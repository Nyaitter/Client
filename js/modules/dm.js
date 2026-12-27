import { postTextWithoutUrlAttachments } from '../utils/urlAttachment.js';
import { getLanguage, t } from './i18n.js';
import { autoTranslateEnabled, whenVisible } from './translate.js';
import { languageDisplayName, sameLanguage, translateText } from './translateText.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
export async function fetchDmRoomPage(dmId, { limit = 30, before = null, markRead = false } = {}) {
    return globalThis.NyaitterClientInstance.dm.get(String(dmId), {
        limit,
        before: before != null && before !== '' ? before : undefined,
        markRead: markRead ? true : undefined,
    });
}

async function fetchDmRoom(dmId, options = {}) {
    const data = await fetchDmRoomPage(dmId, options);
    return Array.isArray(data?.dm) ? data.dm[0] || null : null;
}

import { router } from '../router.js';
import { rankAvatarAttributes } from './rankAvatarIntegration.js';
import {
    getCurrentUser,
    getAllUsersCache,
    getActiveDmId,
    setActiveDmId,
    getLastRenderedMessageId,
    setLastRenderedMessageId,
    getPendingRealtimeDmMessages,
    getActiveDmMemberIds,
    setActiveDmMemberIds,
} from '../state.js';
import {
    dmE2EDecryptMessage,
    dmE2EEncryptContent,
    ensureConversationKey,
    encryptDmAttachment,
    seedDmAttachment,
    decryptDmAttachmentMeta,
    decryptDmAttachment,
    downloadDmEncryptedAttachment,
} from './dmCrypto.js';
import {
    ensureMentionedUsersCached,
} from './posts.js';
import { prepareDmText } from './dmText.js';
import { uploadFileViaEdgeFunction } from './uploads.js';
import {
    getEmoji,
    emoji_picker_create,
} from './format.js';
import { renderNyarkDown } from './nyarkdown.js';
import {
    cacheUser,
    getCachedUser,
    cacheUsers,
    invalidateDmCaches,
    getDmCacheKey,
} from './cache.js';
import { getScreenDataCache } from './auxiliaryCaches.js';
import { avatarImageAttributes, userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getUserDisplayId,
    getSafeHttpUrl,
    formatPostTimestamp,
    showAppAlert,
    showAppConfirm,
    showAppPrompt,
    showLoading,
} from '../utils/helpers.js';
import { getAttachmentImagePreviewUrl } from '../utils/deferredHelpers.js';
import { trackModalOpen, trackModalClose, trackModalForget } from './modalHistory.js';
import '../iconsExtra.js';

function hideDmManageModal() {
    DOM.dmManageModal?.classList.add('hidden');
}

export function createDmRequestId() {
    if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
}

async function renderEncryptedDmAttachment(dmId, attachment) {
    const meta = await decryptDmAttachmentMeta(dmId, attachment);
    const attachmentName = escapeHTML(
        String(meta?.name || t('post.attachment_fallback')).slice(0, 255),
    );
    const key = escapeHTML(String(attachment.id));
    const kv = escapeHTML(String(attachment.e2e?.kv || ''));
    const dm = escapeHTML(String(dmId || ''));
    let itemHTML = '<div class="attachment-item">';
    if (meta?.kind === 'image') {
        const decrypted = await decryptDmAttachment(dmId, attachment);
        if (decrypted) {
            const blobURL = escapeHTML(decrypted.url);
            const dimensions = meta.width && meta.height
                ? ` width="${meta.width}" height="${meta.height}"`
                : '';
            itemHTML += `<img src="${blobURL}" alt="${attachmentName}" class="attachment-image" loading="lazy" decoding="async"${dimensions} data-action="open-image" data-url="${blobURL}">`;
        }
    } else if (meta?.kind === 'video' || meta?.kind === 'audio') {
        itemHTML += `<button type="button" class="attachment-media-load" data-action="load-dm-media" data-dm-id="${dm}" data-key="${key}" data-e2e-kv="${kv}" data-kind="${meta.kind}">${escapeHTML(t('dm.attachment_load'))}</button>`;
    }
    itemHTML += `<a href="#" class="attachment-download-link" data-action="download-attachment" data-dm-id="${dm}" data-key="${key}" data-e2e-kv="${kv}" data-name="${attachmentName}">${getEmoji('📄')} ${attachmentName}</a>`;
    itemHTML += '</div>';
    return itemHTML;
}

export async function downloadDmAttachment(dmId, attachmentId, kv) {
    const ok = await downloadDmEncryptedAttachment(dmId, {
        id: attachmentId,
        e2e: { v: 1, kv: Number(kv) },
    });
    if (!ok) showAppAlert(t('post.attachment_download_failed'));
}

export async function loadDmEncryptedMedia(element) {
    const dmId = element.dataset.dmId;
    const attachment = {
        id: element.dataset.key,
        e2e: { v: 1, kv: Number(element.dataset.e2eKv) },
    };
    element.disabled = true;
    const decrypted = await decryptDmAttachment(dmId, attachment);
    if (!decrypted) {
        element.disabled = false;
        showAppAlert(t('post.attachment_download_failed'));
        return;
    }
    const media = document.createElement(element.dataset.kind === 'audio' ? 'audio' : 'video');
    media.src = decrypted.url;
    media.controls = true;
    if (media.tagName === 'VIDEO') media.playsInline = true;
    media.preload = 'metadata';
    element.replaceWith(media);
    media.play?.().catch(() => {});
}

// 暗号化できる会話では添付を .nye にして送り、できない会話では従来どおり送る。
export async function uploadDmAttachments(dmId, files, memberIds, ensured) {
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

function renderDmBubble(content, { before = '', after = '' } = {}) {
    return `<div class="dm-message">${before}<div class="dm-message-content">${content}</div>${after}</div>`;
}

function renderDmSenderAvatar(user, userId = user.id) {
    return `<a href="#profile/${escapeHTML(String(userId))}" class="dm-user-link" tabindex="-1" aria-hidden="true">
        <img ${rankAvatarAttributes(user)} ${userAvatarAttributes(user)} class="dm-message-icon" alt="">
    </a>`;
}

function renderDmTypingRow(userId) {
    const user = getAllUsersCache().get(userId) || {};
    const template = document.createElement('template');
    template.innerHTML = `<div class="dm-message-container received">
        ${renderDmSenderAvatar(user, userId)}
        <div class="dm-message-wrapper">
            <div class="dm-message-meta"><a href="#profile/${userId}" class="dm-user-link dm-user-name">${getEmoji(escapeHTML(user.name || t('dm.unknown_name')))}</a></div>
            <div class="dm-message-bubble-row">
                ${renderDmBubble('<span class="dm-typing-dots" aria-hidden="true"><i></i><i></i><i></i></span>')}
            </div>
        </div>
    </div>`;
    return template.content.firstElementChild;
}

export function createDmTypingRenderer(typingPreview) {
    const typingRows = new Map();
    return (rows) => {
        const view = typingPreview.parentElement;
        const followsNewest = view.scrollTop >= -8;
        const visible = rows.slice(0, 5);
        const users = new Set(visible.map(({ userId }) => userId));
        for (const [userId, { row }] of typingRows) {
            if (users.has(userId)) continue;
            row.remove();
            typingRows.delete(userId);
        }
        visible.forEach(({ userId, text }, index) => {
            let item = typingRows.get(userId);
            if (!item) {
                const row = renderDmTypingRow(userId);
                const content = row.querySelector('.dm-message-content');
                const draft = document.createTextNode('');
                content.prepend(draft);
                item = { row, draft };
                typingRows.set(userId, item);
            }
            if (item.draft.data !== text) item.draft.data = text;
            const current = typingPreview.children[index];
            if (current !== item.row) typingPreview.insertBefore(item.row, current || null);
        });
        typingPreview.hidden = visible.length === 0;
        if (followsNewest) view.scrollTop = 0;
    };
}

export async function renderDmMessage(msg, dmId = null, visibleMessages = []) {
    const currentUserId = getCurrentUser()?.id;
    const decrypted = msg.e2e ? await dmE2EDecryptMessage(dmId, msg, currentUserId) : null;
    const plaintext = decrypted ?? (msg.e2e
        ? t('dm.key_code.encrypted_unavailable')
        : (msg.content || msg.message || ''));
    await ensureMentionedUsersCached([plaintext]);

    if (msg.type === 'system') {
        const formattedContent = renderNyarkDown(
            plaintext,
            getAllUsersCache(),
            { allowMarkdown: true },
        );
        return `<div class="dm-system-message">${formattedContent}</div>`;
    }

    let attachmentsHTML = '';
    if (msg.attachments && msg.attachments.length > 0) {
        attachmentsHTML += '<div class="attachments-container">';
        for (const attachment of msg.attachments) {
            if (attachment.e2e) {
                attachmentsHTML += await renderEncryptedDmAttachment(dmId, attachment);
                continue;
            }
            const safeAttachmentUrl = getSafeHttpUrl(globalThis.NyaitterClientConfig.attachmentFileUrl(attachment.id));
            if (!safeAttachmentUrl) continue;
            const fileUrl = escapeHTML(safeAttachmentUrl);
            const previewURL = escapeHTML(
                getAttachmentImagePreviewUrl(safeAttachmentUrl),
            );
            const attachmentName = escapeHTML(
                String(attachment.name || t('post.attachment_fallback')).slice(0, 255),
            );

            let itemHTML = '<div class="attachment-item">';
            if (attachment.type === 'image') {
                itemHTML += `<img src="${previewURL}" alt="${attachmentName}" class="attachment-image" loading="lazy" decoding="async" data-action="open-image" data-url="${fileUrl}">`;
            } else if (attachment.type === 'video') {
                itemHTML += `<video src="${fileUrl}" controls playsinline preload="metadata"></video>`;
            } else if (attachment.type === 'audio') {
                itemHTML += `<audio src="${fileUrl}" controls></audio>`;
            }

            itemHTML += `<a href="${fileUrl}" class="attachment-download-link" data-action="download-attachment" data-key="${escapeHTML(String(attachment.id))}" data-name="${attachmentName}">${getEmoji('📄')} ${attachmentName}</a>`;
            itemHTML += '</div>';
            attachmentsHTML += itemHTML;
        }
        attachmentsHTML += '</div>';
    }

    const formattedContent = plaintext
        ? renderNyarkDown(plaintext, getAllUsersCache(), { allowMarkdown: true })
        : '';
    const sent = Number(msg.userid) === Number(currentUserId);
    const time = formatPostTimestamp(msg);
    const target = msg.reply_to && visibleMessages.find((item) => String(item.id) === String(msg.reply_to));
    const canDescribeTarget = target && target.type === 'user' && !target.e2e && !target.deleted && !target.deleted_at
        && !getCurrentUser()?.block?.includes(Number(target.userid));
    const targetName = canDescribeTarget ? (getAllUsersCache().get(target.userid)?.name || t('dm.unknown_name')) : '';
    const targetContent = canDescribeTarget ? String(target.content || target.message || '').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    const replyInner = canDescribeTarget
        ? `<span class="dm-reply-reference-icon" aria-hidden="true">${ICONS.reply}</span><span class="dm-reply-reference-name">${escapeHTML(targetName)}</span><span class="dm-reply-reference-text">${escapeHTML(targetContent || t('dm.message_fallback'))}</span>`
        : `<span class="dm-reply-reference-icon" aria-hidden="true">${ICONS.reply}</span><span class="dm-reply-reference-text">${t('dm.reply_reference')}</span>`;
    const replyHtml = msg.reply_to
        ? `<button type="button" class="dm-reply-reference" data-reply-target-id="${escapeHTML(String(msg.reply_to))}" title="${t('dm.jump_to_original')}">${replyInner}</button>`
        : '';

    if (sent) {
        const readCount = Number(msg.read_count || 0);
        const readStatusHtml = readCount > 0
            ? `<span class="dm-message-read-status">${t('dm.read_status')}${readCount > 1 ? ` ${readCount}` : ''}</span>`
            : '';

        return `<div class="dm-message-container sent" data-message-id="${escapeHTML(msg.id)}" data-message-userid="${escapeHTML(String(msg.userid ?? ''))}" data-message-created-at="${escapeHTML(String(msg.created_at || ''))}">
            <div class="dm-message-wrapper">
                <div class="dm-message-bubble-row">
                    <button type="button" class="dm-message-menu-btn" title="${t('dm.message_menu')}" aria-label="${t('dm.message_menu')}">${ICONS.more}</button>
                    <div class="post-menu">
                        ${msg.type === 'user' && !msg.deleted && !msg.deleted_at ? `<button class="edit-dm-msg-btn">${t('post.edit')}</button>` : ''}
                        <button class="delete-dm-msg-btn delete-btn">${t('post.delete')}</button>
                    </div>
                    ${renderDmBubble(formattedContent, { before: replyHtml, after: attachmentsHTML })}
                </div>
                <div class="dm-message-meta">
                    ${readStatusHtml}
                    <span class="dm-message-time">${time}</span>
                </div>
            </div>
        </div>`;
    } else {
        const user = getAllUsersCache().get(msg.userid) || {};
        return `<div class="dm-message-container received" data-message-id="${escapeHTML(msg.id)}" data-message-userid="${escapeHTML(String(msg.userid ?? ''))}" data-message-created-at="${escapeHTML(String(msg.created_at || ''))}" data-reply-preview-safe="${msg.type === 'user' && !msg.e2e && !msg.deleted && !msg.deleted_at ? 'true' : 'false'}">
            ${renderDmSenderAvatar(user, msg.userid)}
            <div class="dm-message-wrapper">
                <div class="dm-message-meta">
                    <a href="#profile/${user.id}" class="dm-user-link dm-user-name">${getEmoji(escapeHTML(user.name || t('dm.unknown_name')))}</a>
                    <span class="dm-message-time">${t('dm.time_text', { time })}</span>
                    <button type="button" class="dm-message-menu-btn" title="${t('dm.message_menu')}" aria-label="${t('dm.message_menu')}">${ICONS.more}</button>
                    ${msg.type === 'user' && !msg.deleted && !msg.deleted_at ? `<button type="button" class="reply-dm-msg-btn" title="${t('dm.reply_button')}" aria-label="${t('dm.reply_button')}">${ICONS.reply}</button>` : ''}
                    <div class="post-menu">
                        <button class="report-dm-message-btn" data-dm-id="${escapeHTML(String(dmId || ''))}" data-message-id="${escapeHTML(String(msg.id || ''))}">${t('dm.report_button')}</button>
                    </div>
                </div>
                <div class="dm-message-bubble-row">
                    ${renderDmBubble(formattedContent, { before: replyHtml, after: attachmentsHTML })}
                </div>
            </div>
        </div>`;
    }
}

const pendingDmClampMeasures = new Map();
let dmClampMeasureTimer = null;

function scheduleDmClampMeasure(messageEl, measure) {
    pendingDmClampMeasures.set(messageEl, { measure, attempts: 0 });
    if (dmClampMeasureTimer) return;
    dmClampMeasureTimer = setInterval(() => {
        for (const [element, entry] of [...pendingDmClampMeasures]) {
            if (entry.measure() === true || ++entry.attempts >= 20) {
                pendingDmClampMeasures.delete(element);
            }
        }
        if (pendingDmClampMeasures.size === 0) {
            clearInterval(dmClampMeasureTimer);
            dmClampMeasureTimer = null;
        }
    }, 50);
}

export function attachDmMessageClamp(messageEl) {
    if (!(messageEl instanceof HTMLElement)) return;
    if (messageEl.dataset.clampInitialized === 'true') return;
    const contentEl = messageEl.querySelector('.dm-message-content');
    if (!contentEl) return;
    messageEl.dataset.clampInitialized = 'true';
    messageEl.dataset.clampContent = '1';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'dm-clamp-toggle';
    toggleBtn.textContent = t('post.show_more');
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.addEventListener('click', () => {
        const expanded = contentEl.classList.toggle('dm-message-content-expanded');
        toggleBtn.textContent = expanded ? t('common.close') : t('post.show_more');
        toggleBtn.setAttribute('aria-expanded', String(expanded));
        toggleBtn.classList.toggle('expanded', expanded);
    });
    contentEl.after(toggleBtn);

    const measure = () => {
        if (!messageEl.isConnected || !contentEl.isConnected) return null;
        const wasExpanded = contentEl.classList.contains('dm-message-content-expanded');
        if (!wasExpanded) contentEl.classList.add('dm-message-content-expanded');
        const naturalHeight = contentEl.getBoundingClientRect().height;
        if (!wasExpanded) contentEl.classList.remove('dm-message-content-expanded');
        const clampLimit = Number.parseFloat(window.getComputedStyle(contentEl).maxHeight);
        toggleBtn.classList.toggle('is-visible', Number.isFinite(clampLimit) && naturalHeight > clampLimit + 1);
        return true;
    };
    messageEl._dmClampMeasure = measure;
    scheduleDmClampMeasure(messageEl, measure);
}

export function initializeDmMessageClamps(root = document) {
    root.querySelectorAll('.dm-message').forEach(attachDmMessageClamp);
}

export function refreshDmMessageClamp(messageEl) {
    if (messageEl?._dmClampMeasure) messageEl._dmClampMeasure();
}

// 同じ送信者の連続メッセージを1つの塊として表示する間隔。
const DM_MESSAGE_GROUP_INTERVAL_MS = 5 * 60 * 1000;
// タップで表示したステータスを隠すまでの時間。
const DM_MESSAGE_META_SHOW_MS = 4000;

function isDmMessageGroupPair(earlier, later) {
    const earlierUser = earlier.dataset.messageUserid;
    const laterUser = later.dataset.messageUserid;
    if (!earlierUser || earlierUser !== laterUser) return false;
    const earlierTime = Date.parse(earlier.dataset.messageCreatedAt || '');
    const laterTime = Date.parse(later.dataset.messageCreatedAt || '');
    if (!Number.isFinite(earlierTime) || !Number.isFinite(laterTime)) return false;
    const gap = laterTime - earlierTime;
    return gap >= 0 && gap <= DM_MESSAGE_GROUP_INTERVAL_MS;
}

export function applyDmMessageGrouping(root = document) {
    const view = root instanceof Element && root.classList.contains('dm-conversation-view')
        ? root
        : root.querySelector?.('.dm-conversation-view');
    if (!view) return;
    // DOM は新しい順、表示は古い順のため逆向きにたどる。
    const children = [...view.children].reverse();
    let previous = null;
    for (const child of children) {
        if (!child.classList?.contains('dm-message-container')) {
            previous = null;
            continue;
        }
        const grouped = Boolean(previous && isDmMessageGroupPair(previous, child));
        child.classList.toggle('dm-message-grouped', grouped);
        if (!grouped) child.classList.remove('dm-message-meta-shown');
        previous = child;
    }
}

export function initializeDmMessageGrouping(root = document) {
    const view = root instanceof Element && root.classList.contains('dm-conversation-view')
        ? root
        : root.querySelector?.('.dm-conversation-view');
    if (!view) return;
    applyDmMessageGrouping(view);
    if (view.dataset.groupingInitialized === 'true') return;
    view.dataset.groupingInitialized = 'true';
    view.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest('a, button, input, textarea, select, video, audio, [contenteditable], [data-action]')) return;
        const container = target.closest('.dm-message-container.dm-message-grouped');
        if (!container) return;
        const shown = container.classList.toggle('dm-message-meta-shown');
        if (container._dmMetaHideTimer) clearTimeout(container._dmMetaHideTimer);
        if (shown) {
            container._dmMetaHideTimer = setTimeout(() => {
                container.classList.remove('dm-message-meta-shown');
            }, DM_MESSAGE_META_SHOW_MS);
        }
    });
}

function setupDmMessageTranslation(messageEl, msg) {
    if (msg.type !== 'user' || msg.e2e || msg.deleted || msg.deleted_at) return;
    if (messageEl.dataset.translationSetup) return;
    const contentEl = messageEl.querySelector('.dm-message-content');
    if (!contentEl) return;
    const plaintext = String(msg.content || msg.message || '');
    if (!plaintext.trim()) return;
    messageEl.dataset.translationSetup = '1';
    whenVisible(messageEl, () => {
    translateText(plaintext, { persist: false }).then((result) => {
        if (!result || !contentEl.isConnected) return;
        if (!result.sourceLanguage || sameLanguage(result.sourceLanguage, getLanguage())) return;
        if (result.translatedText === plaintext) return;
        const name = languageDisplayName(result.sourceLanguage);
        const bar = document.createElement('div');
        bar.className = 'dm-translation-bar';
        const label = document.createElement('span');
        label.className = 'dm-translation-label';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'dm-translation-toggle';
        let showingTranslation = true;
        const originalHtml = contentEl.innerHTML;
        const translatedHtml = renderNyarkDown(result.translatedText, getAllUsersCache(), { allowMarkdown: true });
        const apply = () => {
            contentEl.innerHTML = showingTranslation ? translatedHtml : originalHtml;
            label.textContent = showingTranslation
                ? t('post.translated_from', { language: name })
                : t('post.original_post', { language: name });
            toggle.textContent = showingTranslation ? t('post.show_original') : t('post.show_translation');
            refreshDmMessageClamp(messageEl);
        };
        toggle.addEventListener('click', (event) => {
            event.stopPropagation();
            showingTranslation = !showingTranslation;
            apply();
        });
        bar.append(label, toggle);
        const anchor = messageEl.querySelector('.dm-clamp-toggle') || contentEl;
        anchor.after(bar);
        apply();
    }).catch(() => {});
    });
}

export function initializeDmMessageTranslations(root = document, messages = []) {
    if (!autoTranslateEnabled()) return;
    const byId = new Map();
    for (const message of messages || []) {
        if (message && message.id !== undefined && message.id !== null) byId.set(String(message.id), message);
    }
    if (!byId.size) return;
    root.querySelectorAll('.dm-message-container[data-message-id]').forEach((container) => {
        const msg = byId.get(container.dataset.messageId);
        if (!msg) return;
        const messageEl = container.querySelector('.dm-message');
        if (messageEl) setupDmMessageTranslation(messageEl, msg);
    });
}

const visibleDmMessageMenus = new Set();

export function closeDmMessageMenusOnScroll(scrollTarget) {
    if (visibleDmMessageMenus.size === 0) return;
    for (const menu of [...visibleDmMessageMenus]) {
        if (!menu.isConnected || !menu.classList.contains('is-visible')) {
            visibleDmMessageMenus.delete(menu);
            continue;
        }
        if (scrollTarget instanceof Node && menu.contains(scrollTarget)) continue;
        menu.classList.remove('is-visible');
        visibleDmMessageMenus.delete(menu);
    }
}

export function positionDmMessageMenu(menu, menuButton) {
    const edgeMargin = 8;
    const gap = 6;
    const buttonRect = menuButton.getBoundingClientRect();
    const opensRightPreferred = menuButton
        .closest('.dm-message-container')
        ?.classList.contains('received');

    menu.classList.add('dm-message-menu-popover', 'is-visible');
    visibleDmMessageMenus.add(menu);
    menu.style.maxWidth = `${Math.max(0, window.innerWidth - edgeMargin * 2)}px`;

    const menuRect = menu.getBoundingClientRect();
    const menuWidth = menuRect.width;
    const menuHeight = menuRect.height;
    let opensRight = Boolean(opensRightPreferred);
    let left = opensRight
        ? buttonRect.right + gap
        : buttonRect.left - menuWidth - gap;

    if (left + menuWidth > window.innerWidth - edgeMargin) {
        opensRight = false;
        left = buttonRect.left - menuWidth - gap;
    }
    if (left < edgeMargin) {
        opensRight = true;
        left = buttonRect.right + gap;
    }
    left = Math.max(edgeMargin, Math.min(left, window.innerWidth - menuWidth - edgeMargin));

    let top = buttonRect.top;
    if (top + menuHeight > window.innerHeight - edgeMargin) {
        top = buttonRect.bottom - menuHeight;
    }
    top = Math.max(edgeMargin, Math.min(top, window.innerHeight - menuHeight - edgeMargin));

    menu.classList.toggle('dm-message-menu-opens-right', opensRight);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
}

export function isActiveDmConversation(dmId) {
    return (
        String(getActiveDmId() || '') === String(dmId || '') &&
        window.location.hash === `#dm/${encodeURIComponent(String(dmId))}`
    );
}

export function hasRenderedDmMessage(view, messageId) {
    return [...view.querySelectorAll('[data-message-id]')].some(
        (element) => String(element.dataset.messageId) === String(messageId),
    );
}

export function queueRealtimeDmMessage(dmId, message, sender) {
    const key = String(dmId);
    const pending = getPendingRealtimeDmMessages().get(key) || [];
    if (!pending.some((entry) => String(entry.message.id) === String(message.id))) {
        pending.push({ message, sender });
        // Consumed as soon as the conversation view exists; the cap only
        // guards against pathological accumulation in the meantime.
        if (pending.length > 1000) pending.splice(0, pending.length - 1000);
    }
    getPendingRealtimeDmMessages().set(key, pending);
}

export async function markOpenDmMessageRead(dmId, message) {
    if (Number(message.userid) === Number(getCurrentUser()?.id)) return;
    try {
        await globalThis.NyaitterClientInstance.dm.markAsRead(String(dmId));
    } catch (error) {
        console.error('リアルタイムDMの既読化に失敗しました:', error);
    }
}

export async function appendRealtimeDmMessage(dmId, message, sender = null) {
    if (!message || typeof message !== 'object' || !message.id || !isActiveDmConversation(dmId)) {
        return;
    }
    if (sender && Number.isInteger(Number(sender.id))) cacheUser(sender);

    const view = document.querySelector('.dm-conversation-view');
    if (!view) {
        queueRealtimeDmMessage(dmId, message, sender);
        return;
    }
    if (hasRenderedDmMessage(view, message.id)) return;
    if (getCurrentUser()?.block?.includes(Number(message.userid))) {
        await markOpenDmMessageRead(dmId, message);
        return;
    }

    const messageHtml = await renderDmMessage(message, dmId);
    if (!isActiveDmConversation(dmId) || hasRenderedDmMessage(view, message.id)) return;
    // column-reverse では最新側が scrollTop 0。端数で 0 ちょうどに着地しない
    // ことがあり、そのままだとブラウザのスクロールアンカリングが既存表示を
    // 固定して新着が画面外に出るため、一番下にいたときは挿入後に下端へ戻す。
    const followsNewest = view.scrollTop >= -8;
    view.insertAdjacentHTML('afterbegin', messageHtml);
    if (followsNewest) view.scrollTop = 0;
    initializeDmMessageClamps(view);
    initializeDmMessageGrouping(view);
    initializeDmMessageTranslations(view, [message]);
    setLastRenderedMessageId(message.id);
    await markOpenDmMessageRead(dmId, message);
}

const DM_EDIT_LOAD_LIMIT = 1000;
// 会話の再取得が必要な状態。再取得するまで古い内容を描画しない。
export const STALE_REFRESH = 1;
export const STALE_OVERFLOW = 2;
const staleDmConversations = new Map();

function isDmEditMessage(message) {
    return message?.type === 'user' && !message.deleted && !message.deleted_at;
}

let dmEditLoad = null;
window.addEventListener('hashchange', () => {
    if (dmEditLoad && window.location.hash !== `#dm/${encodeURIComponent(dmEditLoad.dmId)}`) dmEditLoad = null;
});

export function beginDmEditLoad(dmId, { useCached = false } = {}) {
    const key = String(dmId);
    // 再取得が必要な状態のキャッシュは使わず、サーバーの最新内容で作り直す。
    const useCache = useCached && !staleDmConversations.has(key);
    const load = {
        dmId: key,
        edits: new Map(),
        posts: null,
        overflows: new Map(),
        awaitingFresh: staleDmConversations.has(key),
        // 破棄した編集より古いキャッシュで描画している間は既読扱いにしない。
        refreshing: staleDmConversations.has(key),
        trimNotified: false,
        useCache,
        flushPromise: null,
        refreshVersion: staleDmConversations.get(key) || 0,
    };
    dmEditLoad = load;
    return load;
}

export function isCurrentDmEditLoad(load) {
    return dmEditLoad === load && window.location.hash === `#dm/${encodeURIComponent(load.dmId)}`;
}

// 表示中の会話で読み込み済みのメッセージを返す。編集モーダルが
// 対象を渡されたときは、取得し直さずにこれを使う。
export function findLoadedDmMessage(dmId, messageId) {
    if (!dmEditLoad || String(dmEditLoad.dmId) !== String(dmId)) return null;
    if (!Array.isArray(dmEditLoad.posts)) return null;
    return dmEditLoad.posts.find((item) => String(item?.id) === String(messageId)) || null;
}

/**
 * 会話データを対象の読み込みへ紐付ける。
 *
 * @param {object} load 対象の読み込み
 * @param {Array} posts 会話のメッセージ一覧
 * @param {object} options
 * @param {boolean} [options.fromCache] キャッシュ済みデータか
 * @param {boolean} [options.mergeErrors] 取得失敗時点の保留編集を一覧へ反映するか
 */
export function setDmEditLoadPosts(load, posts, { fromCache = false, mergeErrors = false } = {}) {
    const active = dmEditLoad === load;
    const stale = staleDmConversations.get(load.dmId);
    // 編集を破棄したキャッシュは、再取得したサーバー内容ではなく古い内容を含む。
    const isStaleCache = fromCache && load.awaitingFresh && stale === load.refreshVersion;
    if (active) {
        load.refreshing = isStaleCache;
        load.posts = getDmEditAppliedPosts(load, posts, {
            mergeErrors: mergeErrors || getDmEditCount(load) > 0,
        });
    }
    if (isStaleCache) {
        // 古い内容を表示したままにしない。
        if (active) load.edits.clear();
        staleDmConversations.delete(load.dmId);
        return;
    }
    if (stale !== undefined && stale === load.refreshVersion) staleDmConversations.delete(load.dmId);
    if (active && load.awaitingFresh && load.overflows.size) {
        load.refreshVersion = (staleDmConversations.get(load.dmId) || 0) + 1;
        staleDmConversations.set(load.dmId, load.refreshVersion);
    } else if (active) {
        load.awaitingFresh = false;
        load.trimNotified = false;
    }
    if (active && load.edits.size) invalidateDmCaches(load.dmId);
}

export function isStaleDmConversation(dmId) {
    return staleDmConversations.has(String(dmId));
}

function mergeDmEditIntoPosts(load, message) {
    const post = load.posts?.find((item) => String(item.id) === String(message.id));
    if (post && post.type === 'user' && !post.e2e && !post.deleted && !post.deleted_at) {
        post.content = message.content;
        post.message = message.message;
    }
}

function getDmEditCount(load) {
    let count = load.edits.size;
    for (const value of load.overflows.values()) count += value;
    return count;
}

// 保留中の編集を古い順に捨ててキャッシュを破棄させ、次の表示で再取得する。
function trimDmEditLoad(load) {
    const drop = () => {
        if (load.edits.size) {
            load.edits.delete(load.edits.keys().next().value);
            return;
        }
        for (const [key, value] of load.overflows) {
            if (value <= 1) load.overflows.delete(key);
            else load.overflows.set(key, value - 1);
            return;
        }
    };
    drop();
    load.awaitingFresh = true;
    load.refreshVersion = (staleDmConversations.get(load.dmId) || 0) + 1;
    staleDmConversations.set(load.dmId, load.refreshVersion);
    invalidateDmCaches(load.dmId);
    if (dmEditLoad !== load || load.trimNotified) return;
    load.trimNotified = true;
    showAppAlert(t('dm.refreshing_latest'));
    load.onStale?.();
}

function recordDmEdit(load, key, message) {
    load.overflows.delete(key);
    load.edits.delete(key);
    const keyed = String(message?.id) === key;
    if (keyed) load.edits.set(key, message);
    else load.overflows.set(key, (load.overflows.get(key) || 0) + 1);
    while (getDmEditCount(load) > DM_EDIT_LOAD_LIMIT) trimDmEditLoad(load);
    if (keyed) mergeDmEditIntoPosts(load, message);
}

// キャッシュ済みメッセージへ保留中の編集を重ねる。
function getDmEditAppliedPosts(load, posts, { mergeErrors = false } = {}) {
    if (!load.edits.size && !load.overflows.size) return posts;
    return posts.map((post) => {
        const key = String(post?.id ?? '');
        if (!key) return post;
        const edited = load.edits.get(key);
        if (edited) {
            const next = applyDmEditMessage(post, edited);
            return next === post ? post : next;
        }
        if (mergeErrors && load.overflows.has(key) && isDmEditMessage(post)) {
            return { ...post, message: postTextWithoutUrlAttachments(post.content ?? post.message) };
        }
        return post;
    });
}

function applyDmEditMessage(base, update) {
    if (!update || typeof update !== 'object') return base;
    const merged = base && typeof base === 'object' ? base : {};
    const next = { ...merged, ...update };
    if (typeof update.content !== 'string' && typeof base?.content === 'string') {
        next.content = base.content;
    }
    return next;
}

/**
 * 保留中の編集を画面へ反映する。同じ会話に対する呼び出しは進行中の処理へ合流する。
 *
 * 呼び出し側は描画直後に必ず await し、戻り値が false なら古い内容を含むため描画をやり直す。
 * 後から届いた同じメッセージの編集は、進行中の処理の完了を待って反映される。
 *
 * @param {object} load 対象の読み込み
 * @param {object} options
 * @param {boolean} [options.discardIfStale] 再取得待ちなら保留中の編集を捨てて false を返す
 * @param {() => boolean} [options.isRenderActive] 呼び出し側の描画がまだ有効か
 * @returns {Promise<boolean>} この描画時点で最新状態を反映できたか
 */
export function flushDmEdits(load, { discardIfStale = false, isRenderActive = () => true } = {}) {
    if (load.flushPromise) return load.flushPromise;
    const run = async () => {
        if (load.awaitingFresh) {
            if (!discardIfStale) return false;
            for (const [key, message] of load.edits) {
                load.overflows.set(key, (load.overflows.get(key) || 0) + 1);
                if (!isDmEditMessage(message)) mergeDmEditIntoPosts(load, message);
            }
            if (load.edits.size) invalidateDmCaches(load.dmId);
            load.edits.clear();
        }
        for (const [key, message] of load.edits) {
            if (load.edits.get(key) !== message) continue;
            await updateRealtimeDmMessage(load.dmId, message, false);
        }
        return !load.awaitingFresh && isRenderActive();
    };
    let promise;
    promise = run()
        .catch((error) => {
            console.error('DM編集の反映に失敗しました:', error);
            return false;
        })
        .finally(() => {
            if (load.flushPromise === promise) load.flushPromise = null;
        });
    load.flushPromise = promise;
    return promise;
}

export async function updateRealtimeDmMessage(dmId, message, record = true) {
    if (!message?.id || window.location.hash !== `#dm/${encodeURIComponent(String(dmId))}`) return;
    const load = dmEditLoad?.dmId === String(dmId) ? dmEditLoad : null;
    if (record && load) {
        const key = String(message.id);
        const previous = load.edits.get(key);
        const applying = load.flushPromise;
        recordDmEdit(load, key, message);
        if (previous && previous !== message) {
            // 表示中の古い編集の描画が終わってから、新しい編集を描画する。
            if (applying) await applying;
            if (load.edits.get(key) !== message || load.awaitingFresh) return;
        }
    }
    if (!record && load && load.edits.get(String(message.id)) !== message) return;
    if (!isActiveDmConversation(dmId)) return;
    const view = document.querySelector('.dm-conversation-view');
    const container = view?.querySelector(`.dm-message-container[data-message-id="${CSS.escape(String(message.id))}"]`);
    const content = container?.querySelector('.dm-message-content');
    if (!content) return;
    const revision = (container._dmEditRevision || 0) + 1;
    container._dmEditRevision = revision;
    const decrypted = message.e2e
        ? await dmE2EDecryptMessage(dmId, message, getCurrentUser()?.id)
        : null;
    if (!isActiveDmConversation(dmId) || !container.isConnected || container._dmEditRevision !== revision ||
        (load && load.edits.get(String(message.id)) !== message)) return;
    const text = decrypted ?? (message.e2e
        ? t('dm.key_code.encrypted_unavailable')
        : (message.content || message.message || ''));
    await ensureMentionedUsersCached([text]);
    if (!isActiveDmConversation(dmId) || !container.isConnected || container._dmEditRevision !== revision ||
        (load && load.edits.get(String(message.id)) !== message)) return;
    content.innerHTML = text ? renderNyarkDown(text, getAllUsersCache(), { allowMarkdown: true }) : '';
    const bubble = container.querySelector('.dm-message');
    if (bubble) {
        delete bubble.dataset.clampInitialized;
        bubble.querySelector('.dm-clamp-toggle')?.remove();
        attachDmMessageClamp(bubble);
    }
}

export async function flushRealtimeDmMessages(dmId) {
    const key = String(dmId);
    const pending = getPendingRealtimeDmMessages().get(key) || [];
    getPendingRealtimeDmMessages().delete(key);
    for (const { message, sender } of pending) {
        await appendRealtimeDmMessage(key, message, sender);
    }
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

export async function sendDmMessage(dmId, messageText, attachments = [], onComplete = null) {
    if (!getCurrentUser()) return showAppAlert(t('common.login_required'));
    const text = await prepareDmText(messageText.trim());
    if (!text && attachments.length === 0) return;

    showLoading(true);
    let uploadedFileIds = [];
    let attachmentsData = [];

    try {
        let memberIds = getActiveDmMemberIds() || [];
        if (memberIds.length === 0) {
            const dm = await fetchDmRoom(dmId, { limit: 1 }).catch(() => null);
            memberIds = (dm?.member || []).map(Number);
        }
        const ensured = await ensureDmConversationKey(dmId, memberIds);
        const uploaded = await uploadDmAttachments(dmId, attachments, memberIds, ensured)
            .catch((error) => {
                uploadedFileIds = error.uploadedFileIds || [];
                throw error;
            });
        attachmentsData = uploaded.attachmentsData;
        uploadedFileIds = uploaded.uploadedFileIds;

        const e2e = ensured
            ? await dmE2EEncryptContent(dmId, text, memberIds, ensured)
            : null;

        const messageObject = {
            id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            type: 'user',
            userid: getCurrentUser().id,
            content: e2e ? '' : text,
            message: e2e ? '' : text,
            ...(e2e ? { e2e } : {}),
            attachments: attachmentsData,
            created_at: new Date().toISOString(),
        };

        await globalThis.NyaitterClientInstance.dm.sendMessage(dmId, {
            message: messageObject,
            requestId: createDmRequestId(),
        });

        invalidateDmCaches(dmId);
        if (typeof onComplete === 'function') {
            await onComplete();
        }
    } catch (e) {
        console.error('DM送信エラー:', e);
        if (uploadedFileIds.length > 0) {
            await globalThis.NyaitterClientInstance.uploads
                .delete({ fileIds: uploadedFileIds })
                .catch(() => {});
        }
        showAppAlert(e.code === 'dm-key-blocked'
            ? t('dm.key_code.send_blocked')
            : t('dm.send_failed', { message: e.message || t('post.unknown_error') }));
    } finally {
        showLoading(false);
    }
}

export async function handleUpdateDmTitle(dmId, newTitle, onComplete = null) {
    const title = (newTitle || '').trim();
    if (!title) return false;
    try {
        await globalThis.NyaitterClientInstance.dm.updateRoom(dmId, { title });
        invalidateDmCaches(dmId);
        const titleEl = document.querySelector('.dm-header-title');
        if (titleEl) titleEl.innerHTML = getEmoji(escapeHTML(title));
        const listTitleEl = document.querySelector(`.dm-list-item[data-dm-id="${CSS.escape(String(dmId))}"] .dm-list-item-title`);
        if (listTitleEl) listTitleEl.innerHTML = getEmoji(escapeHTML(title));
        if (typeof onComplete === 'function') await onComplete();
        return true;
    } catch (e) {
        showAppAlert(e.message || t('dm.title_update_failed'));
        return false;
    }
}

export async function handleRemoveDmMember(dmId, memberId, onComplete = null) {
    try {
        const dm = await fetchDmRoom(dmId, { limit: 1 });
        if (!dm) return;
        const currentMembers = (dm.member || dm.users || []).map(Number);
        const newMembers = currentMembers.filter((id) => Number(id) !== Number(memberId));
        await globalThis.NyaitterClientInstance.dm.updateRoom(dmId, { member: newMembers });
        await ensureConversationKey(dmId, newMembers).catch(() => {});

        const removedUser = getCachedUser(memberId);
        const name = removedUser?.name || `user${memberId}`;
        invalidateDmCaches(dmId);
        await openDmManageModal(dmId, onComplete);
        if (typeof onComplete === 'function') await onComplete();
    } catch (e) {
        showAppAlert(e.message || t('dm.member_remove_failed'));
    }
}

export async function handleSetHostDmMember(dmId, memberId, onComplete = null) {
    try {
        await globalThis.NyaitterClientInstance.dm.updateRoom(dmId, { hostId: Number(memberId) });
        const newHost = getCachedUser(memberId);
        const name = newHost?.name || `user${memberId}`;
        invalidateDmCaches(dmId);
        await openDmManageModal(dmId, onComplete);
        if (typeof onComplete === 'function') await onComplete();
    } catch (e) {
        showAppAlert(e.message || t('dm.host_change_failed'));
    }
}

export async function handleAddDmMember(dmId, newMemberId, onComplete = null) {
    const numericId = Number(newMemberId);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) {
        return showAppAlert(t('dm.valid_id_required'));
    }
    try {
        const dm = await fetchDmRoom(dmId, { limit: 1 });
        if (!dm) return;
        const currentMembers = (dm.member || dm.users || []).map(Number);
        if (currentMembers.includes(numericId)) {
            return showAppAlert(t('dm.already_member'));
        }
        const newMembers = Array.from(new Set([...currentMembers, numericId]));
        await globalThis.NyaitterClientInstance.dm.updateRoom(dmId, { member: newMembers });
        await ensureConversationKey(dmId, newMembers).catch(() => {});

        const addedUser = getCachedUser(numericId);
        const name = addedUser?.name || `user${numericId}`;
        invalidateDmCaches(dmId);
        await openDmManageModal(dmId, onComplete);
        if (typeof onComplete === 'function') await onComplete();
    } catch (e) {
        showAppAlert(e.message || t('dm.member_add_failed'));
    }
}

export async function handleLeaveDm(dmId, onComplete = null) {
    const confirm = await showAppConfirm(t('dm.leave_group_confirm'));
    if (!confirm) return;
    try {
        await globalThis.NyaitterClientInstance.dm.leave(dmId);

        invalidateDmCaches(dmId);
        invalidateDmCaches();
        hideDmManageModal();
        trackModalForget('dm-manage');
        window.location.hash = '#dm';
        await router();
        if (typeof onComplete === 'function') await onComplete();
    } catch (e) {
        showAppAlert(e.message || t('dm.leave_group_failed'));
    }
}

export async function handleDisbandDm(dmId, onComplete = null) {
    const confirm = await showAppConfirm(t('dm.disband_confirm'));
    if (!confirm) return;
    try {
        await globalThis.NyaitterClientInstance.dm.delete(dmId);
        invalidateDmCaches(dmId);
        invalidateDmCaches();
        hideDmManageModal();
        trackModalForget('dm-manage');
        window.location.hash = '#dm';
        await router();
        if (typeof onComplete === 'function') await onComplete();
    } catch (e) {
        showAppAlert(e.message || t('dm.disband_failed'));
    }
}

export function getDmRoomAvatarHtml(dm, otherUsers, currentUser) {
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

let dmModalsModule = null;
let dmModalsPromise = null;
function loadDmModals() {
    if (!dmModalsPromise) {
        dmModalsPromise = import('./dmModals.js').then(
            (module) => {
                module.registerDmModalsDeps({
                    fetchDmRoom,
                    fetchDmRoomPage,
                    getDmRoomAvatarHtml,
                    hideDmManageModal,
                    isActiveDmConversation,
                    handleAddDmMember,
                    handleDisbandDm,
                    handleLeaveDm,
                    handleRemoveDmMember,
                    handleSetHostDmMember,
                    handleUpdateDmMessage,
                    handleUpdateDmTitle,
                });
                dmModalsModule = module;
                return module;
            },
            (error) => {
                dmModalsPromise = null;
                throw error;
            },
        );
    }
    return dmModalsPromise;
}

export async function openDmManageModal(...args) {
    const module = await loadDmModals();
    return module.openDmManageModal(...args);
}

export async function openDmEditModal(...args) {
    const module = await loadDmModals();
    return module.openDmEditModal(...args);
}

export async function handleUpdateDmMessage(dmId, messageId, newText, onComplete = null, originalMessage = null) {
    showLoading(true);
    try {
        const preparedText = await prepareDmText(newText);
        let payload = { content: preparedText };
        if (originalMessage?.e2e) {
            // 暗号化メッセージの編集は再暗号化して送る。平文へ格下げしない。
            let memberIds = getActiveDmMemberIds() || [];
            if (memberIds.length === 0) {
                const dm = await fetchDmRoom(dmId, { limit: 1 }).catch(() => null);
                memberIds = (dm?.member || []).map(Number);
            }
            const ensured = await ensureDmConversationKey(dmId, memberIds);
            if (!ensured) {
                const error = new Error('conversation key is not available');
                error.code = 'dm-key-blocked';
                throw error;
            }
            const e2e = await dmE2EEncryptContent(dmId, preparedText, memberIds, ensured);
            if (!e2e) {
                const error = new Error('conversation key is not available');
                error.code = 'dm-key-blocked';
                throw error;
            }
            payload = { e2e };
        }
        const data = await globalThis.NyaitterClientInstance.dm.editMessage(String(dmId), String(messageId), payload);

        invalidateDmCaches(dmId);
        await updateRealtimeDmMessage(dmId, data?.message);
        if (typeof onComplete === 'function') {
            await onComplete();
        }
    } catch (e) {
        console.error('DM更新エラー:', e);
        showAppAlert(e.code === 'dm-key-blocked'
            ? t('dm.key_code.send_blocked')
            : (e.message || t('dm.message_update_failed')));
    } finally {
        showLoading(false);
    }
}

export async function handleDeleteDmMessage(dmId, messageId, onComplete = null) {
    const confirm = await showAppConfirm(t('dm.message_delete_confirm'));
    if (!confirm) return;
    showLoading(true);

    try {
        await globalThis.NyaitterClientInstance.dm.deleteMessage(String(dmId), String(messageId));

        invalidateDmCaches(dmId);
        if (typeof onComplete === 'function') {
            await onComplete();
        }
    } catch (e) {
        console.error('DM削除エラー:', e);
        showAppAlert(e.message || t('dm.message_delete_failed'));
    } finally {
        showLoading(false);
    }
}

export async function handleAcceptDmRequest(dmId, onComplete = null) {
    showLoading(true);
    try {
        await globalThis.NyaitterClientInstance.dm.accept(dmId);

        invalidateDmCaches(dmId);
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

        invalidateDmCaches(dmId);
        if (typeof onComplete === 'function') await onComplete();
        else window.location.hash = '#dm';
    } catch (e) {
        showAppAlert(e.message || t('dm.request_delete_failed'));
    } finally {
        showLoading(false);
    }
}
