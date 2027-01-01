// Stage screens: list (#stages) and detail/lobby (#stage/:id), plus the create
// and manage dialogs. Zero-based rewrite of the old stagesScreen UI.

import { t } from '../../i18n.js';
import { setActiveTab } from '../../tabs.js';
import { initTabGroup } from '../../tabGroup.js';
import { DOM } from '../../../dom.js';
import { ICONS } from '../../../icons.js';
import { getCurrentUser } from '../../../state.js';
import { escapeHTML, enhanceDateTimeLocal, getUserDisplayId, showAppConfirm } from '../../../utils/helpers.js';
import { getUserIconUrl } from '../../../utils/userAvatar.js';
import { rankAvatarAttributes } from '../../rankAvatarIntegration.js';
import { showScreenCompat, getActiveScreenContext } from '../../../screenManager.js';
import { openCall } from '../../calls.js';
import { copyEntityUrl } from '../../share.js';
import { getJoinedGroups } from '../../joinedGroups.js';
import { createUserInvitePicker } from '../../userInvite.js';
import { cacheUser } from '../../cache.js';
import { guardSearchFormComposition, trackSearchComposition } from '../../../utils/searchIme.js';
import '../../../iconsExtra.js';

function visibilityLabel(stage) {
    if (stage.visibility === 'group') return t('stage.visibility_group_only');
    if (stage.visibility === 'private') return t('stage.visibility_invited');
    return t('group.visibility.open');
}

function stageStatusLabel(stage) {
    if (stage.status === 'ended') return t('stageroom.ended');
    if (stage.status === 'live') return t('stage.status_live');
    return t('stage.tab_scheduled');
}

function scheduledText(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function avatarMarkup(person, extra = '') {
    const id = person?.id ?? person?.user_id ?? person?.owner_id;
    const name = person?.name || '';
    const image = id != null && !String(id).startsWith('guest:') && !person?.guest
        ? `<img data-user-avatar ${rankAvatarAttributes({ ...person, id })} src="${escapeHTML(getUserIconUrl({ ...person, id }))}" alt="" loading="lazy">`
        : escapeHTML(Array.from(name || '?')[0]);
    return `<span class="mcs-avatar ${extra}" aria-hidden="true">${image}</span>`;
}

function participantRoleLabel(participant) {
    if (participant.guest) return t('stage.role_guest');
    if (participant.role === 'host') return t('dm.host_badge');
    if (participant.role === 'speaker') return t('callview.role_speaker');
    return t('callview.role_audience');
}

// --- create dialog ---------------------------------------------------------------

export function stageCardMarkup(stage) {
    return `<article class="mcs-stage-card" data-stage-id="${escapeHTML(String(stage.id))}" data-status="${escapeHTML(stage.status || 'live')}">
                <a class="mcs-stage-card-main" href="#stage/${encodeURIComponent(stage.id)}">
                    <div class="mcs-stage-card-meta">
                        <span class="mcs-stage-card-state" data-status="${escapeHTML(stage.status || 'live')}">${escapeHTML(stage.status === 'live' ? t('stage.status_live') : scheduledText(stage.scheduled_at) || t('stage.tab_scheduled'))}</span>
                        ${stage.joined ? `<span class="mcs-stage-card-tag">${t('group.joined_badge')}</span>` : ''}
                        <span class="mcs-stage-card-tag">${escapeHTML(visibilityLabel(stage))}</span>
                        ${stage.status === 'live' ? `<span class="mcs-stage-card-tag">${escapeHTML(t('callview.count_people', { count: stage.participant_count || 0 }))}</span>` : ''}
                    </div>
                    <h3 class="mcs-stage-card-title">${escapeHTML(stage.name || '')}</h3>
                    ${stage.description ? `<p class="mcs-stage-card-desc">${escapeHTML(stage.description)}</p>` : ''}
                </a>
                <div class="mcs-stage-card-action">
                    ${stage.status === 'live' ? `<button type="button" class="mcs-btn mcs-btn-primary mcs-stage-btn-sm" data-stage-card-join="${escapeHTML(String(stage.id))}">${t('group.join_button')}</button>` : `<a class="mcs-btn mcs-btn-secondary mcs-stage-btn-sm" href="#stage/${encodeURIComponent(stage.id)}">${t('stageroom.open_detail')}</a>`}
                </div>
            </article>`;
}

export function stageDetailMarkup({ stage, data = {}, isHost = false, membership = null, participants = [], joinLabel }) {
    const resolvedJoin = joinLabel || (stage.status === 'scheduled' && data.role === 'audience' ? t('stage.join_wait') : stage.status === 'live' ? t('group.join_button') : t('stage.join_open'));
    return `<main class="mcs-stage-detail">
        <section class="mcs-stage-detail-main">
            <div class="mcs-stage-detail-meta">
                <span class="mcs-stage-card-state" data-status="${escapeHTML(stage.status || 'live')}">${escapeHTML(stageStatusLabel(stage))}</span>
                <span class="mcs-stage-card-tag">${escapeHTML(visibilityLabel(stage))}</span>
            </div>
            <h1 class="mcs-stage-detail-title">${escapeHTML(stage.name || '')}</h1>
            ${stage.description ? `<p class="mcs-stage-detail-desc">${escapeHTML(stage.description)}</p>` : ''}
            ${stage.status === 'scheduled' && stage.scheduled_at ? `<p class="mcs-stage-detail-schedule">${escapeHTML(t('stage.tab_scheduled'))}: <strong>${escapeHTML(scheduledText(stage.scheduled_at))}</strong></p>` : ''}
            ${stage.guest_host
                ? `<div class="mcs-stage-host-link">
                ${avatarMarkup({ ...(data.host || {}), id: null, guest: true })}
                <span class="mcs-stage-host-copy"><strong>${escapeHTML(data.host?.name || t('stage.role_guest'))}</strong><span>${t('dm.host_badge')}</span></span>
            </div>`
                : `<a class="mcs-stage-host-link" href="#profile/${escapeHTML(String(stage.owner_id ?? ''))}">
                ${avatarMarkup(data.host || { id: stage.owner_id })}
                <span class="mcs-stage-host-copy"><strong>${escapeHTML(data.host?.name || t('dm.host_badge'))}</strong><span>${t('dm.host_badge')}</span></span>
            </a>`}
            <div class="mcs-stage-detail-actions">
                ${stage.status !== 'ended' ? `<button type="button" class="mcs-btn mcs-btn-primary" data-stage-join>${escapeHTML(resolvedJoin)}</button>` : ''}
                <button type="button" class="mcs-btn mcs-btn-secondary" data-stage-share>${ICONS.share}<span>${t('group.share_text')}</span></button>
                ${isHost && stage.status !== 'ended' ? `<button type="button" class="mcs-btn mcs-btn-secondary" data-stage-manage-open>${ICONS.sliders}<span>${t('stage.manage_button')}</span></button>` : ''}
                ${membership ? `<button type="button" class="mcs-btn mcs-btn-secondary" data-stage-leave>${t('group.leave_button')}</button>` : ''}
            </div>
            <p class="mcs-stage-form-error" data-stage-error role="status" aria-live="polite"></p>
        </section>
        ${participants.length ? `<section class="mcs-stage-detail-participants">
            <h2 class="mcs-stage-section-title">${t('stage.participants_heading')}<span class="mcs-count">${participants.length}</span></h2>
            <ul class="mcs-stage-participant-list">${participants.map((participant) => `<li class="mcs-stage-participant">
                ${avatarMarkup(participant)}
                <span class="mcs-stage-participant-copy">
                    <strong>${escapeHTML(participant.name || t('call.participant_fallback'))}</strong>
                    <span class="mcs-stage-hint">${escapeHTML(participantRoleLabel(participant))}${participant.guest ? '' : ` · ${escapeHTML(getUserDisplayId({ id: participant.user_id, nyaitter_id: participant.nyaitter_id, handle_id: participant.handle_id }))}`}</span>
                </span>
            </li>`).join('')}</ul>
        </section>` : ''}
    </main>`;
}

export function createStageDialog(context, onCreated) {
    const guest = !getCurrentUser();
    const dialog = document.createElement('dialog');
    dialog.className = 'mcs-stage-dialog';
    dialog.setAttribute('aria-labelledby', 'mcs-stage-create-title');
    dialog.innerHTML = `<div class="mcs-stage-dialog-card" tabindex="-1" autofocus>
        <header class="mcs-stage-dialog-head"><h2 id="mcs-stage-create-title">${t('stage.create_title')}</h2><button type="button" class="mcs-icon-button" data-stage-close aria-label="${t('common.close')}">${ICONS.close}</button></header>
        <form class="mcs-stage-form" data-stage-create novalidate>
            <div class="mcs-stage-dialog-body">
                <label class="mcs-field"><span>${t('stage.name_label')}</span><input class="mcs-input nui-input" name="name" maxlength="50" placeholder="${t('stage.name_placeholder')}" required></label>
                <label class="mcs-field"><span>${t('report.description_label')}</span><textarea class="mcs-input nui-input" name="description" maxlength="2000" rows="3" placeholder="${t('stage.description_placeholder')}"></textarea></label>
                <div class="mcs-stage-form-row">
                    <label class="mcs-field"><span>${t('group.visibility_label')}</span><span class="mcs-select-wrap"><select class="mcs-select nui-input" name="visibility"${guest ? ' disabled' : ''}>${guest ? `<option value="public" selected>${t('group.visibility.open')}</option>` : `<option value="public">${t('group.visibility.open')}</option><option value="private">${t('stage.visibility_invited')}</option><option value="group">${t('nav.groups')}</option>`}</select><span class="mcs-select-arrow" aria-hidden="true">${ICONS.chevron_down}</span></span></label>
                    ${guest ? '' : `<label class="mcs-field" data-stage-group-field hidden><span>${t('stage.group_field_label')}</span><span class="mcs-select-wrap"><select class="mcs-select nui-input" name="group_id"></select><span class="mcs-select-arrow" aria-hidden="true">${ICONS.chevron_down}</span></span></label>`}
                    <label class="mcs-field"><span>${t('stage.scheduled_label')}</span><input class="mcs-input nui-input" name="scheduled_at" type="datetime-local"><span class="mcs-stage-hint">${t('stage.scheduled_help')}</span></label>
                </div>
                <p class="mcs-stage-hint" data-stage-group-help hidden>${t('stage.group_field_help')}</p>
                ${guest
                    ? `<p class="mcs-stage-hint" data-stage-guest-locked>${t('stage.guest_locked_note')}</p>`
                    : `<label class="mcs-stage-toggle nui-toggle"><span class="nui-toggle-label">${t('stage.guest_toggle_label')}</span><input type="checkbox" class="nui-toggle-input" role="switch" name="allow_guest_join"><span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span></label>`}
            </div>
            <footer class="mcs-stage-dialog-foot">
                <p class="mcs-stage-form-error" data-stage-create-error role="alert"></p>
                <div class="mcs-stage-dialog-actions">
                    <button type="button" class="mcs-btn mcs-btn-secondary" data-stage-close>${t('common.cancel')}</button>
                    <button type="submit" class="mcs-btn mcs-btn-primary" data-stage-submit>${t('stage.submit_start')}</button>
                </div>
            </footer>
        </form>
    </div>`;
    document.body.append(dialog);
    const nativeShowModal = dialog.showModal.bind(dialog);
    dialog.showModal = () => {
        nativeShowModal();
        // Initial focus goes to the dialog card, not the × button, so the dialog
        // does not open with an accent focus ring on the close control.
        dialog.querySelector('.mcs-stage-dialog-card')?.focus?.({ preventScroll: true });
    };
    context?.addCleanup(() => dialog.remove());
    for (const button of dialog.querySelectorAll('[data-stage-close]')) button.onclick = () => dialog.close();
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    const form = dialog.querySelector('form');
    const groupField = form.querySelector('[data-stage-group-field]');
    const groupHelp = form.querySelector('[data-stage-group-help]');
    const groupSelect = form.elements.group_id;
    let groupsLoaded = false;
    const loadGroups = async () => {
        if (groupsLoaded || !groupSelect) return;
        groupsLoaded = true;
        groupSelect.innerHTML = `<option value="">${t('post.loading_ellipsis')}</option>`;
        try {
            const data = await getJoinedGroups();
            const groups = Array.isArray(data?.groups) ? data.groups : [];
            groupSelect.innerHTML = groups.length
                ? groups.map((group) => `<option value="${escapeHTML(String(group.id))}">${escapeHTML(group.name || t('nav.groups'))}</option>`).join('')
                : `<option value="">${t('stage.no_joined_groups_option')}</option>`;
        } catch (_) {
            if (!context?.signal?.aborted) {
                groupsLoaded = false;
                groupSelect.innerHTML = `<option value="">${t('stage.groups_load_failed_option')}</option>`;
            }
        }
    };
    const syncVisibility = () => {
        const isGroup = !guest && form.elements.visibility.value === 'group';
        if (groupField) groupField.hidden = !isGroup;
        if (groupHelp) groupHelp.hidden = !isGroup;
        if (isGroup && groupSelect) void loadGroups();
    };
    form.elements.visibility.onchange = syncVisibility;
    syncVisibility();
    enhanceDateTimeLocal(form.elements.scheduled_at);
    form.elements.scheduled_at.oninput = () => {
        form.querySelector('[data-stage-submit]').textContent = form.elements.scheduled_at.value ? t('stage.submit_schedule') : t('stage.submit_start');
    };
    form.onsubmit = async (event) => {
        event.preventDefault();
        const button = form.querySelector('[data-stage-submit]');
        const feedback = form.querySelector('[data-stage-create-error]');
        feedback.textContent = '';
        if (!form.elements.name.value.trim()) {
            feedback.textContent = t('stage.name_label');
            form.elements.name.focus();
            return;
        }
        if (!guest && form.elements.visibility.value === 'group' && !groupSelect?.value) {
            feedback.textContent = t('stage.group_required');
            return;
        }
        button.disabled = true;
        try {
            const date = form.elements.scheduled_at.value;
            const visibility = guest ? 'public' : form.elements.visibility.value;
            const data = await globalThis.NyaitterClientInstance.calls.createStage({
                name: form.elements.name.value.trim(),
                description: form.elements.description.value.trim(),
                visibility,
                group_id: visibility === 'group' ? groupSelect.value : null,
                scheduled_at: date ? new Date(date).toISOString() : null,
                allow_guest_join: guest ? true : form.elements.allow_guest_join.checked,
                invite_ids: [],
            });
            if (!context?.signal?.aborted) {
                dialog.close();
                onCreated?.(data.stage);
                if (date) window.location.hash = `#stage/${encodeURIComponent(data.stage.id)}`;
                else await openCall('stage', data.stage.id).catch(() => { window.location.hash = `#stage/${encodeURIComponent(data.stage.id)}`; });
            }
        } catch (error) {
            if (!context?.signal?.aborted) feedback.textContent = error.message || String(error);
        } finally {
            if (button.isConnected) button.disabled = false;
        }
    };
    return dialog;
}

// --- manage dialog (lobby, host only) --------------------------------------------

export async function openStageManageDialog(stageId, { onUpdated } = {}) {
    const dialog = document.createElement('dialog');
    dialog.className = 'mcs-stage-dialog mcs-stage-manage-dialog';
    dialog.setAttribute('aria-labelledby', 'mcs-stage-manage-title');
    dialog.innerHTML = `<div class="mcs-stage-dialog-card" tabindex="-1" autofocus>
        <header class="mcs-stage-dialog-head"><h2 id="mcs-stage-manage-title">${t('stageroom.manage_title')}</h2><button type="button" class="mcs-icon-button" data-manage-close aria-label="${t('common.close')}">${ICONS.close}</button></header>
        <div class="mcs-stage-dialog-body" data-manage-body><div class="spinner"></div></div>
    </div>`;
    document.body.append(dialog);
    const controller = new AbortController();
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        controller.abort();
        dialog.close();
        dialog.remove();
    };
    dialog.querySelector('[data-manage-close]').onclick = close;
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
    const body = dialog.querySelector('[data-manage-body]');
    let invitePicker = null;

    const render = async () => {
        body.innerHTML = '<div class="spinner"></div>';
        let data;
        try { data = await globalThis.NyaitterClientInstance.calls.getStage(stageId, { signal: controller.signal }); }
        catch (error) {
            if (!controller.signal.aborted) body.innerHTML = `<p class="mcs-stage-form-error" role="alert">${escapeHTML(error.message)}</p>`;
            return;
        }
        if (controller.signal.aborted) return;
        const stage = data.stage;
        const guestHost = Boolean(data.guest_host);
        const speakers = (Array.isArray(data.participants) ? data.participants : []).filter((p) => p.role === 'speaker' && !p.guest).map((p) => ({ ...p, user_id: Number(p.user_id), id: Number(p.user_id) }));
        const knownSpeakerIds = (stage.speaker_ids || []).map(Number).filter(Number.isInteger);
        body.innerHTML = `
            <section class="mcs-stage-sheet-section">
                <div class="mcs-stage-manage-row">
                    <span>${escapeHTML(stageStatusLabel(stage))}</span>
                    ${stage.status === 'scheduled' ? `<button type="button" class="mcs-btn mcs-btn-primary" data-manage-status="live">${t('stageroom.manage_start')}</button>` : ''}
                    ${stage.status !== 'ended' ? `<button type="button" class="mcs-btn mcs-btn-secondary mcs-stage-danger-button" data-manage-status="ended">${t('stageroom.manage_end')}</button>` : ''}
                </div>
                ${guestHost
                    ? `<p class="mcs-stage-hint" data-stage-guest-locked>${t('stage.guest_locked_note')}</p>`
                    : `<label class="mcs-stage-toggle nui-toggle"><span class="nui-toggle-label">${t('stage.guest_toggle_label')}</span><input type="checkbox" class="nui-toggle-input" role="switch" data-manage-guest ${stage.allow_guest_join ? 'checked' : ''}><span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span></label>`}
            </section>
            ${guestHost ? '' : `<section class="mcs-stage-sheet-section">
                <h3>${t('group.visibility_label')}</h3>
                <div class="mcs-stage-visibility-row">
                    <label class="mcs-field mcs-stage-visibility-field"><span class="mcs-sr-only">${t('group.visibility_label')}</span><span class="mcs-select-wrap"><select class="mcs-select nui-input" data-manage-visibility aria-label="${t('group.visibility_label')}">
                        <option value="public" ${stage.visibility === 'public' ? 'selected' : ''}>${t('group.visibility.open')}</option>
                        <option value="private" ${stage.visibility === 'private' ? 'selected' : ''}>${t('stage.visibility_invited')}</option>
                        <option value="group" ${stage.visibility === 'group' ? 'selected' : ''}>${t('nav.groups')}</option>
                    </select><span class="mcs-select-arrow" aria-hidden="true">${ICONS.chevron_down}</span></span></label>
                    <label class="mcs-field mcs-stage-visibility-field" data-manage-group-field ${stage.visibility === 'group' ? '' : 'hidden'}><span>${t('stage.group_field_label')}</span><span class="mcs-select-wrap"><select class="mcs-select nui-input" data-manage-group></select><span class="mcs-select-arrow" aria-hidden="true">${ICONS.chevron_down}</span></span></label>
                    <button type="button" class="mcs-btn mcs-btn-secondary mcs-stage-btn-sm" data-manage-visibility-save>${t('common.save')}</button>
                </div>
            </section>`}
            <section class="mcs-stage-sheet-section">
                <h3>${t('stageroom.speakers')} <span class="mcs-count">${speakers.length}</span></h3>
                ${speakers.length ? `<ul class="mcs-stage-speaker-list">${speakers.map((person) => `<li class="mcs-stage-speaker-row">${avatarMarkup(person)}<span class="mcs-stage-speaker-name">${escapeHTML(person.name ? `@${person.name}` : t('call.participant_fallback'))}</span><button type="button" class="mcs-btn mcs-btn-secondary mcs-stage-btn-sm" data-manage-remove-speaker="${escapeHTML(String(person.user_id))}">${t('stageroom.manage_demote')}</button></li>`).join('')}</ul>` : ''}
                <div class="mcs-stage-invite-form">
                    <label class="mcs-field"><span>${t('stageroom.manage_invite_label')}</span><input class="mcs-input nui-input" type="search" autocomplete="off" placeholder="${t('group.invite_id_placeholder')}" data-invite-input></label>
                    <div class="user-invite-suggestions" data-invite-suggestions role="listbox" aria-label="${t('group.invite_suggestions_label')}"></div>
                    <div class="user-invite-selected" data-invite-selected aria-live="polite"></div>
                    <div class="mcs-stage-invite-actions"><button type="button" class="mcs-btn mcs-btn-secondary mcs-stage-btn-sm" data-invite-submit disabled>${t('stageroom.manage_invite_add')}</button></div>
                </div>
            </section>
            <p class="mcs-stage-form-error" data-manage-error role="alert"></p>`;
        const report = (error) => { if (!controller.signal.aborted) { const el = body.querySelector('[data-manage-error]'); if (el) el.textContent = error?.message || String(error); } };
        const update = async (payload) => {
            try {
                const result = await globalThis.NyaitterClientInstance.calls.updateStage(stageId, payload, { signal: controller.signal });
                if (result?.stage) {
                    await onUpdated?.(result.stage);
                    if (result.stage.status === 'ended') close();
                    else await render();
                }
            } catch (error) { report(error); }
        };
        for (const button of body.querySelectorAll('[data-manage-status]')) button.onclick = async () => {
            const status = button.dataset.manageStatus;
            if (status === 'ended' && !await showAppConfirm(t('stagemanage.end_confirm'))) return;
            button.disabled = true;
            await update({ status });
        };
        body.querySelector('[data-manage-guest]')?.addEventListener('change', async (event) => {
            const checkbox = event.target;
            checkbox.disabled = true;
            try {
                await globalThis.NyaitterClientInstance.calls.updateStage(stageId, { allow_guest_join: checkbox.checked }, { signal: controller.signal });
                await onUpdated?.(null);
            } catch (error) { checkbox.checked = !checkbox.checked; report(error); checkbox.disabled = false; }
        });
        const visibilitySelect = body.querySelector('[data-manage-visibility]');
        if (visibilitySelect) {
            const groupField = body.querySelector('[data-manage-group-field]');
            const groupSelect = body.querySelector('[data-manage-group]');
            let groupsLoaded = false;
            const loadGroups = async () => {
                if (groupsLoaded) return;
                groupsLoaded = true;
                groupSelect.innerHTML = `<option value="">${t('post.loading_ellipsis')}</option>`;
                try {
                    const data = await getJoinedGroups();
                    const groups = Array.isArray(data?.groups) ? data.groups : [];
                    groupSelect.innerHTML = groups.length
                        ? groups.map((group) => `<option value="${escapeHTML(String(group.id))}" ${String(group.id) === String(stage.group_id ?? '') ? 'selected' : ''}>${escapeHTML(group.name || t('nav.groups'))}</option>`).join('')
                        : `<option value="">${t('stage.no_joined_groups_option')}</option>`;
                } catch (_) {
                    groupsLoaded = false;
                    groupSelect.innerHTML = `<option value="">${t('stage.groups_load_failed_option')}</option>`;
                }
            };
            const syncVisibility = () => {
                const isGroup = visibilitySelect.value === 'group';
                groupField.hidden = !isGroup;
                if (isGroup) void loadGroups();
            };
            visibilitySelect.onchange = syncVisibility;
            syncVisibility();
            body.querySelector('[data-manage-visibility-save]').onclick = async (event) => {
                if (visibilitySelect.value === 'group' && !groupSelect.value) { report(new Error(t('stage.group_required'))); return; }
                event.currentTarget.disabled = true;
                try {
                    await globalThis.NyaitterClientInstance.calls.updateStageVisibility(stageId, {
                        visibility: visibilitySelect.value,
                        groupId: visibilitySelect.value === 'group' ? groupSelect.value : null,
                    }, { signal: controller.signal });
                    await onUpdated?.(null);
                    await render();
                } catch (error) { report(error); if (event.currentTarget.isConnected) event.currentTarget.disabled = false; }
            };
        }
        invitePicker?.abort?.();
        inviteController = new AbortController();
        const submit = body.querySelector('[data-invite-submit]');
        const picker = createUserInvitePicker({
            input: body.querySelector('[data-invite-input]'),
            suggestions: body.querySelector('[data-invite-suggestions]'),
            selected: body.querySelector('[data-invite-selected]'),
            signal: inviteController.signal,
            excludeIds: knownSpeakerIds,
            emptyText: '',
            onChange: (size) => { if (submit) submit.disabled = size === 0; },
        });
        invitePicker = { abort: () => inviteController.abort() };
        if (knownSpeakerIds.length) {
            void globalThis.NyaitterClientInstance.users.getBatch(knownSpeakerIds, { signal: inviteController.signal })
                .then((result) => {
                    if (inviteController.signal.aborted) return;
                    for (const user of Array.isArray(result?.users) ? result.users : []) { cacheUser(user); picker.add(user); }
                })
                .catch(() => {});
        }
        submit.onclick = async () => {
            if (!picker.ids.length) return;
            submit.disabled = true;
            const ids = [...new Set([...knownSpeakerIds, ...picker.ids.map(Number)])];
            await update({ speaker_ids: ids });
        };
        for (const button of body.querySelectorAll('[data-manage-remove-speaker]')) button.onclick = async () => {
            const target = Number(button.dataset.manageRemoveSpeaker);
            button.disabled = true;
            await update({ speaker_ids: knownSpeakerIds.filter((uid) => uid !== target) });
        };
    };
    let inviteController = new AbortController();
    const originalClose = close;
    const closeWithAbort = () => { inviteController.abort(); originalClose(); };
    dialog.querySelector('[data-manage-close]').onclick = closeWithAbort;
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); closeWithAbort(); });
    dialog.showModal();
    dialog.querySelector('.mcs-stage-dialog-card')?.focus?.({ preventScroll: true });
    await render();
    return { close: closeWithAbort };
}

// --- list ------------------------------------------------------------------------

export async function showStagesScreen(stageId, showScreenFn) {
    showScreenCompat('stages-screen', showScreenFn);
    const context = getActiveScreenContext();
    const container = document.getElementById('stages-content');
    if (!container) return;
    DOM.pageHeaderMain.innerHTML = stageId
        ? `<div class="header-with-back-button"><a href="#stages" class="header-back-btn" aria-label="${t('stage.back_to_list_label')}">${ICONS.back}</a><h2 id="page-title">${t('stage.page_title')}</h2></div>`
        : `<div class="header-with-action-button"><h2 id="page-title">${t('stage.page_title')}</h2><button type="button" class="header-action-btn" data-nui-feature="stageCreate" data-stage-open-create>${t('common.create')}</button></div>`;
    container.innerHTML = `<div class="mcs-stages"><div class="spinner" aria-label="${t('common.loading')}"></div></div>`;
    try {
        if (stageId) await showStageDetail(stageId, container, context);
        else await showStageList(container, context);
    } catch (error) {
        if (!context?.signal?.aborted) {
            container.innerHTML = `<div class="mcs-stages"><div class="mcs-stage-empty-block"><p role="alert">${escapeHTML(error.message)}</p><a href="#stages" class="mcs-btn mcs-btn-secondary">${t('stage.back_to_list_label')}</a></div></div>`;
        }
    }
}

async function showStageList(container, context) {
    container.innerHTML = `<main class="mcs-stages">
        <div class="mcs-stages-toolbar">
            <form class="mcs-stages-search" data-stage-search role="search">
                <span class="mcs-stages-search-icon" aria-hidden="true">${ICONS.explore}</span>
                <input class="nui-input" type="search" name="query" aria-label="${t('stage.search_label')}" placeholder="${t('stage.search_label')}" autocomplete="off">
            </form>
            <div class="search-tabs nui-tabs" data-nui="tabs" role="tablist" aria-label="${t('stage.tabs_label')}">
                <button type="button" class="tab-button nui-tab active is-active" data-stage-filter="all" role="tab" aria-selected="true">${t('timeline.tab.all')}</button>
                <button type="button" class="tab-button nui-tab" data-stage-filter="live" role="tab" aria-selected="false">${t('stage.status_live')}</button>
                <button type="button" class="tab-button nui-tab" data-stage-filter="scheduled" role="tab" aria-selected="false">${t('stage.tab_scheduled')}</button>
                <button type="button" class="tab-button nui-tab" data-stage-filter="joined" role="tab" aria-selected="false">${t('stage.joined_filter')}</button>
            </div>
        </div>
        <p class="mcs-stages-error" data-stage-error role="status" aria-live="polite"></p>
        <div class="mcs-stage-list" data-stage-list></div>
        <div class="mcs-stages-footer"><button type="button" class="mcs-btn mcs-btn-secondary" data-stage-more hidden>${t('stage.more_button')}</button></div>
    </main>`;
    const dialog = createStageDialog(context);
    DOM.pageHeader.querySelector('[data-stage-open-create]')?.addEventListener('click', () => dialog?.showModal(), { signal: context?.signal });
    let offset = 0;
    let filter = 'all';
    let searchGeneration = 0;
    let searchTimer = null;
    const stages = new Map();
    const list = container.querySelector('[data-stage-list]');
    const more = container.querySelector('[data-stage-more]');

    function renderList() {
        const visible = [...stages.values()].filter((stage) => {
            if (filter === 'joined') return Boolean(stage.joined);
            return filter === 'all' || stage.status === filter;
        });
        if (!visible.length) {
            const emptyKey = filter === 'live' ? 'stage.empty_live' : filter === 'scheduled' ? 'stage.empty_scheduled' : filter === 'joined' ? 'stage.empty_joined' : 'stage.empty_none';
            list.innerHTML = `<div class="mcs-stage-empty-block"><p>${t(emptyKey)}</p></div>`;
            return;
        }
        list.innerHTML = visible.map((stage) => stageCardMarkup(stage)).join('');
    }

    async function search(append = false) {
        clearTimeout(searchTimer);
        const version = ++searchGeneration;
        const isCurrent = () => !context?.signal?.aborted && version === searchGeneration;
        if (!append) { offset = 0; stages.clear(); more.hidden = true; }
        const query = container.querySelector('[name="query"]').value;
        more.disabled = true;
        container.querySelector('[data-stage-error]').textContent = '';
        try {
            const data = await globalThis.NyaitterClientInstance.calls.listStages({ query, offset }, { signal: context?.signal });
            if (!isCurrent()) return;
            for (const stage of data.stages || []) stages.set(stage.id, stage);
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

    const tabBar = container.querySelector('.mcs-stages-toolbar [role="tablist"]');
    const getStageTabKey = (button) => button.dataset.stageFilter;
    const tabGroup = initTabGroup({
        container: tabBar,
        tabSelector: '[data-stage-filter]',
        getTabKey: getStageTabKey,
        enableSwipe: false,
        onTabChange: (key) => {
            filter = key;
            setActiveTab(tabBar, key, { getKey: getStageTabKey });
            renderList();
        },
    });
    context?.addCleanup(() => tabGroup.destroy());
    list.addEventListener('click', (event) => {
        const button = event.target.closest('[data-stage-card-join]');
        if (!button) return;
        event.preventDefault();
        button.disabled = true;
        void openCall('stage', button.dataset.stageCardJoin)
            .catch((error) => { if (!context?.signal?.aborted) container.querySelector('[data-stage-error]').textContent = error.message; })
            .finally(() => { if (button.isConnected) button.disabled = false; });
    }, { signal: context?.signal });
    const searchForm = container.querySelector('[data-stage-search]');
    guardSearchFormComposition(searchForm);
    searchForm.addEventListener('submit', (event) => { event.preventDefault(); void search(); }, { signal: context?.signal });
    const searchInput = searchForm.querySelector('[name="query"]');
    const isComposing = trackSearchComposition(searchInput);
    searchInput.addEventListener('input', (event) => {
        clearTimeout(searchTimer);
        searchGeneration += 1;
        more.disabled = true;
        if (isComposing(event)) return;
        searchTimer = setTimeout(() => { void search(); }, 300);
    }, { signal: context?.signal });
    searchInput.addEventListener('compositionend', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { void search(); }, 300);
    }, { signal: context?.signal });
    context?.addCleanup(() => clearTimeout(searchTimer));
    more.addEventListener('click', () => { void search(true); }, { signal: context?.signal });
    await search();
}

// --- detail / lobby ---------------------------------------------------------------

async function showStageDetail(id, container, context) {
    const data = await globalThis.NyaitterClientInstance.calls.getStage(id, { signal: context?.signal });
    if (context?.signal?.aborted) return;
    const stage = data.stage;
    const isHost = data.role === 'host' || (Boolean(getCurrentUser()) && stage.owner_id != null && Number(stage.owner_id) === Number(getCurrentUser()?.id));
    let membership = null;
    if (getCurrentUser() && !isHost) {
        try {
            const membershipData = await globalThis.NyaitterClientInstance.calls.getStageMembership(id, { signal: context?.signal });
            membership = membershipData?.space?.membership || null;
        } catch (_) { membership = null; }
        if (context?.signal?.aborted) return;
    }
    const participants = Array.isArray(data.participants) ? data.participants : [];
    const joinLabel = stage.status === 'scheduled' && data.role === 'audience' ? t('stage.join_wait') : stage.status === 'live' ? t('group.join_button') : t('stage.join_open');

    container.innerHTML = stageDetailMarkup({ stage, data, isHost, membership, participants, joinLabel });

    const report = (error) => { if (!context?.signal?.aborted) container.querySelector('[data-stage-error]').textContent = error.message || String(error); };
    const joinButton = container.querySelector('[data-stage-join]');
    if (joinButton) {
        joinButton.onclick = async () => {
            joinButton.disabled = true;
            try { await openCall('stage', id); }
            catch (error) { report(error); }
            finally { if (joinButton.isConnected) joinButton.disabled = false; }
        };
    }
    const shareButton = container.querySelector('[data-stage-share]');
    if (shareButton) {
        shareButton.onclick = () => {
            void copyEntityUrl('stage', id).catch((error) => report({ message: error.message || t('group.share_failed') }));
        };
    }
    const leaveButton = container.querySelector('[data-stage-leave]');
    if (leaveButton) {
        leaveButton.onclick = async () => {
            if (!await showAppConfirm(t('stage.leave_confirm'))) return;
            leaveButton.disabled = true;
            try {
                await globalThis.NyaitterClientInstance.calls.leaveStage(id);
                if (!context?.signal?.aborted) window.location.hash = '#stages';
            } catch (error) { report(error); if (leaveButton.isConnected) leaveButton.disabled = false; }
        };
    }
    const manageButton = container.querySelector('[data-stage-manage-open]');
    if (manageButton) {
        manageButton.onclick = () => {
            void openStageManageDialog(id, {
                onUpdated: () => { if (!context?.signal?.aborted) void showStageDetail(id, container, context); },
            });
        };
    }
}
