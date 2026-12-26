// Two-pane Message screen (thread list + conversation) built from MCS modules.
// screen.js wires the real API/state into this; the evidence harness mounts the
// very same module with sample data.

import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import { mountThreadList } from './listView.js';
import { mountThread } from './threadView.js';
import { escapeHTML, escapeAttr, safeStorage } from './util.js';
import { showMobileDmDock } from '../../dmDock.js';

export function renderListHeader(headerEl, { showNew = true } = {}) {
    if (!headerEl) return;
    headerEl.innerHTML = `<div class="header-with-action-button mcs-msg-listheader">
        <h2 id="page-title">${escapeHTML(t('nav.dm'))}</h2>
        ${showNew ? `<button type="button" class="mcs-msg-newbtn nui-button" data-msg-action="new-dm" aria-label="${escapeAttr(t('dm.new_short'))}" title="${escapeAttr(t('dm.new_short'))}">${ICONS.edit}</button>` : ''}
    </div>`;
}

export function mountMessageApp(host, {
    view = 'list',
    dmId = null,
    dm = null,
    threads = [],
    threadsHasMore = false,
    currentUser = null,
    getUser = () => null,
    api = null,
    handlers = {},
    headerEl = null,
    storage = null,
    renderMarkdown = null,
    isCurrent = () => true,
    now = () => Date.now(),
    onListReady = null,
    onThreadReady = null,
} = {}) {
    let currentView = view === 'thread' && (dmId != null || dm) ? 'thread' : 'list';
    let currentDmId = dmId != null ? String(dmId) : (dm?.id != null ? String(dm.id) : null);
    let currentDm = dm || null;
    let thread = null;
    let list = null;
    let destroyed = false;
    const store = storage ?? safeStorage();

    host.innerHTML = `<div class="mcs-msg-app" data-view="${currentView}">
        <aside class="mcs-msg-listpane" aria-label="${escapeHTML(t('nav.dm'))}"></aside>
        <main class="mcs-msg-threadpane"></main>
    </div>`;
    const appEl = host.querySelector('.mcs-msg-app');
    const listPane = appEl.querySelector('.mcs-msg-listpane');
    const threadPane = appEl.querySelector('.mcs-msg-threadpane');

    // 会話のときだけ「端末のメッセージ下部ドック」設定に従ってドックを残す。
    // 画面の状態は body の軽量な属性にも写し、CSS が :has() で DOM 全体を
    // 探し直さなくても済むようにする。
    const syncDockAttribute = () => {
        const showDock = currentView === 'thread' && showMobileDmDock();
        appEl.toggleAttribute('data-show-dock', showDock);
        document.body.dataset.mcsView = currentView;
        if (showDock) document.body.dataset.mcsDock = 'show';
        else delete document.body.dataset.mcsDock;
    };
    syncDockAttribute();

    const openThread = (targetId, targetDm = null) => {
        if (typeof handlers.onOpen === 'function') {
            handlers.onOpen(String(targetId));
            return;
        }
        currentView = 'thread';
        currentDmId = String(targetId);
        currentDm = targetDm || list?.getThread(targetId) || { id: currentDmId };
        appEl.dataset.view = 'thread';
        syncDockAttribute();
        showPlaceholder(false);
        mountConversation();
        list?.setActive(currentDmId);
        // デスクトップの2ペーン表示では、選択中スレッドへフォーカスを合わせておく
        // （Alt+Arrow の連続移動が選択位置を基準に動く）。
        if (listPane.offsetParent !== null) list?.focusItem(currentDmId);
    };

    const showPlaceholder = (show) => {
        threadPane.querySelector('.mcs-msg-placeholder')?.remove();
        if (show) {
            const placeholder = document.createElement('div');
            placeholder.className = 'mcs-msg-placeholder';
            placeholder.innerHTML = `<span class="mcs-msg-placeholder-icon" aria-hidden="true">${ICONS.dm}</span>
                <p class="mcs-msg-placeholder-text">${escapeHTML(t('mcsmsg.select_conversation'))}</p>`;
            threadPane.appendChild(placeholder);
        }
    };

    const mountConversation = () => {
        if (thread) {
            thread.destroy();
            thread = null;
        }
        threadPane.querySelectorAll('.mcs-msg-thread').forEach((node) => node.remove());
        if (!currentDmId) return;
        thread = mountThread(threadPane, {
            dm: currentDm,
            dmId: currentDmId,
            currentUser,
            getUser,
            api,
            handlers: {
                ...handlers,
                onBack: () => {
                    if (typeof handlers.onBack === 'function') {
                        handlers.onBack();
                        return;
                    }
                    currentView = 'list';
                    appEl.dataset.view = 'list';
                    syncDockAttribute();
                    if (thread) {
                        thread.destroy();
                        thread = null;
                    }
                    renderListHeader(headerEl);
                    list?.setActive(null);
                    showPlaceholder(true);
                },
            },
            headerEl,
            storage: store,
            renderMarkdown,
            isCurrent,
            now,
        });
        onThreadReady?.(thread);
    };

    renderListHeader(headerEl);
    list = mountThreadList(listPane, {
        api,
        currentUser,
        getUser,
        threads: [...(threads || [])],
        hasMore: threadsHasMore,
        activeDmId: currentDmId,
        decryptPreview: typeof api?.decryptMessage === 'function'
            ? (dmKey, message) => api.decryptMessage(String(dmKey), message)
            : null,
        onOpen: (id) => openThread(id),
        onNew: () => handlers.onNew?.(),
        onError: (error) => handlers.onToast?.(error?.message || t('dm.load_failed')),
    });
    onListReady?.(list);

    if (currentView === 'thread') {
        showPlaceholder(false);
        mountConversation();
    } else {
        showPlaceholder(true);
    }

    const onHeaderClick = (event) => {
        const button = event.target.closest?.('[data-msg-action="new-dm"]');
        if (button) handlers.onNew?.();
    };
    headerEl?.addEventListener('click', onHeaderClick);

    const onAppKeydown = (event) => {
        if (!event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        if (event.target.closest?.('input, textarea, [contenteditable="true"]')) return;
        const ids = list?.getVisibleIds?.() || [];
        if (ids.length === 0) return;
        event.preventDefault();
        const focusedId = event.target.closest?.('.mcs-thread-item')?.dataset.dmId ?? null;
        const currentId = focusedId ?? (currentDmId != null ? String(currentDmId) : null);
        const index = currentId != null ? ids.indexOf(String(currentId)) : -1;
        let nextIndex;
        if (index < 0) nextIndex = event.key === 'ArrowDown' ? 0 : ids.length - 1;
        else nextIndex = (index + (event.key === 'ArrowDown' ? 1 : -1) + ids.length) % ids.length;
        if (nextIndex === index) return;
        openThread(ids[nextIndex]);
    };
    host.addEventListener('keydown', onAppKeydown);

    return {
        get list() { return list; },
        get thread() { return thread; },
        openThread,
        showList() {
            currentView = 'list';
            appEl.dataset.view = 'list';
            syncDockAttribute();
            if (thread) {
                thread.destroy();
                thread = null;
            }
            renderListHeader(headerEl);
            showPlaceholder(true);
            list?.setActive(null);
        },
        destroy() {
            if (destroyed) return;
            destroyed = true;
            headerEl?.removeEventListener('click', onHeaderClick);
            host.removeEventListener('keydown', onAppKeydown);
            thread?.destroy();
            list?.destroy();
            delete document.body.dataset.mcsView;
            delete document.body.dataset.mcsDock;
            host.innerHTML = '';
        },
    };
}
