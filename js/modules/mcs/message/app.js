// Two-pane Message screen (thread list + conversation) built from MCS modules.
// screen.js wires the real API/state into this; the evidence harness mounts the
// very same module with sample data.

import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import { mountThreadList } from './listView.js';
import { mountThread } from './threadView.js';
import { escapeHTML } from './util.js';

export function renderListHeader(headerEl) {
    if (!headerEl) return;
    headerEl.innerHTML = `<div class="header-with-action-button mcs-msg-listheader">
        <h2 id="page-title">${escapeHTML(t('nav.dm'))}</h2>
        <button type="button" class="mcs-btn mcs-btn-primary nui-button mcs-msg-newbtn" data-msg-action="new-dm">${escapeHTML(t('dm.new_short'))}</button>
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
    storage = globalThis.localStorage,
    renderMarkdown = null,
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

    host.innerHTML = `<div class="mcs-msg-app" data-view="${currentView}">
        <aside class="mcs-msg-listpane" aria-label="${escapeHTML(t('nav.dm'))}"></aside>
        <main class="mcs-msg-threadpane"></main>
    </div>`;
    const appEl = host.querySelector('.mcs-msg-app');
    const listPane = appEl.querySelector('.mcs-msg-listpane');
    const threadPane = appEl.querySelector('.mcs-msg-threadpane');

    const openThread = (targetId, targetDm = null) => {
        if (typeof handlers.onOpen === 'function') {
            handlers.onOpen(String(targetId));
            return;
        }
        currentView = 'thread';
        currentDmId = String(targetId);
        currentDm = targetDm || list?.getThread(targetId) || { id: currentDmId };
        appEl.dataset.view = 'thread';
        showPlaceholder(false);
        mountConversation();
        list?.setActive(currentDmId);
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
            storage,
            renderMarkdown,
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

    return {
        get list() { return list; },
        get thread() { return thread; },
        openThread,
        showList() {
            currentView = 'list';
            appEl.dataset.view = 'list';
            if (thread) {
                thread.destroy();
                thread = null;
            }
            renderListHeader(headerEl);
            showPlaceholder(true);
            list?.setActive(null);
        },
        destroy() {
            destroyed = true;
            headerEl?.removeEventListener('click', onHeaderClick);
            thread?.destroy();
            list?.destroy();
            host.innerHTML = '';
        },
    };
}
