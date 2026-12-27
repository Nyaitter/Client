import { DOM } from '../dom.js';
import { t } from '../modules/i18n.js';
import { finalizePostSizes, renderPost } from '../modules/posts.js';
import { getAllUsersCache, getCurrentUser } from '../state.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { showAppConfirm, showAppPrompt, showLoading } from '../utils/helpers.js';

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function link(label, href) {
    const node = element('a', label, 'nui-button-secondary');
    node.href = href;
    return node;
}

function openScreen(type, showScreenFn) {
    const screen = document.getElementById(type + '-screen');
    const title = element('h2', t('wave2.' + type), 'nui-heading');
    title.id = 'page-title';
    DOM.pageHeaderMain.replaceChildren(title);
    showScreenCompat(screen.id, showScreenFn);
    const context = getActiveScreenContext();
    const userId = getCurrentUser()?.id;
    const isCurrent = () => !context?.signal.aborted && getCurrentUser()?.id === userId;
    const actions = element('div', null, 'collection-actions');
    const status = element('p', null, 'nui-empty-text');
    status.setAttribute('role', 'status');
    const body = element('div');
    screen.replaceChildren(actions, status, body);
    showLoading(false);

    function button(target, label, run) {
        const control = element('button', label, 'nui-button-secondary');
        control.type = 'button';
        control.addEventListener('click', async () => {
            control.disabled = true;
            status.textContent = '';
            try {
                await run();
            } catch (error) {
                if (isCurrent()) status.textContent = error.message || t('wave2.failed');
            } finally {
                control.disabled = false;
            }
        });
        target.append(control);
        return control;
    }

    async function load(run) {
        status.textContent = t('common.loading');
        try {
            await run();
            if (isCurrent()) status.textContent = '';
        } catch (error) {
            if (isCurrent()) status.textContent = error.message || t('wave2.failed');
        }
    }

    return { actions, body, button, load, isCurrent, userId };
}

async function appendPage(view, target, fetchPage, key, render, empty = true) {
    if (!view.isCurrent()) return;
    const rows = element('div', null, 'nui-list');
    const footer = element('div', null, 'collection-actions');
    target.append(rows, footer);
    let cursor;
    async function next() {
        const page = await fetchPage({ cursor });
        const fragment = document.createDocumentFragment();
        for (const item of page[key]) {
            const node = await render(item);
            if (node) fragment.append(node);
        }
        if (!view.isCurrent() || !rows.isConnected) return;
        rows.append(fragment);
        if (key === 'posts') finalizePostSizes(rows);
        cursor = page.next_cursor;
        more.hidden = !cursor;
        if (empty && !cursor && !rows.childElementCount) {
            rows.append(element('p', t('wave2.empty'), 'nui-empty-text'));
        }
    }
    const more = view.button(footer, t('wave2.more'), next);
    more.hidden = true;
    await next();
}

function row(label, href) {
    const node = element('div', null, 'nui-list-item collection-actions');
    node.append(href ? link(label, href) : element('span', label));
    return node;
}

function refresh(view, show) {
    if (view.isCurrent()) return show();
}

async function editName(oldName, save) {
    const name = (await showAppPrompt(t('wave2.name'), oldName))?.trim();
    if (name) await save(name);
}

async function renderCollectionPost(post) {
    return renderPost(post, post.author, { userCache: getAllUsersCache(), clampHeight: true });
}

export async function showListsScreen({ id, ownerId }, showScreenFn) {
    const view = openScreen('lists', showScreenFn);
    const api = globalThis.NyaitterClientInstance;
    const reload = () => refresh(view, () => showListsScreen({ id, ownerId }, showScreenFn));
    if (id || ownerId) view.actions.append(link(t('wave2.lists'), '#lists'));

    await view.load(async () => {
        if (!id) {
            if (!ownerId) {
                view.button(view.actions, t('wave2.create'), () => editName('', async name => {
                    await api.lists.create({ name, isPrivate: true });
                    await reload();
                }));
                view.button(view.actions, t('wave2.find_lists'), async () => {
                    const query = (await showAppPrompt(t('nav.search_placeholder')))?.trim();
                    if (!query) return;
                    const { users } = await api.users.search({ query, limit: 15 });
                    if (!view.isCurrent()) return;
                    const results = element('div', null, 'nui-list');
                    view.body.querySelector('.collection-user-results')?.remove();
                    results.classList.add('collection-user-results');
                    view.body.prepend(results);
                    for (const user of users) {
                        results.append(row(user.name || user.handle_id, '#lists/user/' + user.id));
                    }
                    if (!users.length) results.append(element('p', t('wave2.empty'), 'nui-empty-text'));
                });
            }
            const renderList = list => row(list.name, '#lists/' + encodeURIComponent(list.id));
            await appendPage(view, view.body, page => api.lists.list({ ...page, ownerId }), 'lists', renderList);
            if (!ownerId && view.isCurrent()) {
                view.body.append(element('h3', t('wave2.subscriptions')));
                await appendPage(view, view.body, page => api.lists.subscriptions(page), 'lists', renderList);
            }
            return;
        }

        const list = await api.lists.get(id);
        if (!view.isCurrent()) return;
        view.body.append(element('h3', list.name));
        const owned = Number(list.owner_id) === Number(view.userId);
        if (owned) {
            view.button(view.actions, t('post.edit'), () => editName(list.name, async name => {
                await api.lists.update(id, { name });
                await reload();
            }));
            view.button(view.actions, t(list.is_private ? 'wave2.make_public' : 'wave2.make_private'), async () => {
                await api.lists.update(id, { isPrivate: !list.is_private });
                await reload();
            });
            view.button(view.actions, t('post.delete'), async () => {
                if (!(await showAppConfirm(t('wave2.delete_confirm')))) return;
                await api.lists.delete(id);
                if (view.isCurrent()) location.hash = '#lists';
            });
        } else {
            view.button(view.actions, t(list.subscribed ? 'wave2.unsubscribe' : 'wave2.subscribe'), async () => {
                await (list.subscribed ? api.lists.unsubscribe(id) : api.lists.subscribe(id));
                await reload();
            });
        }

        const members = element('details');
        members.append(element('summary', t('wave2.members')));
        view.body.append(members);
        if (owned) {
            view.button(members, t('wave2.add_member'), async () => {
                const query = (await showAppPrompt(t('nav.search_placeholder')))?.trim();
                if (!query) return;
                const { users } = await api.users.search({ query, limit: 15 });
                if (!view.isCurrent()) return;
                const results = element('div', null, 'collection-actions');
                members.querySelector('.collection-user-results')?.remove();
                results.classList.add('collection-user-results');
                members.append(results);
                for (const user of users) {
                    view.button(results, user.name || user.handle_id, async () => {
                        await api.lists.addMember(id, user.id);
                        await reload();
                    });
                }
                if (!users.length) results.append(element('p', t('wave2.empty'), 'nui-empty-text'));
            });
        }
        await appendPage(view, members, page => api.lists.members(id, page), 'member_ids', memberId => {
            const member = row('#' + memberId, '#profile/' + memberId);
            if (owned) view.button(member, t('wave2.remove_member'), async () => {
                await api.lists.removeMember(id, memberId);
                await reload();
            });
            return member;
        });
        await appendPage(view, view.body, page => api.lists.timeline(id, page), 'posts', renderCollectionPost);
    });
}

export async function showBookmarkFoldersScreen({ id }, showScreenFn) {
    const view = openScreen('bookmark-folders', showScreenFn);
    const api = globalThis.NyaitterClientInstance.bookmarkFolders;
    const reload = () => refresh(view, () => showBookmarkFoldersScreen({ id }, showScreenFn));
    view.actions.append(link(t('nav.stars'), '#stars'));
    if (id) view.actions.append(link(t('wave2.bookmark-folders'), '#bookmark-folders'));

    await view.load(async () => {
        if (!id) {
            view.button(view.actions, t('wave2.create'), () => editName('', async name => {
                await api.create(name);
                await reload();
            }));
            view.body.append(row(t('wave2.unfiled'), '#bookmark-folders/unfiled'));
            await appendPage(view, view.body, page => api.list(page), 'folders',
                folder => row(folder.name, '#bookmark-folders/' + encodeURIComponent(folder.id)), false);
            return;
        }
        if (id !== 'unfiled') {
            view.button(view.actions, t('post.edit'), () => editName('', async name => {
                await api.update(id, name);
                await reload();
            }));
            view.button(view.actions, t('post.delete'), async () => {
                if (!(await showAppConfirm(t('wave2.delete_confirm')))) return;
                await api.delete(id);
                if (view.isCurrent()) location.hash = '#bookmark-folders';
            });
        }
        await appendPage(view, view.body, page => api.posts(id, page), 'posts', async post => {
            const item = element('div');
            const rendered = await renderCollectionPost(post);
            if (rendered) item.append(rendered);
            view.button(item, t('wave2.move'), async () => {
                const old = item.querySelector('.collection-destinations');
                if (old) {
                    old.remove();
                    return;
                }
                const destinations = element('div', null, 'collection-destinations');
                item.append(destinations);
                function destination(name, folderId) {
                    const entry = element('div', null, 'nui-list-item collection-actions');
                    view.button(entry, name, async () => {
                        await api.movePost(post.id, folderId);
                        item.remove();
                    });
                    return entry;
                }
                if (id !== 'unfiled') destinations.append(destination(t('wave2.unfiled'), 'unfiled'));
                await appendPage(view, destinations, page => api.list(page), 'folders',
                    folder => folder.id === id ? null : destination(folder.name, folder.id), false);
            });
            return item;
        });
    });
}

export async function showAnalyticsScreen(_, showScreenFn) {
    const view = openScreen('analytics', showScreenFn);
    const api = globalThis.NyaitterClientInstance.analytics;
    const keys = ['posts', 'impressions', 'likes', 'reposts', 'replies', 'bookmarks',
        'engagements', 'engagement_rate', 'followers', 'follower_change'];
    const format = (key, value) => value == null ? '—' : key === 'engagement_rate'
        ? new Intl.NumberFormat(document.documentElement.lang, { style: 'percent', maximumFractionDigits: 2 }).format(value)
        : value.toLocaleString(document.documentElement.lang);
    const renderMetrics = (data) => {
        const list = element('dl', null, 'collection-metrics');
        for (const key of keys) {
            if (Object.hasOwn(data, key)) list.append(element('dt', t('wave2.metric.' + key)), element('dd', format(key, data[key])));
        }
        return list;
    };
    const period = element('select');
    period.setAttribute('aria-label', t('wave2.period'));
    for (const days of [28, 7]) {
        const option = element('option', t('wave2.days', { days }));
        option.value = days;
        period.append(option);
    }
    view.actions.append(period);
    let request = 0;
    const load = () => view.load(async () => {
        const revision = ++request;
        period.disabled = true;
        try {
            const data = await api.overview({ days: Number(period.value) });
            if (!view.isCurrent() || revision !== request) return;
            const dayList = element('div', null, 'nui-list');
            for (const day of [...data.daily].reverse()) {
                const entry = element('details', null, 'nui-list-item');
                entry.append(element('summary', day.date), renderMetrics(day));
                dayList.append(entry);
            }
            const top = element('div', null, 'nui-list');
            for (const post of data.top_posts) {
                const entry = row('#' + post.post_id, '#post/' + post.post_id);
                entry.append(renderMetrics(post));
                top.append(entry);
            }
            view.body.replaceChildren(renderMetrics(data.totals), element('h3', t('wave2.daily')), dayList,
                element('h3', t('wave2.top_posts')), top);
        } finally {
            if (revision === request) period.disabled = false;
        }
    });
    period.addEventListener('change', load);
    await load();
}
