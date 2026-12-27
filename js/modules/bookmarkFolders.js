import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import { finalizePostSizes, renderPost } from './posts.js';
import { getAllUsersCache } from '../state.js';
import { showAppConfirm, showAppPrompt } from '../utils/helpers.js';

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
    strip.append(pills);
    const status = el('p', 'lg-status');
    const folderBody = el('div', 'lg-post-list');
    wrap.append(strip, status, folderBody);
    content.prepend(wrap);

    let folders = [];
    let active = 'all';

    const paintStrip = () => {
        pills.replaceChildren();
        wrap.querySelector('.lg-folder-manage')?.remove();
        strip.querySelector('.lg-folder-create')?.remove();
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
        addPill('all', t('bookmarks.all'));
        addPill('unfiled', t('bookmarks.unfiled'));
        for (const folder of folders) addPill(String(folder.id), folder.name);
        const create = el('button', 'lg-action-btn lg-folder-create');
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
        strip.append(create);
        if (active !== 'all' && active !== 'unfiled') {
            const manage = el('div', 'lg-folder-manage');
            const rename = el('button', 'lg-pill', t('bookmarks.rename_folder'));
            rename.type = 'button';
            rename.addEventListener('click', async () => {
                const folder = folders.find((entry) => String(entry.id) === active);
                const name = (await showAppPrompt(t('bookmarks.folder_name'), folder?.name || ''))?.trim();
                if (!name) return;
                await api.update(active, name);
                await refreshFolders();
            });
            const remove = el('button', 'lg-pill', t('bookmarks.delete_folder'));
            remove.type = 'button';
            remove.addEventListener('click', async () => {
                if (!(await showAppConfirm(t('bookmarks.delete_confirm')))) return;
                await api.delete(active);
                active = 'all';
                await refreshFolders();
            });
            manage.append(rename, remove);
            wrap.insertBefore(manage, status);
        }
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
                const tools = el('div', 'bookmark-post-tools');
                const move = el('button', 'lg-pill', t('bookmarks.move'));
                move.type = 'button';
                move.addEventListener('click', async () => {
                    item.querySelector('.bookmark-move-menu')?.remove();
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
                    item.append(menu);
                });
                tools.append(move);
                item.append(tools);
                folderBody.append(item);
            }
            finalizePostSizes(folderBody);
            status.textContent = '';
        } catch (error) {
            if (isCurrent()) status.textContent = error?.message || t('common.action_failed');
        }
    };

    try {
        await refreshFolders();
    } catch (error) {
        status.textContent = error?.message || t('common.action_failed');
        paintStrip();
    }
    return { active: true };
}
