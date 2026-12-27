import { t } from '../modules/i18n.js';
import { renderPost, finalizePostSizes } from '../modules/posts.js';
import { getAllUsersCache } from '../state.js';
import { showAppConfirm, showAppPrompt } from '../utils/helpers.js';
import { ICONS } from '../icons.js';
import '../iconsExtra.js';
import { appendCollectionPage, bindCollectionAction, collectionButton, element } from './collectionView.js';

export function mountBookmarkFolders(content, all, search, isCurrent) {
    const api = globalThis.NyaitterClientInstance.bookmarkFolders;
    const toolbar = element('div', null, 'bookmark-folder-toolbar');
    const tabs = element('div', null, 'bookmark-folder-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', t('bookmarks.folders'));
    const actions = element('div', null, 'collection-actions bookmark-folder-actions');
    const status = element('p', null, 'nui-empty-text');
    status.setAttribute('role', 'status');
    const results = element('div');
    results.hidden = true;
    toolbar.append(tabs, actions);
    content.prepend(toolbar, status);
    content.append(results);

    let folders = [];
    let revision = 0;
    const select = element('select', null, 'nui-input bookmark-folder-select');
    select.setAttribute('aria-label', t('bookmarks.folders'));
    select.hidden = true;
    const create = collectionButton('');
    create.classList.add('bookmark-folder-create');
    create.setAttribute('aria-label', t('bookmarks.create_folder'));
    create.title = t('bookmarks.create_folder');
    create.innerHTML = ICONS.plus;
    const manage = collectionButton('');
    manage.classList.add('bookmark-folder-manage');
    manage.setAttribute('aria-label', t('nav.more'));
    manage.setAttribute('aria-haspopup', 'menu');
    manage.setAttribute('aria-expanded', 'false');
    manage.innerHTML = ICONS.more;
    const menu = element('div', null, 'bookmark-folder-menu');
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    const rename = collectionButton(t('bookmarks.rename_folder'));
    const remove = collectionButton(t('bookmarks.delete_folder'));
    rename.setAttribute('role', 'menuitem');
    remove.setAttribute('role', 'menuitem');
    menu.append(rename, remove);
    const retry = collectionButton(t('common.retry'));
    const controls = [select, create, manage, rename, remove];
    actions.append(select, create, manage, menu, retry);
    retry.hidden = true;
    manage.hidden = true;

    const closeMenu = () => {
        menu.hidden = true;
        manage.setAttribute('aria-expanded', 'false');
    };
    manage.addEventListener('click', () => {
        const open = menu.hidden;
        menu.hidden = !open;
        manage.setAttribute('aria-expanded', String(open));
        if (open) rename.focus();
    });
    menu.addEventListener('click', () => closeMenu());
    let retryAction;

    function choices() {
        return [
            { id: 'unfiled', name: t('bookmarks.unfiled') },
            ...folders,
        ];
    }

    function option(id, name) {
        const option = element('option', name);
        option.value = id;
        return option;
    }

    function renderTabs() {
        const items = [{ id: '', name: t('bookmarks.all') }, ...choices()];
        tabs.replaceChildren(...items.map((folder) => {
            const tab = element('button', folder.name, 'bookmark-folder-tab');
            tab.type = 'button';
            tab.setAttribute('role', 'tab');
            tab.dataset.folderId = folder.id;
            const selected = select.value === folder.id;
            tab.setAttribute('aria-selected', String(selected));
            tab.classList.toggle('is-active', selected);
            tab.addEventListener('click', () => {
                if (select.value === folder.id) return;
                select.value = folder.id;
                void showFolder(folder.id);
            });
            if (selected) {
                queueMicrotask(() => tab.scrollIntoView({ inline: 'nearest', block: 'nearest' }));
            }
            return tab;
        }));
        queueMicrotask(() => {
            tabs.classList.toggle('is-overflowing', tabs.scrollWidth > tabs.clientWidth + 1);
        });
    }

    function decoratePost(node, post, folderId = '') {
        const move = collectionButton(t('bookmarks.move'));
        move.classList.add('bookmark-move-button');
        const tools = element('div', null, 'collection-actions bookmark-post-tools');
        const destination = element('select', null, 'nui-input');
        destination.setAttribute('aria-label', t('bookmarks.move'));
        destination.hidden = true;
        move.setAttribute('aria-expanded', 'false');
        move.addEventListener('click', () => {
            if (!destination.hidden) {
                destination.hidden = true;
                move.setAttribute('aria-expanded', 'false');
                return;
            }
            const available = choices().filter(folder => String(folder.id) !== folderId);
            const prompt = option('', t('bookmarks.move'));
            prompt.disabled = true;
            destination.replaceChildren(prompt, ...available.map(folder => option(folder.id, folder.name)));
            destination.hidden = false;
            move.setAttribute('aria-expanded', 'true');
            destination.focus();
        });
        destination.addEventListener('change', async () => {
            if (!destination.value || !isCurrent()) return;
            destination.disabled = true;
            move.disabled = true;
            status.textContent = '';
            try {
                await api.movePost(post.id, destination.value);
                if (!isCurrent() || !node.isConnected) return;
                if (folderId) node.remove();
                destination.hidden = true;
                move.setAttribute('aria-expanded', 'false');
                if (folderId && !results.querySelector('.post, button:not([hidden])')) {
                    results.replaceChildren(element('p', t('bookmarks.folder_empty'), 'nui-empty-text'));
                    tabs.querySelector('[aria-selected="true"]')?.focus();
                } else if (!folderId) move.focus();
            } catch (error) {
                console.error(error);
                if (isCurrent()) {
                    destination.value = '';
                    status.textContent = t('common.action_failed');
                }
            } finally {
                destination.disabled = false;
                move.disabled = false;
            }
        });
        move.textContent = '';
        move.setAttribute('aria-label', t('bookmarks.move'));
        move.title = t('bookmarks.move');
        move.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
        const actionsRow = node.querySelector('.post-actions');
        tools.append(destination);
        if (actionsRow) actionsRow.append(move);
        else (node.querySelector('.post-main') || node).append(move);
        (node.querySelector('.post-main') || node).append(tools);
    }

    async function showFolder(id) {
        const request = ++revision;
        const isSelected = () => isCurrent() && request === revision;
        retry.hidden = true;
        const showingAll = id === '';
        all.hidden = !showingAll;
        search?.classList.remove('hidden');
        const folderSelected = folders.some(folder => String(folder.id) === id);
        manage.hidden = !folderSelected;
        closeMenu();
        results.hidden = showingAll;
        results.replaceChildren();
        status.textContent = '';
        renderTabs();
        if (showingAll) return;
        status.textContent = t('common.loading');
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
        select.replaceChildren(option('', t('bookmarks.all')), ...choices().map(folder => option(folder.id, folder.name)));
        select.value = [...select.options].some(option => option.value === id) ? id : '';
        await showFolder(select.value);
    }

    async function mutate(action) {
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

    select.addEventListener('change', () => showFolder(select.value));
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
        return select.value;
    }));
    bindCollectionAction(rename, status, isCurrent, () => mutate(async () => {
        const selected = folders.find(folder => String(folder.id) === select.value);
        const name = (await showAppPrompt(t('bookmarks.folder_name'), selected.name))?.trim();
        if (!name || !isCurrent()) return;
        await api.update(selected.id, name);
        return String(selected.id);
    }));
    bindCollectionAction(remove, status, isCurrent, () => mutate(async () => {
        if (!(await showAppConfirm(t('bookmarks.delete_confirm'))) || !isCurrent()) return;
        await api.delete(select.value);
        return '';
    }));

    select.append(option('', t('bookmarks.all')));
    manage.hidden = true;
    renderTabs();
    void mutate(async () => '');
    return decoratePost;
}
