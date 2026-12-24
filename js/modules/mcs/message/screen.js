// App integration for the rebuilt Message screen (DM / group DM).

import { DOM } from '../../../dom.js';
import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import '../../../iconsExtra.js';
import { showScreenCompat } from '../../../screenManager.js';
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
import { renderDmKeyCode } from '../../dmKeyCode.js';
import {
    handleDmButtonClick,
    handleAcceptDmRequest,
    handleDeclineDmRequest,
} from '../../dm.js';
import { updateNavAndSidebars } from '../../sidebar.js';
import {
    escapeHTML,
    formatNyaitterId,
    getUserDisplayId,
    getUserIconUrl,
    showAppConfirm,
    showToast,
    showLoading,
} from '../../../utils/helpers.js';
import { rankAvatarAttributes } from '../../rankAvatarIntegration.js';
import { mountMessageApp, renderListHeader as renderPlainListHeader } from './app.js';
import { createMessageApi } from './api.js';
import { subscribeDmEvents } from './bridge.js';

let activeApp = null;
let activeUnsubscribe = null;
const listSnapshot = { dms: [], hasMore: false, offset: 0, loaded: false };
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
    if (payload?.unread_total != null) {
        user.unreadDmTotal = Number(payload.unread_total || 0);
    }
}

function resetActiveState() {
    setActiveDmId(null);
    setActiveDmMemberIds([]);
}

function destroyActiveApp() {
    activeUnsubscribe?.();
    activeUnsubscribe = null;
    if (activeApp) {
        activeApp.destroy();
        activeApp = null;
    }
}

export function clearMessageCaches() {
    listSnapshot.dms = [];
    listSnapshot.hasMore = false;
    listSnapshot.offset = 0;
    listSnapshot.loaded = false;
}

export async function showMessageScreen(dmId = null, showScreenFn = null) {
    if (!getCurrentUser()) {
        window.location.hash = '#';
        return;
    }
    showScreenCompat('dm-screen', showScreenFn);
    const content = DOM.dmContent;
    const header = DOM.pageHeaderMain;
    destroyActiveApp();
    resetActiveState();

    const keyState = await getDmKeyState(getCurrentUser().id);
    if (keyState === 'setup' || keyState === 'unlock' || keyState === 'locked') {
        renderPlainListHeader(header);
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
        onRead: (targetDmId) => {
            const counts = getDmUnreadCounts();
            const previous = Number(counts.get(String(targetDmId)) || 0);
            counts.set(String(targetDmId), 0);
            const user = getCurrentUser();
            if (user && previous > 0) {
                user.unreadDmTotal = Math.max(0, Number(user.unreadDmTotal || 0) - previous);
            }
            activeApp?.list?.setUnread(targetDmId, 0);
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
        headerEl: header,
        renderMarkdown: (text) => renderNyarkDown(text, getAllUsersCache(), { allowMarkdown: true }),
        onListReady: (list) => {
            if (threaded) list.setActive(String(dmId));
        },
        onThreadReady: (thread) => {
            if (thread?.dmId) setActiveDmId(String(thread.dmId));
        },
    });

    activeUnsubscribe = subscribeDmEvents((event) => handleRealtimeEvent(event, dmId));

    if (threaded) {
        setActiveDmId(String(dmId));
    }
    showLoading(false);

    // 一覧はスナップショットがあれば即描画済み。無ければ（または古いので）裏で更新する。
    void refreshThreadList({ threaded });
}

function handleRealtimeEvent(event, activeDmId) {
    if (!event || !activeApp) return;
    const dmKey = event.dm_id != null ? String(event.dm_id) : '';
    const list = activeApp.list;
    const thread = activeApp.thread;

    if (event.type === 'dm_message') {
        const message = event.message;
        if (message && dmKey) {
            if (event.sender) cacheUsers([event.sender]);
            list?.touchThread(dmKey, message);
        }
        thread?.applyRealtime(event);
        return;
    }
    if (event.type === 'dm_message_edited') {
        list?.touchThread(dmKey, event.message);
        thread?.applyRealtime(event);
        return;
    }
    if (event.type === 'dm_unread_count') {
        if (dmKey) {
            const isActive = activeDmId != null && String(activeDmId) === dmKey;
            const count = isActive ? 0 : Number(event.unread_count || 0);
            list?.setUnread(dmKey, count);
        }
        return;
    }
    if (event.type === 'dm_read') {
        thread?.applyRealtime(event);
        return;
    }
    if (event.type === 'dm_typing') {
        if (dmKey && Number(event.user_id) !== Number(getCurrentUser()?.id)) {
            const user = getUser(event.user_id);
            const name = user?.name || t('dm.unknown_name');
            list?.setTyping(dmKey, event.active ? t('mcsmsg.typing_short', { name }) : '');
        }
        thread?.applyRealtime(event);
        return;
    }
}

async function refreshThreadList({ threaded = false } = {}) {
    const api = createMessageApi();
    try {
        const payload = await api.listThreads({ limit: THREAD_PAGE, offset: 0 });
        const dms = Array.isArray(payload?.dm) ? payload.dm : [];
        listSnapshot.dms = dms;
        listSnapshot.offset = dms.length;
        listSnapshot.hasMore = dms.length >= THREAD_PAGE;
        listSnapshot.loaded = true;
        applyUnreadFromPayload(payload);
        if (!activeApp) return;
        activeApp.list?.setThreads(dms, { more: listSnapshot.hasMore });
        if (threaded) activeApp.list?.setActive(activeDmIdValue());
        // 会話側のメンバー名が後から届いた場合は再描画で反映する。
        activeApp.thread?.refreshPrefs?.();
        void updateNavAndSidebars();
    } catch (error) {
        if (!listSnapshot.loaded) handlersErrorToast(error);
    }
}

function activeDmIdValue() {
    const hash = window.location.hash || '';
    if (hash.startsWith('#dm/')) return decodeURIComponent(hash.slice(4));
    return null;
}

function handlersErrorToast(error) {
    if (error?.message) showToast(error.message);
}

export function renderListHeader() {
    renderPlainListHeader(DOM.pageHeaderMain);
}

export function renderConversationShell(content) {
    if (content) content.innerHTML = '<div id="dm-conversation-container"></div>';
}

export function renderListShell(content) {
    if (content) content.innerHTML = '';
}

// ---- new message dialog ----------------------------------------------------

let createDmOverlay = null;

function closeCreateDmModal() {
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
        <p class="mcs-msg-modal-help">${escapeHTML(t('dmscreen.new_message_help'))}</p>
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

    const renderResults = (users) => {
        if (!users || users.length === 0) {
            results.innerHTML = `<p class="mcs-msg-modal-empty">${escapeHTML(t('dmscreen.no_matching_users'))}</p>`;
            return;
        }
        results.innerHTML = users.map((user) => `<button type="button" class="mcs-msg-modal-user" role="listitem" data-user-id="${escapeHTML(String(user.id))}">
            <img ${rankAvatarAttributes(user)} src="${escapeHTML(getUserIconUrl(user))}" alt="" class="mcs-msg-modal-avatar" loading="lazy">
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
            if (seq !== searchSeq) return;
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
