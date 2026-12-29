// Two-pane Message screen (thread list + conversation) built from MCS modules.
// screen.js wires the real API/state into this; the evidence harness mounts the
// very same module with sample data.

import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import { mountThreadList } from './listView.js';
import { mountThread } from './threadView.js';
import { normalizeThreadFilter } from './model.js';
import { escapeHTML, escapeAttr, safeStorage } from './util.js';
import { showMobileDmDock } from '../../dmDock.js';

const FILTER_LABEL_KEYS = Object.freeze({
    all: 'mcsmsg.filter_all',
    unread: 'mcsmsg.filter_unread',
    direct: 'mcsmsg.filter_direct',
    group: 'mcsmsg.filter_group',
    requests: 'dm.tab_requests',
});

const FILTER_ICONS = Object.freeze({
    all: ICONS.dm,
    unread: ICONS.inbox,
    direct: ICONS.profile,
    group: ICONS.group,
    requests: ICONS.reply_control,
});

export function threadFilterLabel(filter) {
    return t(FILTER_LABEL_KEYS[normalizeThreadFilter(filter)]);
}

function filterMenuItemsHTML(active, pendingCount) {
    const item = (value) => `<button type="button" class="mcs-msg-filteritem" role="menuitemradio" aria-checked="${value === active}" data-msg-filter="${value}">
            <span class="mcs-msg-filteritem-icon" aria-hidden="true">${FILTER_ICONS[value]}</span>
            <span class="mcs-msg-filteritem-label">${escapeHTML(t(FILTER_LABEL_KEYS[value]))}</span>
            ${value === 'requests' ? `<span class="mcs-msg-filteritem-count" data-role="filter-count"${pendingCount > 0 ? '' : ' hidden'}>${pendingCount > 0 ? escapeHTML(String(pendingCount)) : '0'}</span>` : ''}
            <span class="mcs-msg-filteritem-check" aria-hidden="true">${ICONS.check}</span>
        </button>`;
    return `${item('all')}${item('unread')}${item('direct')}${item('group')}
        <span class="mcs-msg-filterdivider" role="separator"></span>
        ${item('requests')}
        <span class="mcs-msg-filterdivider" role="separator"></span>
        <a class="mcs-msg-filteritem" role="menuitem" href="#settings/privacy" data-msg-action="filter-settings">
            <span class="mcs-msg-filteritem-icon" aria-hidden="true">${ICONS.settings}</span>
            <span class="mcs-msg-filteritem-label">${escapeHTML(t('nav.settings'))}</span>
        </a>`;
}

export function renderListHeader(headerEl, {
    showNew = true,
    showFilter = showNew,
    filter = 'all',
    pendingCount = 0,
} = {}) {
    if (!headerEl) return;
    const active = normalizeThreadFilter(filter);
    const label = escapeHTML(t(FILTER_LABEL_KEYS[active]));
    headerEl.innerHTML = `<div class="header-with-action-button mcs-msg-listheader">
        <h2 id="page-title">${escapeHTML(t('nav.dm'))}</h2>
        <div class="mcs-msg-listheader-actions">
            ${showFilter ? `<div class="mcs-msg-filterwrap">
                <button type="button" class="mcs-msg-filterbtn" data-msg-action="toggle-filter" aria-haspopup="menu" aria-expanded="false" aria-controls="mcs-msg-filter-menu" aria-label="${escapeAttr(`${t('mcsmsg.filter_menu')}: ${label}`)}">
                    <span class="mcs-msg-filterbtn-label" data-role="filter-label">${label}</span>
                    <span class="mcs-msg-filterbtn-chev" aria-hidden="true">${ICONS.chevron_down}</span>
                </button>
                <div class="mcs-msg-filtermenu" id="mcs-msg-filter-menu" data-role="filter-menu" role="menu" aria-label="${escapeAttr(t('mcsmsg.filter_menu'))}" hidden>${filterMenuItemsHTML(active, pendingCount)}</div>
            </div>` : ''}
            ${showNew ? `<button type="button" class="mcs-msg-newbtn nui-button" data-msg-action="new-dm" aria-label="${escapeAttr(t('dm.new_short'))}" title="${escapeAttr(t('dm.new_short'))}">${ICONS.edit}</button>` : ''}
        </div>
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
} = {}) {
    // 一覧ペインを残したまま右の会話だけを差し替えられるよう、呼び出し側の
    // ハンドラや判定関数は毎回差し替え可能な runtime に持つ。
    let runtime = {
        currentUser,
        getUser,
        api,
        handlers,
        renderMarkdown,
        isCurrent,
        now,
    };
    let currentView = view === 'thread' && (dmId != null || dm) ? 'thread' : 'list';
    let currentDmId = dmId != null ? String(dmId) : (dm?.id != null ? String(dm.id) : null);
    let currentDm = dm || null;
    let thread = null;
    let list = null;
    let destroyed = false;
    let filter = 'all';
    let pendingCount = 0;
    let filterMenuOpen = false;
    const store = storage ?? safeStorage();

    host.innerHTML = `<div class="mcs-msg-app" data-view="${currentView}">
        <aside class="mcs-msg-listpane" aria-label="${escapeHTML(t('nav.dm'))}"></aside>
        <main class="mcs-msg-threadpane"></main>
    </div>`;
    const appEl = host.querySelector('.mcs-msg-app');
    const listPane = appEl.querySelector('.mcs-msg-listpane');
    const threadPane = appEl.querySelector('.mcs-msg-threadpane');

    // ---- list header: filter menu -----------------------------------------
    const filterToggleEl = () => headerEl?.querySelector('[data-msg-action="toggle-filter"]');
    const filterMenuEl = () => headerEl?.querySelector('[data-role="filter-menu"]');
    const filterItems = () => [...(filterMenuEl()
        ?.querySelectorAll('[data-msg-filter], [data-msg-action="filter-settings"]') || [])];

    const updateFilterCount = () => {
        const countEl = headerEl?.querySelector('[data-role="filter-count"]');
        if (!countEl) return;
        countEl.hidden = pendingCount === 0;
        countEl.textContent = String(pendingCount);
    };

    const syncFilterHeader = () => {
        if (!headerEl) return;
        const label = threadFilterLabel(filter);
        const labelEl = headerEl.querySelector('[data-role="filter-label"]');
        if (labelEl) labelEl.textContent = label;
        const toggle = filterToggleEl();
        if (toggle) toggle.setAttribute('aria-label', `${t('mcsmsg.filter_menu')}: ${label}`);
        for (const item of headerEl.querySelectorAll('[data-msg-filter]')) {
            item.setAttribute('aria-checked', String(item.dataset.msgFilter === filter));
        }
        updateFilterCount();
    };

    function closeFilterMenu({ restoreFocus = false } = {}) {
        if (!filterMenuOpen) return;
        filterMenuOpen = false;
        const menu = filterMenuEl();
        if (menu) menu.hidden = true;
        const toggle = filterToggleEl();
        if (toggle) {
            toggle.setAttribute('aria-expanded', 'false');
            if (restoreFocus) toggle.focus({ preventScroll: true });
        }
        document.removeEventListener('pointerdown', onFilterOutsidePointer, true);
        document.removeEventListener('keydown', onFilterDocumentKeydown, true);
    }

    function openFilterMenu() {
        const menu = filterMenuEl();
        const toggle = filterToggleEl();
        if (!menu || !toggle) return;
        filterMenuOpen = true;
        menu.hidden = false;
        toggle.setAttribute('aria-expanded', 'true');
        syncFilterHeader();
        const items = filterItems();
        const active = items.find((item) => item.dataset.msgFilter === filter) || items[0];
        active?.focus({ preventScroll: true });
        document.addEventListener('pointerdown', onFilterOutsidePointer, true);
        document.addEventListener('keydown', onFilterDocumentKeydown, true);
    }

    function onFilterOutsidePointer(event) {
        if (!filterMenuOpen) return;
        if (event.target.closest?.('[data-role="filter-menu"], [data-msg-action="toggle-filter"]')) return;
        closeFilterMenu();
    }

    function onFilterDocumentKeydown(event) {
        if (!filterMenuOpen) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeFilterMenu({ restoreFocus: true });
        }
    }

    const selectFilter = (value) => {
        const next = normalizeThreadFilter(value);
        filter = next;
        list?.setFilter(next);
        syncFilterHeader();
        closeFilterMenu({ restoreFocus: true });
    };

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

    const switchThreadView = (targetId, targetDm = null, { focusList = false } = {}) => {
        closeFilterMenu();
        const focusInList = !focusList && listPane.contains(document.activeElement);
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
        // 一覧操作中に切り替えたときはスクロール位置を動かさずフォーカスだけ移す。
        if ((focusList || focusInList) && listPane.offsetParent !== null) {
            list?.focusItem(currentDmId, { preventScroll: !focusList });
        }
    };

    const openThread = (targetId, targetDm = null) => {
        if (typeof runtime.handlers.onOpen === 'function') {
            runtime.handlers.onOpen(String(targetId));
            return;
        }
        switchThreadView(targetId, targetDm, { focusList: true });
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
            currentUser: runtime.currentUser,
            getUser: runtime.getUser,
            api: runtime.api,
            handlers: {
                ...runtime.handlers,
                onBack: () => {
                    if (typeof runtime.handlers.onBack === 'function') {
                        runtime.handlers.onBack();
                        return;
                    }
                    currentView = 'list';
                    currentDmId = null;
                    currentDm = null;
                    appEl.dataset.view = 'list';
                    syncDockAttribute();
                    if (thread) {
                        thread.destroy();
                        thread = null;
                    }
                    renderListHeader(headerEl, { filter, pendingCount });
                    list?.setActive(null);
                    showPlaceholder(true);
                },
            },
            headerEl,
            storage: store,
            renderMarkdown: runtime.renderMarkdown,
            isCurrent: () => runtime.isCurrent(),
            now: runtime.now,
        });
    };

    const showList = (patch = null) => {
        if (patch) runtime = { ...runtime, ...patch };
        closeFilterMenu();
        currentView = 'list';
        currentDmId = null;
        currentDm = null;
        appEl.dataset.view = 'list';
        syncDockAttribute();
        if (thread) {
            thread.destroy();
            thread = null;
        }
        renderListHeader(headerEl, { filter, pendingCount });
        syncFilterHeader();
        showPlaceholder(true);
        list?.setActive(null);
    };

    renderListHeader(headerEl, { filter, pendingCount });
    list = mountThreadList(listPane, {
        api: runtime.api,
        currentUser: runtime.currentUser,
        getUser: runtime.getUser,
        threads: [...(threads || [])],
        hasMore: threadsHasMore,
        activeDmId: currentDmId,
        initialFilter: filter,
        onPendingCount: (count) => {
            pendingCount = count;
            updateFilterCount();
        },
        decryptPreview: typeof runtime.api?.decryptMessage === 'function'
            ? (dmKey, message) => runtime.api.decryptMessage(String(dmKey), message)
            : null,
        onOpen: (id) => openThread(id),
        onNew: () => runtime.handlers.onNew?.(),
        onError: (error) => runtime.handlers.onToast?.(error?.message || t('dm.load_failed')),
    });
    onListReady?.(list);

    if (currentView === 'thread') {
        showPlaceholder(false);
        mountConversation();
    } else {
        showPlaceholder(true);
    }

    const onHeaderClick = (event) => {
        const newButton = event.target.closest?.('[data-msg-action="new-dm"]');
        if (newButton) {
            runtime.handlers.onNew?.();
            return;
        }
        const toggle = event.target.closest?.('[data-msg-action="toggle-filter"]');
        if (toggle) {
            if (filterMenuOpen) closeFilterMenu({ restoreFocus: true });
            else openFilterMenu();
            return;
        }
        const option = event.target.closest?.('[data-msg-filter]');
        if (option) {
            event.preventDefault();
            selectFilter(option.dataset.msgFilter);
            return;
        }
        const settings = event.target.closest?.('[data-msg-action="filter-settings"]');
        if (settings) closeFilterMenu();
    };
    const onHeaderKeydown = (event) => {
        if (!filterMenuOpen) {
            if ((event.key === 'ArrowDown' || event.key === 'ArrowUp')
                && event.target.closest?.('[data-msg-action="toggle-filter"]')) {
                event.preventDefault();
                openFilterMenu();
            }
            return;
        }
        const items = filterItems();
        if (!items.length) return;
        const index = items.indexOf(document.activeElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            const next = index < 0
                ? (delta > 0 ? 0 : items.length - 1)
                : (index + delta + items.length) % items.length;
            items[next].focus({ preventScroll: true });
        } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            items[event.key === 'Home' ? 0 : items.length - 1].focus({ preventScroll: true });
        } else if (event.key === 'Tab') {
            closeFilterMenu();
        }
    };
    headerEl?.addEventListener('click', onHeaderClick);
    headerEl?.addEventListener('keydown', onHeaderKeydown);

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
        // 画面側のルーター（ハッシュ遷移）から、一覧を残したまま右の表示だけ
        // 切り替えるための入口。handlers.onOpen は経由しない。
        showThread(targetId, targetDm = null, patch = null) {
            if (patch) runtime = { ...runtime, ...patch };
            switchThreadView(targetId, targetDm);
        },
        showList,
        destroy() {
            if (destroyed) return;
            destroyed = true;
            closeFilterMenu();
            headerEl?.removeEventListener('click', onHeaderClick);
            headerEl?.removeEventListener('keydown', onHeaderKeydown);
            host.removeEventListener('keydown', onAppKeydown);
            thread?.destroy();
            list?.destroy();
            delete document.body.dataset.mcsView;
            delete document.body.dataset.mcsDock;
            host.innerHTML = '';
        },
    };
}
