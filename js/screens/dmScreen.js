import { DOM } from '../dom.js';
import { t } from '../modules/i18n.js';
import { ICONS } from '../icons.js';

import { rankAvatarAttributes } from '../modules/rankAvatarIntegration.js';
import {
    getCurrentUser,
    getRealtimeChannel,
    getAllUsersCache,
    setActiveDmId,
    setActiveDmMemberIds,
    getActiveDmMemberIds,
    setLastRenderedMessageId,
} from '../state.js';
import {
    getDmCacheKey,
    getCachedUser,
    deleteScreenDataCache,
    invalidateDmCaches,
    cacheUser,
    cacheUsers,
} from '../modules/cache.js';
import { getScreenDataCache, setScreenDataCache } from '../modules/auxiliaryCaches.js';
import {
    renderDmMessage,
    initializeDmMessageClamps,
    initializeDmMessageGrouping,
    initializeDmMessageTranslations,
    flushRealtimeDmMessages,
    beginDmEditLoad,
    isCurrentDmEditLoad,
    setDmEditLoadPosts,
    flushDmEdits,
    handleDmButtonClick,
    handleAcceptDmRequest,
    handleDeclineDmRequest,
    createDmRequestId,
    fetchDmRoomPage,
    uploadDmAttachments,
    ensureDmConversationKey,
} from '../modules/dm.js';
import { prepareDmText } from '../modules/dmText.js';
import { filterBlockedPosts } from '../modules/posts.js';
import { deleteFilesViaEdgeFunction } from '../modules/uploads.js';
import { getEmoji } from '../modules/format.js';
import { attachMarkdownContentEditor, getMarkdownEditorValue, setMarkdownEditorValue, setupMarkdownEditorPreviewButton } from '../modules/editor.js';
import { updateNavAndSidebars } from '../modules/sidebar.js';
import { describeDmRoom, isDmPending } from '../modules/dmRooms.js';
import { dmUnreadRevision, recordDmOpen } from '../modules/dmUnread.js';
import { renderListHeader, showDmList } from './dmList.js';
import { showMobileDmDock } from '../modules/dmDock.js';
import { observeKeyboardInset } from '../modules/dockKeyboard.js';
import { getDmKeyState, ensureConversationKey, dmE2EEncryptContent, dmE2EDecryptMessage, prepareDmTypingEncryption } from '../modules/dmCrypto.js';
import { createDmTypingSender, normalizeDmRealtimeSend, subscribeDmTyping } from '../modules/dmTyping.js';
import { renderDmKeyCode } from '../modules/dmKeyCode.js';
import { createDmPager } from '../modules/dmPaging.js';
import {
    updateSavedScrollPosition,
    getSavedScrollTargetY,
} from '../modules/scroll.js';

import { userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getUserDisplayId,
    showLoading,
    showAppAlert,
    scheduleNextFrame,
} from '../utils/helpers.js';

import { onScreenCleanup, showScreenCompat } from '../screenManager.js';
import { trackModalOpen, trackModalClose, trackModalForget } from '../modules/modalHistory.js';

import '../iconsExtra.js';

const DM_CONVERSATION_PAGE_SIZE = 30;

async function jumpToDmMessage(container, messageId, loadMore, isCurrent) {
    const view = container.querySelector('.dm-conversation-view');
    if (!view || !messageId) return;
    const selector = `.dm-message-container[data-message-id="${CSS.escape(String(messageId))}"]`;
    let target = view.querySelector(selector);
    for (let attempt = 0; !target && attempt < 40; attempt += 1) {
        if (typeof loadMore !== 'function') break;
        const hasMore = await loadMore();
        if (!isCurrent() || !view.isConnected) return;
        target = view.querySelector(selector);
        if (!hasMore) break;
    }
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.remove('dm-message-highlight');
    void target.offsetWidth;
    target.classList.add('dm-message-highlight');
    setTimeout(() => target.classList.remove('dm-message-highlight'), 2000);
}

function bindDmReplies(container, setReply, jumpToReply, signal) {
    container.addEventListener('click', (event) => {
        const reference = event.target.closest('.dm-reply-reference');
        if (reference?.dataset.replyTargetId) {
            void jumpToReply(reference.dataset.replyTargetId);
            return;
        }
        const button = event.target.closest('.reply-dm-msg-btn');
        const message = button?.closest('.dm-message-container.received');
        if (!message?.dataset.messageId) return;
        button.closest('.post-menu')?.classList.remove('is-visible');
        setReply(message);
    }, { signal });
    container.addEventListener('dblclick', (event) => {
        if (event.target.closest('button, a, video, audio, .post-menu')) return;
        const message = event.target.closest('.dm-message')?.closest('.dm-message-container.received');
        if (message?.querySelector('.reply-dm-msg-btn')) setReply(message);
    }, { signal });
}

let disposeDmView = null;

function beginDmView() {
    disposeDmView?.();
    const userId = getCurrentUser().id;
    const hash = location.hash;
    const controller = new AbortController();
    const { signal } = controller;
    const isCurrent = () => !signal.aborted && location.hash === hash && getCurrentUser()?.id === userId;
    const dispose = () => {
        controller.abort();
        unregister();
        setActiveDmId(null);
        disposeDmView = null;
    };
    const unregister = onScreenCleanup(dispose);
    disposeDmView = dispose;
    document.addEventListener('current-user-change', () => {
        if (getCurrentUser()?.id !== userId) dispose();
    }, { signal });
    return { signal, isCurrent };
}

export async function showDmScreen(dmId = null, showScreenFn = null) {
    if (!getCurrentUser()) {
        window.location.hash = '#';
        return;
    }
    const route = dmId ? `#dm/${encodeURIComponent(dmId)}` : '#dm';
    if (location.hash !== route) return;
    showScreenCompat('dm-screen', showScreenFn);
    const scope = beginDmView();
    const contentDiv = DOM.dmContent;
    // 一覧と会話は同じ画面を使う。鍵の確認を待つ間も、前の内容ではなく
    // 遷移先のシェルにだけ入場アニメーションを掛ける。
    if (dmId) {
        renderConversationShell(contentDiv);
    } else {
        renderListHeader();
        contentDiv.innerHTML = '<div class="spinner"></div>';
    }
    const keyState = await getDmKeyState(getCurrentUser().id);
    if (!scope.isCurrent()) return;
    if (keyState === 'setup' || keyState === 'unlock' || keyState === 'locked') {
        if (dmId) renderListHeader();
        renderDmKeyCode(contentDiv, {
            mode: keyState,
            onDone: () => {
                if (!scope.isCurrent()) return;
                invalidateDmCaches();
                // 同じルートの続きなので、router の入場処理は再実行しない。
                void showDmScreen(dmId);
            },
        });
        showLoading(false);
        return;
    }
    if (dmId) {
        await showDmConversation(dmId, { scope });
        return;
    }

    await showDmList(contentDiv, keyState, scope, () => showDmScreen());
    if (scope.isCurrent()) showLoading(false);
}

export async function showDmConversation(dmId, { unreadBefore = null, refreshAttempt = 0, scope = null } = {}) {
    const container = document.getElementById('dm-conversation-container');
    if (!container || !getCurrentUser() || location.hash !== `#dm/${encodeURIComponent(dmId)}`) return;
    const { signal, isCurrent: isActive } = scope || beginDmView();
    const dmConversationCacheKey = getDmCacheKey('conversation', String(dmId));
    const editLoad = beginDmEditLoad(dmId, {
        useCached: Boolean(getScreenDataCache(dmConversationCacheKey)),
    });
    const isCurrent = () => isActive() && isCurrentDmEditLoad(editLoad);
    if (!scope) container.innerHTML = '<div class="spinner"></div>';
    observeKeyboardInset(container, '--dm-keyboard-inset', signal);

    let dmSelectedFiles = [];
    let carriedUnreadBefore = unreadBefore;
    let refreshPromise = null;

    const renderFailure = (message, retry = true) => {
        setActiveDmId(null);
        DOM.pageHeaderMain.innerHTML = `<div class="header-with-back-button"><h2 id="page-title">${t('common.error')}</h2></div>`;
        container.innerHTML = `
            <div class="error-message dm-load-error" role="alert">
                ${t(message)}
                ${retry ? `<button type="button" class="dm-load-more-btn dm-refresh-retry-btn">${t('common.retry')}</button>` : ''}
            </div>`;
        container.querySelector('.dm-refresh-retry-btn')?.addEventListener('click', () => {
            if (isCurrent()) void showDmConversation(dmId, { unreadBefore: carriedUnreadBefore });
        }, { once: true, signal });
    };
    const reloadConversation = () => {
        if (refreshPromise) return refreshPromise;
        deleteScreenDataCache(dmConversationCacheKey);
        if (refreshAttempt < 1) {
            refreshPromise = showDmConversation(dmId, {
                unreadBefore: carriedUnreadBefore,
                refreshAttempt: refreshAttempt + 1,
            });
            return refreshPromise;
        }
        if (isCurrent()) renderFailure('dm.refresh_failed');
        return Promise.resolve();
    };
    editLoad.onStale = () => {
        queueMicrotask(() => {
            if (isCurrent() && editLoad.awaitingFresh) void reloadConversation();
        });
    };

    try {
        let dmPayload = editLoad.useCache ? getScreenDataCache(dmConversationCacheKey) : null;
        // 編集を捨てた会話はキャッシュに戻さず、サーバーの最新内容で作り直す。
        // 描画後に保留中の編集を反映する。作り直しが必要なら false、表示が切り替わっていれば null。
        const applyPendingEdits = async (load) => {
            const applied = await flushDmEdits(load, {
                discardIfStale: true,
                isRenderActive: isCurrent,
            });
            if (!isCurrent()) return null;
            if (!applied && load.awaitingFresh) {
                await reloadConversation();
                return null;
            }
            await flushRealtimeDmMessages(dm.id);
            if (!isCurrent()) return null;
            if (!applied && load.awaitingFresh) {
                await reloadConversation();
                return null;
            }
            return true;
        };
        const usedCachedPayload = Boolean(dmPayload);
        const startedAt = dmUnreadRevision();
        if (!dmPayload) {
            try {
                dmPayload = await fetchDmRoomPage(dmId, { limit: DM_CONVERSATION_PAGE_SIZE, markRead: true });
            } catch (error) {
                if (!isCurrent()) return;
                if (error?.status === 403 || error?.status === 404) {
                    renderFailure('dm.not_found', false);
                    return;
                }
                if (editLoad.awaitingFresh || editLoad.refreshing) {
                    await reloadConversation();
                    return;
                }
                throw error;
            }
        }
        if (!isCurrent()) return;
        if (!Array.isArray(dmPayload?.dm)) throw new Error('Invalid DM response');
        const dm = dmPayload.dm[0];
        if (!dm || String(dm.id) !== String(dmId) || !dm.member?.includes(getCurrentUser().id)) {
            renderFailure('dm.not_found', false);
            return;
        }

        const isPending = isDmPending(dm);
        carriedUnreadBefore = recordDmOpen(dm, {
            fromCache: usedCachedPayload, refreshing: editLoad.refreshing, unreadBefore: carriedUnreadBefore,
            pending: isPending, startedAt, isCurrent,
        });
        for (const member of dmPayload.members || []) cacheUser(member);
        const memberList = dm.member.map(Number);
        setActiveDmMemberIds(memberList);
        void ensureConversationKey(dm.id, memberList).catch(() => {});

        const { title: headerTitle, subtitle: headerSubtitle } = describeDmRoom(dm);
        let dmCallActive = false;
        try {
            const callInfo = await globalThis.NyaitterClientInstance.calls.getDmCall(dmId);
            dmCallActive = Boolean(callInfo?.active);
        } catch (_) {}
        if (!isCurrent()) return;
        const callButtonLabel = dmCallActive ? t('dm.join_call') : t('dm.start_call');
        const dmCallBarHtml = dmCallActive ? `
                <div class="dm-call-active-bar">
                    <span>${t('dm.call_active')}</span>
                    <button type="button" class="dm-call-active-join nui-button-secondary" data-nui="button-secondary" data-action="join-dm-call" data-dm-id="${escapeHTML(String(dm.id))}">${t('dm.join_call')}</button>
                </div>` : '';

        DOM.pageHeaderMain.innerHTML = `
            <div class="header-with-back-button dm-header-container">
                <div class="dm-header-titles">
                    <h2 id="page-title" class="dm-header-title">${getEmoji(escapeHTML(headerTitle))}</h2>
                    <span class="dm-header-subtitle">${escapeHTML(headerSubtitle)}</span>
                </div>
                <button type="button" class="dm-manage-btn" title="${callButtonLabel}" aria-label="${callButtonLabel}" data-action="join-dm-call" data-dm-id="${escapeHTML(String(dm.id))}">${ICONS.phone}</button>
                <button type="button" class="dm-manage-btn" title="${t('dm.manage')}" aria-label="${t('dm.manage')}" data-action="open-dm-manage" data-dm-id="${escapeHTML(String(dm.id))}">${ICONS.more}</button>
            </div>
        `;

        setActiveDmId(String(dm.id));
        const posts = filterBlockedPosts(dm.post || []);
        setDmEditLoadPosts(editLoad, posts, { fromCache: usedCachedPayload });
        // 再取得は同じ表示を継続できるよう、読み込み用の変数ではなく記録した状態で判定する。
        if (editLoad.awaitingFresh || editLoad.refreshing) {
            await reloadConversation();
            return;
        }
        if (!usedCachedPayload) setScreenDataCache(dmConversationCacheKey, dmPayload);
        const allUserIdsInDm = new Set(dm.member);

        posts.forEach((msg) => {
            if (msg.userid) allUserIdsInDm.add(msg.userid);
            if (msg.content) {
                for (const match of msg.content.matchAll(/@(\d+)/g)) {
                    allUserIdsInDm.add(parseInt(match[1], 10));
                }
            }
        });

        const newIdsToFetch = [...allUserIdsInDm].filter(
            (id) => id && !getAllUsersCache().has(id),
        );
        if (newIdsToFetch.length > 0) {
            let users = null;
            try {
                ({ users } = await globalThis.NyaitterClientInstance.users.getBatch(newIdsToFetch));
            } catch (_) {
                users = null;
            }
            if (users && isCurrent()) cacheUsers(users);
        }
        if (!isCurrent()) return;

        const messagesHTMLArray = await Promise.all(
            posts.slice().reverse().map((msg) => renderDmMessage(msg, dm.id, posts)),
        );
        const messagesHTML = messagesHTMLArray.join('');
        if (!isCurrent()) return;

        let loadHistory = null;
        const jumpToReply = (id) => jumpToDmMessage(container, id, loadHistory, isCurrent);
        const initializeTimeline = async () => {
            // 初回の寸法計測より先に連投をまとめ、復元後に高さが変わらないようにする。
            initializeDmMessageGrouping(container);
            void updateNavAndSidebars();
            if (await applyPendingEdits(editLoad) === null) return false;
            initializeDmMessageClamps(container);
            initializeDmMessageTranslations(container, posts);
            return true;
        };

        if (isPending) {
            container.innerHTML = `
                ${dmCallBarHtml}
                <div class="dm-conversation-view">${messagesHTML}</div>
                <div class="dm-request-approval-banner">
                    <div class="dm-request-approval-info">
                        <span class="dm-request-approval-badge">${t('dm.request')}</span>
                        <p class="dm-request-approval-text">${t('dm.request_text_prefix')}${getEmoji(escapeHTML(headerTitle))}${t('dm.request_text_suffix')}</p>
                    </div>
                    <div class="dm-request-approval-actions">
                        <button type="button" class="dm-request-btn dm-request-decline-btn nui-button-secondary" data-nui="button-secondary" id="dm-decline-request-btn">${t('dm.decline_delete')}</button>
                        <button type="button" class="dm-request-btn dm-request-accept-btn nui-button" data-nui="button" id="dm-accept-request-btn">${t('dm.accept')}</button>
                    </div>
                </div>
            `;

            if (!(await initializeTimeline())) return;

            document.getElementById('dm-accept-request-btn')?.addEventListener('click', async () => {
                await handleAcceptDmRequest(dm.id, async () => {
                    deleteScreenDataCache(getDmCacheKey('conversation', String(dm.id)));
                    deleteScreenDataCache(getDmCacheKey('list'));
                    await showDmConversation(dm.id);
                });
            });

            document.getElementById('dm-decline-request-btn')?.addEventListener('click', async () => {
                await handleDeclineDmRequest(dm.id, async () => {
                    deleteScreenDataCache(getDmCacheKey('conversation', String(dm.id)));
                    deleteScreenDataCache(getDmCacheKey('list'));
                    window.location.hash = '#dm';
                });
            });
        } else {
            container.innerHTML = `
                ${dmCallBarHtml}
                <div class="dm-conversation-view">${messagesHTML}</div>
                <div class="dm-typing-preview" data-debug-private hidden></div>
                <div class="dm-message-form">
                    <div class="dm-form-content">
                        <div class="dm-reply-mode" hidden title="${t('dm.reply_jump')}">
                            <span class="dm-reply-mode-icon" aria-hidden="true">${ICONS.reply}</span>
                            <span class="dm-reply-mode-main">
                                <span class="dm-reply-mode-heading">${t('dm.replying')}</span>
                                <span class="dm-reply-mode-target">${t('dm.reply_to_message')}</span>
                            </span>
                            <button type="button" class="dm-reply-cancel" aria-label="${t('dm.reply_cancel')}">×</button>
                        </div>
                        <div class="file-preview-container dm-file-preview"></div>
                        <div class="markdown-textarea-editor dm-content-editor">
                            <textarea id="dm-message-input" class="markdown-content-editor" rows="1" spellcheck="true" data-markdown-content-editor data-server-input-limit="dm_content_length" placeholder="${t('dm.input_placeholder')}"></textarea>
                            <div class="markdown-editor-paint" aria-hidden="true">
                                <div class="markdown-editor-placeholder"></div>
                                <div class="markdown-editor-preview hidden"></div>
                                <div class="markdown-editor-selection"></div>
                                <div class="markdown-editor-composition"></div>
                                <div class="markdown-editor-caret"></div>
                            </div>
                        </div>
                        <div class="dm-form-actions">
                            <button type="button" id="dm-attachment-btn" class="attachment-button dm-action-btn" title="${t('composer.attach')}" aria-label="${t('composer.attach')}">${ICONS.attachment}</button>
                            <input type="file" id="dm-file-input" class="hidden" multiple>
                            <span class="dm-typing-sharing-label" hidden>${t('dm.typing_share_visible')}</span>
                            <button type="button" id="send-dm-btn" class="dm-send-action-btn" title="${t('dmscreen.send_title')}" aria-label="${t('dmscreen.send_title')}">${ICONS.send}</button>
                        </div>
                    </div>
                </div>
            `;

            if (!(await initializeTimeline())) return;

            let messageInput = document.getElementById('dm-message-input');
            messageInput = attachMarkdownContentEditor(messageInput) || messageInput;
            setupMarkdownEditorPreviewButton(container, messageInput);
            const typingPreview = container.querySelector('.dm-typing-preview');
            let typingSender = null;
            if (['plaintext', 'encrypted'].includes(dm.typing_preview) && dm.maximum_protection_enabled !== true) {
                const actor = Number(getCurrentUser()?.id);
                const canSend = () => isCurrent() && document.visibilityState !== 'hidden'
                    && getRealtimeChannel()?.readyState === 1
                    && !container.querySelector('#dm-maximum-protection-tool[aria-pressed="true"]');
                let localKey = null;
                let keyCheckedAt = 0;
                const request = globalThis.NyaitterClientInstance;
                typingSender = createDmTypingSender({
                    streamId: createDmRequestId(),
                    mode: () => normalizeDmRealtimeSend(getCurrentUser()?.settings?.dm_realtime_send),
                    canSend,
                    async encodePreview(text) {
                        if (dm.typing_preview === 'plaintext') return { preview: text };
                        if (Date.now() - keyCheckedAt >= 30000) {
                            keyCheckedAt = Date.now();
                            localKey = await prepareDmTypingEncryption(dmId).catch(() => null);
                        }
                        if (!localKey) return null;
                        const e2e = await dmE2EEncryptContent(dmId, text, [], localKey);
                        return e2e ? { e2e } : null;
                    },
                    publish(body) {
                        if ((body.active && !canSend()) || Number(getCurrentUser()?.id) !== actor) return;
                        return request.request('POST', `/dm/${encodeURIComponent(String(dmId))}/typing`, { body });
                    },
                });
                const sharingLabel = container.querySelector('.dm-typing-sharing-label');
                const syncSharingLabel = () => {
                    sharingLabel.hidden = normalizeDmRealtimeSend(getCurrentUser()?.settings?.dm_realtime_send) !== 'content'
                        || Boolean(container.querySelector('#dm-maximum-protection-tool[aria-pressed="true"]'));
                };
                syncSharingLabel();
                let composing = false;
                const onInput = event => {
                    if (!composing && !event.isComposing) typingSender.input(getMarkdownEditorValue(messageInput));
                };
                messageInput.addEventListener('compositionstart', () => { composing = true; typingSender.stop(); }, { signal });
                messageInput.addEventListener('compositionend', () => {
                    composing = false;
                    typingSender.input(getMarkdownEditorValue(messageInput));
                }, { signal });
                messageInput.addEventListener('input', onInput, { signal });
                messageInput.addEventListener('blur', typingSender.stop, { signal });
                document.addEventListener('visibilitychange', () => { if (document.hidden) typingSender.stop(); }, { signal });
                document.addEventListener('current-user-change', () => {
                    syncSharingLabel();
                    if (normalizeDmRealtimeSend(getCurrentUser()?.settings?.dm_realtime_send) === 'none') typingSender.stop();
                }, { signal });
                container.addEventListener('click', event => {
                    if (!event.target.closest('#dm-maximum-protection-tool')) return;
                    syncSharingLabel();
                    if (!canSend()) typingSender.stop();
                }, { signal });
                signal.addEventListener('abort', typingSender.stop, { once: true });
                subscribeDmTyping(dmId, {
                    signal,
                    allowPlainPreview: dm.typing_preview === 'plaintext',
                    decrypt: (e2e) => dmE2EDecryptMessage(dmId, { e2e }, actor),
                    render(rows) {
                        if (!isCurrent() || !typingPreview?.isConnected) return;
                        typingPreview.hidden = rows.length === 0;
                        typingPreview.replaceChildren(...rows.slice(0, 5).map(({ userId, text }) => {
                            const row = document.createElement('div');
                            row.className = 'dm-typing-preview-row';
                            const meta = document.createElement('span');
                            meta.className = 'dm-typing-preview-meta';
                            meta.textContent = t('dm.typing_status', {
                                name: getCachedUser(userId)?.name || t('dm.unknown_name'),
                            });
                            const bubble = document.createElement('div');
                            bubble.className = 'dm-message dm-typing-bubble';
                            const content = document.createElement('span');
                            content.textContent = text;
                            const dots = document.createElement('span');
                            dots.className = 'dm-typing-dots';
                            dots.setAttribute('aria-hidden', 'true');
                            for (let i = 0; i < 3; i++) dots.append(document.createElement('i'));
                            bubble.append(content, dots);
                            row.append(meta, bubble);
                            return row;
                        }));
                    },
                });
            }
            const fileInput = document.getElementById('dm-file-input');
            const previewContainer = container.querySelector('.file-preview-container');
            const replyMode = container.querySelector('.dm-reply-mode');
            let replyTo = null;
            const setReply = (message) => {
                replyTo = message?.dataset.messageId || null;
                replyMode.hidden = !replyTo;
                replyMode.dataset.replyTargetId = replyTo || '';
                const targetLabel = replyMode.querySelector('.dm-reply-mode-target');
                if (replyTo && message.dataset.replyPreviewSafe === 'true') {
                    const name = message.querySelector('.dm-user-name')?.textContent?.trim() || t('dm.unknown_name');
                    const content = message.querySelector('.dm-message-content')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) || t('dm.fallback_title');
                    targetLabel.textContent = `${name}: ${content}`;
                } else {
                    targetLabel.textContent = t('dm.reply_to_message');
                }
                messageInput?.focus();
            };
            replyMode.querySelector('.dm-reply-cancel').addEventListener('click', () => setReply(null));
            replyMode.addEventListener('click', (event) => {
                if (event.target.closest('.dm-reply-cancel')) return;
                const targetId = replyMode.dataset.replyTargetId;
                if (targetId) void jumpToReply(targetId);
            });
            bindDmReplies(container, setReply, jumpToReply, signal);

            document.getElementById('dm-attachment-btn')?.addEventListener('click', () => {
                fileInput?.click();
            });

            const renderSelectedFiles = () => {
                previewContainer.innerHTML = '';
                dmSelectedFiles.forEach((file, index) => {
                    const previewItem = document.createElement('div');
                    previewItem.className = 'file-preview-item';

                    if (file.type.startsWith('image/')) {
                        const reader = new FileReader();
                        reader.onload = (e) => {
                            previewItem.innerHTML = `<img src="${e.target.result}" alt="${escapeHTML(file.name)}"><button class="file-preview-remove" data-index="${index}">×</button>`;
                        };
                        reader.readAsDataURL(file);
                    } else if (file.type.startsWith('video/')) {
                        const reader = new FileReader();
                        reader.onload = (e) => {
                            previewItem.innerHTML = `<video src="${e.target.result}" style="width:80px; height:80px; object-fit:cover;" controls playsinline></video><button class="file-preview-remove" data-index="${index}">×</button>`;
                        };
                        reader.readAsDataURL(file);
                    } else if (file.type.startsWith('audio/')) {
                        const reader = new FileReader();
                        reader.onload = (e) => {
                            previewItem.innerHTML = `<audio src="${e.target.result}" controls></audio><button class="file-preview-remove" data-index="${index}">×</button>`;
                        };
                        reader.readAsDataURL(file);
                    } else {
                        previewItem.innerHTML = `<div class="file-icon-placeholder">${ICONS.attachment} <span>${escapeHTML(file.name)}</span></div><button class="file-preview-remove" data-index="${index}">×</button>`;
                    }
                    previewContainer.appendChild(previewItem);
                });
            };

            fileInput?.addEventListener('change', (event) => {
                dmSelectedFiles = Array.from(event.target.files);
                renderSelectedFiles();
            });

            messageInput?.addEventListener('paste', (event) => {
                const pastedFiles = Array.from(event.clipboardData?.items || [])
                    .filter((item) => item.kind === 'file')
                    .map((item, index) => {
                        const file = item.getAsFile();
                        if (!file) return null;
                        if (file.name) return file;
                        const extension = item.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin';
                        return new File([file], `pasted-file-${Date.now()}-${index}.${extension}`, {
                            type: item.type || 'application/octet-stream',
                        });
                    })
                    .filter(Boolean);
                if (pastedFiles.length === 0) return;

                event.preventDefault();
                dmSelectedFiles.push(...pastedFiles);
                renderSelectedFiles();
            });

            previewContainer?.addEventListener('click', (e) => {
                const removeBtn = e.target.closest('.file-preview-remove');
                if (removeBtn) {
                    const index = parseInt(removeBtn.dataset.index, 10);
                    dmSelectedFiles.splice(index, 1);
                    renderSelectedFiles();
                }
            });

            const sendMessageAction = async () => {
                if (document.getElementById('send-dm-btn')?.disabled) return;
                const filesToSend = [...dmSelectedFiles];
                const content = getMarkdownEditorValue(messageInput).trim();
                if ((!content && filesToSend.length === 0) || content.length > 2000) {
                    if (content.length > 2000) showAppAlert(t('dmscreen.content_too_long'));
                    return;
                }
                dmSelectedFiles = [];
                if (fileInput) fileInput.value = '';
                if (previewContainer) previewContainer.innerHTML = '';
                typingSender?.stop();
                const result = await sendDirectMessage(dmId, headerTitle, filesToSend, replyTo);
                if (result === 'sent') setReply(null);
                if (result === 'not-sent' && messageInput?.isConnected) {
                    dmSelectedFiles.unshift(...filesToSend);
                    renderSelectedFiles();
                }
            };

            messageInput?.addEventListener('keydown', (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void sendMessageAction();
                }
            });
            document.getElementById('send-dm-btn')?.addEventListener('click', () => {
                void sendMessageAction();
            });
        }

        const conversationView = container.querySelector('.dm-conversation-view');
        if (conversationView) {
            // カーソルは表示件数ではなく、サーバーが返したページの先頭を使う。
            let before = dm.post?.[0]?.id;
            if (!isPending && dm.has_more_messages && before != null) {
                const messageIds = new Set(posts.map((msg) => String(msg.id)));
                const cursors = new Set();
                const load = async (marker) => {
                    let data;
                    try {
                        data = await fetchDmRoomPage(dmId, { limit: DM_CONVERSATION_PAGE_SIZE, before });
                    } catch (error) {
                        if (isCurrent() && editLoad.awaitingFresh) {
                            await reloadConversation();
                            return 'done';
                        }
                        throw error;
                    }
                    if (!isCurrent()) return 'done';
                    const older = data?.dm?.[0];
                    if (!older || String(older.id) !== String(dm.id) || !Array.isArray(older.post)) {
                        throw new Error('Invalid DM history');
                    }
                    if (isDmPending(older)) return 'done';
                    for (const member of data.members || []) cacheUser(member);
                    const slice = filterBlockedPosts(older.post).filter((msg) => !messageIds.has(String(msg.id)));
                    if (slice.length) {
                        const visible = [...slice, ...posts];
                        const html = await Promise.all(slice.slice().reverse().map((msg) => renderDmMessage(msg, dm.id, visible)));
                        if (!isCurrent()) return 'done';
                        marker.insertAdjacentHTML('beforebegin', html.join(''));
                        initializeDmMessageGrouping(conversationView);
                        posts.unshift(...slice);
                        for (const msg of slice) messageIds.add(String(msg.id));
                        if (await applyPendingEdits(editLoad) === null) return 'done';
                        if (editLoad.awaitingFresh) {
                            invalidateDmCaches(dmId);
                            await reloadConversation();
                            return 'done';
                        }
                        initializeDmMessageClamps(conversationView);
                        initializeDmMessageTranslations(conversationView, posts);
                    }
                    cursors.add(String(before));
                    before = older.post[0]?.id;
                    return older.has_more_messages && before != null && !cursors.has(String(before)) ? 'ready' : 'done';
                };
                const pager = createDmPager(conversationView, { signal, isCurrent, label: t('dm.load_older'), load });
                loadHistory = pager.next;
            }

            // column-reverse の下端は0、上に遡ると負になる。
            const scrollKey = getDmCacheKey('scroll', dm.id);
            const savedY = getSavedScrollTargetY(scrollKey);
            if (savedY > 0) scheduleNextFrame(() => {
                if (isCurrent()) conversationView.scrollTop = -savedY;
            });
            conversationView.addEventListener('scroll', () => {
                updateSavedScrollPosition(scrollKey, Math.max(0, -conversationView.scrollTop));
            }, { passive: true, signal });
        }

        setLastRenderedMessageId(posts.length > 0 ? posts[posts.length - 1].id : null);
    } catch (e) {
        if (!isCurrent()) return;
        console.error('DM会話の読み込みに失敗:', e);
        deleteScreenDataCache(dmConversationCacheKey);
        renderFailure(editLoad.awaitingFresh || editLoad.refreshing ? 'dm.refresh_failed' : 'dmscreen.messages_load_failed');
    } finally {
        if (isCurrent()) showLoading(false);
    }
}

async function sendDirectMessage(dmId, conversationTitle, files = [], replyTo = null) {
    const input = document.getElementById('dm-message-input');
    let content = getMarkdownEditorValue(input).trim();
    if (!content && files.length === 0) return;
    if (content.length > 2000) {
        showAppAlert(t('dmscreen.content_too_long'));
        return;
    }
    content = await prepareDmText(content);

    const sendButton = document.getElementById('send-dm-btn');
    if (input) input.disabled = true;
    if (sendButton) sendButton.disabled = true;

    // 入力欄をクリア
    setMarkdownEditorValue(input, '');

    let uploadedFileIds = [];
    let attachmentsData = [];
    let optimisticEl = null;
    let sendStarted = false;

    let ensured = null;
    try {
        const memberIds = getActiveDmMemberIds() || [];
        ensured = await ensureDmConversationKey(dmId, memberIds);
        const uploaded = await uploadDmAttachments(dmId, files, memberIds, ensured)
            .catch((error) => {
                uploadedFileIds = error.uploadedFileIds || [];
                throw error;
            });
        attachmentsData = uploaded.attachmentsData;
        uploadedFileIds = uploaded.uploadedFileIds;

        const messageObject = {
            id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            type: 'user',
            userid: getCurrentUser().id,
            content: content,
            message: content,
            attachments: attachmentsData,
            created_at: new Date().toISOString(),
            ...(replyTo ? { reply_to: replyTo } : {}),
        };

        // キャッシュ内のdm会話データ（楽観表示で返信先を解決するためにも先に読む）
        const dmConversationCacheKey = getDmCacheKey('conversation', String(dmId));
        const cachedPayload = getScreenDataCache(dmConversationCacheKey);
        const cachedPosts = Array.isArray(cachedPayload?.dm?.[0]?.post) ? cachedPayload.dm[0].post : [];

        // 楽観的にDOMへメッセージを追加
        const view = document.querySelector('.dm-conversation-view');
        if (view && input?.isConnected) {
            const messageHtml = await renderDmMessage(messageObject, dmId, cachedPosts);
            if (input.isConnected && view.isConnected) {
                const followsNewest = view.scrollTop >= -8;
                view.insertAdjacentHTML('afterbegin', messageHtml);
                if (followsNewest) view.scrollTop = 0;
                initializeDmMessageClamps(view);
                initializeDmMessageGrouping(view);
                initializeDmMessageTranslations(view, [messageObject]);
                optimisticEl = view.querySelector(`[data-message-id="${messageObject.id}"]`);
            }
        }

        if (input?.isConnected) setLastRenderedMessageId(messageObject.id);

        const e2e = ensured
            ? await dmE2EEncryptContent(dmId, content, getActiveDmMemberIds() || [], ensured)
            : null;
        const wireMessage = e2e
            ? { ...messageObject, content: '', message: '', e2e }
            : messageObject;

        sendStarted = true;
        const data = await globalThis.NyaitterClientInstance.dm.sendMessage(String(dmId), {
            message: wireMessage,
            requestId: createDmRequestId(),
        });

        if (data?.message?.id != null) {
            if (optimisticEl?.isConnected) optimisticEl.dataset.messageId = String(data.message.id);
        } else {
            deleteScreenDataCache(dmConversationCacheKey);
        }

        // リストキャッシュを破棄
        deleteScreenDataCache(getDmCacheKey('list'));
        return 'sent';
    } catch (e) {
        console.error('DM送信エラー:', e);
        if (optimisticEl) {
            optimisticEl.classList.add('dm-message-send-error');
            optimisticEl.title = sendStarted ? t('dmscreen.send_unconfirmed_title') : t('dmscreen.send_failed_title');
        }
        deleteScreenDataCache(getDmCacheKey('conversation', String(dmId)));
        deleteScreenDataCache(getDmCacheKey('list'));
        if (!sendStarted && uploadedFileIds.length > 0) {
            deleteFilesViaEdgeFunction(uploadedFileIds).catch(() => {});
        }
        if (!sendStarted && input?.isConnected && !getMarkdownEditorValue(input)) {
            setMarkdownEditorValue(input, content);
        }
        const conversation = t('dmscreen.conversation_label', { title: conversationTitle, id: dmId });
        showAppAlert(e.code === 'dm-key-blocked'
            ? t('dm.key_code.send_blocked')
            : sendStarted
                ? t('dmscreen.send_unconfirmed_body', { conversation })
                : t('dmscreen.send_failed_body', { conversation, error: e.message || t('post.unknown_error') }));
        return sendStarted ? 'unknown' : 'not-sent';
    } finally {
        if (input) input.disabled = false;
        if (sendButton) sendButton.disabled = false;
        if (input?.isConnected) input.focus();
    }
}

function closeCreateDmModal() {
    DOM.createDmModal?.classList.add('hidden');
    trackModalClose('create-dm');
}

export function openCreateDmModal() {
    DOM.createDmModalContent.innerHTML = `
        <div class="dm-modal-body nui-modal-body">
            <div class="modal-heading">
                <h3 id="create-dm-modal-title" class="nui-modal-title">${t('dmscreen.new_message_title')}</h3>
                <p class="settings-help-text nui-help-text">${t('dmscreen.new_message_help')}</p>
            </div>
            <div class="dm-modal-search-box">
                <input type="text" id="dm-user-search" class="dm-modal-search-input dm-search-input nui-input" placeholder="${t('dmscreen.search_placeholder')}" autofocus>
            </div>
            <div id="dm-user-search-results" class="dm-search-results nui-list" data-nui="list"></div>
        </div>
    `;

    const searchInput = DOM.createDmModalContent.querySelector('#dm-user-search');
    const resultsContainer = DOM.createDmModalContent.querySelector('#dm-user-search-results');

    let searchTimeout;
    searchInput?.addEventListener('input', () => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(async () => {
            const query = searchInput.value.trim();
            if (query.length < 1) {
                if (resultsContainer) resultsContainer.innerHTML = '';
                return;
            }
            const numericId = /^\d+$/.test(query) ? parseInt(query, 10) : null;
            let users = null;
            try {
                ({ users } = await globalThis.NyaitterClientInstance.users.search({
                    query: numericId !== null ? `#${numericId}` : query,
                    limit: 8,
                }));
            } catch (_) {
                users = null;
            }

            if (resultsContainer) {
                if (users && users.length > 0) {
                    resultsContainer.innerHTML = users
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
                    resultsContainer.innerHTML = `<div class="dm-search-empty nui-empty-text">${t('dmscreen.no_matching_users')}</div>`;
                }
            }
        }, 250);
    });

    resultsContainer?.addEventListener('click', (e) => {
        const userDiv = e.target.closest('[data-user-id]');
        if (userDiv) {
            const targetUserId = parseInt(userDiv.dataset.userId, 10);
            DOM.createDmModal?.classList.add('hidden');
            trackModalForget('create-dm');
            void handleDmButtonClick(targetUserId);
        }
    });

    DOM.createDmModal?.classList.remove('hidden');
    trackModalOpen('create-dm', closeCreateDmModal);
    DOM.createDmModal?.querySelector('.modal-close-btn')?.addEventListener('click', () => {
        closeCreateDmModal();
    });
}

export function renderConversationShell(content) {
    DOM.pageHeaderMain.innerHTML = `<div class="header-with-back-button"><h2 id="page-title">${t('nav.dm')}</h2></div>`;
    content.innerHTML = '<div id="dm-conversation-container"><div class="spinner"></div></div>';
    content.firstElementChild.toggleAttribute('data-show-dock', showMobileDmDock());
}
