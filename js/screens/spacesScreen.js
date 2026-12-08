import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { getCurrentUser } from '../state.js';
import { escapeHTML, getUserIconUrl, showAppConfirm } from '../utils/helpers.js';
import { rankAvatarAttributes } from '../modules/rankAvatarIntegration.js';
import { showScreenCompat, getActiveScreenContext } from '../screenManager.js';
import { createUserInvitePicker } from '../modules/userInvite.js';
import { guardSearchFormComposition, trackSearchComposition } from '../utils/searchIme.js';
import { subscribeRealtimeSpace, unsubscribeRealtimeSpace } from '../modules/realtime.js';

function visibilityLabel(space) {
    if (space.visibility === 'group') return t('stage.visibility_group_only');
    if (space.visibility === 'private') return t('stage.visibility_invited');
    return t('group.visibility.open');
}

function spaceListItem(space, { joined = false } = {}) {
    return `
        <article class="stage-list-item nui-list-item" data-nui="list-item"><div class="stage-list-row"><a href="#space/${encodeURIComponent(space.id)}" class="stage-list-link nui-list-link">
            <div class="stage-list-copy nui-list-copy"><div class="stage-list-meta"><span class="nui-badge">${escapeHTML(visibilityLabel(space))}</span><span>${escapeHTML(t('callview.count_people', { count: space.member_count || 0 }))}</span>${joined ? `<span class="nui-badge nui-badge-accent">${t('group.joined_badge')}</span>` : ''}</div>
                <h3 class="nui-list-title">${escapeHTML(space.name)}</h3>${space.description ? `<p class="nui-list-meta">${escapeHTML(space.description)}</p>` : ''}</div>
            <span class="stage-list-arrow nui-icon" aria-hidden="true">›</span>
        </a></div></article>`;
}

function createSpaceDialog(context) {
    const dialog = document.createElement('dialog');
    dialog.className = 'stage-create-dialog nui-modal';
    dialog.setAttribute('aria-labelledby', 'space-create-title');
    dialog.innerHTML = `
        <header class="stage-dialog-header"><h2 id="space-create-title" class="nui-modal-title">${t('space.create_title')}</h2><button type="button" class="stage-close-button" data-space-close aria-label="${t('common.close')}">×</button></header>
        <form data-space-create class="group-ui-form stage-create-form nui-form" data-nui="form">
            <div class="stage-dialog-body">
                <section class="stage-form-section nui-section" aria-labelledby="space-section-basic" data-nui="section">
                    <h3 class="stage-form-section-title nui-section-title" id="space-section-basic">${t('stage.basic_info')}</h3>
                    <label for="space-create-name">${t('space.name_label')}<input id="space-create-name" name="name" class="nui-input" maxlength="50" placeholder="${t('space.name_placeholder')}" required></label>
                    <label for="space-create-description">${t('report.description_label')}<textarea id="space-create-description" name="description" class="nui-input" maxlength="2000" rows="3" placeholder="${t('space.description_placeholder')}"></textarea></label>
                </section>
                <section class="stage-form-section nui-section" aria-labelledby="space-section-visibility" data-nui="section">
                    <h3 class="stage-form-section-title nui-section-title" id="space-section-visibility">${t('group.visibility_label')}</h3>
                    <label for="space-create-visibility">${t('group.visibility_label')}<select id="space-create-visibility" name="visibility" class="nui-input"><option value="public">${t('group.visibility.open')}</option><option value="private">${t('stage.visibility_invited')}</option><option value="group">${t('nav.groups')}</option></select></label>
                    <label for="space-create-group" data-space-group-field hidden>${t('stage.group_field_label')}<select id="space-create-group" name="group_id" class="nui-input"></select><span class="stage-field-help nui-help-text">${t('stage.group_field_help')}</span></label>
                </section>
            </div>
            <div class="stage-dialog-footer">
                <p class="stage-feedback" data-space-create-error role="alert"></p>
                <div class="stage-dialog-actions"><button type="button" class="settings-secondary-button nui-button-secondary" data-space-close>${t('common.cancel')}</button><button type="submit" class="settings-primary-button nui-button" data-nui="button" data-space-submit>${t('common.create')}</button></div>
            </div>
        </form>`;
    document.body.append(dialog);
    context.addCleanup(() => dialog.remove());
    for (const button of dialog.querySelectorAll('[data-space-close]')) button.onclick = () => dialog.close();
    const form = dialog.querySelector('form');
    const groupField = form.querySelector('[data-space-group-field]');
    const groupSelect = form.elements.group_id;
    let groupsLoaded = false;
    const loadGroups = async () => {
        if (groupsLoaded) return;
        groupsLoaded = true;
        groupSelect.innerHTML = `<option value="">${t('post.loading_ellipsis')}</option>`;
        try {
            const data = await globalThis.NyaitterClientInstance.groups.listMine({ limit: 200 }, { signal: context.signal });
            const groups = Array.isArray(data?.groups) ? data.groups : [];
            groupSelect.innerHTML = groups.length
                ? groups.map(group => `<option value="${escapeHTML(String(group.id))}">${escapeHTML(group.name || t('nav.groups'))}</option>`).join('')
                : `<option value="">${t('stage.no_joined_groups_option')}</option>`;
        } catch (error) {
            if (!context.signal.aborted) {
                groupsLoaded = false;
                groupSelect.innerHTML = `<option value="">${t('stage.groups_load_failed_option')}</option>`;
            }
        }
    };
    const syncVisibility = () => {
        const isGroup = form.elements.visibility.value === 'group';
        groupField.hidden = !isGroup;
        if (isGroup) void loadGroups();
    };
    form.elements.visibility.onchange = syncVisibility;
    syncVisibility();
    form.onsubmit = async event => {
        event.preventDefault();
        const button = form.querySelector('[data-space-submit]');
        const feedback = form.querySelector('[data-space-create-error]');
        feedback.textContent = '';
        if (form.elements.visibility.value === 'group' && !groupSelect.value) {
            feedback.textContent = t('stage.group_required');
            return;
        }
        button.disabled = true;
        try {
            const data = await globalThis.NyaitterClientInstance.spaces.create({
                name: form.elements.name.value, description: form.elements.description.value,
                visibility: form.elements.visibility.value,
                groupId: form.elements.visibility.value === 'group' ? groupSelect.value : undefined,
            });
            if (!context.signal.aborted) {
                dialog.close();
                window.location.hash = `#space/${data.space.id}`;
            }
        } catch (error) { if (!context.signal.aborted) feedback.textContent = error.message; }
        finally { button.disabled = false; }
    };
    return dialog;
}

export async function showSpacesScreen(spaceId, showScreenFn) {
    showScreenCompat('spaces-screen', showScreenFn);
    const context = getActiveScreenContext();
    const container = document.getElementById('spaces-content');
    DOM.pageHeaderMain.innerHTML = spaceId
        ? `<div class="header-with-back-button"><a href="#spaces" class="header-back-btn" aria-label="${t('space.back_to_list_label')}">${ICONS.back}</a><h2 id="page-title">${t('space.page_title')}</h2></div>`
        : `<div class="header-with-action-button"><h2 id="page-title">${t('space.page_title')}</h2>${getCurrentUser() ? `<button type="button" class="header-action-btn" data-nui-feature="spaceCreate" data-space-open-create>${t('common.create')}</button>` : ''}</div>`;
    container.innerHTML = `<div class="stage-loading"><div class="spinner" aria-label="${t('common.loading')}"></div></div>`;
    try {
        if (spaceId) await showDetail(spaceId, container, context);
        else await showList(container, context);
    } catch (error) {
        if (!context.signal.aborted) container.innerHTML = `<div class="stage-empty nui-empty-text"><p role="alert">${escapeHTML(error.message)}</p><a href="#spaces" class="settings-secondary-button nui-button-secondary stage-back-link">${t('space.back_to_list_label')}</a></div>`;
    }
}

async function showList(container, context) {
    const user = getCurrentUser();
    container.innerHTML = `
        <main class="nui-page stage-ui-page" data-nui="page">
        ${user ? `<section data-space-invites-section hidden><h3 class="space-section-title nui-section-title">${t('space.invites_heading')}</h3><div data-space-invites class="stage-list nui-list"></div></section>
        <section><h3 class="space-section-title nui-section-title">${t('space.joined_heading')}</h3><div data-space-mine class="stage-list nui-list"></div></section>` : ''}
        <section><h3 class="space-section-title nui-section-title">${t('space.public_heading')}</h3>
        <form data-space-search class="stage-search nui-toolbar"><div class="header-search-bar">${ICONS.explore}<input type="search" name="query" aria-label="${t('space.search_label')}" placeholder="${t('space.search_label')}"></div><button class="settings-secondary-button nui-button-secondary" type="submit">${t('settings.account.search_button')}</button></form>
        <p data-space-error class="stage-feedback" role="status" aria-live="polite"></p>
        <div data-space-list class="stage-list nui-list"></div>
        <div class="stage-list-footer"><button type="button" class="settings-secondary-button nui-button-secondary" data-space-more hidden>${t('stage.more_button')}</button></div></section>
        </main>`;
    const dialog = user ? createSpaceDialog(context) : null;
    DOM.pageHeader.querySelector('[data-space-open-create]')?.addEventListener('click', () => dialog?.showModal());
    const report = error => { if (!context.signal.aborted) container.querySelector('[data-space-error]').textContent = error.message; };
    const joinedIds = new Set();

    if (user) {
        try {
            const mine = await globalThis.NyaitterClientInstance.spaces.getMine({ limit: 50 }, { signal: context.signal });
            if (context.signal.aborted) return;
            const mineSpaces = Array.isArray(mine?.spaces) ? mine.spaces : [];
            for (const space of mineSpaces) joinedIds.add(String(space.id));
            const mineList = container.querySelector('[data-space-mine]');
            if (mineList) mineList.innerHTML = mineSpaces.length
                ? mineSpaces.map(space => spaceListItem(space, { joined: true })).join('')
                : `<div class="stage-empty nui-empty-text"><h3>${t('space.empty_joined')}</h3></div>`;
        } catch (error) { report(error); }
        void loadInviteCards(container, context, () => { void refreshMine(); });
    }
    async function refreshMine() {
        if (!user || context.signal.aborted) return;
        try {
            const mine = await globalThis.NyaitterClientInstance.spaces.getMine({ limit: 50 }, { signal: context.signal });
            if (context.signal.aborted) return;
            const mineSpaces = Array.isArray(mine?.spaces) ? mine.spaces : [];
            joinedIds.clear();
            for (const space of mineSpaces) joinedIds.add(String(space.id));
            const mineList = container.querySelector('[data-space-mine]');
            if (mineList) mineList.innerHTML = mineSpaces.length
                ? mineSpaces.map(space => spaceListItem(space, { joined: true })).join('')
                : `<div class="stage-empty nui-empty-text"><h3>${t('space.empty_joined')}</h3></div>`;
            renderPublic();
        } catch { /* 一覧の再取得失敗は表示を変えない */ }
    }

    let offset = 0;
    let searchGeneration = 0;
    const publicSpaces = new Map();
    const list = container.querySelector('[data-space-list]');
    const more = container.querySelector('[data-space-more]');
    function renderPublic() {
        const query = container.querySelector('[name="query"]').value.trim();
        const visible = [...publicSpaces.values()];
        list.innerHTML = visible.length
            ? visible.map(space => spaceListItem(space, { joined: joinedIds.has(String(space.id)) })).join('')
            : `<div class="stage-empty nui-empty-text"><h3>${query ? t('space.empty_search') : t('space.empty_public')}</h3></div>`;
    }
    async function search(append = false) {
        const version = ++searchGeneration;
        if (!append) { offset = 0; publicSpaces.clear(); }
        const query = container.querySelector('[name="query"]').value;
        more.disabled = true;
        container.querySelector('[data-space-error]').textContent = '';
        try {
            const data = await globalThis.NyaitterClientInstance.spaces.list({ query, limit: 20, offset }, { signal: context.signal });
            if (context.signal.aborted || version !== searchGeneration) return;
            const spaces = Array.isArray(data?.spaces) ? data.spaces : [];
            for (const space of spaces) publicSpaces.set(String(space.id), space);
            renderPublic();
            more.hidden = spaces.length < 20;
            offset += spaces.length;
        } catch (error) { if (!context.signal.aborted) report(error); }
        finally { more.disabled = false; }
    }
    const searchForm = container.querySelector('[data-space-search]');
    guardSearchFormComposition(searchForm);
    searchForm.addEventListener('submit', event => { event.preventDefault(); void search(); }, { signal: context.signal });
    const searchInput = searchForm.querySelector('[name="query"]');
    const isSearchComposing = trackSearchComposition(searchInput);
    let searchTimer = null;
    const scheduleSearch = () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { void search(); }, 300);
    };
    searchInput.addEventListener('input', event => { if (!isSearchComposing(event)) scheduleSearch(); }, { signal: context.signal });
    searchInput.addEventListener('compositionend', () => scheduleSearch(), { signal: context.signal });
    context.addCleanup(() => clearTimeout(searchTimer));
    more.addEventListener('click', () => { void search(true); }, { signal: context.signal });
    await search();
}

async function loadInviteCards(container, context, onResponded) {
    const section = container.querySelector('[data-space-invites-section]');
    const list = container.querySelector('[data-space-invites]');
    if (!section || !list) return;
    try {
        const data = await globalThis.NyaitterClientInstance.spaces.getInvitesMine({ limit: 100 }, { signal: context.signal });
        if (context.signal.aborted) return;
        const invites = (Array.isArray(data?.invites) ? data.invites : []).filter(invite => invite.space);
        section.hidden = invites.length === 0;
        list.innerHTML = invites.map(invite => `
            <article class="stage-list-item nui-list-item" data-nui="list-item"><div class="stage-list-row"><div class="stage-list-link nui-list-link">
                <div class="stage-list-copy nui-list-copy"><div class="stage-list-meta"><span class="nui-badge">${escapeHTML(visibilityLabel(invite.space))}</span><span>${escapeHTML(t('space.invite_from', { name: invite.inviter?.name || '' }))}</span></div>
                    <h3 class="nui-list-title">${escapeHTML(invite.space.name)}</h3>${invite.space.description ? `<p class="nui-list-meta">${escapeHTML(invite.space.description)}</p>` : ''}</div>
                <span class="space-invite-actions"><button type="button" class="settings-primary-button nui-button" data-space-invite-accept="${escapeHTML(String(invite.id))}">${t('group.join_button')}</button><button type="button" class="settings-secondary-button nui-button-secondary" data-space-invite-decline="${escapeHTML(String(invite.id))}">${t('space.decline_button')}</button></span>
            </div></div></article>`).join('');
        list.querySelectorAll('[data-space-invite-accept], [data-space-invite-decline]').forEach(button => {
            button.onclick = async () => {
                const accept = button.hasAttribute('data-space-invite-accept');
                const inviteId = accept ? button.dataset.spaceInviteAccept : button.dataset.spaceInviteDecline;
                for (const peer of list.querySelectorAll('button')) peer.disabled = true;
                try {
                    await globalThis.NyaitterClientInstance.spaces.respondInvite(inviteId, accept ? 'accept' : 'decline');
                    if (!context.signal.aborted) {
                        if (accept) onResponded?.();
                        void loadInviteCards(container, context, onResponded);
                    }
                } catch (error) {
                    if (!context.signal.aborted) {
                        const feedback = container.querySelector('[data-space-error]');
                        if (feedback) feedback.textContent = error.message;
                        for (const peer of list.querySelectorAll('button')) peer.disabled = false;
                    }
                }
            };
        });
    } catch { /* 招待の取得失敗は一覧表示を妨げない */ }
}

// 開いているスペース詳細が Realtime イベントを受け取るための受け口。
let activeSpaceView = null;

export function handleRealtimeSpaceEvent(event) {
    if (!activeSpaceView) return;
    if (String(event.space_id) !== String(activeSpaceView.spaceId)) return;
    if (event.type === 'space_message') activeSpaceView.appendMessage(event);
    else if (event.type === 'space_message_deleted') activeSpaceView.removeMessage(event);
    else if (event.type === 'space_deleted') activeSpaceView.spaceGone();
    else if (event.type === 'space_member_joined') activeSpaceView.refreshMeta();
    else if (event.type === 'space_member_left') {
        if (Number(event.user_id) === Number(getCurrentUser()?.id)) activeSpaceView.spaceGone();
        else activeSpaceView.refreshMeta();
    }
}

function messageTime(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function messageHtml(message, user) {
    const author = user || message.user || null;
    const authorId = Number(message.user_id ?? author?.id);
    const name = author?.name || `#${authorId}`;
    return `
        <div class="space-message" data-space-message-id="${escapeHTML(String(message.id))}">
            <a class="stage-host-avatar space-message-avatar" href="#profile/${authorId}" aria-hidden="true" tabindex="-1"><img ${author ? rankAvatarAttributes(author) : ''} src="${escapeHTML(getUserIconUrl(author || { id: authorId }))}" alt=""></a>
            <div class="space-message-body"><div class="space-message-meta"><a href="#profile/${authorId}" class="space-message-author">${escapeHTML(name)}</a><span class="space-message-time">${escapeHTML(messageTime(message.created_at))}</span></div>
            <p class="space-message-content">${escapeHTML(message.content || '')}</p></div>
        </div>`;
}

async function showDetail(id, container, context) {
    const data = await globalThis.NyaitterClientInstance.spaces.get(id, { signal: context.signal });
    if (context.signal.aborted) return;
    const space = data.space;
    const channels = Array.isArray(data.channels) ? data.channels : [];
    const membership = space.membership || null;
    const me = getCurrentUser();
    const isOwner = Number(space.owner_id) === Number(me?.id);
    const isMember = Boolean(membership) || isOwner;
    const title = document.getElementById('page-title');
    if (title) title.textContent = space.name;
    const textChannels = channels.filter(channel => channel.kind === 'text');
    const firstTextChannel = textChannels[0] || null;

    container.innerHTML = `<div class="nui-page stage-ui-page stage-detail">
        <section class="stage-detail-main nui-card" data-nui="card"><div class="stage-list-meta"><span class="nui-badge">${escapeHTML(visibilityLabel(space))}</span><span data-space-member-count>${escapeHTML(t('callview.count_people', { count: space.member_count || 0 }))}</span></div>
            <h3>${escapeHTML(space.name)}</h3>${space.description ? `<p class="stage-description">${escapeHTML(space.description)}</p>` : ''}
            <div class="stage-join-row">${!isMember && me ? `<button type="button" class="settings-primary-button nui-button" data-nui="button" data-space-join>${t('group.join_button')}</button>` : ''}${isMember && !isOwner ? `<button type="button" class="settings-secondary-button nui-button-secondary" data-space-leave>${t('group.leave_button')}</button>` : ''}${isOwner ? `<button type="button" class="settings-secondary-button nui-button-secondary" data-space-delete>${t('space.delete_button')}</button>` : ''}</div>
            <p data-space-error class="stage-feedback" role="status" aria-live="polite"></p>
        </section>
        <section class="stage-participants nui-card" data-nui="card"><h3 class="stage-participants-title">${t('space.channels_heading')}</h3>
            <ul class="space-channel-list">${channels.map(channel => `<li class="space-channel-item"><button type="button" class="space-channel-open" data-space-channel="${escapeHTML(String(channel.id))}" ${channel.kind !== 'text' || !isMember ? 'disabled' : ''}><span>${channel.kind === 'voice' ? '🔊' : '#'} ${escapeHTML(channel.name)}</span><span class="nui-badge">${channel.kind === 'voice' ? t('space.channel_kind_voice') : t('space.channel_kind_text')}</span></button>${isOwner ? `<button type="button" class="space-channel-delete" data-space-channel-delete="${escapeHTML(String(channel.id))}" aria-label="${t('common.close')}">×</button>` : ''}</li>`).join('')}</ul>
            ${isOwner ? `<form data-space-channel-create class="space-channel-create"><input name="name" class="nui-input" maxlength="50" placeholder="${t('space.channel_name_label')}" aria-label="${t('space.channel_name_label')}" required><select name="kind" class="nui-input" aria-label="${t('space.channels_heading')}"><option value="text">${t('space.channel_kind_text')}</option><option value="voice">${t('space.channel_kind_voice')}</option></select><button type="submit" class="settings-secondary-button nui-button-secondary">${t('common.create')}</button></form>` : ''}
            <div data-space-channel-view></div>
        </section>
        <section class="stage-participants nui-card" data-nui="card"><h3 class="stage-participants-title">${t('space.members_heading')}<span class="nui-badge" data-space-member-count>${escapeHTML(t('callview.count_people', { count: space.member_count || 0 }))}</span></h3><ul class="stage-participant-list" data-space-members></ul></section>
        ${isOwner ? `<section class="stage-participants nui-card" data-nui="card"><h3 class="stage-participants-title">${t('stage.invite_section')}</h3>
            <div class="user-invite-form" data-space-invite>
                <label for="space-invite-search">${t('stage.invite_id_label')}</label>
                <input id="space-invite-search" class="nui-input" type="search" autocomplete="off" placeholder="${t('group.invite_id_placeholder')}" data-invite-input>
                <div class="user-invite-suggestions" data-invite-suggestions role="listbox" aria-label="${t('group.invite_suggestions_label')}"></div>
                <div class="user-invite-selected" data-invite-selected aria-live="polite"></div>
                <div class="user-invite-actions"><p class="stage-field-help nui-help-text">${escapeHTML(t('stage.invite_note_default'))}</p><button class="settings-secondary-button nui-button-secondary" type="button" data-invite-submit disabled>${escapeHTML(t('stage.invite_button_default'))}</button></div>
            </div>
            <p data-space-invite-feedback class="stage-feedback" role="status" aria-live="polite"></p>
            <h4 class="space-subsection-title">${t('space.pending_invites_heading')}</h4>
            <ul class="stage-participant-list" data-space-pending-invites></ul>
        </section>` : ''}
    </div>`;
    const report = error => { if (!context.signal.aborted) container.querySelector('[data-space-error]').textContent = error.message; };

    const joinButton = container.querySelector('[data-space-join]');
    if (joinButton) joinButton.onclick = async () => {
        joinButton.disabled = true;
        try {
            await globalThis.NyaitterClientInstance.spaces.join(id);
            if (!context.signal.aborted) await showDetail(id, container, context);
        } catch (error) { report(error); if (joinButton.isConnected) joinButton.disabled = false; }
    };
    const leaveButton = container.querySelector('[data-space-leave]');
    if (leaveButton) leaveButton.onclick = async () => {
        if (!await showAppConfirm(t('space.leave_confirm'))) return;
        leaveButton.disabled = true;
        try {
            await globalThis.NyaitterClientInstance.spaces.leave(id);
            if (!context.signal.aborted) window.location.hash = '#spaces';
        } catch (error) { report(error); if (leaveButton.isConnected) leaveButton.disabled = false; }
    };
    const deleteButton = container.querySelector('[data-space-delete]');
    if (deleteButton) deleteButton.onclick = async () => {
        if (!await showAppConfirm(t('space.delete_confirm'))) return;
        deleteButton.disabled = true;
        try {
            await globalThis.NyaitterClientInstance.spaces.delete(id);
            if (!context.signal.aborted) window.location.hash = '#spaces';
        } catch (error) { report(error); if (deleteButton.isConnected) deleteButton.disabled = false; }
    };

    // メンバー一覧
    function renderMembers(members) {
        const membersList = container.querySelector('[data-space-members]');
        if (!membersList) return;
        membersList.innerHTML = members.map(({ membership: m, user }) => `
            <li class="stage-participant">${user ? `<a class="stage-participant-link" href="#profile/${Number(user.id)}"><span class="stage-host-avatar" aria-hidden="true"><img ${rankAvatarAttributes(user)} src="${escapeHTML(getUserIconUrl(user))}" alt=""></span><span>${escapeHTML(user.name || '')}</span></a>` : `<span class="stage-participant-link"><span>#${Number(m?.user_id)}</span></span>`}${m?.role === 'owner' ? `<span class="nui-badge">${t('space.owner_badge')}</span>` : ''}</li>`).join('');
    }
    async function loadMembers() {
        const membersData = await globalThis.NyaitterClientInstance.spaces.getMembers(id, { limit: 200 }, { signal: context.signal });
        if (context.signal.aborted) return;
        renderMembers(Array.isArray(membersData?.members) ? membersData.members : []);
    }
    try { await loadMembers(); } catch { /* メンバー取得の失敗は詳細表示を妨げない */ }
    if (context.signal.aborted) return;

    // チャンネル作成・削除
    const channelCreateForm = container.querySelector('[data-space-channel-create]');
    if (channelCreateForm) channelCreateForm.onsubmit = async event => {
        event.preventDefault();
        const button = channelCreateForm.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            await globalThis.NyaitterClientInstance.spaces.createChannel(id, { name: channelCreateForm.elements.name.value, kind: channelCreateForm.elements.kind.value });
            if (!context.signal.aborted) await showDetail(id, container, context);
        } catch (error) { report(error); if (button.isConnected) button.disabled = false; }
    };
    for (const button of container.querySelectorAll('[data-space-channel-delete]')) {
        button.onclick = async () => {
            button.disabled = true;
            try {
                await globalThis.NyaitterClientInstance.spaces.deleteChannel(id, button.dataset.spaceChannelDelete);
                if (!context.signal.aborted) await showDetail(id, container, context);
            } catch (error) { report(error); if (button.isConnected) button.disabled = false; }
        };
    }

    // テキストチャンネルのメッセージ表示
    const channelView = container.querySelector('[data-space-channel-view]');
    const view = {
        spaceId: id,
        channelId: null,
        renderedIds: new Set(),
        appendMessage(event) {
            if (!view.channelId || String(event.channel_id) !== String(view.channelId)) return;
            const message = event.message;
            if (!message || view.renderedIds.has(Number(message.id))) return;
            view.renderedIds.add(Number(message.id));
            const listEl = channelView.querySelector('[data-space-messages]');
            if (!listEl) return;
            listEl.querySelector('[data-space-messages-empty]')?.remove();
            listEl.insertAdjacentHTML('beforeend', messageHtml(message, event.user || null));
            listEl.scrollTop = listEl.scrollHeight;
        },
        removeMessage(event) {
            channelView.querySelector(`[data-space-message-id="${CSS.escape(String(event.message_id))}"]`)?.remove();
            view.renderedIds.delete(Number(event.message_id));
        },
        spaceGone() {
            if (!context.signal.aborted) window.location.hash = '#spaces';
        },
        refreshMeta() {
            void (async () => {
                try {
                    const fresh = await globalThis.NyaitterClientInstance.spaces.get(id, { signal: context.signal });
                    if (context.signal.aborted || !fresh?.space) return;
                    const label = t('callview.count_people', { count: fresh.space.member_count || 0 });
                    for (const el of container.querySelectorAll('[data-space-member-count]')) el.textContent = label;
                    await loadMembers();
                } catch { /* 更新失敗時は表示を変えない */ }
            })();
        },
    };
    if (isMember) {
        activeSpaceView = view;
        subscribeRealtimeSpace(id);
        context.addCleanup(() => {
            if (activeSpaceView === view) activeSpaceView = null;
            unsubscribeRealtimeSpace(id);
        });
    }

    async function openChannel(channel) {
        view.channelId = channel.id;
        view.renderedIds = new Set();
        for (const button of container.querySelectorAll('[data-space-channel]')) {
            button.classList.toggle('active', String(button.dataset.spaceChannel) === String(channel.id));
        }
        channelView.innerHTML = `
            <div class="space-channel-head"><h4>${escapeHTML(channel.name)}</h4><button type="button" class="settings-secondary-button nui-button-secondary" data-space-messages-more hidden>${t('stage.more_button')}</button></div>
            <div class="space-message-list" data-space-messages></div>
            <form data-space-message-form class="space-message-form"><input name="content" class="nui-input" maxlength="2000" placeholder="${t('space.message_placeholder')}" aria-label="${t('space.message_placeholder')}" required><button type="submit" class="settings-primary-button nui-button">${t('common.send')}</button></form>
            <p data-space-message-error class="stage-feedback" role="alert"></p>`;
        const listEl = channelView.querySelector('[data-space-messages]');
        const moreButton = channelView.querySelector('[data-space-messages-more]');
        let oldestId = null;
        async function loadMessages(beforeId = null) {
            const result = await globalThis.NyaitterClientInstance.spaces.getMessages(id, channel.id, { limit: 50, beforeId: beforeId ?? undefined }, { signal: context.signal });
            if (context.signal.aborted) return;
            const messages = Array.isArray(result?.messages) ? result.messages : [];
            const ascending = [...messages].reverse();
            for (const message of ascending) view.renderedIds.add(Number(message.id));
            const html = ascending.map(message => messageHtml(message, null)).join('');
            if (beforeId == null) {
                listEl.innerHTML = html || `<p class="nui-empty-text" data-space-messages-empty>${t('space.messages_empty')}</p>`;
                listEl.scrollTop = listEl.scrollHeight;
            } else if (html) {
                listEl.insertAdjacentHTML('afterbegin', html);
            }
            if (messages.length) oldestId = Math.min(...messages.map(message => Number(message.id)));
            moreButton.hidden = messages.length < 50;
        }
        moreButton.onclick = () => { void loadMessages(oldestId).catch(error => { channelView.querySelector('[data-space-message-error]').textContent = error.message; }); };
        const form = channelView.querySelector('[data-space-message-form]');
        form.onsubmit = async event => {
            event.preventDefault();
            const input = form.elements.content;
            const content = input.value.trim();
            if (!content) return;
            const button = form.querySelector('button[type="submit"]');
            button.disabled = true;
            try {
                const result = await globalThis.NyaitterClientInstance.spaces.sendMessage(id, channel.id, { content });
                input.value = '';
                if (result?.message && !view.renderedIds.has(Number(result.message.id))) {
                    view.renderedIds.add(Number(result.message.id));
                    listEl.querySelector('[data-space-messages-empty]')?.remove();
                    listEl.insertAdjacentHTML('beforeend', messageHtml(result.message, me));
                    listEl.scrollTop = listEl.scrollHeight;
                }
            } catch (error) { channelView.querySelector('[data-space-message-error]').textContent = error.message; }
            finally { if (button.isConnected) button.disabled = false; }
        };
        await loadMessages();
    }
    for (const button of container.querySelectorAll('[data-space-channel]')) {
        const channel = channels.find(entry => String(entry.id) === String(button.dataset.spaceChannel));
        if (!channel || channel.kind !== 'text') continue;
        button.onclick = () => { void openChannel(channel).catch(report); };
    }
    if (firstTextChannel && isMember) void openChannel(firstTextChannel).catch(report);

    // 招待（オーナー）
    if (isOwner) {
        const inviteRoot = container.querySelector('[data-space-invite]');
        const submit = inviteRoot.querySelector('[data-invite-submit]');
        const picker = createUserInvitePicker({
            input: inviteRoot.querySelector('[data-invite-input]'),
            suggestions: inviteRoot.querySelector('[data-invite-suggestions]'),
            selected: inviteRoot.querySelector('[data-invite-selected]'),
            signal: context.signal,
            onChange: size => { submit.disabled = size === 0; },
        });
        const pendingList = container.querySelector('[data-space-pending-invites]');
        async function loadPendingInvites() {
            try {
                const result = await globalThis.NyaitterClientInstance.spaces.getInvites(id, { limit: 100 }, { signal: context.signal });
                if (context.signal.aborted || !pendingList) return;
                const invites = Array.isArray(result?.invites) ? result.invites : [];
                pendingList.innerHTML = invites.length ? invites.map(invite => `
                    <li class="stage-participant"><span class="stage-participant-link"><span>${escapeHTML(invite.invitee?.name || `#${Number(invite.invitee_id)}`)}</span></span><button type="button" class="settings-secondary-button nui-button-secondary" data-space-invite-cancel="${escapeHTML(String(invite.id))}">${t('space.cancel_invite')}</button></li>`).join('')
                    : `<li class="nui-empty-text">${t('group.join_requests_none')}</li>`;
                for (const button of pendingList.querySelectorAll('[data-space-invite-cancel]')) {
                    button.onclick = async () => {
                        button.disabled = true;
                        try {
                            await globalThis.NyaitterClientInstance.spaces.cancelInvite(id, button.dataset.spaceInviteCancel);
                            if (!context.signal.aborted) void loadPendingInvites();
                        } catch (error) { report(error); if (button.isConnected) button.disabled = false; }
                    };
                }
            } catch { /* 招待一覧の失敗は詳細表示を妨げない */ }
        }
        submit.onclick = async () => {
            submit.disabled = true;
            const feedback = container.querySelector('[data-space-invite-feedback]');
            feedback.textContent = '';
            try {
                for (const userId of picker.ids) {
                    await globalThis.NyaitterClientInstance.spaces.invite(id, userId);
                }
                picker.clear();
                feedback.textContent = t('space.invite_sent');
                if (!context.signal.aborted) void loadPendingInvites();
            } catch (error) { feedback.textContent = error.message; }
            finally { if (submit.isConnected) submit.disabled = picker.size === 0; }
        };
        void loadPendingInvites();
    }
}
