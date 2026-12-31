import { showLoadingStatus } from '../utils/loadingIndicator.js';
import { t } from '../modules/i18n.js';
import { renderPost, finalizePostSizes } from '../modules/posts.js';
import { getAllUsersCache } from '../state.js';
import { showAppConfirm, showAppPrompt } from '../utils/helpers.js';
import { positionElementRelativeToAnchor, trackAnchoredElement } from '../utils/anchorPosition.js';
import { ICONS } from '../icons.js';
import '../iconsExtra.js';
import { appendCollectionPage, bindCollectionAction, collectionButton, element } from './collectionView.js';

const UNFILED = 'unfiled';

export function mountBookmarkFolders(content, all, isCurrent, signal) {
    const api = globalThis.NyaitterClientInstance.bookmarkFolders;
    const toolbar = element('div', null, 'bookmark-folder-toolbar');
    const tabs = element('div', null, 'bookmark-folder-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', t('bookmarks.folders'));
    const actions = element('div', null, 'collection-actions bookmark-folder-actions');
    const status = element('p', null, 'nui-empty-text');
    status.setAttribute('role', 'status');
    const results = element('div', null, 'bookmark-folder-results');
    results.hidden = true;

    const create = element('button', null, 'bookmark-folder-create');
    create.type = 'button';
    create.setAttribute('aria-label', t('bookmarks.create_folder'));
    create.title = t('bookmarks.create_folder');
    create.innerHTML = ICONS.plus;
    const manage = element('button', null, 'bookmark-folder-manage');
    manage.type = 'button';
    manage.setAttribute('aria-label', t('nav.more'));
    manage.innerHTML = ICONS.more_fill;
    configureMenuButton(manage);
    manage.hidden = true;

    const menu = element('div', null, 'bookmark-folder-menu');
    menu.popover = 'auto';
    menu.setAttribute('role', 'menu');
    const rename = menuItem(t('bookmarks.rename_folder'));
    const remove = menuItem(t('bookmarks.delete_folder'));
    const retry = collectionButton(t('common.retry'));
    retry.hidden = true;
    actions.append(create, manage, retry);
    toolbar.append(tabs, actions);
    content.prepend(toolbar, status);
    content.append(results, menu);

    let folders = [];
    let foldersLoaded = false;
    let selectedFolder = '';
    let revision = 0;
    let retryAction;
    let anchor;
    let placement;
    const postFolders = new Map();
    const folderTabs = new Map();
    let activeTab;
    const pendingMoves = new Set();

    function configureMenuButton(button) {
        button.setAttribute('aria-haspopup', 'menu');
        button.setAttribute('aria-expanded', 'false');
        button.querySelector('svg')?.setAttribute('aria-hidden', 'true');
    }

    function menuItem(label, role = 'menuitem') {
        const item = element('button', null, 'bookmark-folder-menu-item');
        item.type = 'button';
        item.tabIndex = -1;
        item.setAttribute('role', role);
        item.append(element('span', label));
        return item;
    }

    function closeMenu(restoreFocus = false) {
        const previousAnchor = anchor;
        if (menu.matches(':popover-open')) menu.hidePopover();
        if (restoreFocus) previousAnchor?.focus({ preventScroll: true });
    }

    menu.addEventListener('beforetoggle', event => {
        if (event.newState !== 'closed') return;
        placement?.abort();
        anchor?.setAttribute('aria-expanded', 'false');
        anchor = null;
    });
    signal?.addEventListener('abort', () => closeMenu(), { once: true });

    function openMenu(button, items, focusedItem = items[0]) {
        const wasOpen = anchor === button;
        closeMenu();
        if (wasOpen || !isCurrent()) return;
        menu.replaceChildren(...items);
        menu.setAttribute('aria-label', button.getAttribute('aria-label'));
        menu.showPopover({ source: button });
        anchor = button;
        button.setAttribute('aria-expanded', 'true');
        placement = new AbortController();
        trackAnchoredElement(() => {
            if (!button.getClientRects().length) {
                closeMenu();
                return;
            }
            positionElementRelativeToAnchor(menu, button, { useFixed: true, avoidAnchor: true });
        }, placement.signal);
        focusedItem.focus({ preventScroll: true });
    }

    menu.addEventListener('keydown', event => {
        const items = [...menu.children];
        const index = items.indexOf(document.activeElement);
        switch (event.key) {
            case 'ArrowDown':
                items[(index + 1) % items.length].focus({ preventScroll: true });
                break;
            case 'ArrowUp':
                items[(index + items.length - 1) % items.length].focus({ preventScroll: true });
                break;
            case 'Home':
                items[0].focus({ preventScroll: true });
                break;
            case 'End':
                items.at(-1).focus({ preventScroll: true });
                break;
            case 'Tab':
                closeMenu(true);
                return;
            default:
                return;
        }
        event.preventDefault();
        document.activeElement.scrollIntoView({ block: 'nearest' });
    });
    manage.addEventListener('click', () => openMenu(manage, [rename, remove]));

    function choices() {
        return [{ id: UNFILED, name: t('bookmarks.unfiled') }, ...folders];
    }

    function selectFolderTab(restoreFocus = tabs.contains(document.activeElement)) {
        const tab = folderTabs.get(selectedFolder);
        if (activeTab !== tab) {
            activeTab?.setAttribute('aria-selected', 'false');
            tab?.setAttribute('aria-selected', 'true');
            activeTab = tab;
        }
        if (restoreFocus && tab && tab !== document.activeElement) tab.focus({ preventScroll: true });
        queueMicrotask(() => {
            if (activeTab !== tab || !tab?.isConnected) return;
            tab.scrollIntoView({ inline: 'nearest', block: 'nearest' });
            tabs.classList.toggle('is-overflowing', tabs.scrollWidth > tabs.clientWidth + 1);
        });
    }

    function renderTabs() {
        activeTab = undefined;
        folderTabs.clear();
        const items = [{ id: '', name: t('bookmarks.all') }, ...choices()];
        tabs.replaceChildren(...items.map(folder => {
            const tab = element('button', folder.name, 'bookmark-folder-tab');
            tab.type = 'button';
            tab.setAttribute('role', 'tab');
            tab.dataset.folderId = folder.id;
            tab.setAttribute('aria-selected', 'false');
            tab.addEventListener('click', () => {
                if (selectedFolder !== folder.id) void showFolder(folder.id);
            });
            folderTabs.set(folder.id, tab);
            return tab;
        }));
    }

    function decoratePost(node, post, folderId = '') {
        const move = element('button', null, 'bookmark-move-button');
        move.type = 'button';
        move.setAttribute('aria-label', t('bookmarks.move'));
        move.title = t('bookmarks.move');
        move.innerHTML = ICONS.folder;
        configureMenuButton(move);
        move.addEventListener('click', () => {
            if (pendingMoves.has(post.id)) return;
            const currentFolder = folderId || postFolders.get(post.id) || (foldersLoaded && !folders.length ? UNFILED : null);
            let checkedItem;
            const items = choices().map(folder => {
                const item = menuItem(folder.name, 'menuitemradio');
                const checked = folder.id === currentFolder;
                item.setAttribute('aria-checked', String(checked));
                if (checked) {
                    checkedItem = item;
                    const check = element('span', null, 'bookmark-folder-menu-check');
                    check.setAttribute('aria-hidden', 'true');
                    check.innerHTML = ICONS.check;
                    item.append(check);
                }
                item.addEventListener('click', () => {
                    closeMenu(true);
                    if (!checked) void movePost(node, post.id, move, folder.id);
                });
                return item;
            });
            openMenu(move, items, checkedItem);
        });
        (node.querySelector('.post-actions') || node.querySelector('.post-main') || node).append(move);
    }

    async function movePost(node, postId, button, destination) {
        if (!isCurrent()) return;
        const source = selectedFolder;
        const request = revision;
        pendingMoves.add(postId);
        button.setAttribute('aria-disabled', 'true');
        status.textContent = '';
        try {
            await api.movePost(postId, destination);
            if (!isCurrent()) return;
            postFolders.set(postId, destination);
            if (request !== revision) {
                if (selectedFolder) await showFolder(selectedFolder);
                return;
            }
            if (source && node.isConnected) {
                if (node.contains(document.activeElement)) activeTab?.focus();
                node.remove();
                if (!results.querySelector('.post, button:not([hidden])')) {
                    results.replaceChildren(element('p', t('bookmarks.folder_empty'), 'nui-empty-text'));
                }
            }
        } catch (error) {
            console.error(error);
            if (isCurrent() && request === revision) status.textContent = t('common.action_failed');
        } finally {
            pendingMoves.delete(postId);
            button.removeAttribute('aria-disabled');
        }
    }

    async function showFolder(id, restoreTabFocus) {
        const request = ++revision;
        const isSelected = () => isCurrent() && request === revision;
        selectedFolder = id;
        retry.hidden = true;
        const showingAll = id === '';
        all.hidden = !showingAll;
        manage.hidden = showingAll || id === UNFILED;
        closeMenu();
        results.hidden = showingAll;
        results.replaceChildren();
        status.textContent = '';
        selectFolderTab(restoreTabFocus);
        if (showingAll) return;
        showLoadingStatus(status);
        try {
            await appendCollectionPage({
                target: results,
                status,
                isCurrent: isSelected,
                fetchPage: params => api.posts(id, params),
                async renderPage({ posts }) {
                    const nodes = await Promise.all(posts.map(async post => {
                        const node = await renderPost(post, post.author, { userCache: getAllUsersCache(), clampHeight: true });
                        if (node) decoratePost(node, post, id);
                        return node;
                    }));
                    if (isSelected()) posts.forEach(post => postFolders.set(post.id, id));
                    return nodes.filter(Boolean);
                },
                empty: t('bookmarks.folder_empty'),
                onAppend: finalizePostSizes,
                rowsClass: 'post-list',
            });
            if (isSelected()) status.textContent = '';
        } catch (error) {
            if (isSelected()) showError(error, () => showFolder(id));
        }
    }

    function showError(error, action) {
        console.error(error);
        status.textContent = t('common.action_failed');
        retryAction = action;
        retry.hidden = false;
    }

    async function refresh(id) {
        let cursor;
        const entries = [];
        do {
            const page = await api.list({ cursor });
            if (!isCurrent()) return;
            entries.push(...page.folders);
            if (page.next_cursor && page.next_cursor === cursor) throw new Error('Repeated folder cursor');
            cursor = page.next_cursor;
        } while (cursor);
        folders = entries;
        foldersLoaded = true;
        const restoreTabFocus = tabs.contains(document.activeElement);
        renderTabs();
        await showFolder(folderTabs.has(id) ? id : '', restoreTabFocus);
    }

    async function mutate(action) {
        closeMenu(true);
        const controls = [create, manage];
        controls.forEach(control => { control.disabled = true; });
        try {
            const id = await action();
            if (id === undefined || !isCurrent()) return;
            try {
                await refresh(id);
            } catch (error) {
                if (isCurrent()) showError(error, () => refresh(id));
            }
        } finally {
            controls.forEach(control => { control.disabled = false; });
        }
    }

    bindCollectionAction(retry, status, isCurrent, async () => {
        try {
            await retryAction();
        } catch (error) {
            if (isCurrent()) showError(error, retryAction);
        }
    });
    bindCollectionAction(create, status, isCurrent, () => mutate(async () => {
        const name = (await showAppPrompt(t('bookmarks.folder_name')))?.trim();
        if (!name || !isCurrent()) return;
        await api.create(name);
        return selectedFolder;
    }));
    bindCollectionAction(rename, status, isCurrent, () => mutate(async () => {
        const selected = folders.find(folder => folder.id === selectedFolder);
        const name = (await showAppPrompt(t('bookmarks.folder_name'), selected.name))?.trim();
        if (!name || !isCurrent()) return;
        await api.update(selected.id, name);
        return selected.id;
    }));
    bindCollectionAction(remove, status, isCurrent, () => mutate(async () => {
        const id = selectedFolder;
        if (!(await showAppConfirm(t('bookmarks.delete_confirm'))) || !isCurrent()) return;
        await api.delete(id);
        for (const [postId, folder] of postFolders) {
            if (folder === id) postFolders.set(postId, UNFILED);
        }
        return '';
    }));

    renderTabs();
    selectFolderTab();
    void mutate(async () => selectedFolder);
    return decoratePost;
}
