import { prepareMenuSurfaceOpen, closeMenuSurface, isMenuSurfaceOpen, positionMenuSurface, clearMenuSurfacePosition } from '../../../utils/menuSurface.js';
import { trackAnchoredElement } from '../../../utils/anchorPosition.js';
import { showLoadingStatus } from '../../../utils/loadingIndicator.js';
import { randomUUID } from '../../../utils/requestId.js';
// Conversation pane: virtualized keyed message timeline, composer, search,
// server reactions, inline edit, privacy sheet and read-receipt gating.

import { t } from '../../i18n.js';
import { getCurrentUser, getRealtimeChannel } from '../../../state.js';
import { bindDmTypingInput, createDmTypingSender, createDmTypingReceiver, normalizeDmRealtimeSend } from '../../dmTyping.js';
import { openImageModal, openVideoModal } from '../../../dom.js';
import { registerVideoPreviewSource } from '../../videoPreview.js';
import { unlockAudio } from '../sound/engine.js';
import { ICONS } from '../../../icons.js';
import {
    computeGroups,
    messageKey,
    estimateMessageHeight,
    computeVirtualWindow,
    extendMessageOffsets,
    searchMessages,
    normalizePreviewText,
    threadIdentity,
    isPendingDm,
    mergeWindow,
    prependOlder,
    upsertMessage,
    removeMessage,
    addOptimistic,
    confirmOptimistic,
    setMessagePlaintext,
    createConversationState,
    applyRealtimeToState,
    applyReactionUpdate,
    MESSAGE_PAGE_SIZE,
    MAX_MESSAGE_LENGTH,
} from './model.js';
import { resolveDmRoomAvatar, renderDmRoomAvatar, dmRoomIdentityPatch } from './roomAvatar.js';
import { patchKeyed } from './keyed.js';
import { swipeIntent, swipeEligibility, swipeTracksDrag, swipeFeedback, settleSwipe } from './swipe.js';
import {
    subscribeIncomingCall,
    answer as answerIncomingCall,
    decline as declineIncomingCall,
} from '../call/incomingCall.js';
import { setCallBarSlot } from '../call/barHost.js';
import { createDraftStore } from './drafts.js';
import { getMessageOutbox } from './outbox.js';
import { normalizeEmoji, isCustomReaction, rankReactionSuggestions, normalizeReactions, toggleReactionLocally, hasReaction } from './reactions.js';
import {
    loadPrivacy,
    shouldAutoLoadImages,
    shouldShowLinkPreviews,
    shouldSaveDrafts,
    shouldMarkRead,
    shouldEmitTyping,
    linkPreviewFor,
    sanitizeLinkUrl,
    sanitizeOutgoingText,
} from './privacy.js';
import { mountPrivacyPanel } from './privacyView.js';
import {
    createMessageRow,
    createTypingMessageRow,
    updateMessageRow,
    rowSignature,
    attachmentPreviewItem,
    messageReactionsHTML,
    reactionPickerInner,
} from './render.js';
import {
    loadMarkdownEditor,
    getMarkdownEditorValue,
    getMarkdownEditorSelectionSnapshot,
    setMarkdownEditorValue,
    attachMarkdownContentEditor,
    setupMarkdownEditorPreviewButton,
    autoResizeMarkdownEditor,
} from '../../markdownEditorShim.js';
import {
    escapeHTML,
    escapeAttr,
    formatClock,
    formatDayLabel,
    userIconUrl,
    userDisplayId,
    getInitial,
    truncate,
    attachmentKind,
    sanitizeMediaUrl,
    formatBytes,
    fallbackMarkdown,
    safeStorage,
    withAbort,
    isAbortError,
} from './util.js';

export function mountThread(host, {
    dm = null,
    dmId = null,
    currentUser = null,
    getUser = () => null,
    api = null,
    handlers = {},
    headerEl = null,
    storage = null,
    renderMarkdown = null,
    isCurrent = () => true,
    embeddedInCall = false,
    now = () => Date.now(),
} = {}) {
    const threadDmId = String(dmId ?? dm?.id ?? '');
    const meId = Number(currentUser?.id);
    const store = storage ?? safeStorage();
    const draftStore = createDraftStore(store, currentUser?.id);
    const outbox = getMessageOutbox(meId, threadDmId);
    let prefs = loadPrivacy(store);
    let dmMeta = dm ? { ...dm } : { id: threadDmId };

    let state = createConversationState();
    let flags = [];
    let indexedItems = null;
    const indexByKey = new Map();
    const offsets = [0];
    let loadingInitial = false;
    let loadingOlder = false;
    let refreshingHistory = false;
    const refreshEvents = [];
    let olderCooldownUntil = 0;
    let destroyed = false;
    let surfaceVisible = true;
    const lifetime = new AbortController();
    const initialEvents = [];
    const initialOutboxChanges = [];
    const localMedia = new Map();

    const heights = new Map();
    const decrypting = new Set();
    const decryptFailed = new Set();
    const decryptQueue = [];
    let decryptRunning = 0;
    const attMeta = new Map();
    const attMetaLoading = new Set();
    const attUrls = new Map();
    const attLoading = new Set();
    const attFailed = new Set();
    let autoMediaLoading = false;

    let latestOwnKey = null;
    let editingKey = '';
    let editText = '';
    let savingEdit = false;
    let replyTo = null;
    let highlightKey = '';
    let highlightTimer = null;
    let newPillVisible = false;
    let stickBottom = true;
    let lastScrollTop = 0;
    // 最下部にいるとみなす許容差。これより上へ動かしたら追従をやめる。
    const STICK_BOTTOM_PX = 2;
    // 新規メッセージへ追従してよい下端からの距離。
    const FOLLOW_NEW_MESSAGE_PX = 64;
    const bottomGap = () => {
        const gap = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
        return Number.isFinite(gap) ? Math.max(0, gap) : 0;
    };
    // 最下部に留まっている間だけ、新着メッセージへ追従する。
    const isFollowingBottom = () => stickBottom && bottomGap() <= FOLLOW_NEW_MESSAGE_PX;
    let readMarkerVisible = false;
    let lastReadKey = null;
    let readTimer = null;
    let markingRead = false;
    let unreadCount = Number(dmMeta.unread_count) || 0;
    let callController = null;
    let callRefresh = null;
    let callState = null;
    let callDenied = false;
    let sheetOpen = false;
    let sheetCloseTimer = null;
    let privacyPanel = null;
    let menuKey = null;
    let menuButton = null;
    let menuScrollTop = null;
    let menuIntent = 0;
    let menuPosition = null;
    let reactionPicker = null;
    let disposePicker = null;
    let rafPending = false;
    let rafOptions = { scrollBottom: false };
    // いま描画している仮想ウィンドウの範囲。スクロールで範囲が変わらない
    // フレームは描き直しを省く。
    let lastWindowSignature = '';
    let pendingFiles = [];
    let dragDepth = 0;
    let searchState = { open: false, query: '', matches: [], current: -1 };
    const objectUrls = new Set();

    // ---- shell ------------------------------------------------------------
    host.innerHTML = `
        <section class="mcs-msg-thread" data-dm-id="${escapeAttr(threadDmId)}" aria-label="${escapeAttr(t('nav.dm'))}">
            <div class="mcs-msg-callbanner" data-role="call-banner" role="region" aria-label="${escapeAttr(t('call.incoming_call'))}" hidden>
                <span class="mcs-msg-callbanner-icon" aria-hidden="true">${ICONS.phone}</span>
                <span class="mcs-msg-callbanner-text" data-role="call-banner-text"></span>
                <div class="mcs-msg-callbanner-actions">
                    <button type="button" class="mcs-msg-callbanner-btn is-answer" data-msg-action="call-answer">${ICONS.phone}<span>${escapeHTML(t('call.mic_answer'))}</span></button>
                    <button type="button" class="mcs-msg-callbanner-btn is-listen" data-msg-action="call-listen">${ICONS.listen}<span>${escapeHTML(t('call.listen'))}</span></button>
                    <button type="button" class="mcs-msg-callbanner-btn is-decline" data-msg-action="call-decline">${ICONS.phoneEnd}<span>${escapeHTML(t('call.decline'))}</span></button>
                </div>
            </div>
            <div class="mcs-msg-callstatus" data-role="call-status" hidden>
                <span class="mcs-msg-callstatus-copy">
                    <span class="mcs-msg-callstatus-indicator" aria-hidden="true"></span>
                    <span data-role="call-status-text"></span>
                </span>
                <button type="button" class="mcs-icon-button" data-msg-action="call-join-mic" aria-label="${escapeAttr(t('mcsmsg.call_join_mic'))}" title="${escapeAttr(t('mcsmsg.call_join_mic'))}">${ICONS.phone}</button>
                <button type="button" class="mcs-icon-button" data-msg-action="call-join-listen" aria-label="${escapeAttr(t('call.listen'))}" title="${escapeAttr(t('call.listen'))}">${ICONS.listen}</button>
            </div>
            <div class="mcs-msg-searchbar" data-role="searchbar" hidden>
                <span class="mcs-thread-search-icon" aria-hidden="true">${ICONS.search}</span>
                <input type="search" class="mcs-msg-input nui-input" data-role="search-input" placeholder="${escapeAttr(t('mcsmsg.search_in_conversation'))}" aria-label="${escapeAttr(t('mcsmsg.search_in_conversation'))}" autocomplete="off">
                <span class="mcs-msg-search-count" data-role="search-count" aria-live="polite"></span>
                <button type="button" class="mcs-icon-button" data-msg-action="search-prev" aria-label="${escapeAttr(t('mcsmsg.search_prev'))}" title="${escapeAttr(t('mcsmsg.search_prev'))}">${ICONS.arrowUp}</button>
                <button type="button" class="mcs-icon-button" data-msg-action="search-next" aria-label="${escapeAttr(t('mcsmsg.search_next'))}" title="${escapeAttr(t('mcsmsg.search_next'))}">${ICONS.arrowUp}</button>
                <button type="button" class="mcs-icon-button" data-msg-action="search-close" aria-label="${escapeAttr(t('common.close'))}" title="${escapeAttr(t('common.close'))}">${ICONS.close}</button>
            </div>
            <div class="mcs-msg-scroller" data-role="scroller" role="log" aria-label="${escapeAttr(t('nav.dm'))}" tabindex="-1">
                <div class="mcs-msg-topstatus" data-role="topstatus" role="status"></div>
                <div class="mcs-msg-spacer" data-role="top-spacer" aria-hidden="true"></div>
                <div class="mcs-msg-list" data-role="list"></div>
                <div class="mcs-msg-spacer" data-role="bottom-spacer" aria-hidden="true"></div>
                <div class="mcs-msg-read-marker" data-role="read-marker" aria-hidden="true"></div>
                <div class="mcs-msg-list mcs-msg-typing-preview" data-role="typing-preview" data-debug-private hidden></div>
            </div>
            <div class="mcs-msg-newpill-anchor"><button type="button" class="mcs-msg-newpill" data-msg-action="new-pill" data-role="newpill" hidden>${ICONS.arrowUp}<span>${escapeHTML(t('mcsmsg.new_messages'))}</span></button></div>
            <div class="mcs-msg-request" data-role="request-banner" hidden>
                <span class="mcs-msg-request-text" data-role="request-text"></span>
                <div class="mcs-msg-request-actions">
                    <button type="button" class="mcs-btn mcs-btn-secondary mcs-btn-sm nui-button-secondary" data-msg-action="decline-request">${escapeHTML(t('dm.decline_delete'))}</button>
                    <button type="button" class="mcs-btn mcs-btn-primary mcs-btn-sm nui-button" data-msg-action="accept-request">${escapeHTML(t('dm.accept'))}</button>
                </div>
            </div>
            <div class="mcs-msg-call-bar-slot" data-role="call-bar-slot"></div>
            <form class="mcs-msg-composer" data-role="composer" novalidate hidden>
                <div class="mcs-msg-reply-strip" data-role="reply-strip" hidden></div>
                <div class="mcs-msg-attach-strip" data-role="attach-strip" hidden></div>
                <div class="mcs-msg-composer-row">
                    <button type="button" class="mcs-icon-button mcs-msg-attach-btn" data-msg-action="attach" aria-label="${escapeAttr(t('composer.attach'))}" title="${escapeAttr(t('composer.attach'))}">${ICONS.attachment}</button>
                    <div class="markdown-textarea-editor mcs-msg-editor is-plain-textarea" data-role="editor">
                        <textarea class="markdown-content-editor mcs-msg-input mcs-msg-textarea" data-role="input" rows="1" data-markdown-content-editor data-server-input-limit="dm_content_length" maxlength="${MAX_MESSAGE_LENGTH}" spellcheck="true" placeholder="${escapeAttr(t('dm.input_placeholder'))}" aria-label="${escapeAttr(t('dm.input_placeholder'))}"></textarea>
                        <div class="markdown-editor-paint" aria-hidden="true">
                            <div class="markdown-editor-placeholder"></div>
                            <div class="markdown-editor-preview hidden"></div>
                            <div class="markdown-editor-selection"></div>
                            <div class="markdown-editor-composition"></div>
                            <div class="markdown-editor-caret"></div>
                        </div>
                    </div>
                    <button type="submit" class="mcs-icon-button mcs-msg-send" data-role="send" aria-label="${escapeAttr(t('dmscreen.send_title'))}" title="${escapeAttr(t('dmscreen.send_title'))}">${ICONS.send}</button>
                </div>
                <input type="file" class="mcs-sr-only" data-role="file-input" multiple aria-hidden="true" tabindex="-1">
            </form>
            <div class="mcs-msg-menu nui-menu-surface" data-role="menu" role="menu" aria-hidden="true" inert hidden></div>
            <div class="mcs-msg-sheet" data-role="sheet" role="dialog" aria-modal="true" aria-label="${escapeAttr(t('mcsmsg.privacy.title'))}" hidden>
                <div class="mcs-msg-sheet-card">
                    <header class="mcs-msg-sheet-header">
                        <h3 class="mcs-msg-sheet-title">${escapeHTML(t('mcsmsg.privacy.title'))}</h3>
                        <button type="button" class="mcs-icon-button" data-msg-action="privacy-close" aria-label="${escapeAttr(t('common.close'))}">${ICONS.close}</button>
                    </header>
                    <div class="mcs-msg-sheet-body" data-role="privacy-body"></div>
                </div>
            </div>
        </section>`;

    const root = host.querySelector('.mcs-msg-thread');
    const scroller = root.querySelector('[data-role="scroller"]');
    const listEl = root.querySelector('[data-role="list"]');
    const topSpacer = root.querySelector('[data-role="top-spacer"]');
    const bottomSpacer = root.querySelector('[data-role="bottom-spacer"]');
    const topStatus = root.querySelector('[data-role="topstatus"]');
    const readMarker = root.querySelector('[data-role="read-marker"]');
    const typingPreview = root.querySelector('[data-role="typing-preview"]');
    const newPill = root.querySelector('[data-role="newpill"]');
    const requestBanner = root.querySelector('[data-role="request-banner"]');
    const requestText = root.querySelector('[data-role="request-text"]');
    const callBarSlot = root.querySelector('[data-role="call-bar-slot"]');
    const unmountCallBar = embeddedInCall ? () => {} : setCallBarSlot(callBarSlot);
    const callBarObserver = embeddedInCall ? null : new MutationObserver(() => updateCallPresentation());
    callBarObserver?.observe(callBarSlot, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-dm-id'] });
    const composer = root.querySelector('[data-role="composer"]');
    const editorWrap = root.querySelector('[data-role="editor"]');
    let input = root.querySelector('[data-role="input"]');
    const sendBtn = root.querySelector('[data-role="send"]');
    const fileInput = root.querySelector('[data-role="file-input"]');
    const replyStrip = root.querySelector('[data-role="reply-strip"]');
    const attachStrip = root.querySelector('[data-role="attach-strip"]');
    const searchBar = root.querySelector('[data-role="searchbar"]');
    const searchInput = root.querySelector('[data-role="search-input"]');
    const searchCount = root.querySelector('[data-role="search-count"]');
    const menuEl = root.querySelector('[data-role="menu"]');
    const sheetEl = root.querySelector('[data-role="sheet"]');
    const privacyBody = root.querySelector('[data-role="privacy-body"]');
    const callBannerEl = root.querySelector('[data-role="call-banner"]');
    const callBannerTextEl = root.querySelector('[data-role="call-banner-text"]');
    const callStatusEl = root.querySelector('[data-role="call-status"]');
    const callStatusTextEl = root.querySelector('[data-role="call-status-text"]');
    let incomingCall = null;
    const renderCallBanner = (incoming) => {
        if (destroyed || !isCurrent()) return;
        incomingCall = incoming?.kind === 'dm' && String(incoming.id) === threadDmId ? incoming : null;
        if (incomingCall) {
            callBannerTextEl.textContent = incoming.title || (incoming.fromName
                ? t('call.incoming_from', { name: incoming.fromName })
                : t('call.incoming_call'));
        }
        updateCallPresentation();
    };

    const ctx = {
        maxLength: MAX_MESSAGE_LENGTH,
        meId,
        markdown: (text, vm) => {
            if (typeof renderMarkdown === 'function') {
                try {
                    const html = renderMarkdown(text, vm);
                    if (typeof html === 'string') return html;
                } catch (_) {}
            }
            return fallbackMarkdown(text);
        },
    };

    // ---- header -----------------------------------------------------------
    let headerSubtitleEl = null;
    let headerCallButton = null;
    let headerListenerAttached = false;
    let headerIdentitySignature = '';

    const identity = () => threadIdentity(dmMeta || {}, { currentUserId: currentUser?.id, getUser });

    const headerCopy = () => {
        const ident = identity();
        let title = ident.title;
        let subtitle = '';
        if (ident.kind === 'group') {
            subtitle = t('dm.members', { count: ident.memberCount });
        } else if (ident.kind === 'self') {
            if (!title) title = t('dm.only_self');
            subtitle = t('dm.private_memo');
        } else if (ident.kind === 'single') {
            subtitle = userDisplayId(ident.otherUsers[0]);
        }
        if (!title) title = t('dm.fallback_title');
        return { title, subtitle };
    };

    const headerActions = () => `<div class="mcs-msg-topbar-actions">
                <button type="button" class="mcs-icon-button" data-msg-action="toggle-search" aria-label="${escapeAttr(t('mcsmsg.search_in_conversation'))}" title="${escapeAttr(t('mcsmsg.search_in_conversation'))}">${ICONS.search}</button>
                ${embeddedInCall ? '' : `<button type="button" class="mcs-icon-button mcs-msg-header-call" data-msg-action="call-mic" hidden>${ICONS.phone}</button>`}
                <button type="button" class="mcs-icon-button" data-msg-action="privacy" aria-label="${escapeAttr(t('mcsmsg.privacy.title'))}" title="${escapeAttr(t('mcsmsg.privacy.title'))}">${ICONS.shield || ICONS.settings}</button>
                <button type="button" class="mcs-icon-button" data-action="open-dm-manage" data-dm-id="${escapeAttr(threadDmId)}" aria-label="${escapeAttr(t('dm.manage'))}" title="${escapeAttr(t('dm.manage'))}">${ICONS.group || ICONS.more}</button>
            </div>`;

    function renderHeader() {
        if (!headerEl) return;
        if (embeddedInCall) {
            headerEl.innerHTML = `<span class="mcs-msg-topbar-sub" data-role="header-sub"></span>${headerActions()}`;
            headerSubtitleEl = headerEl.querySelector('[data-role="header-sub"]');
            if (!headerListenerAttached) {
                headerEl.addEventListener('click', onHeaderClick);
                headerListenerAttached = true;
            }
            updateHeaderSubtitle();
            updateCallPresentation();
            return;
        }
        const { title, subtitle } = headerCopy();
        const ident = identity();
        const peer = ident.kind === 'single' ? ident.otherUsers[0] : null;
        const avatar = resolveDmRoomAvatar(dmMeta, currentUser, getUser, ident);
        const avatarContent = renderDmRoomAvatar(avatar);
        headerIdentitySignature = JSON.stringify([title, subtitle, peer?.id, avatar]);
        const avatarHTML = peer
            ? `<a href="#profile/${escapeAttr(peer.id)}" class="mcs-msg-topbar-avatar" aria-label="${escapeAttr(title)}">${avatarContent}</a>`
            : `<span class="mcs-msg-topbar-avatar" aria-hidden="true">${avatarContent}</span>`;
        headerEl.innerHTML = `<div class="header-with-back-button mcs-msg-topbar">
            <a href="#dm" class="header-back-btn mcs-msg-back" data-msg-action="back" aria-label="${escapeAttr(t('common.back'))}">${ICONS.back}</a>
            ${state.loaded ? avatarHTML : ''}
            <div class="mcs-msg-topbar-titles">
                <h2 id="page-title" class="mcs-msg-topbar-title">${escapeHTML(title)}</h2>
                <span class="mcs-msg-topbar-sub" data-role="header-sub">${escapeHTML(subtitle)}</span>
            </div>
            ${headerActions()}
        </div>`;
        headerSubtitleEl = headerEl.querySelector('[data-role="header-sub"]');
        headerCallButton = headerEl.querySelector('[data-msg-action="call-mic"]');
        if (!headerListenerAttached) {
            headerEl.addEventListener('click', onHeaderClick);
            headerListenerAttached = true;
        }
        updateHeaderSubtitle();
        updateCallPresentation();
    }

    function updateHeaderSubtitle() {
        if (!headerSubtitleEl) return;
        headerSubtitleEl.textContent = embeddedInCall ? '' : headerCopy().subtitle;
    }

    function callAllowed() {
        return !embeddedInCall && state.loaded && dmMeta.member?.some((id) => Number(id) !== meId)
            && !isPendingDm(dmMeta, meId) && !callDenied
            && ![...callBarSlot.querySelectorAll('.call-floating-bar[data-dm-id]')]
                .some((bar) => bar.dataset.dmId === threadDmId);
    }

    function updateCallPresentation() {
        const allowed = callAllowed();
        const active = Boolean(allowed && callState?.active);
        const incoming = Boolean(allowed && incomingCall);
        callStatusEl.hidden = !active || incoming;
        callBannerEl.hidden = !incoming;
        if (active) {
            const count = callState.participants?.length;
            callStatusTextEl.textContent = count
                ? t('mcsmsg.call_participants', { count })
                : t('dm.call_active');
        }
        if (!headerCallButton) return;
        const label = t(incoming ? 'call.mic_answer' : active ? 'mcsmsg.call_join_mic' : 'mcsmsg.call_start_mic');
        headerCallButton.hidden = !allowed;
        headerCallButton.classList.toggle('is-active', active || incoming);
        headerCallButton.setAttribute('aria-label', label);
        headerCallButton.title = label;
    }

    async function refreshCallState() {
        if (!callAllowed() || destroyed || !isCurrent() || callController || !api?.getCallState) return;
        const controller = new AbortController();
        callController = controller;
        const timeout = setTimeout(() => controller.abort(), 5000);
        try {
            const info = await withAbort(api.getCallState(threadDmId, { signal: controller.signal }), controller.signal);
            if (destroyed || !isCurrent()) return;
            callState = info;
        } catch (error) {
            if (destroyed || !isCurrent()) return;
            callDenied = [401, 403, 404].includes(error?.status);
            callState = null;
        } finally {
            clearTimeout(timeout);
            callController = null;
            if (!destroyed && isCurrent()) {
                updateCallPresentation();
                clearTimeout(callRefresh);
                if (callAllowed() && document.visibilityState !== 'hidden') {
                    callRefresh = setTimeout(refreshCallState, 12_000);
                }
            }
        }
    }

    async function openConversationCall({ withMic = true, requireActive = Boolean(callState?.active) } = {}) {
        if (!callAllowed() || !isCurrent()) return;
        void unlockAudio();
        if (incomingCall) {
            answerIncomingCall({ withMic });
            return;
        }
        try {
            const thread = identity();
            const members = thread.memberIds.map(id => ({ ...getUser(id), id }));
            const title = dmMeta.title || members.filter(member =>
                String(member.id) !== String(meId) && member.name,
            ).map(member => member.name).join(', ');
            const options = { autoJoin: true, withMic, requireActive, dmMetadata: { title, members } };
            if (handlers.onCall) {
                await handlers.onCall(threadDmId, options);
            } else {
                const { openCall } = await import('../../calls.js');
                if (!destroyed && isCurrent()) await openCall('dm', threadDmId, options);
            }
        } catch (error) {
            if (!destroyed && isCurrent()) handlers.onToast?.(error?.message || t('common.error'));
        }
    }

    // ---- plaintext / VM ---------------------------------------------------
    const plaintextOf = (message) => {
        if (!message) return '';
        if (message._plaintext != null) return message._plaintext;
        if (message.type === 'system') return message.content || message.message || '';
        if (!message.e2e) return message.content || message.message || '';
        return '';
    };

    const authorOf = (userId) => {
        const user = getUser(userId) || {};
        return {
            id: user.id ?? userId,
            name: user.name || t('dm.unknown_name'),
            handle: userDisplayId(user),
            avatarUrl: userIconUrl(user),
            initial: getInitial(user.name || '?'),
        };
    };

    const attKeyOf = (msgKey, att) => `${msgKey}:${att?.id ?? att?._localId ?? ''}`;
    const autoLoadMedia = () => {
        const viewer = getCurrentUser();
        return !Boolean((Number(viewer?.id) === meId ? viewer : currentUser)?.settings?.data_saver);
    };


    const attachmentVMs = (message, key) => {
        const list = Array.isArray(message.attachments) ? message.attachments : [];
        return list.map((attachment, index) => {
            const file = attachment._localFile;
            if (file && !localMedia.has(file)) localMedia.set(file, URL.createObjectURL(file));
            const localUrl = localMedia.get(file) || attachment._localUrl || '';
            const id = String(attachment.id ?? attachment._localId ?? `local-${index}`);
            const attKey = attKeyOf(key, { id });
            const meta = attMeta.get(attKey) || null;
            const kind = localUrl ? attachmentKind({ type: attachment.type }) : (meta?.kind || attachmentKind(attachment));
            const rawName = meta?.name || attachment.name || '';
            const name = rawName || t('post.attachment_fallback');
            let url = '';
            let state = 'idle';
            if (localUrl) {
                url = localUrl;
                state = 'ready';
            } else if (attachment.e2e) {
                if (!meta) {
                    state = 'meta';
                } else if (kind === 'image') {
                    if (attUrls.has(attKey)) {
                        url = attUrls.get(attKey);
                        state = 'ready';
                    } else if (attLoading.has(attKey)) {
                        state = 'loading';
                    } else if (attFailed.has(attKey)) {
                        state = 'idle';
                    } else {
                        state = shouldAutoLoadImages(prefs) ? 'loading' : 'idle';
                    }
                } else if (attUrls.has(attKey)) {
                    url = attUrls.get(attKey);
                    state = 'ready';
                } else if (attLoading.has(attKey) ||
                    ((kind === 'video' || kind === 'audio') && autoLoadMedia() && !attFailed.has(attKey))) {
                    state = 'loading';
                }
            } else {
                const baseUrl = typeof api?.getAttachmentUrl === 'function'
                    ? api.getAttachmentUrl(attachment)
                    : '';
                if (kind === 'image') {
                    if (attUrls.has(attKey)) {
                        url = attUrls.get(attKey);
                        state = 'ready';
                    } else if (shouldAutoLoadImages(prefs) && baseUrl) {
                        url = (typeof api?.getAttachmentPreviewUrl === 'function'
                            ? api.getAttachmentPreviewUrl(baseUrl)
                            : baseUrl) || baseUrl;
                        state = 'ready';
                    } else {
                        state = 'idle';
                    }
                } else if (baseUrl && (kind === 'video' || kind === 'audio')) {
                    url = baseUrl;
                    state = 'ready';
                }
            }
            return {
                id,
                name,
                kind,
                state,
                url,
                sizeText: attachment.size ? formatBytes(attachment.size) : '',
                encrypted: Boolean(attachment.e2e) && !localUrl,
            };
        });
    };

    function refreshMessageIndex() {
        const items = state.items;
        if (items === indexedItems) return;
        indexedItems = items;
        flags = computeGroups(items);
        indexByKey.clear();
        offsets.length = 1;
        latestOwnKey = null;
        items.forEach((message, index) => {
            const key = messageKey(message);
            indexByKey.set(key, index);
            if (Number(message.userid) === meId && message.type !== 'system' && !(message.deleted || message.deleted_at)) {
                latestOwnKey = key;
            }
        });
    }

    function messageOffsets() {
        refreshMessageIndex();
        extendMessageOffsets(offsets, state.items.length, heightOf);
        return offsets;
    }

    function buildReplyVM(message) {
        if (!message?.reply_to) return null;
        const target = state.items[indexByKey.get(String(message.reply_to))];
        if (!target) {
            return { targetId: String(message.reply_to), name: '', snippet: t('dm.reply_reference') };
        }
        const author = authorOf(target.userid);
        const text = normalizePreviewText(plaintextOf(target), getUser);
        return {
            targetId: String(message.reply_to),
            name: target.type === 'system' ? '' : author.name,
            snippet: truncate(text || t('dm.message_fallback'), 80),
        };
    }

    function buildMessageVM(message, flag) {
        const key = messageKey(message);
        const own = Number(message.userid) === meId && message.type !== 'system';
        const system = message.type === 'system';
        const deleted = Boolean(message.deleted || message.deleted_at);
        const author = authorOf(message.userid);
        const plain = deleted ? '' : plaintextOf(message);
        const resolved = message.e2e && message._plaintext == null && !deleted && !system;
        const decryptFailedRow = resolved && decryptFailed.has(key);
        const text = deleted ? '' : (resolved ? null : plain);
        const attachments = deleted ? [] : attachmentVMs(message, key);
        const reactions = normalizeReactions(message.reactions);
        const ts = message._optimistic ? message.created_at : message.created_at;
        const vm = {
            key,
            id: key,
            own,
            system,
            deleted,
            edited: Boolean(message.edited_at || message.edited) && !message._optimistic,
            pending: Boolean(message._optimistic && message._status === 'pending'),
            failed: Boolean(message._optimistic && message._status === 'failed'),
            status: message._status || 'sent',
            timeText: formatClock(ts),
            dayLabel: flag?.isDayStart ? formatDayLabel(ts, now()) : '',
            authorId: message.userid,
            authorName: author.name,
            authorHandle: author.handle,
            authorInitial: author.initial,
            avatarUrl: author.avatarUrl,
            showAvatar: Boolean(flag?.showAvatar && !own),
            isGroupStart: Boolean(flag?.isGroupStart),
            isGroupEnd: Boolean(flag?.isGroupEnd),
            isDayStart: Boolean(flag?.isDayStart),
            isEditing: editingKey === key,
            isHighlight: highlightKey === key,
            isSearchHit: searchState.matches.includes(key),
            text: editingKey === key ? editText : text,
            decryptFailed: decryptFailedRow,
            reply: deleted || system ? null : buildReplyVM(message),
            attachments,
            reactions,
            readCount: Number(message.read_count || 0),
            showRead: own && key === latestOwnKey && Number(message.read_count || 0) > 0,
            linkPreview: !system && !deleted && text && shouldShowLinkPreviews(prefs) && !attachments.length
                ? linkPreviewFor(text, prefs)
                : null,
        };
        vm.sig = rowSignature(vm);
        return vm;
    }

    function renderTypingRows(rows) {
        const follow = surfaceVisible && isFollowingBottom();
        const memberIds = identity().memberIds.map(Number);
        const visible = typingCanReceive()
            ? rows.filter(row => row.userId !== meId && memberIds.includes(row.userId)).slice(0, 5)
            : [];
        patchKeyed(typingPreview, visible, {
            keyOf: row => row.userId,
            create: row => {
                const author = authorOf(row.userId);
                return createTypingMessageRow({
                    authorId: row.userId, authorName: author.name, authorInitial: author.initial,
                    avatarUrl: author.avatarUrl, showAvatar: true,
                    isGroupStart: true, isGroupEnd: true, typingPreview: true,
                    text: row.text, reactions: [], attachments: [],
                }, ctx);
            },
            update: (node, row) => {
                const text = node.querySelector('[data-role="typing-text"]');
                if (text.textContent !== row.text) text.textContent = row.text;
            },
        });
        typingPreview.hidden = !visible.length;
        if (follow) scrollToBottomNow();
    }

    const heightOf = (index) => {
        const message = state.items[index];
        if (!message) return 76;
        const key = messageKey(message);
        const measured = heights.get(key);
        if (measured) return measured;
        return estimateMessageHeight(message, flags[index]);
    };

    // ---- rendering --------------------------------------------------------
    function patchRowLinks(node) {
        node.querySelectorAll('.mcs-msg-text a[href], .mcs-msg-linkpreview[href]').forEach((anchor) => {
            const raw = anchor.getAttribute('href') || '';
            const cleaned = sanitizeLinkUrl(raw, prefs);
            if (!cleaned) {
                anchor.removeAttribute('href');
                anchor.removeAttribute('target');
                anchor.removeAttribute('rel');
                anchor.setAttribute('aria-disabled', 'true');
                anchor.classList.add('is-blocked-link');
                return;
            }
            if (cleaned !== raw) anchor.setAttribute('href', cleaned);
            if (cleaned.startsWith('#')) {
                anchor.removeAttribute('target');
                anchor.removeAttribute('rel');
                return;
            }
            anchor.setAttribute('target', '_blank');
            anchor.setAttribute('rel', 'noopener noreferrer nofollow');
        });
    }

    function updateTopStatus() {
        if (loadingOlder) {
            showLoadingStatus(topStatus, true);
            topStatus.hidden = false;
        } else if (!state.hasMore && state.loaded && state.items.length > 0) {
            topStatus.textContent = t('mcsmsg.beginning_of_history');
            topStatus.hidden = false;
        } else if (loadingInitial) {
            showLoadingStatus(topStatus, true);
            topStatus.hidden = false;
        } else {
            topStatus.textContent = '';
            topStatus.hidden = true;
        }
    }

    function measureVisible() {
        let changed = false;
        for (const node of listEl.children) {
            const key = node.dataset.key;
            // spacer は行の外側の余白を再現しないため、行が占める高さとして余白も含めて測る。
            const style = getComputedStyle(node);
            const height = node.getBoundingClientRect().height
                + (parseFloat(style.marginTop) || 0)
                + (parseFloat(style.marginBottom) || 0);
            if (height > 0 && Math.abs((heights.get(key) || 0) - height) > 0.5) {
                heights.set(key, height);
                const index = indexByKey.get(key);
                if (index !== undefined) offsets.length = Math.min(offsets.length, index + 1);
                changed = true;
            }
        }
        return changed;
    }

    function buildCtx() {
        return ctx;
    }

    function renderWindow({ scrollBottom = false } = {}) {
        if (destroyed || !surfaceVisible) return;
        const items = state.items;
        refreshMessageIndex();
        if (items.length === 0) {
            listEl.innerHTML = '';
            topSpacer.style.height = '0px';
            bottomSpacer.style.height = '0px';
            lastWindowSignature = '';
            updateTopStatus();
            listEl.dispatchEvent(new Event('video-source-change'));
            return;
        }
        const viewportHeight = scroller.clientHeight || 600;
        if (scrollBottom) stickBottom = true;
        const pinnedBottom = scrollBottom || stickBottom || !state.loaded;
        let anchorIndex = -1;
        let anchorOffset = 0;
        let pass = 0;
        const rowCtx = buildCtx();
        let lastWin = null;
        while (pass < 3) {
            const win = computeVirtualWindow(messageOffsets(), {
                viewportHeight,
                scrollTop: scroller.scrollTop,
                overscan: 8,
            });
            lastWin = win;
            const topHeight = `${win.topPad}px`;
            const bottomHeight = `${win.bottomPad}px`;
            if (topSpacer.style.height !== topHeight) topSpacer.style.height = topHeight;
            if (bottomSpacer.style.height !== bottomHeight) bottomSpacer.style.height = bottomHeight;
            const vms = [];
            for (let index = win.start; index < win.end; index += 1) {
                vms.push(buildMessageVM(items[index], flags[index]));
            }
            patchKeyed(listEl, vms, {
                keyOf: (vm) => vm.key,
                create: (vm) => {
                    const node = createMessageRow(vm, rowCtx);
                    patchRowLinks(node);
                    return node;
                },
                update: (node, vm) => {
                    updateMessageRow(node, vm, rowCtx);
                    patchRowLinks(node);
                },
                same: (node, vm) => node.dataset.sig === vm.sig,
            });
            if (!pinnedBottom && anchorIndex < 0) {
                // 計測で高さが変わっても、いま画面の一番上に見えているメッセージの
                // 位置（と行内のオフセット）を保つためのアンカー。
                anchorIndex = Math.min(win.firstVisible, items.length - 1);
                anchorOffset = Math.max(0, scroller.scrollTop - offsets[anchorIndex]);
            }
            const changed = measureVisible();
            pass += 1;
            if (!changed) break;
            if (!pinnedBottom && anchorIndex >= 0) {
                const target = messageOffsets()[anchorIndex] + anchorOffset;
                if (Math.abs(target - scroller.scrollTop) > 0.5) scroller.scrollTop = target;
            }
        }
        if (pinnedBottom) scrollToBottomNow();
        const scrollMax = scroller.scrollHeight - scroller.clientHeight;
        newPill.hidden = !(newPillVisible && scrollMax - scroller.scrollTop > 140);
        lastWindowSignature = lastWin
            ? `${lastWin.start}:${lastWin.end}:${lastWin.topPad}:${lastWin.bottomPad}:${stickBottom ? 1 : 0}:${items.length}`
            : '';
        updateTopStatus();
        hydrateRendered();
        autoLoadVisibleMedia();
        listEl.dispatchEvent(new Event('video-source-change'));
        if (editingKey) {
            const editInput = listEl.querySelector('[data-role="edit-input"]');
            if (editInput && document.activeElement !== editInput) {
                editInput.focus();
                editInput.setSelectionRange(editInput.value.length, editInput.value.length);
            }
        }
    }

    function scheduleRender(options = {}) {
        rafOptions = { scrollBottom: rafOptions.scrollBottom || Boolean(options.scrollBottom) };
        if (!surfaceVisible || rafPending) return;
        rafPending = true;
        const run = () => {
            rafPending = false;
            const opts = rafOptions;
            rafOptions = { scrollBottom: false };
            renderWindow(opts);
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
        else setTimeout(run, 16);
    }

    function scrollToBottomNow() {
        scroller.scrollTop = scroller.scrollHeight;
        stickBottom = true;
        newPillVisible = false;
        newPill.hidden = true;
    }

    // ---- decryption / attachments ----------------------------------------
    function enqueueDecrypt(message) {
        const key = messageKey(message);
        if (!message?.e2e || message._plaintext != null) return;
        if (decrypting.has(key) || decryptFailed.has(key)) return;
        if (typeof api?.decryptMessage !== 'function') return;
        decrypting.add(key);
        decryptQueue.push(message);
        pumpDecrypt();
    }

    function pumpDecrypt() {
        while (decryptRunning < 3 && decryptQueue.length > 0) {
            const message = decryptQueue.shift();
            const key = messageKey(message);
            decryptRunning += 1;
            Promise.resolve()
                .then(() => withAbort(api.decryptMessage(threadDmId, message), lifetime.signal))
                .then((text) => {
                    if (destroyed) return;
                    if (typeof text === 'string') {
                        decryptFailed.delete(key);
                        state = setMessagePlaintext(state, key, text);
                    } else {
                        decryptFailed.add(key);
                    }
                })
                .catch((error) => {
                    if (!destroyed && !isAbortError(error)) decryptFailed.add(key);
                })
                .finally(() => {
                    decrypting.delete(key);
                    decryptRunning -= 1;
                    if (!destroyed) scheduleRender();
                    if (!destroyed) pumpDecrypt();
                });
        }
    }

    function retryDecrypt(key) {
        if (!key) return;
        const message = state.items.find((item) => messageKey(item) === String(key));
        if (!message || !message.e2e) return;
        decryptFailed.delete(key);
        scheduleRender();
    }

    function hydrateRendered() {
        for (const node of listEl.children) {
            const key = node.dataset.key;
            const message = state.items.find((item) => messageKey(item) === key);
            if (!message) continue;
            if (message.e2e && message._plaintext == null && !decrypting.has(key) && !decryptFailed.has(key)) {
                enqueueDecrypt(message);
            }
            const attachments = Array.isArray(message.attachments) ? message.attachments : [];
            for (const attachment of attachments) {
                if (!attachment || attachment._localFile || attachment._localUrl) continue;
                if (!attachment.e2e) continue;
                const id = String(attachment.id ?? '');
                const attKey = attKeyOf(key, { id });
                if (!attMeta.has(attKey) && !attMetaLoading.has(attKey) && typeof api?.decryptAttachmentMeta === 'function') {
                    attMetaLoading.add(attKey);
                    Promise.resolve()
                        .then(() => withAbort(api.decryptAttachmentMeta(threadDmId, attachment), lifetime.signal))
                        .then((meta) => {
                            if (destroyed) return;
                            if (meta && typeof meta === 'object') attMeta.set(attKey, meta);
                            else attMeta.set(attKey, {});
                        })
                        .catch(() => {
                            if (!destroyed) attMeta.set(attKey, {});
                        })
                        .finally(() => {
                            attMetaLoading.delete(attKey);
                            if (!destroyed) scheduleRender();
                        });
                }
                const meta = attMeta.get(attKey);
                if (meta && (meta.kind === 'image') && shouldAutoLoadImages(prefs) && !attUrls.has(attKey)
                    && !attLoading.has(attKey) && !attFailed.has(attKey)) {
                    void loadEncryptedAttachment(attKey, attachment, { silent: true });
                }
            }
        }
    }

    // Encrypted media requires the complete authenticated file before it can
    // be played. Start at most one automatic download of visible media, never
    // all of the virtual window or an arbitrary attached document.
    function autoLoadVisibleMedia() {
        if (destroyed || !surfaceVisible || !isCurrent() || autoMediaLoading || !autoLoadMedia()
            || typeof api?.decryptAttachment !== 'function') return;
        const viewport = scroller.getBoundingClientRect();
        for (const node of listEl.querySelectorAll('.mcs-msg-att[data-kind="video"], .mcs-msg-att[data-kind="audio"]')) {
            const row = node.closest('.mcs-msg-row');
            const rowKey = row?.dataset.key;
            const rect = node.getBoundingClientRect();
            if (!rowKey || rect.bottom <= viewport.top || rect.top >= viewport.bottom) continue;
            const { attachment } = messageAndAttachmentByKey(rowKey, node.dataset.attId);
            if (!attachment?.e2e) continue;
            const key = attKeyOf(rowKey, attachment);
            if (!attMeta.has(key) || attUrls.has(key) || attLoading.has(key) || attFailed.has(key)) continue;
            autoMediaLoading = true;
            void loadEncryptedAttachment(key, attachment, { silent: true }).finally(() => {
                autoMediaLoading = false;
                if (!destroyed && surfaceVisible) scheduleRender();
            });
            return;
        }
    }

    function messageAndAttachmentByKey(rowKey, attId) {
        const message = state.items.find((item) => messageKey(item) === String(rowKey));
        if (!message) return {};
        const list = Array.isArray(message.attachments) ? message.attachments : [];
        const attachment = list.find((item, index) => String(item.id ?? `local-${index}`) === String(attId));
        return { message, attachment };
    }

    function loadEncryptedAttachment(attKey, attachment, { silent = false } = {}) {
        if (attLoading.has(attKey)) return Promise.resolve(null);
        attLoading.add(attKey);
        attFailed.delete(attKey);
        if (!silent) scheduleRender();
        return Promise.resolve()
            .then(() => withAbort(api.decryptAttachment(threadDmId, attachment), lifetime.signal))
            .then((result) => {
                if (destroyed) return null;
                const url = typeof result === 'string' ? result : result?.url;
                if (!url) throw new Error('attachment unavailable');
                attUrls.set(attKey, url);
                if (result?.objectUrl !== false && url.startsWith('blob:')) objectUrls.add(url);
                return url;
            })
            .catch((error) => {
                if (destroyed || isAbortError(error)) return null;
                // Failed automatic reads must not retry on every render.
                attFailed.add(attKey);
                if (!silent) handlers.onToast?.(t('post.attachment_download_failed'));
                return null;
            })
            .finally(() => {
                attLoading.delete(attKey);
                if (!destroyed) scheduleRender();
            });
    }

    // ---- header interactions ---------------------------------------------
    function onHeaderClick(event) {
        if (destroyed || !surfaceVisible || !isCurrent()) { event.preventDefault(); event.stopPropagation(); return; }
        const back = event.target.closest?.('[data-msg-action="back"]');
        if (back && typeof handlers.onBack === 'function') {
            event.preventDefault();
            handlers.onBack();
            return;
        }
        const actionTarget = event.target.closest?.('[data-msg-action]');
        if (!actionTarget) return;
        const action = actionTarget.dataset.msgAction;
        if (action === 'toggle-search') {
            openSearch();
        } else if (action === 'call-mic') {
            void openConversationCall();
        } else if (action === 'privacy') {
            openPrivacySheet();
        } else if (action === 'search-close') {
            closeSearch();
        } else if (action === 'search-next') {
            stepSearch(1);
        } else if (action === 'search-prev') {
            stepSearch(-1);
        }
    }

    // ---- search -----------------------------------------------------------
    function updateSearchCount() {
        if (!searchCount) return;
        if (!searchState.matches.length) {
            searchCount.textContent = searchState.query ? '0/0' : '';
        } else {
            searchCount.textContent = `${searchState.current + 1}/${searchState.matches.length}`;
        }
    }

    function runSearch() {
        const query = searchInput?.value || '';
        searchState.query = query;
        searchState.matches = searchMessages(state.items, plaintextOf, query);
        searchState.current = searchState.matches.length ? 0 : -1;
        updateSearchCount();
        if (searchState.current >= 0) {
            highlightKey = searchState.matches[0];
            scrollToKey(highlightKey);
        }
        scheduleRender();
    }

    function stepSearch(direction) {
        if (!searchState.matches.length) return;
        const total = searchState.matches.length;
        searchState.current = (searchState.current + direction + total) % total;
        highlightKey = searchState.matches[searchState.current];
        updateSearchCount();
        scrollToKey(highlightKey);
        scheduleRender();
    }

    function openSearch() {
        searchState.open = true;
        searchBar.hidden = false;
        searchInput?.focus();
        searchInput?.select();
    }

    function closeSearch({ restoreFocus = false } = {}) {
        searchState = { open: false, query: '', matches: [], current: -1 };
        searchBar.hidden = true;
        if (searchInput) searchInput.value = '';
        searchCount.textContent = '';
        highlightKey = '';
        scheduleRender();
        if (restoreFocus) headerEl?.querySelector('[data-msg-action="toggle-search"]')?.focus({ preventScroll: true });
    }

    let searchTimer = null;
    const onSearchInput = () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(runSearch, 140);
    };
    const onSearchKeydown = (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            if (searchState.matches.length === 0) runSearch();
            else stepSearch(event.shiftKey ? -1 : 1);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            closeSearch({ restoreFocus: true });
        }
    };
    searchInput?.addEventListener('input', onSearchInput);
    searchInput?.addEventListener('keydown', onSearchKeydown);

    function scrollToKey(key) {
        refreshMessageIndex();
        const index = indexByKey.get(String(key));
        if (index === undefined) return false;
        stickBottom = false;
        const top = messageOffsets()[index];
        scroller.scrollTop = Math.max(0, top - Math.min(160, scroller.clientHeight * 0.3));
        renderWindow();
        const node = [...listEl.children].find((child) => child.dataset.key === String(key));
        if (node) {
            const offset = node.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
            if (offset < 0 || offset > scroller.clientHeight - 60) {
                scroller.scrollTop += offset - scroller.clientHeight * 0.35;
                renderWindow();
            }
        }
        return true;
    }

    async function jumpToMessage(targetId) {
        const key = String(targetId);
        const find = () => state.items.some((item) => messageKey(item) === key);
        let attempts = 0;
        while (!find() && state.hasMore && attempts < 12) {
            attempts += 1;
            const added = await loadOlder({ keepAnchor: false });
            if (!added) break;
        }
        if (!find()) {
            handlers.onToast?.(t('dm.message_not_found'));
            return;
        }
        highlightKey = key;
        scrollToKey(key);
        renderWindow();
        clearTimeout(highlightTimer);
        highlightTimer = setTimeout(() => {
            if (highlightKey === key) {
                highlightKey = '';
                scheduleRender();
            }
        }, 2200);
    }

    // ---- editing ----------------------------------------------------------
    function startEdit(key) {
        const message = state.items.find((item) => messageKey(item) === key);
        if (!message || message._optimistic || Number(message.userid) !== meId || message.type === 'system' || message.deleted || message.deleted_at) return;
        if (message.e2e && message._plaintext == null) {
            handlers.onToast?.(t('dm.key_code.encrypted_unavailable'));
            return;
        }
        editingKey = key;
        editText = plaintextOf(message);
        closeMenu();
        scheduleRender();
    }

    function cancelEdit() {
        editingKey = '';
        editText = '';
        scheduleRender();
    }

    async function saveEdit(key) {
        if (!surfaceVisible || savingEdit || editingKey !== key || !isCurrent()) return;
        const row = [...listEl.children].find((child) => child.dataset.key === key);
        const editInput = row?.querySelector('[data-role="edit-input"]');
        const text = String(editInput?.value || '').trim();
        if (!text) {
            handlers.onToast?.(t('dm.message_required'));
            return;
        }
        if (text.length > MAX_MESSAGE_LENGTH) {
            handlers.onToast?.(t('dmscreen.content_too_long'));
            return;
        }
        const message = state.items.find((item) => messageKey(item) === key);
        if (!message) return;
        savingEdit = true;
        try {
            const result = await api.editMessage(threadDmId, message, text, dmMeta.member || []);
            if (destroyed || !isCurrent()) return;
            const updated = result?.message || result;
            if (updated && typeof updated === 'object') {
                const current = state.items.find((item) => messageKey(item) === key);
                if (current && (!current.edited_at || String(current.edited_at) <= String(updated.edited_at || ''))) {
                    state = setMessagePlaintext(upsertMessage(state, updated).state, key, result?.plaintext ?? text);
                    handlers.onMessage?.(threadDmId, updated, { ifLatest: true });
                }
            }
            if (editingKey === key) cancelEdit();
        } catch (error) {
            handlers.onToast?.(error?.code === 'dm-key-blocked'
                ? t('dm.key_code.send_blocked')
                : (error?.message || t('dm.message_update_failed')));
        } finally {
            savingEdit = false;
        }
    }

    // ---- reactions --------------------------------------------------------
    const reactionPending = new Set();

    function updateReactionStrip(key, reactions) {
        const row = [...listEl.children].find((child) => child.dataset.key === key);
        if (!row) return;
        const nearBottom = isFollowingBottom();
        const html = messageReactionsHTML(reactions, meId);
        const existing = row.querySelector('.mcs-msg-reactions');
        if (existing) {
            if (html) existing.outerHTML = html;
            else existing.remove();
        } else if (html) {
            const line = row.querySelector('.mcs-msg-own-line, .mcs-msg-received-line');
            if (!line) return;
            const foot = row.querySelector('.mcs-msg-foot');
            if (foot) foot.insertAdjacentHTML('beforebegin', html);
            else line.insertAdjacentHTML('afterend', html);
        }
        refreshMessageIndex();
        const index = indexByKey.get(key);
        if (index !== undefined) {
            const vm = buildMessageVM(state.items[index], flags[index]);
            row.dataset.sig = vm.sig;
        }
        // 行の高さが変わった分を仮想リストへ反映する。最下部を見ているときは
        // チップが入力欄の下に隠れないよう、そのまま底まで追従する。
        scheduleRender({ scrollBottom: nearBottom });
    }

    async function toggleReaction(key, emoji) {
        emoji = normalizeEmoji(emoji);
        if (!surfaceVisible || !isCurrent() || !key || !emoji) return;
        const targetKey = String(key);
        const message = state.items.find((item) => messageKey(item) === targetKey);
        if (!message || message.type === 'system' || message._optimistic || message.deleted || message.deleted_at) {
            closeMenu();
            return;
        }
        closeMenu();
        const pendingKey = `${targetKey}\u0001${emoji}`;
        if (reactionPending.has(pendingKey)) return;
        const before = normalizeReactions(message.reactions);
        const removing = hasReaction(before, emoji, meId);
        if (!removing && !isCustomReaction(emoji)) return;
        const optimistic = toggleReactionLocally(before, emoji, meId);
        reactionPending.add(pendingKey);
        state = applyReactionUpdate(state, targetKey, optimistic).state;
        updateReactionStrip(targetKey, optimistic);
        try {
            const response = removing
                ? await api.removeReaction(threadDmId, targetKey, emoji)
                : await api.addReaction(threadDmId, targetKey, emoji);
            if (destroyed) return;
            const result = applyReactionUpdate(state, targetKey, response?.reactions ?? optimistic, response?.reaction_version);
            if (result.action === 'updated') {
                state = result.state;
                updateReactionStrip(targetKey, result.reactions);
            }
        } catch (error) {
            if (destroyed) return;
            const current = state.items.find((item) => messageKey(item) === targetKey);
            if (current && current.reaction_version === message.reaction_version
                && hasReaction(current.reactions, emoji, meId) !== removing) {
                const rollback = toggleReactionLocally(current.reactions, emoji, meId);
                state = applyReactionUpdate(state, targetKey, rollback).state;
                updateReactionStrip(targetKey, rollback);
            }
            handlers.onToast?.(Number(error?.status) === 404
                ? t('mcsmsg.reaction_unavailable')
                : t('mcsmsg.reaction_failed'));
        } finally {
            reactionPending.delete(pendingKey);
        }
    }

    // ---- menu -------------------------------------------------------------
    function openMenu(button, key) {
        const message = state.items.find((item) => messageKey(item) === key);
        if (!message) return;
        if (menuKey === key && isMenuSurfaceOpen(menuEl)) {
            closeMenu();
            return;
        }
        ++menuIntent;
        if (reactionPicker) disposePicker?.(reactionPicker);
        reactionPicker = null;
        disposePicker = null;
        menuEl.classList.remove('has-emoji-picker');
        menuEl.setAttribute('role', 'menu');
        menuEl.removeAttribute('aria-label');
        menuKey = key;
        menuButton = button;
        const own = Number(message.userid) === meId && message.type !== 'system';
        const deleted = Boolean(message.deleted || message.deleted_at);
        const isUser = !message.type || message.type === 'user';
        const items = [];
        if (!deleted && isUser && !message._optimistic) {
            const active = normalizeReactions(message.reactions)
                .filter((entry) => entry.users.includes(meId))
                .map((entry) => entry.emoji);
            items.push(`<div class="mcs-msg-menu-emoji" role="group" aria-label="${escapeAttr(t('mcsmsg.reaction_picker'))}">${reactionPickerInner(active, rankReactionSuggestions(message, state.items))}</div>`);
        }
        if (!deleted && isUser && !message._optimistic) {
            items.push(`<button type="button" class="mcs-msg-menu-item" role="menuitem" data-msg-action="reply"><span class="menu-item-icon" aria-hidden="true">${ICONS.reply}</span><span class="menu-item-label">${escapeHTML(t('dm.reply_button'))}</span></button>`);
        }
        if (message.type !== 'system') {
            items.push(`<button type="button" class="mcs-msg-menu-item" role="menuitem" data-msg-action="copy"><span class="menu-item-icon" aria-hidden="true">${ICONS.copy}</span><span class="menu-item-label">${escapeHTML(t('common.copy'))}</span></button>`);
        }
        if (own && !message._optimistic && !deleted && isUser && (!message.e2e || message._plaintext != null)) {
            items.push(`<button type="button" class="mcs-msg-menu-item" role="menuitem" data-msg-action="edit"><span class="menu-item-icon" aria-hidden="true">${ICONS.edit}</span><span class="menu-item-label">${escapeHTML(t('post.edit'))}</span></button>`);
        }
        if (own && !deleted && (!message._optimistic || message._status === 'failed')) {
            items.push(`<button type="button" class="mcs-msg-menu-item is-danger" role="menuitem" data-msg-action="delete"><span class="menu-item-icon" aria-hidden="true">${ICONS.trash}</span><span class="menu-item-label">${escapeHTML(t('post.delete'))}</span></button>`);
        }
        if (!own && isUser) {
            items.push(`<button type="button" class="mcs-msg-menu-item report-dm-message-btn" role="menuitem" data-dm-id="${escapeAttr(threadDmId)}" data-message-id="${escapeAttr(key)}"><span class="menu-item-icon" aria-hidden="true">${ICONS.report}</span><span class="menu-item-label">${escapeHTML(t('dm.report_button'))}</span></button>`);
        }
        menuEl.dataset.messageKey = key;
        menuEl.innerHTML = items.join('');
        prepareMenuSurfaceOpen(menuEl, button);
        menuEl.classList.add('is-visible');
        menuScrollTop = scroller.scrollTop;
        trackMenuPosition();
        menuEl.querySelector('.mcs-msg-menu-item')?.focus({ preventScroll: true });
    }

    function trackMenuPosition() {
        menuPosition?.abort();
        menuPosition = new AbortController();
        const { signal } = menuPosition;
        const anchor = menuButton;
        const reposition = () => {
            if (!isMenuSurfaceOpen(menuEl) || !surfaceVisible || !isCurrent() || !anchor?.isConnected || !anchor.getClientRects().length) {
                closeMenu({ immediate: true });
                return;
            }
            if (reactionPicker) {
                const viewport = window.visualViewport?.height || window.innerHeight;
                const available = embeddedInCall ? Math.min(viewport, root.getBoundingClientRect().height) : viewport;
                reactionPicker.style.setProperty('--anchored-available-height', `${Math.max(0, available - 18)}px`);
            }
            positionMenuSurface(menuEl, anchor, { boundary: embeddedInCall ? root : null });
        };
        trackAnchoredElement(reposition, signal, { defer: true, ignoreScrollWithin: menuEl, anchor });
        document.addEventListener('pointerdown', event => {
            if (menuEl.contains(event.target) || event.target.closest?.('[data-msg-action="menu"]')
                || event.target.closest?.('#app-dialog-modal')) return;
            closeMenu();
        }, { capture: true, signal });
        // Disabling the lazy-picker trigger can temporarily move focus to body.
        // Escape must still dismiss this menu, including during that wait.
        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !isMenuSurfaceOpen(menuEl)
                || event.target.closest?.('#app-dialog-modal')) return;
            event.preventDefault();
            event.stopPropagation();
            closeMenu({ restoreFocus: true });
        }, { capture: true, signal });
    }

    async function openReactionPicker(button, key) {
        if (!isMenuSurfaceOpen(menuEl) || menuKey !== key || reactionPicker || button.disabled) return;
        const intent = ++menuIntent;
        const current = () => intent === menuIntent && menuKey === key && isMenuSurfaceOpen(menuEl)
            && surfaceVisible && !destroyed && isCurrent() && menuButton?.isConnected;
        button.disabled = true;
        try {
            const module = await import('../../emojiPicker.js');
            if (!current()) return;
            const picker = await module.emoji_picker_create({
                onEmojiSelect: value => { if (current() && isCustomReaction(value)) void toggleReaction(key, value); },
                onClickOutside: () => { if (current()) closeMenu(); },
            });
            if (!current()) {
                module.disposeEmojiPicker(picker);
                return;
            }
            reactionPicker = picker;
            disposePicker = module.disposeEmojiPicker;
            picker.classList.add('mcs-msg-reaction-picker-inline');
            picker.style.position = 'static';
            picker.style.removeProperty('z-index');
            menuEl.classList.add('has-emoji-picker');
            menuEl.setAttribute('role', 'dialog');
            menuEl.setAttribute('aria-label', t('dm.emoji_select_title'));
            menuEl.replaceChildren(picker);
            trackMenuPosition();
            picker.querySelector('[data-picker-tab]')?.focus({ preventScroll: true });
        } catch (_) {
            if (current()) handlers.onToast?.(t('emoji.list_load_failed'));
        } finally {
            if (button.isConnected) button.disabled = false;
        }
    }

    function closeMenu({ restoreFocus = false, immediate = false } = {}) {
        ++menuIntent;
        menuPosition?.abort();
        menuPosition = null;
        if (reactionPicker) disposePicker?.(reactionPicker, { remove: false });
        reactionPicker = null;
        disposePicker = null;
        menuKey = null;
        menuButton = null;
        menuScrollTop = null;
        delete menuEl.dataset.messageKey;
        closeMenuSurface(menuEl, { restoreFocus, hide: true, immediate, onFinish: () => {
            menuEl.innerHTML = '';
            menuEl.classList.remove('has-emoji-picker');
            clearMenuSurfacePosition(menuEl);
        } });
    }

    // ---- privacy sheet ----------------------------------------------------
    function openPrivacySheet() {
        closeMenu({ immediate: true });
        clearTimeout(sheetCloseTimer);
        sheetOpen = true;
        sheetEl.hidden = false;
        sheetEl.inert = false;
        sheetEl.classList.add('is-open');
        sheetEl.classList.remove('is-closing');
        if (!privacyPanel) {
            privacyPanel = mountPrivacyPanel(privacyBody, {
                storage: store,
                confirm: handlers.onConfirm || (async (message) => globalThis.confirm?.(message)),
                toast: handlers.onToast,
                onChange: (next, { erased } = {}) => {
                    if (!next.sendTyping) stopTyping();
                    if (erased || !next.saveDrafts) {
                        clearTimeout(draftTimer);
                        draftDirty = false;
                        draftStore.remove(threadDmId);
                    }
                    prefs = next;
                    handlers.onPrivacyChange?.(prefs);
                    scheduleMarkRead();
                    scheduleRender();
                },
            });
        } else {
            privacyPanel.refresh();
        }
        sheetEl.querySelector('[data-msg-action="privacy-close"]')?.focus({ preventScroll: true });
    }

    function closePrivacySheet({ restoreFocus = false } = {}) {
        if (!sheetOpen && sheetEl.hidden) return;
        sheetOpen = false;
        if (restoreFocus || sheetEl.contains(document.activeElement)) headerEl?.querySelector('[data-msg-action="privacy"]')?.focus({ preventScroll: true });
        sheetEl.inert = true;
        sheetEl.classList.add('is-closing');
        clearTimeout(sheetCloseTimer);
        const finish = () => {
            sheetEl.hidden = true;
            sheetEl.classList.remove('is-open', 'is-closing');
        };
        if (destroyed || window.matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
        else sheetCloseTimer = setTimeout(finish, 220);
    }

    // ---- composer ---------------------------------------------------------
    const inputValue = () => {
        if (!input) return '';
        try {
            return String(getMarkdownEditorValue(input) ?? '');
        } catch (_) {
            return input instanceof HTMLTextAreaElement ? input.value : '';
        }
    };

    function autosize() {
        if (!input) return;
        if (!(input instanceof HTMLTextAreaElement)) {
            try { autoResizeMarkdownEditor(input); } catch (_) {}
            return;
        }
        input.style.height = 'auto';
        const next = Math.min(Math.max(input.scrollHeight, 24), 168);
        input.style.height = `${next}px`;
    }

    function updateSendState() {
        const hasText = Boolean(inputValue().trim());
        const hasFiles = pendingFiles.length > 0;
        sendBtn.disabled = !(hasText || hasFiles);
        sendBtn.classList.toggle('is-ready', hasText || hasFiles);
    }

    let draftDirty = false;
    const saveDraft = () => {
        if (!draftDirty || !state.loaded || !shouldSaveDrafts(prefs)) return;
        if (draftStore.set(threadDmId, { text: inputValue(), replyTo })) draftDirty = false;
    };
    let draftTimer = null;
    const scheduleDraftSave = () => {
        draftDirty = true;
        clearTimeout(draftTimer);
        draftTimer = setTimeout(saveDraft, 250);
    };

    const typingClient = globalThis.NyaitterClientInstance;
    let typingCleanupAllowed = true;
    let typingInputBinding = null;
    let typingKey = null;
    let typingKeyCheckedAt = -Infinity;
    const typingOwner = () => Number(getCurrentUser()?.id) === meId && globalThis.NyaitterClientInstance === typingClient;
    const typingCapability = () => ['plaintext', 'encrypted'].includes(dmMeta.typing_preview)
        && dmMeta.maximum_protection_enabled !== true && !isPendingDm(dmMeta, meId);
    const typingCanReceive = () => !destroyed && surfaceVisible && state.loaded && isCurrent() && typingOwner()
        && !refreshingHistory && document.visibilityState !== 'hidden' && typingCapability();
    const typingMode = () => shouldEmitTyping(prefs)
        ? normalizeDmRealtimeSend(getCurrentUser()?.settings?.dm_realtime_send) : 'none';
    const typingCanSend = () => typingCanReceive() && !composer.hidden && document.activeElement === input
        && getRealtimeChannel()?.readyState === 1;
    const typingSender = createDmTypingSender({
        streamId: randomUUID(),
        mode: typingMode,
        canSend: typingCanSend,
        async encodePreview(text) {
            if (!typingCanSend() || typingMode() !== 'content') return null;
            if (dmMeta.typing_preview === 'plaintext') return { preview: text };
            if (dmMeta.typing_preview !== 'encrypted') return null;
            if (Date.now() - typingKeyCheckedAt >= 30000) {
                typingKeyCheckedAt = Date.now();
                try { typingKey = await api?.prepareTypingEncryption?.(threadDmId); }
                catch (_) { typingKey = null; }
            }
            if (!typingCanSend() || !typingKey || dmMeta.typing_preview !== 'encrypted') return null;
            const e2e = await api?.encryptTypingPreview?.(threadDmId, text, typingKey);
            return e2e ? { e2e } : null;
        },
        publish({ active, stream_id, seq, e2e, preview }) {
            if (!typingCleanupAllowed || !typingOwner() || !api?.sendTyping) return;
            if (active && (!typingCanSend() || typingMode() === 'none')) return;
            const body = { active, stream_id, seq };
            if (active && typingMode() === 'content') {
                if (dmMeta.typing_preview === 'encrypted' && e2e) body.e2e = e2e;
                if (dmMeta.typing_preview === 'plaintext' && typeof preview === 'string') body.preview = preview;
            }
            return api.sendTyping(threadDmId, body);
        },
    });
    const typingReceiver = createDmTypingReceiver(threadDmId, {
        signal: lifetime.signal,
        allowPlainPreview: () => typingCanReceive() && dmMeta.typing_preview === 'plaintext',
        decrypt: e2e => typingCanReceive() && dmMeta.typing_preview === 'encrypted'
            ? api?.decryptTypingPreview?.(threadDmId, e2e, meId) : null,
        render: renderTypingRows,
    });
    function stopTyping() { typingSender.stop(); }
    function clearTyping() {
        stopTyping();
        typingReceiver.clearAll();
        typingKey = null;
        typingKeyCheckedAt = -Infinity;
    }
    let priorTypingMode = typingMode();
    document.addEventListener('current-user-change', () => {
        const next = typingMode();
        if (!typingOwner()) clearTyping();
        else if (next !== priorTypingMode) stopTyping();
        priorTypingMode = next;
    }, { signal: lifetime.signal });

    function renderReplyStrip() {
        if (!replyStrip) return;
        if (!replyTo) {
            replyStrip.hidden = true;
            replyStrip.innerHTML = '';
            return;
        }
        const target = state.items.find((item) => messageKey(item) === String(replyTo));
        const author = target ? authorOf(target.userid).name : t('dm.unknown_name');
        const snippet = target ? truncate(normalizePreviewText(plaintextOf(target), getUser) || t('dm.message_fallback'), 80) : t('dm.reply_reference');
        replyStrip.hidden = false;
        replyStrip.innerHTML = `<span class="mcs-msg-reply-icon" aria-hidden="true">${ICONS.reply}</span>
            <span class="mcs-msg-reply-main">
                <span class="mcs-msg-reply-heading">${escapeHTML(t('dm.replying'))}</span>
                <span class="mcs-msg-reply-target">${escapeHTML(`${author}: ${snippet}`)}</span>
            </span>
            <button type="button" class="mcs-icon-button mcs-msg-reply-cancel" data-role="reply-cancel" aria-label="${escapeAttr(t('dm.reply_cancel'))}">${ICONS.close}</button>`;
    }

    function setReply(key) {
        replyTo = key || null;
        renderReplyStrip();
        scheduleDraftSave();
        input?.focus();
    }

    function addFiles(fileList) {
        const files = Array.from(fileList || []).filter(Boolean);
        if (!files.length) return;
        for (const file of files) {
            let url = '';
            if (/^(image|video|audio)\//.test(file.type || '')) {
                url = URL.createObjectURL(file);
                objectUrls.add(url);
            }
            pendingFiles.push({ file, url });
        }
        renderAttachStrip();
        updateSendState();
    }

    function renderAttachStrip() {
        if (!attachStrip) return;
        if (pendingFiles.length === 0) {
            attachStrip.hidden = true;
            attachStrip.innerHTML = '';
            return;
        }
        attachStrip.hidden = false;
        attachStrip.innerHTML = pendingFiles
            .map((entry, index) => attachmentPreviewItem(entry.file, entry.url, index))
            .join('');
    }

    function clearPendingFiles() {
        for (const entry of pendingFiles) {
            if (entry.url) {
                URL.revokeObjectURL(entry.url);
                objectUrls.delete(entry.url);
            }
        }
        pendingFiles = [];
        renderAttachStrip();
        updateSendState();
    }

    function resetComposerAfterSend() {
        if (input) setMarkdownEditorValue(input, '');
        autosize();
        clearTimeout(draftTimer);
        draftDirty = false;
        if (shouldSaveDrafts(prefs)) draftStore.remove(threadDmId);
        stopTyping();
        replyTo = null;
        renderReplyStrip();
    }

    function handleOutbox({ entry, message, error, discarded }) {
        if (destroyed || !isCurrent()) return;
        if (!state.loaded) {
            initialOutboxChanges.push({ entry, message, error, discarded });
            return;
        }
        const id = entry.optimistic.id;
        if (message || discarded) {
            state = message
                ? confirmOptimistic(state, id, { ...message, _plaintext: entry.envelope?.plaintext ?? entry.optimistic.content }).state
                : removeMessage(state, id).state;
            for (const { _localFile: file } of entry.optimistic.attachments) {
                if (!localMedia.has(file)) continue;
                URL.revokeObjectURL(localMedia.get(file));
                localMedia.delete(file);
            }
            if (message) handlers.onMessage?.(threadDmId, message);
        } else {
            state = addOptimistic(state, { ...entry.optimistic, _status: entry.status }).state;
        }
        if (error) {
            handlers.onToast?.(error.code === 'dm-key-blocked'
                ? t('dm.key_code.send_blocked')
                : t('mcsmsg.send_failed'));
        }
        scheduleRender({ scrollBottom: isFollowingBottom() });
    }

    function sendCurrent() {
        if (!surfaceVisible || !state.loaded || !isCurrent() || isPendingDm(dmMeta, meId)) return;
        const content = inputValue().trim();
        const files = pendingFiles.map(({ file }) => file);
        if (!content && files.length === 0) return;
        if (content.length > MAX_MESSAGE_LENGTH) {
            handlers.onToast?.(t('dmscreen.content_too_long'));
            return;
        }
        const requestId = randomUUID();
        const replyTarget = replyTo;
        const optimistic = {
            id: `pending:${requestId}`,
            _requestId: requestId,
            type: 'user',
            userid: meId,
            content,
            _plaintext: content,
            attachments: files.map((file, index) => ({
                id: `local-${index}`,
                type: file.type || 'application/octet-stream',
                name: file.name,
                size: file.size,
                _localFile: file,
            })),
            created_at: new Date().toISOString(),
            ...(replyTarget ? { reply_to: replyTarget } : {}),
        };
        const payload = { ownerId: meId, content, files, replyTo: replyTarget, memberIds: dmMeta.member || [] };
        resetComposerAfterSend();
        clearPendingFiles();
        newPillVisible = false;
        void outbox.enqueue({
            requestId,
            optimistic,
            prepare: () => api.prepareMessage(threadDmId, payload),
            send: ({ message }) => api.sendMessage(threadDmId, { ownerId: meId, requestId, message }),
        });
        renderWindow({ scrollBottom: true });
    }

    function retryFailed(key) {
        const message = state.items.find((item) => messageKey(item) === key);
        return outbox.retry(message?._requestId);
    }

    async function deleteMessage(key) {
        if (!surfaceVisible || !isCurrent()) return;
        const message = state.items.find((item) => messageKey(item) === String(key));
        if (!message) return;
        const confirmed = typeof handlers.onConfirm === 'function'
            ? await handlers.onConfirm(t('dm.message_delete_confirm'))
            : globalThis.confirm?.(t('dm.message_delete_confirm'));
        if (!confirmed || !surfaceVisible || destroyed || !isCurrent()) return;
        if (message._optimistic) {
            outbox.discard(message._requestId);
            closeMenu();
            return;
        }
        try {
            await api.deleteMessage(threadDmId, key);
            state = removeMessage(state, key).state;
            closeMenu();
            scheduleRender();
        } catch (error) {
            handlers.onToast?.(error?.message || t('dm.message_delete_failed'));
        }
    }

    function copyMessage(key) {
        const message = state.items.find((item) => messageKey(item) === String(key));
        if (!message) return;
        const raw = plaintextOf(message) || '';
        const text = sanitizeOutgoingText(raw, prefs);
        const copy = async () => {
            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(text);
                } else {
                    const field = document.createElement('textarea');
                    field.value = text;
                    field.style.position = 'fixed';
                    field.style.opacity = '0';
                    document.body.appendChild(field);
                    field.select();
                    document.execCommand?.('copy');
                    field.remove();
                }
                handlers.onToast?.(t('common.copied'));
            } catch (_) {
                handlers.onToast?.(t('common.copy_failed'));
            }
        };
        void copy();
        closeMenu();
    }

    // ---- read receipts ----------------------------------------------------
    function latestReadKey() {
        return messageKey(state.items.findLast((item) => !item._optimistic && messageKey(item)));
    }

    function scheduleMarkRead() {
        const canMark = () => surfaceVisible && isCurrent() && !destroyed && state.loaded && readMarkerVisible
            && !isPendingDm(dmMeta, meId) && unreadCount > 0
            // An ephemeral draft below the persisted read marker is not unread history.
            && Math.max(0, bottomGap() - (typingPreview.hidden ? 0 : typingPreview.getBoundingClientRect().height)) <= STICK_BOTTOM_PX
            && shouldMarkRead(prefs, { pageVisible: document.visibilityState !== 'hidden' });
        if (markingRead || readTimer || !canMark()) return;
        const latest = latestReadKey();
        if (!latest || latest === lastReadKey) return;
        readTimer = setTimeout(async () => {
            readTimer = null;
            if (!canMark()) return;
            const key = latestReadKey();
            if (!key || key === lastReadKey) return;
            markingRead = true;
            try {
                const result = await withAbort(api.markRead(threadDmId, key), lifetime.signal);
                if (destroyed || !isCurrent()) return;
                lastReadKey = key;
                if (result?.unread_count != null || latestReadKey() === key) {
                    unreadCount = Math.max(0, Number(result?.unread_count) || 0);
                    handlers.onRead?.(threadDmId, unreadCount);
                }
            } catch (error) {
                if (!isAbortError(error) && !(error?.status >= 400 && error.status < 500 && error.status !== 429)
                    && !destroyed && isCurrent()) {
                    readTimer = setTimeout(() => {
                        readTimer = null;
                        scheduleMarkRead();
                    }, 2500);
                }
            } finally {
                markingRead = false;
                if (lastReadKey === key) scheduleMarkRead();
            }
        }, 450);
    }

    // ---- older history ----------------------------------------------------
    async function loadOlder({ keepAnchor = true } = {}) {
        if (loadingOlder || !state.hasMore) return false;
        const first = state.items[0];
        if (!first) return false;
        loadingOlder = true;
        updateTopStatus();
        const anchor = { scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight };
        try {
            const payload = await withAbort(api.getConversation(threadDmId, {
                limit: MESSAGE_PAGE_SIZE,
                before: messageKey(first),
                markRead: false,
            }), lifetime.signal);
            if (destroyed) return false;
            const olderDm = Array.isArray(payload?.dm) ? payload.dm[0] : null;
            const posts = Array.isArray(olderDm?.post) ? olderDm.post : [];
            const result = prependOlder(state, posts);
            state = { ...result.state, hasMore: Boolean(olderDm?.has_more_messages) };
            loadingOlder = false;
            olderCooldownUntil = Date.now() + 250;
            if (keepAnchor && result.added > 0) {
                // 追加した過去メッセージの高さぶん下へずらして、読み込み前の先頭を保つ。
                const firstOldKey = messageKey(first);
                let addedHeight = 0;
                for (const item of state.items) {
                    if (messageKey(item) === firstOldKey) break;
                    addedHeight += heights.get(messageKey(item)) || estimateMessageHeight(item, { isGroupStart: true });
                }
                scroller.scrollTop = anchor.scrollTop + addedHeight;
            }
            renderWindow();
            updateTopStatus();
            return result.added > 0;
        } catch (error) {
            loadingOlder = false;
            updateTopStatus();
            if (!destroyed && !isAbortError(error)) {
                handlers.onToast?.(t('dmscreen.load_failed_retry'));
            }
            return false;
        }
    }

    // ---- realtime ---------------------------------------------------------
    function applyRealtime(event) {
        if (!event || typeof event !== 'object' || destroyed || !isCurrent()) return;
        try {
            const eventDmId = event.dm_id != null ? String(event.dm_id) : '';
            if (eventDmId !== threadDmId) return;
            // Ephemeral events are never queued/replayed with persisted history.
            if (event.type === 'dm_typing') {
                if (typingCanReceive() && event.user_id !== meId && identity().memberIds.map(Number).includes(event.user_id)) {
                    typingReceiver.receive(event);
                }
                return;
            }
            if (refreshingHistory) refreshEvents.push(event);
            if (!state.loaded) {
                initialEvents.push(event);
                return;
            }
            if (event.type === 'dm_unread_count') {
                if (event.room_unread_count != null) unreadCount = Math.max(0, Number(event.room_unread_count) || 0);
                scheduleMarkRead();
                return;
            }
            if (event.type === 'dm_message_deleted') {
                state = removeMessage(state, event.message_id).state;
                if (editingKey === String(event.message_id)) editingKey = '';
                if (replyTo === String(event.message_id)) setReply(null);
                scheduleRender();
                return;
            }
            if (event.type === 'dm_message' || event.type === 'dm_message_edited') {
                const message = event.message;
                const key = message && typeof message === 'object' ? messageKey(message) : '';
                if (!key) return;
                if (event.type === 'dm_message' && outbox.confirm(message)) return;
                const result = applyRealtimeToState(state, event, { meId });
                if (result.action === 'ignored' || result.action === 'duplicate') return;
                if (event.type === 'dm_message_edited') decryptFailed.delete(key);
                state = result.state;
                if (event.type === 'dm_message' && result.action === 'added') {
                    typingReceiver.clear(message.userid);
                    // 下端付近にいるだけでは追従しない。最下部に張り付いたままの
                    // ときだけ自動で最下部へ送り、上へ動かして読んでいる最中は
                    // 新しいメッセージの印だけ出す。
                    const follow = isFollowingBottom();
                    if (follow) {
                        scheduleRender({ scrollBottom: true });
                    } else {
                        newPillVisible = true;
                        scheduleRender();
                    }
                    if (Number(message.userid) !== meId) {
                        unreadCount = Math.max(1, unreadCount);
                        scheduleMarkRead();
                    }
                } else {
                    scheduleRender();
                }
                return;
            }
            if (event.type === 'dm_message_reaction') {
                const messageId = event.message_id != null ? String(event.message_id) : '';
                if (!messageId) return;
                const result = applyReactionUpdate(state, messageId, event.reactions, event.reaction_version);
                if (result.action === 'updated') {
                    state = result.state;
                    updateReactionStrip(messageId, result.reactions);
                }
                return;
            }
            if (event.type === 'dm_read') {
                const result = applyRealtimeToState(state, event, { meId });
                if (result.action === 'read') {
                    state = result.state;
                    scheduleRender();
                }
                return;
            }

        } catch (error) {
            console.warn('[mcs-message] realtime event ignored', error);
        }
    }

    // ---- delegated clicks inside thread ----------------------------------
    async function onThreadClick(event) {
        if (destroyed || !surfaceVisible || !isCurrent()) { event.preventDefault(); event.stopPropagation(); return; }
        // スワイプ直後の click ではメニューやリンクを開かない。
        if (Date.now() < suppressClickUntil) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (reactionPicker?.contains(event.target)) return;
        if (isMenuSurfaceOpen(menuEl) && !event.target.closest?.('[data-role="menu"]') && !event.target.closest?.('[data-msg-action="menu"]')) {
            closeMenu();
        }
        const actionTarget = event.target.closest?.('[data-msg-action]');
        if (!actionTarget) {
            if (isMenuSurfaceOpen(menuEl) && menuEl.contains(event.target)) closeMenu();
            if (event.target === sheetEl) closePrivacySheet();
            return;
        }
        const action = actionTarget.dataset.msgAction;
        const row = actionTarget.closest?.('.mcs-msg-row');
        const rowKey = row?.dataset.key || menuEl.dataset.messageKey || '';
        if (action === 'menu') {
            event.stopPropagation();
            openMenu(actionTarget, rowKey);
            return;
        }
        if (action === 'jump') {
            void jumpToMessage(actionTarget.dataset.targetId);
            return;
        }
        if (action === 'reaction-picker') {
            event.stopPropagation();
            void openReactionPicker(actionTarget, rowKey);
            return;
        }
        if (action === 'reaction-toggle') {
            toggleReaction(rowKey || menuEl.dataset.messageKey, actionTarget.dataset.emoji);
            return;
        }
        if (action === 'reply') {
            setReply(rowKey);
            closeMenu();
            return;
        }
        if (action === 'call-join-mic' || action === 'call-join-listen') {
            void openConversationCall({ withMic: action === 'call-join-mic', requireActive: true });
            return;
        }
        if (action === 'call-answer' || action === 'call-listen') {
            answerIncomingCall({ withMic: action === 'call-answer' });
            return;
        }
        if (action === 'call-decline') {
            declineIncomingCall();
            return;
        }
        if (action === 'copy') {
            copyMessage(rowKey);
            return;
        }
        if (action === 'edit') {
            startEdit(rowKey);
            return;
        }
        if (action === 'edit-cancel') {
            cancelEdit();
            return;
        }
        if (action === 'edit-save') {
            void saveEdit(rowKey);
            return;
        }
        if (action === 'delete') {
            void deleteMessage(rowKey);
            return;
        }
        if (action === 'retry') {
            void retryFailed(rowKey);
            return;
        }
        if (action === 'retry-decrypt') {
            retryDecrypt(rowKey);
            return;
        }
        if (action === 'load-image' || action === 'load-media') {
            const { attachment } = messageAndAttachmentByKey(rowKey, actionTarget.dataset.attId);
            if (!attachment) return;
            const attKey = attKeyOf(rowKey, attachment);
            if (attachment.e2e) {
                void loadEncryptedAttachment(attKey, attachment, { silent: false });
            } else {
                const base = api.getAttachmentUrl?.(attachment) || '';
                if (base) {
                    attUrls.set(attKey, base);
                    scheduleRender();
                }
            }
            return;
        }
        if (action === 'lightbox') {
            const attId = actionTarget.dataset.attId;
            const { message, attachment } = messageAndAttachmentByKey(rowKey, attId);
            if (!attachment) return;
            const images = [];
            let index = -1;
            for (const item of attachmentVMs(message || {}, rowKey)) {
                if (item.kind !== 'image') continue;
                const itemUrl = attUrls.get(attKeyOf(rowKey, item)) || item.url || '';
                if (!itemUrl) continue;
                if (item.id === attId) index = images.length;
                images.push(itemUrl);
            }
            const url = index >= 0 ? images[index]
                : attUrls.get(attKeyOf(rowKey, attachment)) || api.getAttachmentUrl?.(attachment) || '';
            if (!url) return;
            if (index < 0) {
                index = 0;
                images.unshift(url);
            }
            openImageModal(url, {
                images,
                index,
                origin: actionTarget.querySelector('img'),
                opener: actionTarget,
            });
            return;
        }
        if (action === 'open-video') {
            const video = actionTarget.parentElement?.querySelector('video');
            if (video) {
                const attId = actionTarget.dataset.attId;
                const src = video.getAttribute('src');
                registerVideoPreviewSource(video, {
                    root: listEl,
                    valid: () => {
                        if (destroyed || !surfaceVisible || !isCurrent()) return false;
                        const { message } = messageAndAttachmentByKey(rowKey, attId);
                        if (!message || message.deleted || message.deleted_at) return false;
                        const item = attachmentVMs(message, rowKey).find(item => item.id === attId);
                        return item?.kind === 'video' && sanitizeMediaUrl(item.url) === src;
                    },
                    locate: () => Array.from(listEl.querySelectorAll('.mcs-msg-att-video-wrap video')).find(candidate =>
                        candidate.closest('.mcs-msg-row')?.dataset.key === rowKey
                        && candidate.closest('[data-att-id]')?.dataset.attId === attId
                        && candidate.getAttribute('src') === src),
                });
                openVideoModal(video, actionTarget);
            }
            return;
        }
        if (action === 'download-attachment') {
            const { attachment } = messageAndAttachmentByKey(rowKey, actionTarget.dataset.attId);
            if (!attachment) return;
            try {
                await api.downloadAttachment?.(threadDmId, attachment);
            } catch (_) {
                handlers.onToast?.(t('post.attachment_download_failed'));
            }
            return;
        }
        if (action === 'attach') {
            fileInput.click();
            return;
        }
        if (action === 'remove-attachment') {
            const chip = actionTarget.closest('[data-index]');
            const index = Number(chip?.dataset.index);
            if (Number.isInteger(index) && index >= 0 && index < pendingFiles.length) {
                const [removed] = pendingFiles.splice(index, 1);
                if (removed?.url) {
                    URL.revokeObjectURL(removed.url);
                    objectUrls.delete(removed.url);
                }
                renderAttachStrip();
                updateSendState();
            }
            return;
        }
        if (action === 'privacy-close') {
            closePrivacySheet();
            return;
        }
        if (action === 'new-pill') {
            newPillVisible = false;
            scrollToBottomNow();
            if (highlightKey) {
                highlightKey = '';
                scheduleRender();
            }
            return;
        }
        if (action === 'search-close') {
            closeSearch();
            return;
        }
        if (action === 'search-next') {
            stepSearch(1);
            return;
        }
        if (action === 'search-prev') {
            stepSearch(-1);
            return;
        }
        if (action === 'accept-request') {
            await handlers.onAccept?.(threadDmId);
            return;
        }
        if (action === 'decline-request') {
            await handlers.onDecline?.(threadDmId);
            return;
        }
        if (action === 'retry-load') {
            void loadInitial();
        }
    }

    // ---- scroll -----------------------------------------------------------
    // 方向の判定は「本当に上へ動いたか」「下端に着いたか」だけで行う。
    // 下端から少しでも上へ動かしたら追従をやめ、計測や再描画による
    // 小さな下方向のずれでは再開しない。
    const syncStickFromScroll = () => {
        const top = scroller.scrollTop;
        const gap = bottomGap();
        if (top < lastScrollTop - 0.5) {
            if (gap > STICK_BOTTOM_PX) stickBottom = false;
        } else if (top > lastScrollTop + 0.5 && gap <= STICK_BOTTOM_PX) {
            stickBottom = true;
        }
        lastScrollTop = top;
    };
    let scrollRaf = false;
    function onScroll() {
        // 新着と同じフレームでも誤爆しないよう、方向はフレーム待ちせずに反映する。
        syncStickFromScroll();
        if (scrollRaf) return;
        scrollRaf = true;
        const run = () => {
            scrollRaf = false;
            if (destroyed) return;
            if (isMenuSurfaceOpen(menuEl) && menuScrollTop != null && Math.abs(scroller.scrollTop - menuScrollTop) > 2
                && !reactionPicker) {
                closeMenu();
            }
            syncStickFromScroll();
            if (scroller.scrollTop <= 140 && state.hasMore && !loadingOlder && !loadingInitial && Date.now() > olderCooldownUntil) {
                void loadOlder();
            }
            if (stickBottom) {
                newPillVisible = false;
                newPill.hidden = true;
            }
            // 描画範囲が変わっていないスクロールフレームは描き直さない。
            const nextWin = computeVirtualWindow(messageOffsets(), {
                viewportHeight: scroller.clientHeight || 600,
                scrollTop: scroller.scrollTop,
                overscan: 8,
            });
            const nextSignature = `${nextWin.start}:${nextWin.end}:${nextWin.topPad}:${nextWin.bottomPad}:${stickBottom ? 1 : 0}:${state.items.length}`;
            if (nextSignature === lastWindowSignature) { autoLoadVisibleMedia(); return; }
            renderWindow();
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
        else setTimeout(run, 16);
    }
    scroller.addEventListener('scroll', onScroll, { passive: true });

    // ---- swipe actions (left: reply / right on own: edit) ------------------
    let suppressClickUntil = 0;
    const swipeState = { active: null };

    const ensureSwipeLayer = (row) => {
        let layer = row.querySelector(':scope > .mcs-msg-swipe-layer');
        if (!layer) {
            layer = document.createElement('div');
            layer.className = 'mcs-msg-swipe-layer';
            layer.setAttribute('aria-hidden', 'true');
            layer.innerHTML = `<span class="mcs-msg-swipe-icon" data-swipe-icon="edit">${ICONS.edit}</span><span class="mcs-msg-swipe-icon" data-swipe-icon="reply">${ICONS.reply}</span>`;
            row.prepend(layer);
        }
        return layer;
    };

    const eligibilityOfRow = (key) => {
        const message = state.items.find((item) => messageKey(item) === String(key));
        return { message, ...swipeEligibility(message, { meId, plaintextReady: message?._plaintext != null }) };
    };

    function onSwipeStart(event) {
        if (event.pointerType === 'mouse' || event.isPrimary === false) return;
        if (swipeState.active) return;
        if (event.target.closest?.('button:not(.mcs-msg-reply), input, textarea, select, audio, video, [contenteditable="true"]')) return;
        const row = event.target.closest?.('.mcs-msg-row');
        if (!row || !row.dataset.key) return;
        if (row.classList.contains('is-system') || row.classList.contains('is-editing') || row.classList.contains('is-deleted')) return;
        if (editingKey) return;
        const { message, canReply, canEdit } = eligibilityOfRow(row.dataset.key);
        if (!message || (!canReply && !canEdit)) return;
        swipeState.active = {
            pointerId: event.pointerId,
            key: row.dataset.key,
            row,
            inner: row.querySelector('.mcs-msg-row-inner'),
            layer: null,
            startX: event.clientX,
            startY: event.clientY,
            dx: 0,
            dy: 0,
            mode: null,
            own: Number(message.userid) === meId,
            canReply,
            canEdit,
        };
        window.addEventListener('pointermove', onSwipeMove, { capture: true, passive: false });
        window.addEventListener('pointerup', onSwipeUp, true);
        window.addEventListener('pointercancel', onSwipeCancel, true);
    }

    function onSwipeMove(event) {
        const gesture = swipeState.active;
        if (!gesture || event.pointerId !== gesture.pointerId) return;
        if (gesture.mode === null) {
            gesture.dx = event.clientX - gesture.startX;
            gesture.dy = event.clientY - gesture.startY;
            const intent = swipeIntent(gesture.dx, gesture.dy);
            if (!intent) return;
            if (intent === 'vertical') {
                endSwipe(null, true);
                return;
            }
            // 相手のメッセージ・編集不可のメッセージへの右スワイプは、
            // 追従もラバーバンドも出さず完全に無視する（左の返信と自分の編集だけ）。
            if (!swipeTracksDrag({
                dx: gesture.dx,
                own: gesture.own,
                canReply: gesture.canReply,
                canEdit: gesture.canEdit,
            })) {
                gesture.mode = 'ignored';
                endSwipe(event, true);
                return;
            }
            gesture.mode = 'horizontal';
            gesture.layer = ensureSwipeLayer(gesture.row);
            gesture.layer.classList.add('is-visible');
            gesture.row.classList.add('is-swiping');
            gesture.inner?.classList.remove('is-settling');
        }
        if (event.cancelable) event.preventDefault();
        gesture.dx = event.clientX - gesture.startX;
        gesture.dy = event.clientY - gesture.startY;
        const feedback = swipeFeedback({ dx: gesture.dx, own: gesture.own, canReply: gesture.canReply, canEdit: gesture.canEdit });
        if (gesture.inner) gesture.inner.style.transform = `translate3d(${feedback.offset.toFixed(1)}px, 0, 0)`;
        if (gesture.layer) {
            gesture.layer.dataset.side = feedback.side;
            gesture.layer.dataset.action = feedback.action || '';
            gesture.layer.classList.toggle('is-armed', feedback.armed);
            gesture.layer.style.setProperty('--mcs-swipe-progress', feedback.progress.toFixed(2));
        }
    }

    function endSwipe(event, cancelled = false) {
        const gesture = swipeState.active;
        if (!gesture || (event && event.pointerId !== gesture.pointerId)) return;
        swipeState.active = null;
        window.removeEventListener('pointermove', onSwipeMove, true);
        window.removeEventListener('pointerup', onSwipeUp, true);
        window.removeEventListener('pointercancel', onSwipeCancel, true);
        const { row, inner, layer } = gesture;
        if (inner) {
            inner.classList.add('is-settling');
            inner.style.transform = '';
            setTimeout(() => { if (inner.isConnected) inner.classList.remove('is-settling'); }, 320);
        }
        row?.classList.remove('is-swiping');
        if (layer) {
            layer.classList.remove('is-armed', 'is-visible');
            layer.dataset.side = '';
            layer.dataset.action = '';
        }
        if (gesture.mode === 'ignored') {
            // 無視した向きの横ドラッグでも、離した拍子にメニュー等が開かないようにする。
            suppressClickUntil = Date.now() + 450;
            return;
        }
        if (gesture.mode !== 'horizontal') return;
        suppressClickUntil = Date.now() + 450;
        if (cancelled) return;
        const action = settleSwipe({ dx: gesture.dx, own: gesture.own, canReply: gesture.canReply, canEdit: gesture.canEdit });
        if (action === 'reply') setReply(gesture.key);
        else if (action === 'edit') startEdit(gesture.key);
    }

    function onSwipeUp(event) { endSwipe(event, false); }
    function onSwipeCancel(event) { endSwipe(event, true); }
    listEl.addEventListener('pointerdown', onSwipeStart);

    // ---- composer events --------------------------------------------------
    const onInput = () => {
        autosize();
        updateSendState();
        scheduleDraftSave();
    };
    const onInputKeydown = (event) => {
        if (event.isComposing || event.keyCode === 229) return;
        const enterToSend = prefs.enterToSend && !event.shiftKey && !event.altKey
            && !globalThis.matchMedia?.('(pointer: coarse)').matches;
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || enterToSend)) {
            event.preventDefault();
            void sendCurrent();
        } else if (event.key === 'Escape' && replyTo) {
            event.preventDefault();
            setReply(null);
        }
    };
    const onInputPaste = (event) => {
        const files = Array.from(event.clipboardData?.items || [])
            .filter((item) => item.kind === 'file')
            .map((item, index) => {
                const file = item.getAsFile();
                if (!file) return null;
                if (file.name) return file;
                const ext = (item.type.split('/')[1] || 'bin').replace(/[^a-z0-9]/gi, '');
                return new File([file], `pasted-${Date.now()}-${index}.${ext}`, { type: item.type || 'application/octet-stream' });
            })
            .filter(Boolean);
        if (files.length) addFiles(files);
    };
    const onComposerSubmit = (event) => {
        event.preventDefault();
        void sendCurrent();
    };
    const onFileChange = () => {
        addFiles(fileInput.files);
        fileInput.value = '';
    };
    const onReplyStripClick = (event) => {
        if (event.target.closest?.('[data-role="reply-cancel"]')) setReply(null);
    };
    const onEditInput = (event) => {
        if (event.target.matches('[data-role="edit-input"]')) editText = event.target.value;
    };
    root.addEventListener('input', onEditInput);
    const onRootKeydown = (event) => {
        if (event.isComposing) return;
        const editInput = event.target.closest?.('[data-role="edit-input"]');
        if (editInput) {
            const rowKey = editInput.closest('.mcs-msg-row')?.dataset.key || '';
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault();
                void saveEdit(rowKey);
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                cancelEdit();
                return;
            }
        }
        if (isMenuSurfaceOpen(menuEl) && menuEl.contains(event.target)) {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeMenu({ restoreFocus: true });
                return;
            }
            if (!reactionPicker && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                const focusables = [...menuEl.querySelectorAll('button:not(:disabled)')];
                if (focusables.length) {
                    event.preventDefault();
                    const current = focusables.indexOf(document.activeElement);
                    const delta = event.key === 'ArrowDown' ? 1 : -1;
                    const next = (current + delta + focusables.length) % focusables.length;
                    focusables[next].focus({ preventScroll: true });
                    return;
                }
            }
        }
        if (event.key === 'Escape') {
            if (sheetOpen) closePrivacySheet({ restoreFocus: true });
            else if (isMenuSurfaceOpen(menuEl)) closeMenu({ restoreFocus: true });
            else if (searchState.open) closeSearch({ restoreFocus: true });
        }
    };
    const bindInputEvents = (target) => {
        if (!target) return;
        target.addEventListener('input', onInput);
        target.addEventListener('keydown', onInputKeydown);
        target.addEventListener('paste', onInputPaste);
        typingInputBinding?.abort();
        typingInputBinding = new AbortController();
        bindDmTypingInput(target, {
            sender: {
                input(text, options) {
                    // Restoring a saved draft is not a user typing event.
                    if (document.activeElement === target && !composer.hidden) typingSender.input(text, options);
                },
                stop: stopTyping,
            },
            read: getMarkdownEditorValue,
            selection: getMarkdownEditorSelectionSnapshot,
            signal: typingInputBinding.signal,
        });
    };
    bindInputEvents(input);

    // Nyaitter エディタ（Markdown ライブ描画・IME）を初回フォーカス時に遅延マウントする。
    // モジュール到着前は素の textarea (is-plain-textarea) としてそのまま入力できる。
    let editorSetupPromise = null;
    let editorWantsFocus = false;
    const ensureMarkdownEditor = () => {
        if (editorSetupPromise) return editorSetupPromise;
        const wantsFocus = editorWantsFocus;
        editorSetupPromise = loadMarkdownEditor().then(() => {
            if (destroyed || !input?.isConnected) return;
            const hadFocus = surfaceVisible && wantsFocus && (document.activeElement === input || document.activeElement === document.body);
            const attached = attachMarkdownContentEditor(input) || input;
            if (attached !== input) {
                input = attached;
                bindInputEvents(input);
            }
            editorWrap?.classList.remove('is-plain-textarea');
            try { setupMarkdownEditorPreviewButton(composer, input); } catch (_) {}
            updateSendState();
            if (hadFocus) {
                input.focus({ preventScroll: true });
                // 変換が元の pointerdown 処理の途中で起きると、続く既定動作で
                // フォーカスが body に戻ることがあるため、直後に一度だけ取り戻す。
                const restoreFocus = () => {
                    if (destroyed || !surfaceVisible || !isCurrent() || !input?.isConnected) return;
                    if (document.activeElement === document.body) input.focus({ preventScroll: true });
                };
                window.setTimeout(restoreFocus, 0);
                window.setTimeout(restoreFocus, 120);
            }
        }).catch(() => {
            editorWrap?.classList.add('is-plain-textarea');
            editorSetupPromise = null;
        });
        return editorSetupPromise;
    };
    input?.addEventListener('focus', () => {
        editorWantsFocus = true;
        void ensureMarkdownEditor();
    });
    input?.addEventListener('pointerdown', () => {
        editorWantsFocus = true;
        void ensureMarkdownEditor();
    });
    composer?.addEventListener('submit', onComposerSubmit);
    fileInput?.addEventListener('change', onFileChange);
    replyStrip?.addEventListener('click', onReplyStripClick);
    root.addEventListener('click', onThreadClick);
    root.addEventListener('keydown', onRootKeydown);

    // drag & drop
    const onDragEnter = (event) => {
        if (!event.dataTransfer?.types?.includes('Files')) return;
        event.preventDefault();
        dragDepth += 1;
        root.classList.add('is-dragover');
    };
    const onDragOver = (event) => {
        if (!event.dataTransfer?.types?.includes('Files')) return;
        event.preventDefault();
    };
    const onDragLeave = () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) root.classList.remove('is-dragover');
    };
    const onDrop = (event) => {
        if (!event.dataTransfer?.files?.length) return;
        event.preventDefault();
        dragDepth = 0;
        root.classList.remove('is-dragover');
        addFiles(event.dataTransfer.files);
    };
    root.addEventListener('dragenter', onDragEnter);
    root.addEventListener('dragover', onDragOver);
    root.addEventListener('dragleave', onDragLeave);
    root.addEventListener('drop', onDrop);

    // ---- observers --------------------------------------------------------
    let readObserver = null;
    if (typeof IntersectionObserver === 'function') {
        readObserver = new IntersectionObserver((entries) => {
            readMarkerVisible = entries.some((entry) => entry.isIntersecting);
            if (readMarkerVisible) scheduleMarkRead();
        }, { root: scroller, threshold: 0 });
        readObserver.observe(readMarker);
    } else {
        readMarkerVisible = true;
    }
    let resizeObserver = null;
    if (typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(() => {
            if (!destroyed) scheduleRender();
        });
        resizeObserver.observe(scroller);
    }
    const onVisibility = () => {
        if (document.visibilityState === 'visible') {
            scheduleMarkRead();
            void refreshCallState();
        } else {
            clearTimeout(callRefresh);
            clearTyping();
            saveDraft();
        }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const onPageHide = () => { clearTyping(); saveDraft(); };
    window.addEventListener('pagehide', onPageHide);

    // ---- boot -------------------------------------------------------------
    updateSendState();
    renderHeader();
    renderReplyStrip();
    renderRequestBanner();

    function renderRequestBanner() {
        const pending = state.loaded && isPendingDm(dmMeta, meId);
        requestBanner.hidden = !pending;
        composer.hidden = pending || !state.loaded;
        if (pending) {
            const { title } = headerCopy();
            requestText.textContent = `${title}${t('dm.request_text_suffix')}`;
        }
    }

    async function loadInitial() {
        if (loadingInitial || destroyed) return;
        loadingInitial = true;
        updateTopStatus();
        try {
            const payload = await withAbort(
                api.getConversation(threadDmId, { limit: MESSAGE_PAGE_SIZE, markRead: false }),
                lifetime.signal,
            );
            if (destroyed || !isCurrent()) return;
            const loadedDm = Array.isArray(payload?.dm) ? payload.dm[0] : null;
            if (!loadedDm) throw new Error('DM not found');
            dmMeta = { ...dmMeta, ...loadedDm, typing_preview: loadedDm.typing_preview };
            unreadCount = Math.max(0, Number(loadedDm.unread_count) || 0);
            heights.clear();
            state = mergeWindow(createConversationState(), loadedDm.post || [], {
                hasMore: Boolean(loadedDm.has_more_messages),
            });
            loadingInitial = false;
            handlers.onMeta?.(dmMeta);
            for (const entry of outbox.getEntries()) handleOutbox({ entry });
            for (const change of initialOutboxChanges.splice(0)) handleOutbox(change);
            for (const item of state.items) outbox.confirm(item);
            for (const event of initialEvents.splice(0)) applyRealtime(event);
            if (shouldSaveDrafts(prefs)) {
                const draft = draftStore.get(threadDmId);
                setMarkdownEditorValue(input, draft.text);
                replyTo = draft.replyTo;
            }
            renderHeader();
            renderRequestBanner();
            renderReplyStrip();
            updateSendState();
            autosize();
            renderWindow();
            requestAnimationFrame(() => {
                if (!destroyed) {
                    scrollToBottomNow();
                    renderWindow();
                }
            });
            void refreshCallState();
            scheduleMarkRead();
        } catch (error) {
            loadingInitial = false;
            if (destroyed || isAbortError(error)) return;
            console.error('[mcs-message] conversation load failed', error);
            topStatus.hidden = false;
            topStatus.innerHTML = `<span class="mcs-msg-error">${escapeHTML(t('dmscreen.messages_load_failed'))}</span>
                <button type="button" class="mcs-btn mcs-btn-secondary mcs-btn-sm nui-button-secondary" data-msg-action="retry-load">${escapeHTML(t('common.retry'))}</button>`;
        }
    }

    const unsubscribeIncomingCall = embeddedInCall ? null : subscribeIncomingCall(renderCallBanner);
    const unsubscribeOutbox = outbox.subscribe(handleOutbox);
    void loadInitial();

    return {
        applyRealtime,
        updateRoomIdentity(room) {
            if (!room || String(room.id) !== threadDmId || destroyed) return;
            const priorMembers = identity().memberIds.join(',');
            dmMeta = { ...dmMeta, ...dmRoomIdentityPatch(room) };
            if (priorMembers !== identity().memberIds.join(',')) clearTyping();
            if (!state.loaded || embeddedInCall) return;
            const ident = identity();
            const { title, subtitle } = headerCopy();
            const avatar = resolveDmRoomAvatar(dmMeta, currentUser, getUser, ident);
            const peer = ident.kind === 'single' ? ident.otherUsers[0] : null;
            if (headerIdentitySignature !== JSON.stringify([title, subtitle, peer?.id, avatar])) renderHeader();
        },
        setVisible(show) {
            const next = Boolean(show);
            if (surfaceVisible === next || destroyed) return;
            surfaceVisible = next;
            listEl.dispatchEvent(new Event('video-source-change'));
            if (!next) {
                clearTimeout(readTimer);
                readTimer = null;
                clearTyping();
                saveDraft();
                closeMenu({ immediate: true });
                closePrivacySheet();
                if (root.contains(document.activeElement) || headerEl?.contains(document.activeElement)) document.activeElement?.blur?.();
                return;
            }
            if (readObserver) {
                readMarkerVisible = false;
                readObserver.unobserve(readMarker);
                readObserver.observe(readMarker);
            }
            scheduleRender({ scrollBottom: stickBottom });
            scheduleMarkRead();
        },
        setUnread(count) {
            unreadCount = Math.max(0, Number(count) || 0);
            scheduleMarkRead();
        },
        async reconnect() {
            if (!state.loaded || refreshingHistory || destroyed || !isCurrent()) return;
            refreshingHistory = true;
            clearTyping();
            try {
                const data = await withAbort(api.getConversation(threadDmId, { limit: MESSAGE_PAGE_SIZE }), lifetime.signal);
                const room = data?.dm?.[0];
                if (!room || destroyed || !isCurrent()) return;
                const follow = isFollowingBottom();
                state = mergeWindow(state, room.post || [], { hasMore: room.has_more_messages });
                dmMeta = { ...dmMeta, ...room, typing_preview: room.typing_preview };
                renderHeader();
                unreadCount = Math.max(0, Number(room.unread_count) || 0);
                refreshingHistory = false;
                for (const event of refreshEvents.splice(0)) applyRealtime(event);
                renderRequestBanner();
                scheduleRender({ scrollBottom: follow });
                void refreshCallState();
            } catch (error) {
                if (!destroyed && isCurrent() && !isAbortError(error)) handlers.onToast?.(t('dmscreen.load_failed_retry'));
            } finally {
                refreshingHistory = false;
                refreshEvents.length = 0;
            }
        },
        destroy({ allowNetworkCleanup = true } = {}) {
            if (destroyed) return;
            saveDraft();
            typingCleanupAllowed = allowNetworkCleanup;
            clearTyping();
            destroyed = true;
            clearTimeout(sheetCloseTimer);
            closeMenu({ immediate: true });
            listEl.dispatchEvent(new Event('video-source-change'));
            typingInputBinding?.abort();
            lifetime.abort();
            callController?.abort();
            clearTimeout(callRefresh);
            callBarObserver?.disconnect();
            unmountCallBar();
            decryptQueue.length = 0;
            clearTimeout(draftTimer);
            clearTimeout(readTimer);
            clearTimeout(highlightTimer);
            clearTimeout(searchTimer);
            readObserver?.disconnect();
            resizeObserver?.disconnect();
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pagehide', onPageHide);
            headerEl?.removeEventListener('click', onHeaderClick);
            scroller.removeEventListener('scroll', onScroll);
            listEl.removeEventListener('pointerdown', onSwipeStart);
            if (swipeState.active) endSwipe(null, true);
            input?.removeEventListener('input', onInput);
            input?.removeEventListener('keydown', onInputKeydown);
            input?.removeEventListener('paste', onInputPaste);
            composer?.removeEventListener('submit', onComposerSubmit);
            fileInput?.removeEventListener('change', onFileChange);
            replyStrip?.removeEventListener('click', onReplyStripClick);
            root.removeEventListener('click', onThreadClick);
            root.removeEventListener('keydown', onRootKeydown);
            root.removeEventListener('input', onEditInput);
            root.removeEventListener('dragenter', onDragEnter);
            root.removeEventListener('dragover', onDragOver);
            root.removeEventListener('dragleave', onDragLeave);
            root.removeEventListener('drop', onDrop);
            searchInput?.removeEventListener('input', onSearchInput);
            searchInput?.removeEventListener('keydown', onSearchKeydown);
            privacyPanel?.destroy();
            privacyPanel = null;
            unsubscribeIncomingCall?.();
            for (const url of objectUrls) {
                try { URL.revokeObjectURL(url); } catch (_) {}
            }
            objectUrls.clear();
            pendingFiles = [];
            unsubscribeOutbox();
            for (const url of localMedia.values()) URL.revokeObjectURL(url);
            localMedia.clear();
            host.innerHTML = '';
            if (headerEl) headerEl.innerHTML = '';
        },
        refreshPrefs() {
            prefs = loadPrivacy(store);
            if (!shouldEmitTyping(prefs)) stopTyping();
            scheduleRender();
        },
        getState() {
            return state;
        },
        dmId: threadDmId,
    };
}
