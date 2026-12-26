// App integration for the rebuilt Message screen (DM / group DM).

import { DOM } from '../../../dom.js';
import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import '../../../iconsExtra.js';
import { onScreenCleanup, showScreenCompat } from '../../../screenManager.js';
import {
    getCurrentUser,
    getAllUsersCache,
    getDmUnreadCounts,
    setActiveDmId,
    setActiveDmMemberIds,
} from '../../../state.js';
import { cacheUsers } from '../../cache.js';
import { renderNyarkDown } from '../../nyarkdown.js';
import { getDmKeyState } from '../../dmCrypto.js';
import { showMobileDmDock } from '../../dmDock.js';
import { observeKeyboardInset } from '../../dockKeyboard.js';
import { renderDmKeyCode } from '../../dmKeyCode.js';
import {
    handleDmButtonClick,
    handleAcceptDmRequest,
    handleDeclineDmRequest,
} from '../../dm.js';
import { updateNavAndSidebars } from '../../sidebar.js';
import { dmUnreadRevision, watchDmRoomCounts } from '../../dmUnread.js';
import { escapeHTML, formatNyaitterId, getUserDisplayId, showAppConfirm, showToast, showLoading } from '../../../utils/helpers.js';
import { getUserIconUrl } from '../../../utils/userAvatar.js';
import { rankAvatarAttributes } from '../../rankAvatarIntegration.js';
import { mountMessageApp, renderListHeader as renderPlainListHeader } from './app.js';
import { createMessageApi } from './api.js';
import { subscribeDmEvents } from './bridge.js';

let activeApp = null;
let activeUnsubscribe = null;
let activeKeyboard = null;
let activeUnread = null;
let activeScreenCleanup = null;
let listRefresh = null;
let listRefreshTimer = null;
let snapshotOwner = null;
let screenEpoch = 0;
const listSnapshot = { dms: [], hasMore: false, loaded: false };
const THREAD_PAGE = 50;

function getUser(id) {
    return getAllUsersCache().get(Number(id)) || null;
}

function applyUnreadFromPayload(payload) {
    const user = getCurrentUser();
    if (!user) return;
    const counts = getDmUnreadCounts();
    for (const dm of payload?.dm || []) {
        counts.set(String(dm.id), Math.max(0, Number(dm.unread_count || 0)));
    }

}

function resetActiveState() {
    setActiveDmId(null);
    setActiveDmMemberIds([]);
}

function destroyActiveApp() {
    activeScreenCleanup?.();
    activeScreenCleanup = null;
    closeCreateDmModal();
    clearTimeout(listRefreshTimer);
    listRefresh = null;
    activeUnsubscribe?.();
    activeUnsubscribe = null;
    activeKeyboard?.abort();
    activeKeyboard = null;
    activeUnread?.abort();
    activeUnread = null;
    if (activeApp) {
        activeApp.destroy();
        activeApp = null;
    }
}

export function clearMessageCaches() {
    listSnapshot.dms = [];
    listSnapshot.hasMore = false;
    listSnapshot.loaded = false;
}

export async function showMessageScreen(dmId = null, showScreenFn = null) {
    if (!getCurrentUser()) {
        window.location.hash = '#';
        return;
    }
    const ownerId = getCurrentUser().id;
    if (snapshotOwner !== ownerId) {
        snapshotOwner = ownerId;
        clearMessageCaches();
    }
    const epoch = ++screenEpoch;
    showScreenCompat('dm-screen', showScreenFn);
    const content = DOM.dmContent;
    const header = DOM.pageHeaderMain;
    destroyActiveApp();
    resetActiveState();
    const hash = window.location.hash;
    const isCurrent = () => epoch === screenEpoch && getCurrentUser()?.id === ownerId && window.location.hash === hash;
    const bootEvents = [];
    activeScreenCleanup = onScreenCleanup(() => {
        if (epoch !== screenEpoch) return;
        screenEpoch += 1;
        destroyActiveApp();
        resetActiveState();
    });
    activeUnsubscribe = subscribeDmEvents((event) => {
        if (!isCurrent()) return;
        if (activeApp) handleRealtimeEvent(event);
        else bootEvents.push(event);
    });

    let keyState = 'ok';
    try {
        keyState = await getDmKeyState(ownerId);
    } catch (error) {
        console.warn('[mcs-message] key state check failed', error);
    }
    // 連続で別スレッドへ切り替えたとき、古い呼び出しの結果では描画しない。
    if (!isCurrent()) return;
    if (keyState === 'setup' || keyState === 'unlock' || keyState === 'locked') {
        renderPlainListHeader(header, { showNew: false });
        renderDmKeyCode(content, {
            mode: keyState,
            onDone: () => {
                clearMessageCaches();
                void showMessageScreen(dmId, showScreenFn);
            },
        });
        showLoading(false);
        return;
    }

    const api = createMessageApi();
    const threaded = dmId != null && dmId !== '';
    const snapshotThread = threaded
        ? listSnapshot.dms.find((dm) => String(dm.id) === String(dmId)) || null
        : null;

    const handlers = {
        onOpen: (targetId) => {
            const hash = `#dm/${encodeURIComponent(String(targetId))}`;
            if (window.location.hash === hash) void showMessageScreen(String(targetId), showScreenFn);
            else window.location.hash = hash;
        },
        onNew: () => { void openCreateDmModal(); },
        onBack: () => {
            if (window.location.hash === '#dm') void showMessageScreen(null, showScreenFn);
            else window.location.hash = '#dm';
        },
        onConfirm: (message) => showAppConfirm(message),
        onToast: (message) => { if (message) showToast(message); },
        onAccept: async (targetDmId) => {
            await handleAcceptDmRequest(targetDmId, async () => {
                clearMessageCaches();
                await showMessageScreen(targetDmId, showScreenFn);
            });
        },
        onDecline: async (targetDmId) => {
            await handleDeclineDmRequest(targetDmId, () => {
                clearMessageCaches();
                window.location.hash = '#dm';
            });
        },
        onMessage: (targetDmId, message, { ifLatest } = {}) => handleListEvent({
            type: ifLatest ? 'dm_message_edited' : 'dm_message', dm_id: targetDmId, message,
        }),
        onRead: (targetDmId, nextCount) => {
            const counts = getDmUnreadCounts();
            const previous = Number(counts.get(String(targetDmId)) || 0);
            counts.set(String(targetDmId), nextCount);
            const user = getCurrentUser();
            if (user && previous !== nextCount) {
                user.unreadDmTotal = Math.max(0, Number(user.unreadDmTotal || 0) - previous + nextCount);
            }
            handleListEvent({ type: 'dm_unread_count', dm_id: targetDmId, room_unread_count: nextCount });
            void updateNavAndSidebars();
        },
        onMeta: (dmMeta) => {
            if (!dmMeta?.id) return;
            const index = listSnapshot.dms.findIndex((dm) => String(dm.id) === String(dmMeta.id));
            if (index >= 0) listSnapshot.dms[index] = { ...listSnapshot.dms[index], ...dmMeta };
            const members = Array.isArray(dmMeta.member) ? dmMeta.member.map(Number) : [];
            if (members.length) setActiveDmMemberIds(members);
            setActiveDmId(String(dmMeta.id));
        },
    };

    activeApp = mountMessageApp(content, {
        view: threaded ? 'thread' : 'list',
        dmId: threaded ? String(dmId) : null,
        dm: snapshotThread,
        threads: listSnapshot.dms,
        threadsHasMore: listSnapshot.hasMore,
        currentUser: getCurrentUser(),
        getUser,
        api,
        handlers,
        isCurrent,
        headerEl: header,
        renderMarkdown: (text) => renderNyarkDown(text, getAllUsersCache(), { allowMarkdown: true }),
        onListReady: (list) => {
            if (threaded) list.setActive(String(dmId));
        },
        onThreadReady: (thread) => {
            if (thread?.dmId) setActiveDmId(String(thread.dmId));
        },
    });

    activeUnread = new AbortController();
    watchDmRoomCounts({ signal: activeUnread.signal, isCurrent }, (counts) => {
        activeApp?.list?.setUnreadCounts(counts);
        const thread = activeApp?.thread;
        if (thread) thread.setUnread(counts.get(thread.dmId) || 0);
    });
    for (const event of bootEvents) handleRealtimeEvent(event);

    if (threaded) {
        setActiveDmId(String(dmId));
        const appEl = content?.querySelector('.mcs-msg-app');
        if (appEl) {
            activeKeyboard?.abort();
            activeKeyboard = new AbortController();
            observeKeyboardInset(appEl, '--dm-keyboard-inset', activeKeyboard.signal);
        }
    }
    showLoading(false);

    // 一覧はスナップショットがあれば即描画済み。無ければ（または古いので）裏で更新する。
    void refreshThreadList({ isCurrent });
}

function handleRealtimeEvent(event) {
    if (!event || typeof event !== 'object' || !activeApp) return;
    if (event.type === 'dm_reconnected') {
        const epoch = screenEpoch;
        void refreshThreadList({ isCurrent: () => epoch === screenEpoch && snapshotOwner === getCurrentUser()?.id });
        void activeApp.thread?.reconnect();
        return;
    }
    if (event.sender) cacheUsers([event.sender]);
    handleListEvent(event);
    activeApp.thread?.applyRealtime(event);
}

function applyListEvent(event) {
    const list = activeApp?.list;
    if (!list || event.dm_id == null) return;
    const dmId = String(event.dm_id);
    if (event.type === 'dm_message' || event.type === 'dm_message_edited') {
        list.touchThread(dmId, event.message, { ifLatest: event.type === 'dm_message_edited' });
        if (event.message?.userid != null) list.setTyping(dmId, Number(event.message.userid), false);
    } else if (event.type === 'dm_unread_count') {
        if (event.room_unread_count != null) list.setUnread(dmId, event.room_unread_count);
    } else if (event.type === 'dm_typing') {
        const userId = Number(event.user_id);
        if (Number.isFinite(userId) && userId !== Number(getCurrentUser()?.id)) {
            const name = getUser(userId)?.name || t('dm.unknown_name');
            list.setTyping(dmId, userId, event.active, t('mcsmsg.typing_short', { name }), event.expires_at);
        }
    }
}

function handleListEvent(event) {
    const dmId = event.dm_id;
    if (dmId == null || !activeApp?.list) return;
    if (['dm_message', 'dm_message_edited', 'dm_unread_count'].includes(event.type)) {
        listRefresh?.events.push(event);
    }
    const thread = activeApp.list.getThread(dmId);
    applyListEvent(event);
    if ((!thread && event.type === 'dm_message') || (event.type === 'dm_message_deleted'
            && String(thread?.latest_message?.id) === String(event.message_id))) {
        const epoch = screenEpoch;
        clearTimeout(listRefreshTimer);
        listRefreshTimer = setTimeout(() => {
            void refreshThreadList({ isCurrent: () => screenEpoch === epoch && snapshotOwner === getCurrentUser()?.id });
        }, 300);
    }
}

async function refreshThreadList({ isCurrent }) {
    if (listRefresh || !activeApp || !isCurrent()) return;
    const request = { events: [], unreadRevision: dmUnreadRevision() };
    listRefresh = request;
    try {
        const payload = await createMessageApi().listThreads({ limit: THREAD_PAGE, offset: 0 });
        if (!isCurrent() || !activeApp) return;
        const dms = Array.isArray(payload?.dm) ? payload.dm : [];
        listSnapshot.hasMore = dms.length >= THREAD_PAGE;
        listSnapshot.loaded = true;
        if (request.unreadRevision === dmUnreadRevision()) applyUnreadFromPayload(payload);
        activeApp.list?.setThreads(dms, { more: listSnapshot.hasMore });
        for (const event of request.events) {
            if (event.room_unread_count != null) applyUnreadFromPayload({ dm: [{ id: event.dm_id, unread_count: event.room_unread_count }] });
            applyListEvent(event);
        }
        listSnapshot.dms = activeApp.list?.getThreads() || dms;
        activeApp.thread?.refreshPrefs();
        void updateNavAndSidebars();
    } catch (error) {
        if (isCurrent() && !listSnapshot.loaded) handlersErrorToast(error);
    } finally {
        if (listRefresh === request) listRefresh = null;
    }
}

function handlersErrorToast(error) {
    if (error?.message) showToast(error.message);
}

export function renderListHeader() {
    renderPlainListHeader(DOM.pageHeaderMain);
}

export function renderConversationShell(content) {
    if (!content) return;
    content.innerHTML = '<div id="dm-conversation-container"></div>';
    const showDock = showMobileDmDock();
    content.firstElementChild.toggleAttribute('data-show-dock', showDock);
    document.body.dataset.mcsView = 'thread';
    document.body.dataset.mcsShell = 'thread';
    if (showDock) document.body.dataset.mcsDock = 'show';
    else delete document.body.dataset.mcsDock;
}

export function renderListShell(content) {
    if (content) content.innerHTML = '';
    document.body.dataset.mcsView = 'list';
    delete document.body.dataset.mcsShell;
    delete document.body.dataset.mcsDock;
}

// ---- new message dialog ----------------------------------------------------

let createDmOverlay = null;

function closeCreateDmModal() {
    try { createDmOverlay?._clearTimer?.(); } catch (_) {}
    createDmOverlay?.remove();
    createDmOverlay = null;
    document.removeEventListener('keydown', onCreateDmKeydown, true);
}

function onCreateDmKeydown(event) {
    if (event.key === 'Escape') closeCreateDmModal();
}

export function openCreateDmModal() {
    if (createDmOverlay) {
        createDmOverlay.querySelector('input')?.focus();
        return;
    }
    const overlay = document.createElement('div');
    overlay.className = 'mcs-msg-modal';
    overlay.dataset.role = 'create-dm';
    overlay.innerHTML = `<div class="mcs-msg-modal-card" role="dialog" aria-modal="true" aria-labelledby="mcsmsg-create-title">
        <header class="mcs-msg-modal-header">
            <h3 id="mcsmsg-create-title" class="mcs-msg-modal-title">${escapeHTML(t('dmscreen.new_message_title'))}</h3>
            <button type="button" class="mcs-icon-button" data-role="create-close" aria-label="${escapeHTML(t('common.close'))}">${ICONS.close}</button>
        </header>
        <div class="mcs-thread-search mcs-msg-modal-search">
            <span class="mcs-thread-search-icon" aria-hidden="true">${ICONS.search}</span>
            <input type="search" class="mcs-msg-input nui-input" data-role="create-search" placeholder="${escapeHTML(t('dmscreen.search_placeholder'))}" aria-label="${escapeHTML(t('dmscreen.search_placeholder'))}" autocomplete="off">
        </div>
        <div class="mcs-msg-modal-results" data-role="create-results" role="list"></div>
    </div>`;
    document.body.appendChild(overlay);
    createDmOverlay = overlay;
    document.addEventListener('keydown', onCreateDmKeydown, true);

    const input = overlay.querySelector('[data-role="create-search"]');
    const results = overlay.querySelector('[data-role="create-results"]');
    let timer = null;
    let searchSeq = 0;
    overlay._clearTimer = () => {
        clearTimeout(timer);
        timer = null;
    };

    const renderResults = (users) => {
        if (!users || users.length === 0) {
            results.innerHTML = `<p class="mcs-msg-modal-empty">${escapeHTML(t('dmscreen.no_matching_users'))}</p>`;
            return;
        }
        results.innerHTML = users.map((user) => `<button type="button" class="mcs-msg-modal-user" role="listitem" data-user-id="${escapeHTML(String(user.id))}">
            <img data-user-avatar ${rankAvatarAttributes(user)} src="${escapeHTML(getUserIconUrl(user))}" alt="" class="mcs-msg-modal-avatar" loading="lazy">
            <span class="mcs-msg-modal-usercopy">
                <span class="mcs-msg-modal-username">${escapeHTML(user.name || formatNyaitterId(user))}</span>
                <span class="mcs-msg-modal-userid">${escapeHTML(getUserDisplayId(user))}</span>
            </span>
        </button>`).join('');
    };

    const runSearch = async () => {
        const query = input.value.trim();
        if (!query) {
            results.innerHTML = '';
            return;
        }
        const seq = ++searchSeq;
        try {
            const numericId = /^\d+$/.test(query) ? parseInt(query, 10) : null;
            const { users } = await globalThis.NyaitterClientInstance.users.search({
                query: numericId !== null ? `#${numericId}` : query,
                limit: 8,
            });
            if (seq !== searchSeq || createDmOverlay !== overlay) return;
            renderResults(users || []);
        } catch (_) {
            if (seq !== searchSeq) return;
            results.innerHTML = `<p class="mcs-msg-modal-empty">${escapeHTML(t('dmscreen.no_matching_users'))}</p>`;
        }
    };

    input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(runSearch, 220);
    });
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            clearTimeout(timer);
            void runSearch();
        }
    });
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay || event.target.closest?.('[data-role="create-close"]')) {
            closeCreateDmModal();
            return;
        }
        const userButton = event.target.closest?.('[data-user-id]');
        if (userButton) {
            const userId = Number(userButton.dataset.userId);
            closeCreateDmModal();
            void handleDmButtonClick(userId, (createdDmId) => {
                clearMessageCaches();
                const hash = `#dm/${encodeURIComponent(String(createdDmId))}`;
                if (window.location.hash === hash) void showMessageScreen(String(createdDmId));
                else window.location.hash = hash;
            });
        }
    });
    input.focus();
    void input;
}
