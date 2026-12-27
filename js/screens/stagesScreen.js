import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { getCurrentUser } from '../state.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import { escapeHTML, enhanceDateTimeLocal, showAppConfirm, showLoginGuidance } from '../utils/helpers.js';
import { rankAvatarAttributes } from '../modules/rankAvatarIntegration.js';
import { showScreenCompat, getActiveScreenContext } from '../screenManager.js';
import { openCall } from '../modules/calls.js';
import { copyEntityUrl } from '../modules/share.js';
import { registerDynamicPtrHandler, unregisterDynamicPtrHandler } from '../modules/theme.js';
import { openStageManageModal, canManageStage, participantRoleLabel } from '../modules/stageManage.js';
import { getJoinedGroups } from '../modules/joinedGroups.js';
import { createUserInvitePicker } from '../modules/userInvite.js';
import { guardSearchFormComposition, trackSearchComposition } from '../utils/searchIme.js';
import '../iconsExtra.js';

function visibilityLabel(stage) {
    if (stage.visibility === 'group') return t('stage.visibility_group_only');
    if (stage.visibility === 'private') return t('stage.visibility_invited');
    return t('group.visibility.open');
}

function stageTime(stage) {
    if (stage.status === 'live') return t('stage.status_live');
    if (stage.status === 'ended') return t('stage.join_ended');
    return new Date(stage.scheduled_at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function guestAccess(stage) {
    return stage.visibility === 'public' && stage.allow_guest_join && stage.status !== 'ended';
}

function stageMeta(stage, { count = false } = {}) {
    return `<div class="stage-list-meta">
        <span class="${stage.status === 'live' ? 'stage-live-label' : ''}">${escapeHTML(stageTime(stage))}</span>
        <span class="nui-badge">${escapeHTML(visibilityLabel(stage))}</span>
        ${guestAccess(stage) ? `<span class="nui-badge nui-badge-accent">${t('stage.guest_ok_badge')}</span>` : ''}
        ${count && stage.status === 'live' ? `<span>${escapeHTML(t('callview.count_people', { count: stage.participant_count || 0 }))}</span>` : ''}
    </div>`;
}

function needsLogin(stage, guest) {
    return stage.status !== 'ended' && (guest || !getCurrentUser()) && !guestAccess(stage);
}

function entryButton(stage, { card = false, role, guest } = {}) {
    if (stage.status === 'ended' || (card && stage.status !== 'live')) return '';
    const login = needsLogin(stage, guest);
    const action = login ? 'data-stage-login' : card ? `data-stage-card-join="${escapeHTML(String(stage.id))}"` : 'data-stage-join';
    const label = login ? 'login.login' : stage.status !== 'scheduled' ? 'group.join_button'
        : role === 'audience' ? 'stage.join_wait' : 'stage.join_open';
    return `<button type="button" class="settings-primary-button nui-button${card ? ' stage-list-join' : ''}" data-nui="button" ${action}>${t(label)}</button>`;
}

function stageLoading() {
    return `<div class="stage-loading" role="status"><div class="spinner" aria-label="${t('common.loading')}"></div></div>`;
}

// 検索条件や表示中のステージが変わったら、前回の取得と接続復帰待ちをまとめて破棄する。
function stageRequests(context, refresh) {
    let active;
    const cancel = () => active?.abort();
    registerDynamicPtrHandler(context.screenId, () => {
        if (!document.querySelector('.stage-create-dialog[open], .stage-manage-dialog[open]')) return refresh();
    });
    context.addCleanup(() => {
        cancel();
        unregisterDynamicPtrHandler(context.screenId);
    });
    return {
        cancel,
        next() {
            cancel();
            active = new AbortController();
            return active.signal;
        },
    };
}

function retryOnReconnect(error, retry, signal) {
    if (error.status && error.status < 500) return;
    window.addEventListener('online', retry, { signal, once: true });
}

function inviteBlock(prefix, { submit = false, heading = null, buttonLabel = t('stage.invite_button_default'), note = t('stage.invite_note_default') } = {}) {
    return `
        ${heading ? `<h4 id="${prefix}-invite-heading" class="nui-section-title">${escapeHTML(heading)}</h4>` : ''}
        <label for="${prefix}-invite-search">${t('stage.invite_id_label')}</label>
        <input id="${prefix}-invite-search" class="nui-input" type="search" autocomplete="off" placeholder="${t('group.invite_id_placeholder')}" data-invite-input>
        <div class="user-invite-suggestions" data-invite-suggestions role="listbox" aria-label="${t('group.invite_suggestions_label')}"></div>
        <div class="user-invite-selected" data-invite-selected aria-live="polite"></div>
        <div class="user-invite-actions"><p class="stage-field-help nui-help-text">${escapeHTML(note)}</p>${submit ? `<button class="settings-secondary-button nui-button-secondary" type="submit" data-invite-submit>${escapeHTML(buttonLabel)}</button>` : ''}</div>`;
}

function setupInvitePicker(root, context, { keepSubmitEnabled = false, emptyText } = {}) {
    const submit = root.querySelector('[data-invite-submit]');
    return createUserInvitePicker({
        input: root.querySelector('[data-invite-input]'),
        suggestions: root.querySelector('[data-invite-suggestions]'),
        selected: root.querySelector('[data-invite-selected]'),
        signal: context.signal,
        emptyText,
        onChange: keepSubmitEnabled ? undefined : size => { if (submit) submit.disabled = size === 0; },
    });
}

function createStageDialog(context) {
    const dialog = document.createElement('dialog');
    dialog.className = 'stage-create-dialog nui-modal';
    dialog.setAttribute('aria-labelledby', 'stage-create-title');
    dialog.innerHTML = `
        <header class="stage-dialog-header"><h2 id="stage-create-title" class="nui-modal-title">${t('stage.create_title')}</h2><button type="button" class="stage-close-button" data-stage-close aria-label="${t('common.close')}">×</button></header>
        <form data-stage-create class="group-ui-form stage-create-form nui-form" data-nui="form">
            <div class="stage-dialog-body">
                <section class="stage-form-section nui-section" aria-labelledby="stage-section-basic" data-nui="section">
                    <h3 class="stage-form-section-title nui-section-title" id="stage-section-basic">${t('stage.basic_info')}</h3>
                    <label for="stage-create-name">${t('stage.name_label')}<input id="stage-create-name" name="name" class="nui-input" maxlength="50" placeholder="${t('stage.name_placeholder')}" required></label>
                    <label for="stage-create-description">${t('report.description_label')}<textarea id="stage-create-description" name="description" class="nui-input" maxlength="2000" rows="3" placeholder="${t('stage.description_placeholder')}"></textarea></label>
                </section>
                <section class="stage-form-section nui-section" aria-labelledby="stage-section-visibility" data-nui="section">
                    <h3 class="stage-form-section-title nui-section-title" id="stage-section-visibility">${t('group.visibility_label')}</h3>
                    <label for="stage-create-visibility">${t('group.visibility_label')}<select id="stage-create-visibility" name="visibility" class="nui-input"><option value="public">${t('group.visibility.open')}</option><option value="private">${t('stage.visibility_invited')}</option><option value="group">${t('nav.groups')}</option></select></label>
                    <label for="stage-create-group" data-stage-group-field hidden>${t('stage.group_field_label')}<select id="stage-create-group" name="group_id" class="nui-input"></select><span class="stage-field-help nui-help-text">${t('stage.group_field_help')}</span></label>
                    <label class="stage-guest-toggle nui-toggle"><span class="stage-guest-toggle-copy">${t('stage.guest_toggle_label')}<span class="stage-field-help nui-help-text">${t('stage.guest_toggle_help')}</span></span><input type="checkbox" class="nui-toggle-input" role="switch" name="allow_guest_join"><span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span></label>
                </section>
                <section class="stage-form-section nui-section" aria-labelledby="stage-section-schedule" data-nui="section">
                    <h3 class="stage-form-section-title nui-section-title" id="stage-section-schedule">${t('stage.schedule_section')}</h3>
                    <label for="stage-create-scheduled">${t('stage.scheduled_label')}<input id="stage-create-scheduled" name="scheduled_at" type="datetime-local" class="nui-input"><span class="stage-field-help nui-help-text">${t('stage.scheduled_help')}</span></label>
                </section>
                <details class="stage-form-options">
                    <summary class="stage-form-section-title nui-section-title">${t('stage.invite_section')}</summary>
                    <div class="user-invite-form" data-stage-invite>${inviteBlock('create')}</div>
                </details>
            </div>
            <div class="stage-dialog-footer">
                <p class="stage-feedback" data-stage-create-error role="alert"></p>
                <div class="stage-dialog-actions"><button type="button" class="settings-secondary-button nui-button-secondary" data-stage-close>${t('common.cancel')}</button><button type="submit" class="settings-primary-button nui-button" data-nui="button" data-stage-submit>${t('stage.submit_start')}</button></div>
            </div>
        </form>`;
    document.body.append(dialog);
    context.addCleanup(() => dialog.remove());
    for (const button of dialog.querySelectorAll('[data-stage-close]')) button.onclick = () => dialog.close();
    const form = dialog.querySelector('form');
    const inviteForm = form.querySelector('[data-stage-invite]');
    const invitePicker = setupInvitePicker(inviteForm, context);
    const groupField = form.querySelector('[data-stage-group-field]');
    const groupSelect = form.elements.group_id;
    let groupsLoaded = false;
    const loadGroups = async () => {
        if (groupsLoaded) return;
        groupsLoaded = true;
        groupSelect.innerHTML = `<option value="">${t('post.loading_ellipsis')}</option>`;
        try {
            const data = await getJoinedGroups();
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
        const allowGuests = form.elements.visibility.value === 'public';
        form.elements.allow_guest_join.disabled = !allowGuests;
        form.querySelector('.stage-guest-toggle').hidden = !allowGuests;
        if (isGroup) void loadGroups();
    };
    form.elements.visibility.onchange = syncVisibility;
    syncVisibility();
    enhanceDateTimeLocal(form.elements.scheduled_at);
    form.elements.scheduled_at.oninput = () => { form.querySelector('[data-stage-submit]').textContent = form.elements.scheduled_at.value ? t('stage.submit_schedule') : t('stage.submit_start'); };
    form.onsubmit = async event => {
        event.preventDefault();
        const button = form.querySelector('[data-stage-submit]');
        const feedback = form.querySelector('[data-stage-create-error]');
        feedback.textContent = '';
        if (form.elements.visibility.value === 'group' && !groupSelect.value) {
            feedback.textContent = t('stage.group_required');
            return;
        }
        button.disabled = true;
        try {
            const date = form.elements.scheduled_at.value;
            const data = await globalThis.NyaitterClientInstance.calls.createStage({
                name: form.elements.name.value, description: form.elements.description.value,
                visibility: form.elements.visibility.value,
                group_id: form.elements.visibility.value === 'group' ? groupSelect.value : null,
                scheduled_at: date ? new Date(date).toISOString() : null,
                allow_guest_join: !form.elements.allow_guest_join.disabled && form.elements.allow_guest_join.checked,
                invite_ids: invitePicker.ids,
            });
            if (!context.signal.aborted) {
                dialog.close();
                if (date) window.location.hash = `#stage/${data.stage.id}`;
                else await openCall('stage', data.stage.id).catch(() => { window.location.hash = `#stage/${data.stage.id}`; });
            }
        } catch (error) { if (!context.signal.aborted) feedback.textContent = error.message; }
        finally { button.disabled = false; }
    };
    return dialog;
}

export async function showStagesScreen(stageId, showScreenFn) {
    showScreenCompat('stages-screen', showScreenFn);
    const context = getActiveScreenContext();
    if (context?.screenId !== 'stages-screen' || context.signal.aborted) return;
    const container = document.getElementById('stages-content');
    DOM.pageHeaderMain.innerHTML = stageId
        ? `<div class="header-with-back-button"><a href="#stages" class="header-back-btn" aria-label="${t('stage.back_to_list_label')}">${ICONS.back}</a><h2 id="page-title">${t('stage.page_title')}</h2></div>`
        : `<div class="header-with-action-button"><h2 id="page-title">${t('stage.page_title')}</h2>${getCurrentUser() ? `<button type="button" class="header-action-btn" data-nui-feature="stageCreate" data-stage-open-create>${t('common.create')}</button>` : ''}</div>`;
    if (stageId) await showDetail(stageId, container, context);
    else await showList(container, context);
}

async function showList(container, context) {
    container.innerHTML = `
        <main class="nui-page stage-ui-page" data-nui="page">
        <div class="stage-tabs nui-tabs" role="group" aria-label="${t('stage.tabs_label')}">
            <button type="button" class="tab-button nui-tab active" data-stage-filter="all" aria-pressed="true">${t('timeline.tab.all')}</button>
            <button type="button" class="tab-button nui-tab" data-stage-filter="live" aria-pressed="false">${t('stage.status_live')}</button>
            <button type="button" class="tab-button nui-tab" data-stage-filter="scheduled" aria-pressed="false">${t('stage.tab_scheduled')}</button>
            ${getCurrentUser() ? `<button type="button" class="tab-button nui-tab" data-stage-filter="joined" aria-pressed="false">${t('group.joined_badge')}</button>` : ''}
        </div>
        <form data-stage-search class="stage-search nui-toolbar"><div class="header-search-bar">${ICONS.explore}<input type="search" name="query" aria-label="${t('stage.search_label')}" placeholder="${t('stage.search_label')}"></div><button class="settings-secondary-button nui-button-secondary" type="submit">${t('settings.account.search_button')}</button></form>
        <p data-stage-error class="stage-feedback" role="status" aria-live="polite"></p>
        <div data-stage-list class="stage-list nui-list"></div>
        <div class="stage-list-footer"><button type="button" class="settings-secondary-button nui-button-secondary" data-stage-more hidden>${t('stage.more_button')}</button></div>
        </main>`;
    const dialog = getCurrentUser() ? createStageDialog(context) : null;
    DOM.pageHeader.querySelector('[data-stage-open-create]')?.addEventListener('click', () => dialog?.showModal());
    let offset = 0;
    let searchGeneration = 0;
    let searchTimer = null;
    let filter = 'all';
    const stages = new Map();
    const list = container.querySelector('[data-stage-list]');
    const more = container.querySelector('[data-stage-more]');
    function renderList() {
        if (!offset && hasMore) return;
        const visible = [...stages.values()].filter(stage => filter === 'all' || (filter === 'joined' ? stage.joined : stage.status === filter));
        list.innerHTML = visible.length ? visible.map(stage => `
            <article class="stage-list-item nui-list-item" data-nui="list-item"><div class="stage-list-row"><a href="#stage/${encodeURIComponent(stage.id)}" class="stage-list-link nui-list-link">
                <div class="stage-list-copy nui-list-copy">${stageMeta(stage, { count: true })}
                    <h3 class="nui-list-title">${escapeHTML(stage.name)}</h3>${stage.description ? `<p class="nui-list-meta">${escapeHTML(stage.description)}</p>` : ''}</div>
                <span class="stage-list-arrow nui-icon" aria-hidden="true">›</span>
            </a>${entryButton(stage, { card: true })}</div></article>`).join('') : hasMore ? '' : `<div class="stage-empty nui-empty-text"><h3>${filter === 'live' ? t('stage.empty_live') : filter === 'scheduled' ? t('stage.empty_scheduled') : filter === 'joined' ? t('stage.empty_joined') : t('stage.empty_none')}</h3></div>`;
    }
    const feedback = container.querySelector('[data-stage-error]');
    function clearResults() {
        offset = 0;
        hasMore = true;
        stages.clear();
        more.hidden = true;
        feedback.textContent = '';
        list.innerHTML = stageLoading();
    }
    async function search(append = false) {
        clearTimeout(searchTimer);
        const version = ++searchGeneration;
        const isCurrent = () => !context.signal.aborted && version === searchGeneration;
        if (!append) { offset = 0; stages.clear(); more.hidden = true; }
        const query = container.querySelector('[name="query"]').value;
        more.disabled = true;
        more.textContent = t('post.loading_ellipsis');
        feedback.textContent = '';
        try {
            const data = await globalThis.NyaitterClientInstance.calls.listStages({ query, offset }, { signal: context.signal });
            if (!isCurrent()) return;
            for (const stage of data.stages) stages.set(stage.id, stage);
            offset += data.stages.length;
            hasMore = data.has_more && data.stages.length > 0;
            renderList();
            more.hidden = !data.has_more;
            offset += 100;
        } catch (error) {
            if (!isCurrent()) return;
            if (!append) list.replaceChildren();
            container.querySelector('[data-stage-error]').textContent = error.message;
        } finally {
            if (isCurrent()) more.disabled = false;
        }
    }
    for (const button of container.querySelectorAll('[data-stage-filter]')) button.onclick = () => {
        filter = button.dataset.stageFilter;
        for (const tab of container.querySelectorAll('[data-stage-filter]')) { tab.classList.toggle('active', tab === button); tab.setAttribute('aria-pressed', String(tab === button)); }
        renderList();
    };
    list.addEventListener('click', event => {
        if (event.target.closest('[data-stage-login]')) return void showLoginGuidance();
        const button = event.target.closest('[data-stage-card-join]');
        if (!button) return;
        event.preventDefault();
        button.disabled = true;
        void openCall('stage', button.dataset.stageCardJoin)
            .catch(error => { if (!context.signal.aborted) container.querySelector('[data-stage-error]').textContent = error.message; })
            .finally(() => { if (button.isConnected) button.disabled = false; });
    }, { signal: context.signal });
    const searchForm = container.querySelector('[data-stage-search]');
    guardSearchFormComposition(searchForm);
    searchForm.addEventListener('submit', event => { event.preventDefault(); void search(); }, { signal: context.signal });
    const searchInput = searchForm.querySelector('[name="query"]');
    const isSearchComposing = trackSearchComposition(searchInput);
    const scheduleSearch = event => {
        // 入力待ちの間に前の検索結果を反映したり、別の条件で続きを読んだりしない。
        clearTimeout(searchTimer);
        searchGeneration++;
        more.disabled = true;
        if (isSearchComposing(event)) return;
        searchTimer = setTimeout(() => { void search(); }, 300);
    };
    for (const type of ['input', 'compositionstart', 'compositionend']) {
        searchInput.addEventListener(type, scheduleSearch, { signal: context.signal });
    }
    context.addCleanup(() => clearTimeout(searchTimer));
    more.addEventListener('click', () => { void search(offset > 0); }, { signal: context.signal });
    await search();
}

async function showDetail(id, container, context) {
    const requests = stageRequests(context, refresh);
    async function refresh() {
        if (context.signal.aborted) return;
        const signal = requests.next();
        container.innerHTML = stageLoading();
        try {
            const data = await globalThis.NyaitterClientInstance.calls.getStage(id, { signal });
            if (signal.aborted) return;
            renderDetail(data, container, signal, () => {
                void openStageManageModal(id, { signal: context.signal, onUpdated: refresh });
            });
        } catch (error) {
            if (signal.aborted) return;
            container.innerHTML = `<div class="stage-empty nui-empty-text">
                <p role="alert">${escapeHTML(error.message)}</p>
                <button type="button" class="settings-secondary-button nui-button-secondary" data-stage-retry>${t('common.retry')}</button>
                <a href="#stages" class="settings-secondary-button nui-button-secondary stage-back-link">${t('stage.back_to_list_label')}</a>
            </div>`;
            container.querySelector('[data-stage-retry]').onclick = refresh;
            retryOnReconnect(error, refresh, signal);
        }
    }
    await refresh();
}

function renderDetail(data, container, signal, manage) {
    const { stage } = data;
    const user = getCurrentUser();
    const isOwner = stage.owner_id === Number(user?.id);
    const participants = Array.isArray(data.participants) ? data.participants : [];
    container.innerHTML = `<div class="nui-page stage-ui-page stage-detail">
        <section class="stage-detail-main nui-card" data-nui="card">${stageMeta(stage)}
            <h3>${escapeHTML(stage.name)}</h3>${stage.description ? `<p class="stage-description">${escapeHTML(stage.description)}</p>` : ''}
            <a class="stage-host-link" href="#profile/${escapeHTML(String(stage.owner_id ?? ''))}"><span class="stage-host-avatar" aria-hidden="true"><img class="user-icon" ${rankAvatarAttributes(data.host)} ${userAvatarAttributes({ ...(data.host || {}), id: stage.owner_id })} alt=""></span><span><strong>${escapeHTML(data.host?.name || t('dm.host_badge'))}</strong><small>${t('dm.host_badge')}</small></span></a>
            <div class="stage-join-row">
                ${entryButton(stage, data)}
                <button type="button" class="settings-secondary-button nui-button-secondary" data-stage-share title="${t('group.share_title')}">${ICONS.share}<span>${t('group.share_text')}</span></button>
                ${needsLogin(stage, data.guest) ? `<span>${t('call.login_required')}</span>` : `<span class="nui-badge">${participantRoleLabel(data)}</span>`}
                ${user && !data.guest && !isOwner ? '<div class="stage-membership" data-stage-membership role="status"></div>' : ''}
            </div>
            <p data-stage-error class="stage-feedback" role="status" aria-live="polite"></p>
        </section>
        ${participants.length ? `<section class="stage-participants nui-card" data-nui="card"><h3 class="stage-participants-title">${t('stage.participants_heading')}<span class="nui-badge">${escapeHTML(t('callview.count_people', { count: participants.length }))}</span></h3><ul class="stage-participant-list">${participants.map(participant => `<li class="stage-participant">${Number.isInteger(Number(participant.user_id)) && participant.user_id != null ? `<a class="stage-participant-link" href="#profile/${Number(participant.user_id)}"><span class="stage-host-avatar" aria-hidden="true"><img class="user-icon" ${rankAvatarAttributes(participant)} ${userAvatarAttributes({ ...participant, id: participant.user_id })} alt=""></span><span>${escapeHTML(participant.name || t('call.participant_fallback'))}</span></a>` : `<span class="stage-participant-link"><span>${escapeHTML(participant.name || t('call.participant_fallback'))}</span></span>`}<span class="nui-badge">${escapeHTML(participantRoleLabel(participant))}</span></li>`).join('')}</ul></section>` : ''}
        ${isOwner && canManageStage(data) ? `<section class="stage-host-section"><button type="button" class="stage-manage-open" data-stage-manage-open>${ICONS.sliders}<span>${t('stage.manage_button')}</span></button></section>` : ''}
    </div>`;
    const feedback = container.querySelector('[data-stage-error]');
    const report = error => { if (!signal.aborted) feedback.textContent = error.message; };
    const joinButton = container.querySelector('[data-stage-join]');
    if (joinButton) joinButton.onclick = async () => {
        joinButton.disabled = true;
        try { await openCall('stage', stage.id); }
        catch (error) { report(error); }
        finally { if (!signal.aborted) joinButton.disabled = false; }
    };
    container.querySelector('[data-stage-login]')?.addEventListener('click', showLoginGuidance, { signal });
    container.querySelector('[data-stage-share]').onclick = () => {
        void copyEntityUrl('stage', stage.id).catch(error => {
            if (!signal.aborted) feedback.textContent = error.message || t('group.share_failed');
        });
    };
    container.querySelector('[data-stage-manage-open]')?.addEventListener('click', manage, { signal });
    const membership = container.querySelector('[data-stage-membership]');
    if (membership) bindMembership(stage.id, membership, signal, report);
}

function bindMembership(id, root, signal, report) {
    const viewerId = getCurrentUser().id;
    const current = () => !signal.aborted && getCurrentUser()?.id === viewerId;
    async function load() {
        if (!current()) return;
        window.removeEventListener('online', load);
        root.textContent = t('stage.membership_loading');
        try {
            const { space } = await globalThis.NyaitterClientInstance.calls.getStageMembership(id, { signal });
            if (!current()) return;
            if (space?.id !== id) throw new Error(t('stage.membership_failed'));
            root.replaceChildren();
            if (!space.membership) return;
            root.innerHTML = `<button type="button" class="settings-secondary-button nui-button-secondary" data-stage-leave>${t('group.leave_button')}</button>`;
            root.querySelector('[data-stage-leave]').onclick = leave;
        } catch (error) {
            if (!current()) return;
            root.innerHTML = `<span class="stage-feedback">${t('stage.membership_failed')}</span>
                <button type="button" class="settings-secondary-button nui-button-secondary" data-stage-membership-retry>${t('common.retry')}</button>`;
            root.querySelector('[data-stage-membership-retry]').onclick = load;
            retryOnReconnect(error, load, signal);
        }
    }
    async function leave(event) {
        const button = event.currentTarget;
        if (!current() || button.disabled) return;
        button.disabled = true;
        try {
            if (!await showAppConfirm(t('stage.leave_confirm')) || !current()) return;
            await globalThis.NyaitterClientInstance.calls.leaveStage(id);
            if (current()) window.location.hash = '#stages';
        } catch (error) {
            report(error);
        } finally {
            if (current()) button.disabled = false;
        }
    }
    void load();
}
