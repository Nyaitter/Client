import { t } from '../modules/i18n.js';
import { renderPost, finalizePostSizes } from '../modules/posts.js';
import { cacheUser, getCachedUser } from '../modules/cache.js';
import { createUserInvitePicker } from '../modules/userInvite.js';
import { getAllUsersCache, getCurrentUser } from '../state.js';
import { showAppConfirm, getUserDisplayId } from '../utils/helpers.js';
import { setUserAvatarSource } from '../utils/userAvatar.js';
import { ICONS } from '../icons.js';
import '../iconsExtra.js';
import { DOM } from '../dom.js';
import { appendCollectionPage, bindCollectionAction, element, openCollectionScreen } from './collectionView.js';

function link(label, href, className) {
    const node = element('a', label, className);
    node.href = href;
    return node;
}

function privateMark(list) {
    if (!list.is_private) return null;
    const mark = element('span', null, 'lists-private-mark');
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', t('lists.private'));
    mark.title = t('lists.private');
    mark.innerHTML = ICONS.lock;
    return mark;
}

function setListsHeader(title, { back, mark, tools } = {}) {
    const heading = element('h2', title, 'nui-heading');
    heading.id = 'page-title';
    const wrap = element('div', null, `lists-header ${back ? 'header-with-back-button' : 'header-with-action-button'}`);
    if (back) {
        const backLink = link(null, back, 'header-back-btn');
        backLink.setAttribute('aria-label', t('common.back'));
        backLink.innerHTML = ICONS.back;
        wrap.append(backLink);
    }
    wrap.append(heading);
    if (mark) wrap.append(mark);
    if (tools) wrap.append(tools);
    DOM.pageHeaderMain.replaceChildren(wrap);
}

function iconButton(label, icon, action) {
    const control = element('button', null, 'lists-icon-button lists-header-action');
    control.type = 'button';
    control.setAttribute('aria-label', label);
    control.title = label;
    control.innerHTML = icon;
    control.addEventListener('click', action);
    return control;
}

// Names are edited in place instead of opening a second layer for a simple field.
function nameEditor({ name = '', onSave, onCancel, isCurrent, status, submitLabel }) {
    const form = element('form', null, 'lists-name-editor');
    const label = element('label', null, 'lists-name-label');
    label.append(element('span', t('lists.name')));
    const input = element('input', null, 'nui-input');
    input.type = 'text';
    input.required = true;
    input.value = name;
    input.autocomplete = 'off';
    label.append(input);
    const controls = element('div', null, 'lists-name-actions');
    const save = element('button', submitLabel || t('common.save'), 'nui-button');
    save.type = 'submit';
    const updateDisabled = () => { save.disabled = !input.value.trim() || input.value.trim() === name; };
    input.addEventListener('input', updateDisabled);
    updateDisabled();
    if (onCancel) {
        const cancel = element('button', t('common.cancel'), 'nui-button-secondary');
        cancel.type = 'button';
        cancel.addEventListener('click', onCancel);
        controls.append(cancel);
    }
    controls.append(save);
    form.append(label, controls);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const value = input.value.trim();
        if (!isCurrent() || save.disabled || !value || value === name) return;
        save.disabled = true;
        input.disabled = true;
        status.textContent = '';
        try { await onSave(value); }
        catch (error) {
            console.error(error);
            if (isCurrent()) status.textContent = t('common.action_failed');
        } finally {
            if (input.isConnected) { input.disabled = false; updateDisabled(); }
        }
    });
    return { form, input };
}

function renderLists({ lists }) {
    return lists.map(list => {
        const row = link('', '#lists/' + encodeURIComponent(list.id), 'collection-row collection-row-link');
        row.setAttribute('aria-label', list.name);
        const icon = element('span', null, 'collection-row-icon lists-row-icon');
        icon.innerHTML = ICONS.lists;
        icon.setAttribute('aria-hidden', 'true');
        const copy = element('div', null, 'collection-row-copy');
        const meta = element('p', null, 'collection-row-meta');
        meta.append(element('span', t(list.is_private ? 'lists.private' : 'lists.public')));
        if (list.member_count != null) {
            meta.append(element('span', '·', 'lists-meta-divider'), element('span', `${list.member_count} ${t('lists.members')}`, 'lists-row-count'));
        }
        copy.append(element('span', list.name, 'collection-row-title'), meta);
        if (list.description) copy.append(element('p', list.description, 'collection-row-desc'));
        const chevron = element('span', null, 'collection-row-chevron');
        chevron.setAttribute('aria-hidden', 'true');
        row.append(icon, copy, chevron);
        return row;
    });
}

function openUserSearch(title, action, signal) {
    const dialog = element('dialog', null, 'lists-search-dialog');
    const head = element('div', null, 'lists-section-header');
    const heading = element('h3', title, 'nui-section-title');
    heading.id = 'lists-search-title';
    dialog.setAttribute('aria-labelledby', heading.id);
    const close = element('button', null, 'lists-icon-button');
    close.type = 'button';
    close.setAttribute('aria-label', t('common.close'));
    close.innerHTML = ICONS.close;
    close.onclick = () => dialog.close();
    head.append(heading, close);

    const searchBar = element('label', null, 'lists-search-bar');
    const searchIcon = element('span', null, 'lists-search-icon');
    searchIcon.setAttribute('aria-hidden', 'true');
    searchIcon.innerHTML = ICONS.search;
    const input = element('input', null, 'nui-input');
    input.autocomplete = 'off';
    input.type = 'search';
    input.placeholder = t('lists.search_placeholder');
    input.setAttribute('aria-label', input.placeholder);
    searchBar.append(searchIcon, input);
    const suggestions = element('div', null, 'user-invite-suggestions');
    suggestions.setAttribute('aria-live', 'polite');
    const status = element('p', null, 'nui-empty-text lists-search-status');
    status.setAttribute('role', 'status');
    dialog.append(head, searchBar, suggestions, status);
    const lifetime = new AbortController();
    const dismiss = () => dialog.close();
    signal.addEventListener('abort', dismiss, { once: true });
    dialog.addEventListener('close', () => {
        signal.removeEventListener('abort', dismiss);
        lifetime.abort();
        dialog.remove();
    }, { once: true });
    dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const { left, right, top, bottom } = dialog.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
    });
    createUserInvitePicker({
        input, suggestions, signal: lifetime.signal,
        action: action.href ? action : {
            ...action,
            async add(user) {
                status.textContent = '';
                try {
                    await action.add(user);
                } catch (error) {
                    console.error(error);
                    if (!lifetime.signal.aborted) status.textContent = t('common.action_failed');
                }
            },
        },
    });
    document.body.append(dialog);
    dialog.showModal();
    input.focus();
}

function managementSection(title) {
    const section = element('section', null, 'nui-section lists-section');
    const head = element('div', null, 'lists-section-header');
    head.append(element('h3', title, 'nui-section-title'));
    section.append(head);
    return { section, head };
}

async function renderManagement(view, list, lists, users, page, reload) {
    const { body, button, signal, isCurrent, status } = view;
    const id = list.id;
    const management = element('div', null, 'lists-management');
    const settings = managementSection(t('nav.settings'));
    const rows = element('div', null, 'lists-setting-rows');
    const { form: nameRow } = nameEditor({
        name: list.name, isCurrent, status,
        async onSave(name) { await lists.update(id, { name }); await reload(); },
    });

    const privacyRow = element('label', null, 'nui-toggle lists-setting-row lists-setting-toggle');
    const privacyCopy = element('span', null, 'nui-toggle-label lists-setting-copy');
    privacyCopy.append(element('span', t('lists.private'), 'lists-setting-value'));
    const privacyInput = element('input', null, 'nui-toggle-input');
    privacyInput.type = 'checkbox';
    privacyInput.setAttribute('role', 'switch');
    privacyInput.checked = Boolean(list.is_private);
    const privacyTrack = element('span', null, 'nui-toggle-track');
    privacyTrack.setAttribute('aria-hidden', 'true');
    privacyTrack.append(element('span', null, 'nui-toggle-thumb'));
    privacyRow.append(privacyCopy, privacyInput, privacyTrack);
    privacyInput.addEventListener('change', async () => {
        if (!isCurrent()) return;
        privacyInput.disabled = true;
        status.textContent = '';
        try {
            await lists.update(id, { isPrivate: privacyInput.checked });
            await reload();
        } catch (error) {
            console.error(error);
            if (isCurrent()) {
                privacyInput.checked = !privacyInput.checked;
                status.textContent = t('common.action_failed');
            }
        } finally {
            if (privacyInput.isConnected) privacyInput.disabled = false;
        }
    });
    rows.append(nameRow, privacyRow);
    settings.section.append(rows);

    const members = managementSection(t('lists.members'));
    const panel = element('div', null, 'lists-member-panel');
    const memberIds = new Set();
    const visibleIds = new Set();
    let nextCursor;
    const add = button(members.head, t('lists.add_member'), async () => {
        // Resolve membership for search results even when the member list is paginated.
        let cursor = nextCursor;
        const seen = new Set();
        while (cursor && !seen.has(cursor)) {
            seen.add(cursor);
            const result = await lists.members(id, { cursor });
            if (!isCurrent()) return;
            result.member_ids.forEach(memberId => memberIds.add(Number(memberId)));
            cursor = result.next_cursor;
        }
        if (cursor) throw new Error('Repeated collection cursor');
        openUserSearch(t('lists.add_member'), {
            label: t('lists.add'),
            addedLabel: t('lists.added'),
            isAdded: userId => memberIds.has(userId),
            async add(user) {
                await lists.addMember(id, user.id);
                if (!isCurrent()) return;
                memberIds.add(Number(user.id));
                const rows = panel.firstElementChild;
                rows.querySelector('.nui-empty-text')?.remove();
                rows.prepend(renderMember(user.id));
            },
        }, signal);
    });
    add.classList.add('lists-add-member-action');
    const addGlyph = element('span', null, 'lists-action-glyph');
    addGlyph.setAttribute('aria-hidden', 'true');
    addGlyph.innerHTML = ICONS.plus;
    add.prepend(addGlyph);
    add.disabled = true;

    function renderMember(memberId) {
        visibleIds.add(Number(memberId));
        const row = memberRow(memberId);
        const remove = button(row, '', async () => {
            await lists.removeMember(id, memberId);
            await reload();
        });
        remove.className = 'lists-icon-button lists-remove-member';
        remove.setAttribute('aria-label', t('lists.remove_member'));
        remove.title = t('lists.remove_member');
        remove.innerHTML = ICONS.close;
        return row;
    }

    members.section.append(panel);
    const danger = element('div', null, 'lists-danger');
    const remove = button(danger, t('lists.delete'), async () => {
        if (!(await showAppConfirm(t('lists.delete_confirm'))) || !isCurrent()) return;
        await lists.delete(id);
        if (isCurrent()) location.hash = '#lists';
    });
    remove.className = 'nui-button-danger lists-delete-button';
    const deleteGlyph = element('span', null, 'lists-action-glyph');
    deleteGlyph.setAttribute('aria-hidden', 'true');
    deleteGlyph.innerHTML = ICONS.trash;
    remove.prepend(deleteGlyph);
    management.append(settings.section, members.section, danger);
    body.append(management);

    await page(panel, t('lists.members_empty'), params => lists.members(id, params), async ({ member_ids, next_cursor }) => {
        await cacheMembers(member_ids, users);
        if (!isCurrent()) return [];
        nextCursor = next_cursor;
        member_ids.forEach(memberId => memberIds.add(Number(memberId)));
        return member_ids.filter(memberId => !visibleIds.has(Number(memberId))).map(renderMember);
    });
    if (isCurrent()) add.disabled = false;
}

function userProfile(user, id, className) {
    const profile = link('', '#profile/' + encodeURIComponent(id), className);
    const img = element('img', null, 'lists-user-avatar');
    img.alt = '';
    setUserAvatarSource(img, user || { id, icon_available: false });
    const copy = element('span', null, 'lists-user-copy');
    copy.append(element('strong', user?.name || user?.handle_id || t('nav.profile')));
    const handle = getUserDisplayId(user);
    if (handle) copy.append(element('small', handle));
    profile.append(img, copy);
    return profile;
}

function memberRow(id) {
    const row = element('div', null, 'lists-member-row');
    row.append(userProfile(getCachedUser(id), id, 'lists-member-profile'));
    return row;
}

async function cacheMembers(ids, users) {
    const unknown = ids.filter(id => !getCachedUser(id));
    if (unknown.length) {
        const { users: found } = await users.getBatch(unknown);
        found.forEach(user => cacheUser(user));
    }
}

function renderListSummary(view, list, detailUrl, owned, lists, users, reload) {
    const { body, button, isCurrent } = view;
    const hero = element('section', null, 'lists-summary');
    const owner = element('div', null, 'lists-summary-owner');
    hero.append(owner);
    if (list.description) hero.append(element('p', list.description, 'lists-description'));
    const footer = element('div', null, 'lists-summary-footer');
    const count = link(null, detailUrl + '/members', 'lists-summary-members');
    if (list.member_count != null) count.append(element('strong', list.member_count));
    count.append(element('span', t('lists.members')));
    footer.append(count);
    if (owned) {
        footer.append(link(t('lists.edit'), detailUrl + '/manage', 'nui-button-secondary lists-edit-action'));
    } else {
        const subscribe = button(footer, t(list.subscribed ? 'lists.unsubscribe' : 'lists.subscribe'), async () => {
            await (list.subscribed ? lists.unsubscribe(list.id) : lists.subscribe(list.id));
            await reload();
        });
        if (!list.subscribed) subscribe.className = 'nui-button lists-primary-action';
    }
    hero.append(footer);
    body.append(hero);

    const showOwner = user => owner.replaceChildren(userProfile(user, list.owner_id, 'lists-owner-profile'));
    const known = owned ? getCurrentUser() : list.owner || getCachedUser(list.owner_id);
    if (known) showOwner(known);
    else if (list.owner_id != null) {
        users.get(list.owner_id).then(({ user }) => {
            if (!isCurrent()) return;
            if (user?.id) cacheUser(user);
            showOwner(user);
        }).catch(() => {
            if (isCurrent()) showOwner(null);
        });
    }
}

export async function showListsScreen({ id, ownerId, section }, showScreenFn) {
    const manage = section === 'manage';
    const members = section === 'members';
    const label = t(manage ? 'lists.manage' : members ? 'lists.members' : 'nav.lists');
    const view = openCollectionScreen('lists', label, showScreenFn);
    if (!view) return;
    const { actions, status, body, button, isCurrent, userId, signal } = view;
    const { lists, users } = globalThis.NyaitterClientInstance;
    const reload = () => isCurrent() && showListsScreen({ id, ownerId, section }, null);
    const detailUrl = id && '#lists/' + encodeURIComponent(id);
    const back = section ? detailUrl : '#lists';

    if (id || ownerId) setListsHeader(label, { back });

    function page(target, empty, fetchPage, renderPage, onAppend) {
        return appendCollectionPage({ target, status, isCurrent, fetchPage, renderPage, empty, onAppend, rowsClass: onAppend ? 'post-list' : null });
    }

    status.textContent = t('common.loading');
    try {
        if (!id) {
            if (!ownerId) {
                const tools = element('div', null, 'lists-header-tools');
                const find = iconButton(t('lists.find'), ICONS.search, () => {
                    actions.replaceChildren();
                    create.setAttribute('aria-expanded', 'false');
                    openUserSearch(t('lists.find'), { href: user => '#lists/user/' + encodeURIComponent(user.id) }, signal);
                });
                const create = iconButton(t('lists.create'), ICONS.plus, () => {
                    if (actions.childElementCount) {
                        actions.replaceChildren();
                        create.setAttribute('aria-expanded', 'false');
                        return;
                    }
                    const { form, input } = nameEditor({
                        onSave: async name => { await lists.create({ name, isPrivate: true }); await reload(); },
                        onCancel: () => { actions.replaceChildren(); create.setAttribute('aria-expanded', 'false'); create.focus(); },
                        isCurrent, status, submitLabel: t('lists.create'),
                    });
                    actions.replaceChildren(form);
                    create.setAttribute('aria-expanded', 'true');
                    input.focus();
                });
                create.setAttribute('aria-expanded', 'false');
                tools.append(find, create);
                setListsHeader(label, { tools });
                body.append(element('h3', t('lists.mine'), 'collection-section-title'));
            } else {
                const user = getCachedUser(ownerId) || (await users.get(ownerId).catch(() => null))?.user;
                if (!isCurrent()) return;
                if (user?.id) cacheUser(user);
                if (user?.name) setListsHeader(user.name, { back });
            }
            await page(body, t('lists.empty'), params => lists.list({ ...params, ownerId }), renderLists);
            if (!ownerId && isCurrent()) {
                body.append(element('h3', t('lists.subscriptions'), 'collection-section-title'));
                await page(body, t('lists.empty_subscriptions'), params => lists.subscriptions(params), renderLists);
            }
        } else {
            const list = await lists.get(id);
            if (!isCurrent()) return;
            const owned = Number(list.owner_id) === Number(userId);
            if (manage && !owned) {
                location.replace(detailUrl);
                return;
            }
            if (manage) {
                setListsHeader(t('lists.manage_title', { name: list.name }), { back, mark: privateMark(list) });
                await renderManagement(view, list, lists, users, page, reload);
            } else if (members) {
                const panel = element('div', null, 'lists-readonly-members');
                body.append(panel);
                await page(panel, t('lists.members_empty'), params => lists.members(id, params), async ({ member_ids }) => {
                    await cacheMembers(member_ids, users);
                    return isCurrent() ? member_ids.map(memberRow) : [];
                });
            } else {
                setListsHeader(list.name, { back, mark: privateMark(list) });
                renderListSummary(view, list, detailUrl, owned, lists, users, reload);
                await page(body, t('lists.empty_posts'), params => lists.timeline(id, params), async ({ posts }) => {
                    return (await Promise.all(posts.map(post => renderPost(post, post.author, {
                        userCache: getAllUsersCache(), clampHeight: true,
                    })))).filter(Boolean);
                }, finalizePostSizes);
            }
        }
        if (isCurrent()) status.textContent = '';
    } catch (error) {
        console.error(error);
        if (isCurrent()) status.textContent = t('common.action_failed');
    }
}
