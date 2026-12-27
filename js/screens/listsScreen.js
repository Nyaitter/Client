import { DOM } from '../dom.js';
import { t } from '../modules/i18n.js';
import { ICONS } from '../icons.js';
import { finalizePostSizes, renderPost } from '../modules/posts.js';
import { getAllUsersCache, getCurrentUser } from '../state.js';
import { cacheUsers, getCachedUser } from '../modules/cache.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { showAppConfirm, showAppPrompt, showLoading } from '../utils/helpers.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

function emptyState(message, icon = ICONS.lists) {
    const box = el('div', 'lg-empty');
    const mark = el('div', 'lg-empty-icon');
    mark.innerHTML = icon;
    box.append(mark, el('p', null, message));
    return box;
}

function actionButton(label, className = 'lg-action-btn') {
    const button = el('button', className, label);
    button.type = 'button';
    return button;
}

function unwrapList(payload) {
    return payload?.list && typeof payload.list === 'object' ? payload.list : payload;
}

function pageItems(payload, key) {
    if (Array.isArray(payload?.[key])) return payload[key];
    if (Array.isArray(payload)) return payload;
    return [];
}

function listMemberCount(list) {
    const value = list?.member_count ?? list?.members_count ?? list?.memberCount;
    return Number.isFinite(Number(value)) ? Number(value) : null;
}

function listMeta(list) {
    const parts = [t(list.is_private ? 'lists.private' : 'lists.public')];
    const count = listMemberCount(list);
    if (count != null) parts.push(t('lists.member_count', { count }));
    return parts.join(' · ');
}

export async function showListsScreen({ id, ownerId } = {}, showScreenFn) {
    const screen = document.getElementById('lists-screen');
    const title = el('h2', 'nui-heading', t('nav.lists'));
    title.id = 'page-title';
    if (id || ownerId) {
        DOM.pageHeaderMain.innerHTML = `<div class="header-with-back-button">
            <button type="button" class="header-back-btn" aria-label="${t('nav.lists')}">${ICONS.back}</button>
            <h2 id="page-title" class="nui-heading">${t('nav.lists')}</h2>
        </div>`;
        DOM.pageHeaderMain.querySelector('.header-back-btn')?.addEventListener('click', () => {
            location.hash = '#lists';
        });
    } else {
        DOM.pageHeaderMain.replaceChildren(title);
    }
    showScreenCompat('lists-screen', showScreenFn);
    const context = getActiveScreenContext();
    const userId = getCurrentUser()?.id;
    const isCurrent = () => !context?.signal.aborted && getCurrentUser()?.id === userId;
    const api = globalThis.NyaitterClientInstance;
    const root = el('div', 'lg-screen');
    const status = el('p', 'lg-status');
    status.setAttribute('role', 'status');
    screen.replaceChildren(root);
    showLoading(false);

    const fail = (error) => {
        if (isCurrent()) status.textContent = error?.message || t('common.action_failed');
    };

    try {
        status.textContent = t('common.loading');
        root.append(status);
        if (id) await renderListDetail(root, status, api, id, isCurrent, showScreenFn);
        else await renderListIndex(root, status, api, ownerId, isCurrent, showScreenFn);
        if (isCurrent() && status.textContent === t('common.loading')) status.textContent = '';
    } catch (error) {
        fail(error);
    }
}

async function renderListIndex(root, status, api, ownerId, isCurrent, showScreenFn) {
    if (!ownerId) {
        const toolbar = el('div', 'lg-toolbar');
        const create = actionButton(t('lists.create'), 'lg-action-btn is-primary');
        create.addEventListener('click', async () => {
            const name = (await showAppPrompt(t('lists.name'), ''))?.trim();
            if (!name) return;
            try {
                await api.lists.create({ name, isPrivate: true });
                if (isCurrent()) await showListsScreen({}, showScreenFn);
            } catch (error) {
                status.textContent = error?.message || t('common.action_failed');
            }
        });
        toolbar.append(create);
        root.append(toolbar);

        const search = el('form', 'lg-search-field');
        search.setAttribute('role', 'search');
        const mark = el('span', 'lg-search-icon');
        mark.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>';
        mark.setAttribute('aria-hidden', 'true');
        const input = el('input');
        input.type = 'search';
        input.placeholder = t('lists.search_placeholder');
        input.setAttribute('aria-label', t('lists.search_placeholder'));
        search.append(mark, input);
        const results = el('div', 'lg-user-results');
        search.addEventListener('submit', (event) => event.preventDefault());
        input.addEventListener('keydown', async (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            const query = input.value.trim();
            results.replaceChildren();
            if (!query) return;
            try {
                const { users } = await api.users.search({ query, limit: 15 });
                if (!isCurrent()) return;
                if (!users?.length) results.append(emptyState(t('lists.search_empty')));
                for (const user of users || []) {
                    const card = el('a', 'lg-list-card');
                    card.href = '#lists/user/' + user.id;
                    const icon = el('div', 'lg-list-card-icon');
                    icon.innerHTML = ICONS.profile;
                    const copy = el('div', 'lg-list-card-copy');
                    copy.append(
                        el('div', 'lg-list-card-title', user.name || user.handle_id || ('#' + user.id)),
                        el('div', 'lg-list-card-meta', user.handle_id ? '@' + user.handle_id : ''),
                    );
                    card.append(icon, copy);
                    results.append(card);
                }
            } catch (error) {
                status.textContent = error?.message || t('common.action_failed');
            }
        });
        root.append(search, results);
    }

    const columns = el('div', ownerId ? 'lg-list-stack' : 'lg-lists-columns');
    const mineWrap = el('div', 'lg-list-stack');
    const mine = el('div', 'lg-list-stack');
    mineWrap.append(el('h3', 'lg-section-title', ownerId ? t('nav.lists') : t('lists.mine')), mine);
    columns.append(mineWrap);
    root.append(columns);
    await appendLists(mine, (page) => api.lists.list({ ...page, ownerId }), t('lists.empty'), isCurrent);

    if (!ownerId && isCurrent()) {
        const subsWrap = el('div', 'lg-list-stack');
        const subs = el('div', 'lg-list-stack');
        subsWrap.append(el('h3', 'lg-section-title', t('lists.subscriptions')), subs);
        columns.append(subsWrap);
        await appendLists(subs, (page) => api.lists.subscriptions(page), t('lists.empty_subscriptions'), isCurrent);
    }
}

async function appendLists(target, fetchPage, emptyText, isCurrent) {
    let cursor;
    const render = async () => {
        const page = await fetchPage({ cursor });
        if (!isCurrent()) return;
        const lists = pageItems(page, 'lists');
        for (const list of lists) target.append(listCard(list));
        cursor = page.next_cursor;
        if (!cursor && !target.querySelector('.lg-list-card')) target.append(emptyState(emptyText));
    };
    await render();
    if (cursor) {
        const more = actionButton(t('nav.more'));
        more.addEventListener('click', async () => {
            more.disabled = true;
            await render();
            more.hidden = !cursor;
            more.disabled = false;
        });
        target.append(more);
    }
}

function listCard(list) {
    const card = el('a', 'lg-list-card');
    card.href = '#lists/' + encodeURIComponent(list.id);
    const icon = el('div', 'lg-list-card-icon');
    icon.innerHTML = ICONS.lists;
    const copy = el('div', 'lg-list-card-copy');
    copy.append(
        el('div', 'lg-list-card-title', list.name || t('nav.lists')),
        el('div', 'lg-list-card-meta', listMeta(list)),
    );
    if (list.description) copy.append(el('div', 'lg-list-card-desc', list.description));
    card.append(icon, copy);
    return card;
}

async function renderListDetail(root, status, api, id, isCurrent, showScreenFn) {
    const list = unwrapList(await api.lists.get(id));
    if (!isCurrent()) return;
    const heading = el('div', 'lg-glass-card');
    heading.style.padding = '16px';
    heading.append(
        el('div', 'lg-list-card-title', list.name || t('nav.lists')),
        el('div', 'lg-list-card-meta', listMeta(list)),
    );
    if (list.description) heading.append(el('div', 'lg-list-card-desc', list.description));
    root.append(heading);

    const toolbar = el('div', 'lg-toolbar');
    const owned = Number(list.owner_id) === Number(getCurrentUser()?.id);
    const reload = () => showListsScreen({ id }, showScreenFn);
    if (owned) {
        const rename = actionButton(t('lists.rename'));
        rename.addEventListener('click', async () => {
            const name = (await showAppPrompt(t('lists.name'), list.name || ''))?.trim();
            if (!name) return;
            await api.lists.update(id, { name });
            if (isCurrent()) await reload();
        });
        const privacy = actionButton(t(list.is_private ? 'lists.make_public' : 'lists.make_private'));
        privacy.addEventListener('click', async () => {
            await api.lists.update(id, { isPrivate: !list.is_private });
            if (isCurrent()) await reload();
        });
        const remove = actionButton(t('post.delete'));
        remove.addEventListener('click', async () => {
            if (!(await showAppConfirm(t('lists.delete_confirm')))) return;
            await api.lists.delete(id);
            if (isCurrent()) location.hash = '#lists';
        });
        toolbar.append(rename, privacy, remove);
    } else {
        const sub = actionButton(t(list.subscribed ? 'lists.unsubscribe' : 'lists.subscribe'), 'lg-action-btn is-primary');
        sub.addEventListener('click', async () => {
            await (list.subscribed ? api.lists.unsubscribe(id) : api.lists.subscribe(id));
            if (isCurrent()) await reload();
        });
        toolbar.append(sub);
    }
    root.append(toolbar);

    const members = el('div', 'lg-glass-card');
    members.style.padding = '8px';
    root.append(el('h3', 'lg-section-title', t('lists.members')), members);
    if (owned) {
        const add = actionButton(t('lists.add_member'), 'lg-action-btn is-primary');
        add.addEventListener('click', async () => {
            const query = (await showAppPrompt(t('nav.search_placeholder'), ''))?.trim();
            if (!query) return;
            const { users } = await api.users.search({ query, limit: 15 });
            if (!isCurrent()) return;
            members.querySelector('.lg-user-results')?.remove();
            const results = el('div', 'lg-user-results');
            if (!users?.length) results.append(emptyState(t('lists.search_empty')));
            for (const user of users || []) {
                const row = el('div', 'lg-member-row');
                row.append(el('span', null, user.name || user.handle_id || ('#' + user.id)));
                const pick = actionButton(t('lists.add_member'));
                pick.addEventListener('click', async () => {
                    await api.lists.addMember(id, user.id);
                    if (isCurrent()) await reload();
                });
                row.append(pick);
                results.append(row);
            }
            members.prepend(results);
        });
        members.append(add);
    }
    const memberPage = await api.lists.members(id, {});
    const memberIds = pageItems(memberPage, 'member_ids');
    if (memberIds.length) {
        const missing = memberIds.filter((memberId) => !getCachedUser(memberId));
        if (missing.length) {
            const batch = await api.users.getBatch(missing).catch(() => null);
            if (Array.isArray(batch?.users)) cacheUsers(batch.users);
        }
    }
    if (!memberIds.length) members.append(emptyState(t('lists.members_empty'), ICONS.profile));
    for (const memberId of memberIds) {
        const row = el('div', 'lg-member-row');
        const user = getCachedUser(memberId);
        const link = el('a', null, user?.name || user?.handle_id || ('#' + memberId));
        link.href = '#profile/' + memberId;
        row.append(link);
        if (owned) {
            const remove = actionButton(t('lists.remove_member'));
            remove.addEventListener('click', async () => {
                await api.lists.removeMember(id, memberId);
                if (isCurrent()) await reload();
            });
            row.append(remove);
        }
        members.append(row);
    }

    const posts = el('div', 'lg-post-list');
    root.append(posts);
    const timeline = await api.lists.timeline(id, {});
    const items = pageItems(timeline, 'posts');
    if (!items.length) posts.append(emptyState(t('lists.empty_posts')));
    for (const post of items) {
        const node = await renderPost(post, post.author, { userCache: getAllUsersCache(), clampHeight: true });
        if (node) posts.append(node);
    }
    finalizePostSizes(posts);
}
