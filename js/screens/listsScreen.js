import { t } from '../modules/i18n.js';
import { renderPost, finalizePostSizes } from '../modules/posts.js';
import { cacheUser, getCachedUser } from '../modules/cache.js';
import { getAllUsersCache } from '../state.js';
import { showAppConfirm, showAppPrompt } from '../utils/helpers.js';
import { ICONS } from '../icons.js';
import { appendCollectionPage, element, openCollectionScreen } from './collectionView.js';

function link(label, href) {
    const node = element('a', label);
    node.href = href;
    return node;
}

function backLink(label, href) {
    const node = element('a');
    node.href = href;
    node.className = 'collection-back-link';
    const icon = element('span', null, 'collection-back-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = ICONS.back;
    node.append(icon, element('span', label));
    return node;
}

export async function showListsScreen({ id, ownerId }, showScreenFn, { membersOpen = false } = {}) {
    const view = openCollectionScreen('lists', t('nav.lists'), showScreenFn);
    if (!view) return;
    const { actions, status, body, button, isCurrent, userId } = view;
    const { lists, users } = globalThis.NyaitterClientInstance;
    const reload = (membersOpen = false) => isCurrent() && showListsScreen({ id, ownerId }, null, { membersOpen });

    if (id || ownerId) actions.append(backLink(t('nav.lists'), '#lists'));

    async function editName(oldName, save) {
        const name = (await showAppPrompt(t('lists.name'), oldName))?.trim();
        if (!name || !isCurrent()) return;
        await save(name);
        await reload();
    }

    async function searchUsers(target, render) {
        const query = (await showAppPrompt(t('lists.search_placeholder')))?.trim();
        if (!query || !isCurrent()) return;
        const { users: matches } = await users.search({ query, limit: 15 });
        if (!isCurrent()) return;
        target.replaceChildren(...matches.map(render));
        if (!matches.length) target.append(element('p', t('lists.search_empty'), 'nui-empty-text'));
    }

    function page(target, empty, fetchPage, renderPage, onAppend) {
        return appendCollectionPage({ target, status, isCurrent, fetchPage, renderPage, empty, onAppend, rowsClass: onAppend ? 'post-list' : null });
    }

    function renderLists({ lists }) {
        return lists.map(list => {
            const url = '#lists/' + encodeURIComponent(list.id);
            const row = link('', url);
            row.className = 'collection-row collection-row-link';
            row.setAttribute('aria-label', list.name);
            const icon = element('span', null, 'collection-row-icon');
            icon.innerHTML = ICONS.lists;
            icon.setAttribute('aria-hidden', 'true');
            const copy = element('div', null, 'collection-row-copy');
            const title = element('span', list.name, 'collection-row-title');
            const meta = element('p', null, 'collection-row-meta');
            const privacy = t(list.is_private ? 'lists.private' : 'lists.public');
            meta.textContent = list.member_count == null
                ? privacy
                : `${privacy} · ${t('lists.members')} ${list.member_count}`;
            copy.append(title, meta);
            if (list.description) copy.append(element('p', list.description, 'collection-row-desc'));
            const chevron = element('span', null, 'collection-row-chevron');
            chevron.setAttribute('aria-hidden', 'true');
            row.append(icon, copy, chevron);
            return row;
        });
    }

    status.textContent = t('common.loading');
    try {
        if (!id) {
            if (!ownerId) {
                const found = element('div', null, 'collection-actions');
                body.append(found, element('h3', t('lists.mine')));
                const create = button(actions, t('lists.create'), () => editName('', name => lists.create({ name, isPrivate: true })));
                create.classList.remove('nui-button-secondary');
                create.classList.add('nui-button');
                const find = button(actions, t('lists.find'), () => searchUsers(found, user =>
                    link(user.name || user.handle_id, '#lists/user/' + user.id)));
                find.classList.add('collection-secondary-action');
            }
            await page(body, t('lists.empty'), params => lists.list({ ...params, ownerId }), renderLists);
            if (!ownerId && isCurrent()) {
                body.append(element('h3', t('lists.subscriptions')));
                await page(body, t('lists.empty_subscriptions'), params => lists.subscriptions(params), renderLists);
            }
        } else {
            const list = await lists.get(id);
            if (!isCurrent()) return;
            body.append(element('h3', list.name));
            body.append(element('p', t(list.is_private ? 'lists.private' : 'lists.public')));
            const owned = Number(list.owner_id) === Number(userId);
            if (owned) {
                button(actions, t('lists.rename'), () => editName(list.name, name => lists.update(id, { name })));
                button(actions, t(list.is_private ? 'lists.make_public' : 'lists.make_private'), async () => {
                    await lists.update(id, { isPrivate: !list.is_private });
                    await reload();
                });
                button(actions, t('post.delete'), async () => {
                    if (!(await showAppConfirm(t('lists.delete_confirm'))) || !isCurrent()) return;
                    await lists.delete(id);
                    if (isCurrent()) location.hash = '#lists';
                });
            } else {
                button(actions, t(list.subscribed ? 'lists.unsubscribe' : 'lists.subscribe'), async () => {
                    await (list.subscribed ? lists.unsubscribe(id) : lists.subscribe(id));
                    await reload();
                });
            }

            const members = element('details');
            members.open = membersOpen;
            members.append(element('summary', t('lists.members')));
            body.append(members);
            if (owned) {
                const found = element('div', null, 'collection-actions');
                button(members, t('lists.add_member'), () => searchUsers(found, user => {
                    const row = element('span');
                    button(row, user.name || user.handle_id, async () => {
                        await lists.addMember(id, user.id);
                        await reload(true);
                    });
                    return row;
                }));
                members.append(found);
            }
            const timeline = element('div');
            body.append(timeline);
            await Promise.all([
                page(members, t('lists.members_empty'), params => lists.members(id, params), async ({ member_ids }) => {
                    const unknown = member_ids.filter(memberId => !getCachedUser(memberId));
                    if (unknown.length) {
                        const { users: found } = await users.getBatch(unknown);
                        if (!isCurrent()) return [];
                        found.forEach(user => cacheUser(user));
                    }
                    return member_ids.map(memberId => {
                        const user = getCachedUser(memberId);
                        const row = element('div', null, 'nui-list-item collection-actions collection-member-row');
                        const memberLink = link(user?.name || t('nav.profile'), '#profile/' + memberId);
                        memberLink.className = 'collection-member-name';
                        row.append(memberLink);
                        if (owned) button(row, t('lists.remove_member'), async () => {
                            await lists.removeMember(id, memberId);
                            await reload(true);
                        });
                        return row;
                    });
                }),
                page(timeline, t('lists.empty_posts'), params => lists.timeline(id, params), async ({ posts }) => {
                    return (await Promise.all(posts.map(post => renderPost(post, post.author, {
                        userCache: getAllUsersCache(), clampHeight: true,
                    })))).filter(Boolean);
                }, finalizePostSizes),
            ]);
        }
        if (isCurrent()) status.textContent = '';
    } catch (error) {
        console.error(error);
        if (isCurrent()) status.textContent = t('common.action_failed');
    }
}
