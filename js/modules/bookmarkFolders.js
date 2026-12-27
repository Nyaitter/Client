import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import { finalizePostSizes, renderPost } from './posts.js';
import { getAllUsersCache } from '../state.js';
import { showAppConfirm, showAppPrompt } from '../utils/helpers.js';
import { positionElementRelativeToAnchor } from '../utils/anchorPosition.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

function pageItems(payload, key) {
    if (Array.isArray(payload?.[key])) return payload[key];
    if (Array.isArray(payload)) return payload;
    return [];
}

export async function mountBookmarkFolders(content, { isCurrent, reloadAll }) {
    const api = globalThis.NyaitterClientInstance?.bookmarkFolders;
    if (!api || !content) return { active: false };

    const wrap = el('div', 'lg-screen lg-folder-panel');
    const strip = el('div', 'lg-folder-strip');
    strip.setAttribute('role', 'tablist');
    strip.setAttribute('aria-label', t('bookmarks.folders'));
    const pills = el('div', 'lg-folder-pills');
    const actions = el('div', 'lg-folder-actions');
    strip.append(pills);
    const status = el('p', 'lg-status');
    const folderBody = el('div', 'lg-post-list');
    wrap.append(strip, actions, status, folderBody);
    content.prepend(wrap);

    let folders = [];
    let active = 'all';
    let manageMenu = null;

    const closeManageMenu = () => {
        manageMenu?.remove();
        manageMenu = null;
        actions.querySelector('.lg-folder-manage-btn')?.setAttribute('aria-expanded', 'false');
    };

    const openManageMenu = (anchor) => {
        closeManageMenu();
        const menu = el('div', 'lg-folder-manage-menu');
        menu.setAttribute('role', 'menu');
        const rename = el('button', null, t('bookmarks.rename_folder'));
        rename.type = 'button';
        rename.setAttribute('role', 'menuitem');
        rename.addEventListener('click', async () => {
            closeManageMenu();
            const folder = folders.find((entry) => String(entry.id) === active);
            const name = (await showAppPrompt(t('bookmarks.folder_name'), folder?.name || ''))?.trim();
            if (!name) return;
            await api.update(active, name);
            await refreshFolders();
        });
        const remove = el('button', 'is-danger', t('bookmarks.delete_folder'));
        remove.type = 'button';
        remove.setAttribute('role', 'menuitem');
        remove.addEventListener('click', async () => {
            closeManageMenu();
            if (!(await showAppConfirm(t('bookmarks.delete_confirm')))) return;
            await api.delete(active);
            active = 'all';
            await refreshFolders();
        });
        menu.append(rename, remove);
        document.body.append(menu);
        manageMenu = menu;
        anchor.setAttribute('aria-expanded', 'true');
        positionElementRelativeToAnchor(menu, anchor, { placement: 'bottom-end', gap: 8, useFixed: true });
    };

    const paintStrip = () => {
        closeManageMenu();
        pills.replaceChildren();
        actions.replaceChildren();
        const addPill = (id, label) => {
            const pill = el('button', 'lg-pill' + (active === id ? ' is-active' : ''), label);
            pill.type = 'button';
            pill.setAttribute('role', 'tab');
            pill.setAttribute('aria-selected', String(active === id));
            pill.addEventListener('click', () => {
                active = id;
                void showActive();
            });
            pills.append(pill);
        };
        const revealActive = () => {
            const current = pills.querySelector('.is-active');
            if (!current) return;
            const left = current.offsetLeft;
            const right = left + current.offsetWidth;
            if (left < pills.scrollLeft) pills.scrollLeft = Math.max(0, left - 8);
            else if (right > pills.scrollLeft + pills.clientWidth) pills.scrollLeft = right - pills.clientWidth + 8;
            pills.classList.toggle('is-scrollable', pills.scrollWidth > pills.clientWidth + 1);
        };
        addPill('all', t('bookmarks.all'));
        addPill('unfiled', t('bookmarks.unfiled'));
        for (const folder of folders) addPill(String(folder.id), folder.name);

        const create = el('button', 'lg-pill lg-folder-create');
        create.type = 'button';
        create.title = t('bookmarks.create_folder');
        create.setAttribute('aria-label', t('bookmarks.create_folder'));
        create.innerHTML = `${ICONS.folder}<span>${t('bookmarks.create_folder')}</span>`;
        create.addEventListener('click', async () => {
            const name = (await showAppPrompt(t('bookmarks.folder_name'), ''))?.trim();
            if (!name) return;
            try {
                await api.create(name);
                await refreshFolders();
            } catch (error) {
                status.textContent = error?.message || t('common.action_failed');
            }
        });
        actions.append(create);

        if (active !== 'all' && active !== 'unfiled') {
            const manage = el('button', 'lg-pill lg-folder-manage-btn');
            manage.type = 'button';
            manage.title = t('bookmarks.manage');
            manage.setAttribute('aria-label', t('bookmarks.manage'));
            manage.setAttribute('aria-haspopup', 'menu');
            manage.setAttribute('aria-expanded', 'false');
            manage.innerHTML = `${ICONS.settings}<span>${t('bookmarks.manage')}</span>`;
            manage.addEventListener('click', (event) => {
                event.stopPropagation();
                if (manageMenu) closeManageMenu();
                else openManageMenu(manage);
            });
            actions.append(manage);
        }
        requestAnimationFrame(revealActive);
    };

    const refreshFolders = async () => {
        const page = await api.list({});
        folders = pageItems(page, 'folders');
        paintStrip();
        await showActive();
    };

    const showActive = async () => {
        paintStrip();
        const showingAll = active === 'all';
        content.querySelectorAll(':scope > :not(.lg-screen)').forEach((node) => {
            node.hidden = !showingAll;
        });
        folderBody.hidden = showingAll;
        folderBody.replaceChildren();
        status.textContent = '';
        if (showingAll) {
            await reloadAll?.();
            return;
        }
        status.textContent = t('common.loading');
        try {
            const page = await api.posts(active, {});
            if (!isCurrent()) return;
            const posts = pageItems(page, 'posts');
            if (!posts.length) {
                const empty = el('div', 'lg-empty');
                const mark = el('div', 'lg-empty-icon');
                mark.innerHTML = ICONS.folder;
                empty.append(mark, el('p', null, t('bookmarks.folder_empty')));
                folderBody.append(empty);
            }
            for (const post of posts) {
                const item = el('div', 'lg-folder-post');
                const rendered = await renderPost(post, post.author, { userCache: getAllUsersCache(), clampHeight: true });
                if (rendered) item.append(rendered);
                const host = rendered?.querySelector('.post-main') || item;
                const tools = el('div', 'bookmark-post-tools');
                const move = el('button', 'lg-pill bookmark-move-btn', t('bookmarks.move'));
                move.type = 'button';
                move.addEventListener('click', () => {
                    const open = tools.querySelector('.bookmark-move-menu');
                    tools.querySelector('.bookmark-move-menu')?.remove();
                    if (open) return;
                    const menu = el('div', 'bookmark-move-menu');
                    const destinations = [
                        ...(active !== 'unfiled' ? [{ id: 'unfiled', name: t('bookmarks.unfiled') }] : []),
                        ...folders.filter((folder) => String(folder.id) !== active),
                    ];
                    for (const dest of destinations) {
                        const button = el('button', null, dest.name);
                        button.type = 'button';
                        button.addEventListener('click', async () => {
                            await api.movePost(post.id, dest.id);
                            item.remove();
                        });
                        menu.append(button);
                    }
                    tools.append(menu);
                });
                tools.append(move);
                host.append(tools);
                folderBody.append(item);
            }
            finalizePostSizes(folderBody);
            status.textContent = '';
        } catch (error) {
            if (isCurrent()) status.textContent = error?.message || t('common.action_failed');
        }
    };

    document.addEventListener('pointerdown', (event) => {
        if (!manageMenu) return;
        if (manageMenu.contains(event.target) || event.target.closest?.('.lg-folder-manage-btn')) return;
        closeManageMenu();
    });
    window.addEventListener('resize', closeManageMenu, { passive: true });

    try {
        await refreshFolders();
    } catch (error) {
        status.textContent = error?.message || t('common.action_failed');
        paintStrip();
    }
    return { active: true };
}
