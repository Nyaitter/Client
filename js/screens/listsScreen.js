import { t } from '../modules/i18n.js';
import { loadStylesheets } from '../modules/stylesheets.js';
import { renderPost, finalizePostSizes } from '../modules/posts.js';
import { cacheUser, getCachedUser } from '../modules/cache.js';
import { getAllUsersCache } from '../state.js';
import { showAppConfirm, showAppPrompt, getUserDisplayId } from '../utils/helpers.js';
import { setUserAvatarSource } from '../utils/userAvatar.js';
import { ICONS } from '../icons.js';
import '../iconsExtra.js';
import { DOM } from '../dom.js';
import { appendCollectionPage, element, openCollectionScreen } from './collectionView.js';

function link(label, href) {
    const node = element('a', label);
    node.href = href;
    return node;
}

function setListsHeader(title, { back = false } = {}) {
    if (!DOM.pageHeaderMain) return;
    const heading = element('h2', title, 'nui-heading');
    heading.id = 'page-title';
    if (!back) {
        DOM.pageHeaderMain.replaceChildren(heading);
        return;
    }
    const wrap = element('div', null, 'header-with-back-button');
    const backLink = element('a', null, 'header-back-btn');
    backLink.href = '#lists';
    backLink.setAttribute('aria-label', t('common.back'));
    backLink.innerHTML = ICONS.back;
    wrap.append(backLink, heading);
    DOM.pageHeaderMain.replaceChildren(wrap);
}

function avatarImage(user, fallbackId) {
    const img = element('img', null, 'nui-avatar lists-user-avatar');
    img.alt = '';
    setUserAvatarSource(img, user || { id: fallbackId, icon_available: false });
    return img;
}

function userCopy(user, fallbackName) {
    const copy = element('div', null, 'lists-user-copy');
    copy.append(element('span', user?.name || fallbackName, 'lists-user-name'));
    const handle = getUserDisplayId(user);
    if (handle) copy.append(element('span', handle, 'lists-user-handle'));
    return copy;
}

function userLinkRow(user) {
    const row = link('', '#lists/user/' + user.id);
    row.className = 'lists-user-row';
    row.setAttribute('aria-label', user.name || user.handle_id || t('nav.profile'));
    row.append(avatarImage(user, user.id), userCopy(user, user.handle_id || t('nav.profile')));
    const chevron = element('span', null, 'collection-row-chevron');
    chevron.setAttribute('aria-hidden', 'true');
    row.append(chevron);
    return row;
}

export async function showListsScreen({ id, ownerId }, showScreenFn, { membersOpen = false } = {}) {
    await loadStylesheets('lists');
    const view = openCollectionScreen('lists', t('nav.lists'), showScreenFn);
    if (!view) return;
    const { actions, status, body, button, isCurrent, userId } = view;
    const { lists, users } = globalThis.NyaitterClientInstance;
    const reload = (membersOpen = false) => isCurrent() && showListsScreen({ id, ownerId }, null, { membersOpen });

    if (id || ownerId) setListsHeader(t('nav.lists'), { back: true });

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
            const icon = element('span', null, 'collection-row-icon lists-row-icon');
            icon.innerHTML = ICONS.lists;
            icon.setAttribute('aria-hidden', 'true');
            const copy = element('div', null, 'collection-row-copy');
            const title = element('span', list.name, 'collection-row-title');
            const meta = element('p', null, 'collection-row-meta');
            const privacy = element('span', t(list.is_private ? 'lists.private' : 'lists.public'),
                'lists-privacy-badge' + (list.is_private ? '' : ' is-public'));
            meta.append(privacy);
            if (list.member_count != null) {
                meta.append(element('span', `${t('lists.members')} ${list.member_count}`, 'lists-row-count'));
            }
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
                const found = element('div', null, 'lists-user-results');
                body.append(found, element('h3', t('lists.mine')));
                const create = button(actions, t('lists.create'), () => editName('', name => lists.create({ name, isPrivate: true })));
                create.classList.remove('nui-button-secondary');
                create.classList.add('nui-button');
                const find = button(actions, t('lists.find'), () => searchUsers(found, userLinkRow));
                find.classList.add('collection-secondary-action');
            } else {
                try {
                    const fetched = getCachedUser(ownerId) || (await users.get(ownerId))?.user;
                    if (fetched?.id) cacheUser(fetched);
                    if (isCurrent() && fetched?.name) setListsHeader(fetched.name, { back: true });
                } catch {
                    // Keep the lists title when the owner cannot be loaded.
                }
            }
            await page(body, t('lists.empty'), params => lists.list({ ...params, ownerId }), renderLists);
            if (!ownerId && isCurrent()) {
                body.append(element('h3', t('lists.subscriptions')));
                await page(body, t('lists.empty_subscriptions'), params => lists.subscriptions(params), renderLists);
            }
        } else {
            const list = await lists.get(id);
            if (!isCurrent()) return;
            setListsHeader(list.name, { back: true });

            const hero = element('div', null, 'lists-hero');
            const meta = element('div', null, 'lists-hero-meta');
            meta.append(element('span', t(list.is_private ? 'lists.private' : 'lists.public'),
                'lists-privacy-badge' + (list.is_private ? '' : ' is-public')));
            if (list.member_count != null) {
                meta.append(element('span', `${t('lists.members')} ${list.member_count}`, 'lists-hero-count'));
            }
            hero.append(meta);
            if (list.description) hero.append(element('p', list.description, 'lists-hero-desc'));
            body.append(hero);

            const owned = Number(list.owner_id) === Number(userId);
            const manage = element('div', null, 'lists-manage');
            body.append(manage);
            if (owned) {
                button(manage, t('lists.rename'), () => editName(list.name, name => lists.update(id, { name })));
                button(manage, t(list.is_private ? 'lists.make_public' : 'lists.make_private'), async () => {
                    await lists.update(id, { isPrivate: !list.is_private });
                    await reload();
                });
                const remove = button(manage, t('post.delete'), async () => {
                    if (!(await showAppConfirm(t('lists.delete_confirm'))) || !isCurrent()) return;
                    await lists.delete(id);
                    if (isCurrent()) location.hash = '#lists';
                });
                remove.classList.add('lists-danger-action');
            } else {
                const subscribe = button(manage, t(list.subscribed ? 'lists.unsubscribe' : 'lists.subscribe'), async () => {
                    await (list.subscribed ? lists.unsubscribe(id) : lists.subscribe(id));
                    await reload();
                });
                if (!list.subscribed) {
                    subscribe.classList.remove('nui-button-secondary');
                    subscribe.classList.add('nui-button');
                }
            }

            const section = element('section', null, 'lists-members-section');
            const head = element('div', null, 'lists-members-head');
            const members = element('details', null, 'lists-members');
            members.open = membersOpen;
            const summary = element('summary', null, 'lists-members-summary');
            const chevron = element('span', null, 'lists-members-chevron');
            chevron.setAttribute('aria-hidden', 'true');
            summary.append(chevron, element('span', t('lists.members')));
            members.append(summary);
            head.append(members);
            const panel = element('div', null, 'lists-members-body');
            if (owned) {
                const found = element('div', null, 'lists-user-results');
                const add = button(head, t('lists.add_member'), () => {
                    members.open = true;
                    return searchUsers(found, user => {
                        const row = element('button', null, 'lists-user-row lists-user-add');
                        row.type = 'button';
                        row.append(avatarImage(user, user.id), userCopy(user, user.handle_id || t('nav.profile')));
                        return bindAdd(row, user);
                    });
                });
                add.classList.add('lists-add-member');
                panel.append(found);
                function bindAdd(row, user) {
                    row.addEventListener('click', async () => {
                        if (!isCurrent()) return;
                        row.disabled = true;
                        status.textContent = '';
                        try {
                            await lists.addMember(id, user.id);
                            await reload(true);
                        } catch (error) {
                            console.error(error);
                            if (isCurrent()) status.textContent = t('common.action_failed');
                            row.disabled = false;
                        }
                    });
                    return row;
                }
            }
            section.append(head, panel);
            body.append(section);
            const timeline = element('div');
            body.append(timeline);
            await Promise.all([
                page(panel, t('lists.members_empty'), params => lists.members(id, params), async ({ member_ids }) => {
                    const unknown = member_ids.filter(memberId => !getCachedUser(memberId));
                    if (unknown.length) {
                        const { users: found } = await users.getBatch(unknown);
                        if (!isCurrent()) return [];
                        found.forEach(user => cacheUser(user));
                    }
                    return member_ids.map(memberId => {
                        const user = getCachedUser(memberId);
                        const row = element('div', null, 'lists-member-row');
                        const profile = link('', '#profile/' + memberId);
                        profile.className = 'lists-member-profile';
                        profile.append(
                            avatarImage(user, memberId),
                            userCopy(user, t('nav.profile')),
                        );
                        row.append(profile);
                        if (owned) {
                            const remove = button(row, '', async () => {
                                await lists.removeMember(id, memberId);
                                await reload(true);
                            });
                            remove.classList.add('lists-remove-member');
                            remove.setAttribute('aria-label', t('lists.remove_member'));
                            remove.title = t('lists.remove_member');
                            remove.innerHTML = ICONS.close;
                        }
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
