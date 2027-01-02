// Thread list pane (DM / group DM) with search, unread emphasis and keyed updates.

import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import {
    filterThreads,
    normalizeThreadFilter,
    isPendingDm,
    threadIdentity,
    normalizePreviewText,
    threadListSignature,
    mergeThreadUpdate,
    messageKey,
    messageTimestamp,
} from './model.js';
import { patchKeyed } from './keyed.js';
import { createThreadItem, updateThreadItem } from './render.js';
import {
    escapeHTML,
    userDisplayId,
    formatThreadTime,
} from './util.js';

import { resolveDmRoomAvatar } from './roomAvatar.js';
import { createDmActionMenu } from './actionMenu.js';

export function mountThreadList(host, {
    api = null,
    currentUser = null,
    getUser = () => null,
    threads: initialThreads = null,
    hasMore: initialHasMore = false,
    activeDmId = null,
    decryptPreview = null,
    onOpen = null,
    onNew = null,
    onError = null,
    onPendingCount = null,
    initialFilter = 'all',
    pageSize = 50,
} = {}) {
    let rawThreads = Array.isArray(initialThreads) ? [...initialThreads] : [];
    let hasMore = Boolean(initialHasMore);
    let offset = rawThreads.length;
    let loading = false;
    let query = '';
    let filter = normalizeThreadFilter(initialFilter);
    let filterChanged = false;
    let reportedPendingCount = -1;
    let activeId = activeDmId != null ? String(activeDmId) : '';
    let destroyed = false;
    let listVersion = 0;
    let visibleIds = [];
    const previewTexts = new Map();
    const previewPending = new Set();
    const typingByRoom = new Map();

    host.innerHTML = `
        <div class="mcs-thread-pane">
            <div class="mcs-thread-tools">
                <div class="mcs-thread-search">
                    <span class="mcs-thread-search-icon" aria-hidden="true">${ICONS.search}</span>
                    <input type="search" class="mcs-msg-input nui-input mcs-thread-search-input" data-role="thread-search" placeholder="${escapeHTML(t('mcsmsg.search_threads'))}" aria-label="${escapeHTML(t('mcsmsg.search_threads'))}" autocomplete="off">
                </div>
            </div>
            <div class="mcs-thread-list" data-role="thread-list" role="list"></div>
            <div class="mcs-thread-empty" data-role="thread-empty" hidden>
                <p class="mcs-thread-empty-text" data-role="thread-empty-text"></p>
                <button type="button" class="mcs-btn mcs-btn-primary nui-button" data-role="thread-empty-new">${escapeHTML(t('dm.new_short'))}</button>
            </div>
            <div class="mcs-thread-sentinel" data-role="thread-sentinel" aria-hidden="true"></div>
        </div>`;

    const searchInput = host.querySelector('[data-role="thread-search"]');
    const listEl = host.querySelector('[data-role="thread-list"]');
    const emptyEl = host.querySelector('[data-role="thread-empty"]');
    const emptyTextEl = host.querySelector('[data-role="thread-empty-text"]');
    const emptyNewBtn = host.querySelector('[data-role="thread-empty-new"]');
    const sentinel = host.querySelector('[data-role="thread-sentinel"]');

    const previewKey = (dmId, message) => `${dmId}:${messageKey(message)}:${message.edited_at || ''}`;

    const latestPreviewSource = (dm) => {
        const latest = dm?.latest_message;
        if (!latest) return { text: '', encrypted: false, key: null };
        const key = previewKey(dm.id, latest);
        if (latest.e2e) {
            const cached = previewTexts.get(key);
            return { text: cached || '', encrypted: true, key, latest, dmId: String(dm.id) };
        }
        return { text: latest.content ?? latest.message ?? '', encrypted: false, key };
    };

    const buildVM = (dm) => {
        const identity = threadIdentity(dm, { currentUserId: currentUser?.id, getUser });
        const pending = isPendingDm(dm, currentUser?.id);
        let title = identity.title;
        let subtitle = '';
        if (identity.kind === 'single' && identity.otherUsers.length === 1) {
            subtitle = userDisplayId(identity.otherUsers[0]);
        } else if (identity.kind === 'group') {
            subtitle = t('dm.members', { count: identity.memberCount });
        } else if (identity.kind === 'self') {
            if (!title) title = t('dm.only_self');
            subtitle = t('dm.private_memo');
        } else if (!title) {
            title = t('dm.fallback_title');
        }
        const source = latestPreviewSource(dm);
        let preview = source.encrypted
            ? (source.text ? normalizePreviewText(source.text, getUser) : t('dm.new_message_received'))
            : normalizePreviewText(source.text, getUser);
        if (!preview) preview = t('dm.new_message_received');
        if (pending) subtitle = subtitle ? `${subtitle} · ${t('dm.request_suffix')}` : t('dm.request');
        const vm = {
            key: String(dm.id),
            id: String(dm.id),
            title,
            subtitle,
            preview,
            timeText: formatThreadTime(dm?.latest_message?.created_at || dm?.updated_at || ''),
            unread: Math.max(0, Number(dm.unread_count || 0)),
            pending,
            pinned: Boolean(dm?.pinned ?? dm?.is_pinned ?? dm?.pin ?? dm?.pinned_at),
            showRequestTag: pending && filter !== 'requests',
            typingText: [...(typingByRoom.get(String(dm.id))?.values() || [])].at(-1)?.text || '',
            avatar: resolveDmRoomAvatar(dm, currentUser, getUser, identity),
            kind: identity.kind,
            isGroup: identity.kind === 'group',
            active: String(dm.id) === activeId,
            raw: dm,
        };
        vm.sig = threadListSignature(vm);
        return vm;
    };

    const queuePreviewDecrypt = (dms) => {
        if (typeof decryptPreview !== 'function') return;
        for (const dm of dms) {
            const latest = dm?.latest_message;
            if (!latest?.e2e) continue;
            const key = previewKey(dm.id, latest);
            if (!key || previewTexts.has(key) || previewPending.has(key)) continue;
            previewPending.add(key);
            Promise.resolve()
                .then(() => decryptPreview(String(dm.id), latest))
                .then((text) => {
                    previewTexts.delete(key);
                    if (destroyed) return;
                    if (typeof text === 'string' && text) {
                        previewTexts.set(key, text);
                        render();
                    } else {
                        previewTexts.set(key, '');
                    }
                })
                .catch(() => {
                    previewTexts.set(key, '');
                })
                .finally(() => previewPending.delete(key));
        }
    };

    const currentVMs = () => rawThreads.map(buildVM);

    const render = () => {
        if (destroyed) return;
        // 再描画（新しい並び・未読数・復号プレビュー）でスクロール位置を失わない。
        // 表示フィルタを切り替えたときだけ先頭に戻す。
        const scrollTopBefore = filterChanged ? 0 : listEl.scrollTop;
        filterChanged = false;
        const all = currentVMs();
        const pendingCount = all.filter((vm) => vm.pending).length;
        if (pendingCount !== reportedPendingCount) {
            reportedPendingCount = pendingCount;
            onPendingCount?.(pendingCount);
        }
        const visible = filterThreads(all, { query, filter, pendingPredicate: (vm) => vm.pending });
        visibleIds = visible.map((vm) => String(vm.id));
        patchKeyed(listEl, visible, {
            keyOf: (vm) => vm.key,
            create: (vm) => createThreadItem(vm),
            update: (node, vm) => updateThreadItem(node, vm),
            same: (node, vm) => node.dataset.sig === vm.sig,
        });
        const isEmpty = visible.length === 0 && !loading;
        emptyEl.hidden = !isEmpty;
        if (isEmpty) {
            emptyTextEl.textContent = query.trim()
                ? t('mcsmsg.no_search_results')
                : (filter === 'requests' ? t('dm.no_requests')
                    : (filter === 'all' ? t('dm.empty') : t('mcsmsg.no_filter_results')));
            emptyNewBtn.hidden = filter === 'requests' || Boolean(query.trim());
        }
        listEl.hidden = visible.length === 0;
        if (!listEl.hidden && listEl.scrollTop !== scrollTopBefore) {
            listEl.scrollTop = scrollTopBefore;
        }
    };

    const loadMore = async () => {
        if (!api?.listThreads || loading || !hasMore || destroyed) return;
        const version = listVersion;
        loading = true;
        try {
            const payload = await api.listThreads({ limit: pageSize, offset });
            if (destroyed || version !== listVersion) return;
            const page = Array.isArray(payload?.dm) ? payload.dm : [];
            const known = new Set(rawThreads.map((dm) => String(dm.id)));
            for (const dm of page) {
                if (!known.has(String(dm.id))) {
                    known.add(String(dm.id));
                    rawThreads.push(dm);
                }
            }
            offset += page.length;
            hasMore = page.length >= pageSize;
            queuePreviewDecrypt(page);
        } catch (error) {
            if (destroyed || version !== listVersion) return;
            hasMore = true;
            onError?.(error);
        } finally {
            loading = false;
            if (!destroyed) render();
        }
    };

    let observer = null;
    if (typeof IntersectionObserver === 'function' && sentinel) {
        observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) void loadMore();
        }, { rootMargin: '200px' });
        observer.observe(sentinel);
    }

    const handleSearch = () => {
        query = searchInput?.value || '';
        render();
    };
    let searchTimer = null;
    const handleSearchInput = () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(handleSearch, 70);
    };
    const handleSearchKeydown = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            searchInput.value = '';
            handleSearch();
            searchInput.blur();
        }
    };
    const handleEmptyNewClick = () => onNew?.();
    searchInput?.addEventListener('input', handleSearchInput);
    searchInput?.addEventListener('keydown', handleSearchKeydown);
    emptyNewBtn?.addEventListener('click', handleEmptyNewClick);
    // 指スクロール中は押した行の :active 背景を固着させない。
    // タッチスクロールが始まるとブラウザが pointercancel を出すため、
    // scroll でも印を付けて、スクロールが止まって少し経ったら外す。
    let dragStart = null;
    let dragClearTimer = null;
    let longPressTimer = null;
    let longPressInfo = null;
    let longPressFiredAt = 0;
    let suppressClickUntil = 0;
    const markListDragging = () => {
        listEl.classList.add('is-dragging');
        clearTimeout(dragClearTimer);
        dragClearTimer = setTimeout(() => listEl.classList.remove('is-dragging'), 160);
    };
    const cancelLongPress = () => {
        clearTimeout(longPressTimer);
        longPressTimer = null;
        longPressInfo = null;
    };
    const openManageFor = (dmId) => {
        if (dmId == null || dmId === '') return;
        void import('../../dmModals.js')
            .then((mod) => mod?.openDmManageModal?.(String(dmId)))
            .catch(() => {});
    };
    let contextDmId = null;
    const roomMenu = createDmActionMenu({
        className: 'mcs-msg-roommenu', label: t('dm.manage'),
        onAction(item) {
            const id = contextDmId;
            roomMenu.close({ restoreFocus: true });
            if (item.dataset.roomAction === 'open') onOpen?.(id);
            else openManageFor(id);
        },
    });
    const openRoomMenu = item => {
        const anchor = item?.querySelector('[data-msg-room-menu]');
        if (!anchor) return;
        if (roomMenu.isOpen() && roomMenu.getAnchor() === anchor) {
            roomMenu.close({ restoreFocus: true });
            return;
        }
        contextDmId = item.dataset.dmId;
        const action = (key, icon, label) => `<button type="button" role="menuitem" data-room-action="${key}"><span class="menu-item-icon" aria-hidden="true">${icon}</span><span class="menu-item-label">${escapeHTML(label)}</span></button>`;
        roomMenu.open(anchor, action('open', ICONS.dm, t('nav.dm')) + action('manage', ICONS.settings, t('dm.manage_title')));
    };
    const handleListPointerDown = (event) => {
        if (event.pointerType === 'mouse') return;
        dragStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
        if (event.pointerType === 'touch' || event.pointerType === 'pen') {
            cancelLongPress();
            const item = event.target.closest?.('.mcs-thread-item');
            if (item && item.dataset.dmId != null && !event.target.closest?.('button')) {
                longPressInfo = { id: event.pointerId, x: event.clientX, y: event.clientY, item };
                longPressTimer = setTimeout(() => {
                    if (!longPressInfo) return;
                    const info = longPressInfo;
                    cancelLongPress();
                    if (Date.now() - longPressFiredAt < 900) return;
                    longPressFiredAt = Date.now();
                    suppressClickUntil = Date.now() + 700;
                    openRoomMenu(info.item);
                }, 480);
            }
        }
    };
    const handleListPointerMove = (event) => {
        if (longPressInfo && event.pointerId === longPressInfo.id
            && Math.hypot(event.clientX - longPressInfo.x, event.clientY - longPressInfo.y) > 8) {
            cancelLongPress();
        }
        if (!dragStart || event.pointerId !== dragStart.id) return;
        if (Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) > 5) {
            markListDragging();
        }
    };
    const endListDrag = (event) => {
        if (longPressInfo && (event?.pointerId == null || event.pointerId === longPressInfo.id)) {
            cancelLongPress();
        }
        dragStart = null;
    };
    const handleListContextMenu = (event) => {
        const item = event.target.closest?.('.mcs-thread-item');
        if (!item) return;
        event.preventDefault();
        if (Date.now() - longPressFiredAt < 900) return;
        longPressFiredAt = Date.now();
        suppressClickUntil = Date.now() + 700;
        openRoomMenu(item);
    };
    const handleListClick = (event) => {
        if (Date.now() < suppressClickUntil) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        const manage = event.target.closest?.('[data-msg-room-menu]');
        if (manage) {
            event.preventDefault();
            event.stopPropagation();
            openRoomMenu(manage.closest('.mcs-thread-item'));
            return;
        }
        const item = event.target.closest?.('.mcs-thread-item');
        if (!item) return;
        const dmId = item.dataset.dmId;
        if (dmId != null) onOpen?.(dmId);
    };
    const handleListKey = (event) => {
        const item = event.target.closest?.('.mcs-thread-item');
        if (!item || event.target.closest?.('button, a, input')) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (event.altKey) return;
            event.preventDefault();
            const items = [...listEl.querySelectorAll('.mcs-thread-item')];
            const index = items.indexOf(item);
            const next = items[index + (event.key === 'ArrowDown' ? 1 : -1)];
            next?.focus();
            return;
        }
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (item.dataset.dmId != null) onOpen?.(item.dataset.dmId);
    };
    listEl.addEventListener('click', handleListClick);
    listEl.addEventListener('keydown', handleListKey);
    listEl.addEventListener('contextmenu', handleListContextMenu);
    listEl.addEventListener('pointerdown', handleListPointerDown, { passive: true });
    listEl.addEventListener('pointermove', handleListPointerMove, { passive: true });
    listEl.addEventListener('pointerup', endListDrag, { passive: true });
    listEl.addEventListener('pointercancel', endListDrag, { passive: true });
    listEl.addEventListener('scroll', markListDragging, { passive: true });

    render();
    queuePreviewDecrypt(rawThreads);

    return {
        render,
        closeContextMenu() { roomMenu.close({ immediate: true }); },
        scrollPosition() { return listEl.scrollTop; },
        restoreScrollPosition(top) { listEl.scrollTop = top; },
        async loadMore() {
            hasMore = true;
            await loadMore();
        },
        setThreads(threads, { more = false } = {}) {
            listVersion += 1;
            rawThreads = Array.isArray(threads) ? [...threads] : [];
            offset = rawThreads.length;
            hasMore = Boolean(more);
            render();
            queuePreviewDecrypt(rawThreads);
        },
        getVisibleIds() {
            return [...visibleIds];
        },
        focusItem(dmId, { preventScroll = false } = {}) {
            const key = String(dmId);
            const node = [...listEl.children].find((child) => child.dataset.key === key);
            if (!node) return false;
            node.focus({ preventScroll });
            return true;
        },
        setActive(dmId) {
            activeId = dmId != null ? String(dmId) : '';
            render();
        },
        setFilter(nextFilter) {
            const next = normalizeThreadFilter(nextFilter);
            if (next === filter) return;
            filter = next;
            filterChanged = true;
            render();
        },
        getFilter() {
            return filter;
        },
        setTab(nextTab) {
            const next = nextTab === 'requests' ? 'requests' : 'all';
            if (next === filter) return;
            filter = next;
            filterChanged = true;
            render();
        },
        setQuery(nextQuery) {
            query = String(nextQuery || '');
            if (searchInput && searchInput.value !== query) searchInput.value = query;
            render();
        },
        setUnread(dmId, count) {
            const key = String(dmId);
            const target = rawThreads.find((dm) => String(dm.id) === key);
            if (!target) return false;
            target.unread_count = Math.max(0, Number(count || 0));
            render();
            return true;
        },
        updateThread(dmId, patch = {}) {
            const result = mergeThreadUpdate(rawThreads, dmId, patch);
            if (!result.found) return false;
            rawThreads = result.threads;
            render();
            return true;
        },
        touchThread(dmId, latestMessage, { ifLatest = false } = {}) {
            const key = String(dmId);
            const index = rawThreads.findIndex((dm) => String(dm.id) === key);
            if (index < 0) return false;
            if (!latestMessage || typeof latestMessage !== 'object') return false;
            if (!ifLatest && messageTimestamp(rawThreads[index].latest_message) > messageTimestamp(latestMessage)) return false;
            if (ifLatest) {
                const currentId = rawThreads[index].latest_message?.id;
                if (currentId == null || String(currentId) !== messageKey(latestMessage)) return false;
            }
            const updated = { ...rawThreads[index], latest_message: latestMessage };
            if (ifLatest) rawThreads[index] = updated;
            else {
                rawThreads.splice(index, 1);
                rawThreads.unshift(updated);
            }
            render();
            queuePreviewDecrypt([updated]);
            return true;
        },
        setTyping(dmId, userId, active, text, expiresAt) {
            const key = String(dmId);
            const typing = typingByRoom.get(key) || new Map();
            clearTimeout(typing.get(userId)?.timer);
            typing.delete(userId);
            if (active && Number(expiresAt || Infinity) > Date.now()) {
                const duration = Number(expiresAt) ? Number(expiresAt) - Date.now() : 4000;
                const timer = setTimeout(() => {
                    typing.delete(userId);
                    if (!typing.size) typingByRoom.delete(key);
                    render();
                }, Math.min(duration, 8000));
                typing.set(userId, { text, timer });
            }
            if (typing.size) typingByRoom.set(key, typing);
            else typingByRoom.delete(key);
            render();
        },
        setUnreadCounts(counts) {
            let changed = false;
            rawThreads = rawThreads.map((dm) => {
                const unread = Math.max(0, Number(counts.get(String(dm.id))) || 0);
                if (Number(dm.unread_count || 0) === unread) return dm;
                changed = true;
                return { ...dm, unread_count: unread };
            });
            if (changed) render();
        },
        getThreads() {
            return [...rawThreads];
        },
        getThread(dmId) {
            return rawThreads.find((dm) => String(dm.id) === String(dmId)) || null;
        },
        hasThread(dmId) {
            return rawThreads.some((dm) => String(dm.id) === String(dmId));
        },
        destroy() {
            if (destroyed) return;
            destroyed = true;
            roomMenu.close({ immediate: true });
            observer?.disconnect();
            observer = null;
            clearTimeout(searchTimer);
            for (const typing of typingByRoom.values()) {
                for (const entry of typing.values()) clearTimeout(entry.timer);
            }
            typingByRoom.clear();
            searchInput?.removeEventListener('input', handleSearchInput);
            searchInput?.removeEventListener('keydown', handleSearchKeydown);
            emptyNewBtn?.removeEventListener('click', handleEmptyNewClick);
            listEl.removeEventListener('click', handleListClick);
            listEl.removeEventListener('keydown', handleListKey);
            listEl.removeEventListener('contextmenu', handleListContextMenu);
            listEl.removeEventListener('pointerdown', handleListPointerDown);
            listEl.removeEventListener('pointermove', handleListPointerMove);
            listEl.removeEventListener('pointerup', endListDrag);
            listEl.removeEventListener('pointercancel', endListDrag);
            listEl.removeEventListener('scroll', markListDragging);
            clearTimeout(dragClearTimer);
            cancelLongPress();
            host.innerHTML = '';
        },
    };
}
