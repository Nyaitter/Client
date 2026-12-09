import { getLanguage, t } from './i18n.js';
import { autoTranslateEnabled, languageDisplayName, sameLanguage, translateText, whenVisible } from './translate.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
export async function fetchDmRoomPage(dmId, { limit = 30, before = null, markRead = false } = {}) {
    const query = { limit };
    if (before != null && before !== '') query.before = before;
    if (markRead) query.mark_read = '1';
    return globalThis.NyaitterClientInstance.request('GET', `/dm/${encodeURIComponent(String(dmId))}`, { query });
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
} from './dmCrypto.js';
import {
    ensureMentionedUsersCached,
    uploadFileViaEdgeFunction,
} from './posts.js';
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
    getScreenDataCache,
    getDmCacheKey,
} from './cache.js';
import {
    escapeHTML,
    getUserDisplayId,
    getUserIconUrl,
    getSafeHttpUrl,
    getAttachmentImagePreviewUrl,
    formatPostTimestamp,
    showAppAlert,
    showAppConfirm,
    showAppPrompt,
    showLoading,
} from '../utils/helpers.js';
import { trackModalOpen, trackModalClose, trackModalForget } from './modalHistory.js';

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

function hideDmManageModal() {
    DOM.dmManageModal?.classList.add('hidden');
}

function closeDmManageModal() {
    hideDmManageModal();
    trackModalClose('dm-manage');
}

export function createDmRequestId() {
    if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
}

export async function renderDmMessage(msg, dmId = null, visibleMessages = []) {
    const currentUserId = getCurrentUser()?.id;
    const plaintext = await dmE2EDecryptMessage(msg, currentUserId) || msg.content || msg.message || '';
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
            const safeAttachmentUrl = getSafeHttpUrl(globalThis.NyaitterClientConfig.userFileUrl(attachment.id));
            if (!safeAttachmentUrl) continue;
            const publicURL = escapeHTML(safeAttachmentUrl);
            const previewURL = escapeHTML(
                getAttachmentImagePreviewUrl(safeAttachmentUrl),
            );
            const attachmentName = escapeHTML(
                String(attachment.name || t('post.attachment_fallback')).slice(0, 255),
            );

            let itemHTML = '<div class="attachment-item">';
            if (attachment.type === 'image') {
                itemHTML += `<img src="${previewURL}" alt="${attachmentName}" class="attachment-image" loading="lazy" decoding="async" data-action="open-image" data-url="${publicURL}">`;
            } else if (attachment.type === 'video') {
                itemHTML += `<video src="${publicURL}" controls preload="metadata"></video>`;
            } else if (attachment.type === 'audio') {
                itemHTML += `<audio src="${publicURL}" controls></audio>`;
            }

            itemHTML += `<a href="${publicURL}" class="attachment-download-link" data-action="download-attachment" data-url="${publicURL}" data-key="${escapeHTML(String(attachment.id))}" data-name="${attachmentName}">${getEmoji('📄')} ${attachmentName}</a>`;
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

        return `<div class="dm-message-container sent" data-message-id="${escapeHTML(msg.id)}">
            <div class="dm-message-wrapper">
                <div class="dm-message-bubble-row">
                    <button type="button" class="dm-message-menu-btn" title="${t('dm.message_menu')}" aria-label="${t('dm.message_menu')}">${ICONS.more}</button>
                    <div class="post-menu">
                        ${msg.type === 'user' && !msg.e2e && !msg.deleted && !msg.deleted_at ? `<button class="edit-dm-msg-btn">${t('post.edit')}</button>` : ''}
                        <button class="delete-dm-msg-btn delete-btn">${t('post.delete')}</button>
                    </div>
                    <div class="dm-message">${replyHtml}<div class="dm-message-content">${formattedContent}</div>${attachmentsHTML}</div>
                </div>
                <div class="dm-message-meta">
                    ${readStatusHtml}
                    <span class="dm-message-time">${time}</span>
                </div>
            </div>
        </div>`;
    } else {
        const user = getAllUsersCache().get(msg.userid) || {};
        return `<div class="dm-message-container received" data-message-id="${escapeHTML(msg.id)}" data-reply-preview-safe="${msg.type === 'user' && !msg.e2e && !msg.deleted && !msg.deleted_at ? 'true' : 'false'}">
            <a href="#profile/${user.id}" class="dm-user-link" tabindex="-1" aria-hidden="true">
                <img ${rankAvatarAttributes(user)} src="${getUserIconUrl(user)}" class="dm-message-icon" alt="">
            </a>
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
                    <div class="dm-message">${replyHtml}<div class="dm-message-content">${formattedContent}</div>${attachmentsHTML}</div>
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

function setupDmMessageTranslation(messageEl, msg) {
    if (msg.type !== 'user' || msg.e2e || msg.deleted || msg.deleted_at) return;
    if (messageEl.dataset.translationSetup) return;
    const contentEl = messageEl.querySelector('.dm-message-content');
    if (!contentEl) return;
    const plaintext = String(msg.content || msg.message || '');
    if (!plaintext.trim()) return;
    messageEl.dataset.translationSetup = '1';
    whenVisible(messageEl, () => {
    translateText(plaintext).then((result) => {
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
    const scaleValue = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-scale'));
    const scale = Number.isFinite(scaleValue) && scaleValue > 0 ? scaleValue : 1;
    const buttonRect = menuButton.getBoundingClientRect();
    const opensRightPreferred = menuButton
        .closest('.dm-message-container')
        ?.classList.contains('received');

    menu.classList.add('dm-message-menu-popover', 'is-visible');
    visibleDmMessageMenus.add(menu);
    menu.style.maxWidth = `${Math.max(0, window.innerWidth - edgeMargin * 2) / scale}px`;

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
    menu.style.left = `${left / scale}px`;
    menu.style.top = `${top / scale}px`;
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
    return message?.type === 'user' && !message.e2e && !message.deleted && !message.deleted_at;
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
            return { ...post, message: post.content ?? post.message ?? '' };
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
    const text = message.content || message.message || '';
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
    const text = messageText.trim();
    if (!text && attachments.length === 0) return;

    showLoading(true);
    let uploadedFileIds = [];
    let attachmentsData = [];

    try {
        for (const file of attachments) {
            const fileId = await uploadFileViaEdgeFunction(file);
            uploadedFileIds.push(fileId);
            const fileType = file.type.startsWith('image/')
                ? 'image'
                : file.type.startsWith('video/')
                  ? 'video'
                  : file.type.startsWith('audio/')
                    ? 'audio'
                    : 'file';
            attachmentsData.push({
                type: fileType,
                id: fileId,
                name: file.name,
            });
        }

        const messageObject = {
            id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            type: 'user',
            userid: getCurrentUser().id,
            content: text,
            message: text,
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
        showAppAlert(t('dm.send_failed', { message: e.message || t('post.unknown_error') }));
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
        return `<img src="${escapeHTML(roomIcon)}" class="dm-list-item-avatar nui-avatar" alt="">`;
    }
    const users = Array.isArray(otherUsers) ? otherUsers.filter(Boolean) : [];
    if (users.length === 0) {
        if (!currentUser) return '';
        return `<img ${rankAvatarAttributes(currentUser)} src="${getUserIconUrl(currentUser)}" class="dm-list-item-avatar nui-avatar" alt="">`;
    }
    if (users.length === 1) {
        return `<img ${rankAvatarAttributes(users[0])} src="${getUserIconUrl(users[0])}" class="dm-list-item-avatar nui-avatar" alt="">`;
    }
    const usersById = new Map(users.map((u) => [Number(u.id), u]));
    const orderedIds = Array.isArray(dm?.icon_member_ids) && dm.icon_member_ids.length > 0
        ? dm.icon_member_ids
        : users.map((u) => u.id);
    const picked = orderedIds.map((id) => usersById.get(Number(id))).filter(Boolean).slice(0, 3);
    if (picked.length <= 1) {
        const user = picked[0] || users[0];
        return `<img ${rankAvatarAttributes(user)} src="${getUserIconUrl(user)}" class="dm-list-item-avatar nui-avatar" alt="">`;
    }
    const subs = picked.slice(1);
    const subHtml = subs.length === 1
        ? `<img ${rankAvatarAttributes(subs[0])} src="${getUserIconUrl(subs[0])}" class="dm-composite-sub dm-composite-sub-right" alt="">`
        : `<img ${rankAvatarAttributes(subs[0])} src="${getUserIconUrl(subs[0])}" class="dm-composite-sub dm-composite-sub-center" alt="">
            <img ${rankAvatarAttributes(subs[1])} src="${getUserIconUrl(subs[1])}" class="dm-composite-sub dm-composite-sub-right" alt="">`;
    return `<div class="dm-group-avatar-composite">
            <img ${rankAvatarAttributes(picked[0])} src="${getUserIconUrl(picked[0])}" class="dm-composite-main" alt="">
            ${subHtml}
        </div>`;
}

export async function openDmManageModal(dmId, onComplete = null) {
    const modal = DOM.dmManageModal;
    const content = DOM.dmManageModalContent;
    if (!modal || !content) return;
    showLoading(true);

    try {
        const dm = await fetchDmRoom(dmId, { limit: 1 });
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
                        <div class="dm-manage-icon-preview">${getDmRoomAvatarHtml(dm, previewUsers, getCurrentUser())}</div>
                        <div class="dm-manage-icon-actions">
                            <button type="button" id="dm-manage-icon-pick-btn" class="nui-button-secondary" data-nui="button-secondary">${t('dm.icon_change')}</button>
                            ${dm.icon_data ? `<button type="button" id="dm-manage-icon-remove-btn" class="nui-button-secondary" data-nui="button-secondary">${t('dm.icon_remove')}</button>` : ''}
                        </div>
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
                <img ${rankAvatarAttributes(user)} src="${getUserIconUrl(user)}" class="user-icon nui-avatar" alt="">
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
                            <img ${rankAvatarAttributes(u)} src="${getUserIconUrl(u)}" class="user-icon dm-search-user-icon nui-avatar" alt="">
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
                    void handleAddDmMember(dmId, userDiv.dataset.userId, onComplete);
                }
            });
        }

        content.querySelectorAll('.set-host-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                void handleSetHostDmMember(dmId, btn.dataset.uid, onComplete);
            });
        });

        content.querySelectorAll('.remove-member-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                void handleRemoveDmMember(dmId, btn.dataset.uid, onComplete);
            });
        });

        content.querySelector('#dm-manage-leave-btn')?.addEventListener('click', () => {
            void handleLeaveDm(dmId, onComplete);
        });

        content.querySelector('#dm-manage-disband-btn')?.addEventListener('click', () => {
            void handleDisbandDm(dmId, onComplete);
        });

        const titleInput = content.querySelector('#dm-manage-title-input');
        if (titleInput) {
            let savedTitle = dm.title || '';
            const saveTitle = async () => {
                const next = titleInput.value.trim();
                if (!next || next === savedTitle) return;
                if (await handleUpdateDmTitle(dmId, next, onComplete)) savedTitle = next;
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
            wrap.innerHTML = getDmRoomAvatarHtml({ ...dm, icon_data: updatedDm.icon_data }, previewUsers, getCurrentUser());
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

export async function openDmEditModal(dmId, messageId, onComplete = null) {
    const modal = DOM.editDmMessageModal;
    const content = DOM.editDmMessageModalContent;
    if (!modal || !content) return;
    showLoading(true);

    try {
        let message = null;
        const dmConversationCacheKey = getDmCacheKey('conversation', String(dmId));
        const cachedPayload = getScreenDataCache(dmConversationCacheKey);
        const cachedDm = Array.isArray(cachedPayload?.dm) ? cachedPayload.dm[0] : cachedPayload?.dm;
        const cachedPosts = Array.isArray(cachedDm?.post) ? cachedDm.post : (Array.isArray(cachedDm?.messages) ? cachedDm.messages : []);
        message = cachedPosts.find((m) => String(m.id) === String(messageId));

        if (!message) {
            let before = null;
            for (let page = 0; page < 100 && !message; page += 1) {
                const pageData = await fetchDmRoomPage(dmId, { limit: 100, before }).catch(() => null);
                if (!isActiveDmConversation(dmId)) return;
                if (!pageData) throw new Error(t('dm.messages_fetch_failed'));
                const fetchedDm = Array.isArray(pageData.dm) ? pageData.dm[0] : null;
                const fetchedPosts = Array.isArray(fetchedDm?.post) ? fetchedDm.post : [];
                message = fetchedPosts.find((m) => String(m.id) === String(messageId));
                if (message || !fetchedDm?.has_more_messages || fetchedPosts.length === 0) break;
                before = fetchedPosts[0].id;
            }
        }

        if (!message) throw new Error(t('dm.message_not_found'));
        if (Number(message.userid) !== Number(getCurrentUser()?.id) || message.type !== 'user' || message.e2e || message.deleted || message.deleted_at) {
            throw new Error(t('dm.message_not_editable'));
        }

        content.innerHTML = `
            <div class="dm-modal-body nui-modal-body">
                <div class="modal-heading">
                    <h3 id="edit-dm-modal-title" class="nui-modal-title">${t('dm.edit_message_title')}</h3>
                </div>
                <div class="dm-edit-content">
                    <div class="markdown-textarea-editor dm-edit-editor">
                        <textarea id="edit-dm-textarea" class="markdown-content-editor dm-edit-textarea" rows="4" spellcheck="true" data-markdown-content-editor data-server-input-limit="dm_content_length">${escapeHTML(message.content || message.message || '')}</textarea>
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
            if (!updatedText) return showAppAlert(t('dm.message_required'));
            closeEditDmModal();
            await handleUpdateDmMessage(dmId, messageId, updatedText, onComplete);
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

export async function handleUpdateDmMessage(dmId, messageId, newText, onComplete = null) {
    showLoading(true);
    try {
        const data = await globalThis.NyaitterClientInstance.dm.editMessage(String(dmId), String(messageId), { content: newText });

        invalidateDmCaches(dmId);
        await updateRealtimeDmMessage(dmId, data?.message);
        if (typeof onComplete === 'function') {
            await onComplete();
        }
    } catch (e) {
        console.error('DM更新エラー:', e);
        showAppAlert(e.message || t('dm.message_update_failed'));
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
