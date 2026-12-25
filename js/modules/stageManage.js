import { t } from './i18n.js';
import { cacheUser } from './cache.js';
import { ICONS } from '../icons.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import { escapeHTML, showAppConfirm } from '../utils/helpers.js';
import { rankAvatarAttributes } from './rankAvatarIntegration.js';
import { createUserInvitePicker } from './userInvite.js';
import { getJoinedGroups } from './joinedGroups.js';
import '../iconsExtra.js';

// showModal() の外にある共通の確認画面は操作できないので、管理中は確認もダイアログで開く。
function confirmEndInManager(message, signal) {
    const dialog = document.createElement('dialog');
    dialog.className = 'stage-manage-dialog';
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-label', t('stagemanage.end_heading'));
    dialog.setAttribute('aria-describedby', 'stage-end-message');
    dialog.innerHTML = `<form method="dialog" class="stage-manage-body">
        <p id="stage-end-message">${escapeHTML(message)}</p>
        <div class="stage-dialog-actions">
            <button value="cancel" class="settings-secondary-button nui-button-secondary" autofocus>${t('common.cancel')}</button>
            <button value="end" class="settings-secondary-button nui-button-secondary stage-end-button" data-stage-confirm-end>${t('stagemanage.end_button')}</button>
        </div>
    </form>`;
    return new Promise(resolve => {
        const cancel = () => dialog.close();
        signal.addEventListener('abort', cancel, { once: true });
        dialog.addEventListener('close', () => {
            signal.removeEventListener('abort', cancel);
            dialog.remove();
            resolve(dialog.returnValue === 'end');
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
    });
}

const endingStages = new Map();
export function endStage(stageId, { signal, confirm = showAppConfirm } = {}) {
    const id = String(stageId);
    if (endingStages.has(id)) return endingStages.get(id);
    const ending = (async () => {
        if (signal?.aborted || !await confirm(t('stagemanage.end_confirm'), signal)) return null;
        if (signal?.aborted) return null;
        return globalThis.NyaitterClientInstance.calls.updateStage(id, { status: 'ended' }, { signal });
    })();
    endingStages.set(id, ending);
    void ending.finally(() => { if (endingStages.get(id) === ending) endingStages.delete(id); }).catch(() => {});
    return ending;
}

const inviteFields = (prefix, { buttonLabel = t('stage.invite_button_default'), note = t('stage.invite_note_default') } = {}) => `
    <label for="${prefix}-search">${t('stage.invite_id_label')}</label>
    <input id="${prefix}-search" class="nui-input" type="search" autocomplete="off" placeholder="${t('group.invite_id_placeholder')}" data-invite-input>
    <div class="user-invite-suggestions" data-invite-suggestions role="listbox" aria-label="${t('group.invite_suggestions_label')}"></div>
    <div class="user-invite-selected" data-invite-selected aria-live="polite"></div>
    <div class="user-invite-actions"><p class="stage-field-help nui-help-text">${escapeHTML(note)}</p><button class="settings-secondary-button nui-button-secondary" type="submit" data-invite-submit>${escapeHTML(buttonLabel)}</button></div>`;

export function canManageStage({ stage, role }) {
    return role === 'host' && !stage.host_absent_since && stage.status !== 'ended';
}

export function participantRoleLabel(participant) {
    if (participant.guest) return t('stage.role_guest');
    if (participant.role === 'host') return t('dm.host_badge');
    if (participant.role === 'speaker') return t('callview.role_speaker');
    return t('callview.role_audience');
}

function speakerRow(participant) {
    const userId = Number(participant.user_id);
    const hasAccount = participant.user_id != null && Number.isInteger(userId);
    const isSpeaker = participant.role === 'speaker';
    const toggle = hasAccount && !participant.guest && participant.role !== 'host'
        ? `<button type="button" class="settings-secondary-button nui-button-secondary" data-stage-speaker-toggle="${userId}">${isSpeaker ? t('call.host_demote') : t('call.host_promote')}</button>` : '';
    return `<li class="stage-speaker-row">${hasAccount ? `<span class="stage-host-avatar" aria-hidden="true"><img ${rankAvatarAttributes(participant)} ${userAvatarAttributes({ id: userId })} alt=""></span>` : ''}<span class="stage-speaker-row-name">${escapeHTML(participant.name || t('call.participant_fallback'))}</span><span class="nui-badge">${escapeHTML(participantRoleLabel(participant))}</span>${toggle}</li>`;
}

function stageManageMarkup(stage, participants = []) {
    return `<section class="stage-manage-section">
        <h3 class="stage-manage-heading">${ICONS.activity}<span>${t('stagemanage.status_heading')}</span></h3>
        <div class="stage-manage-row"><p>${stage.status === 'live' ? t('stage.status_live') : stage.status === 'ended' ? t('stage.join_ended') : t('stagemanage.status_upcoming')}</p>${stage.status === 'scheduled' ? `<button type="button" class="settings-primary-button nui-button" data-stage-status="live">${t('stage.submit_start')}</button>` : ''}</div>
    </section>
    ${stage.visibility === 'public' ? `<label class="stage-guest-toggle nui-toggle"><span class="stage-guest-toggle-copy">${t('stage.guest_toggle_label')}<span class="stage-field-help nui-help-text">${t('stage.guest_toggle_help')}</span></span><input type="checkbox" class="nui-toggle-input" role="switch" data-stage-guest-toggle ${stage.allow_guest_join ? 'checked' : ''}><span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span></label>` : ''}
    <form class="stage-manage-section" data-stage-manage-visibility>
        <h3 class="stage-manage-heading">${ICONS.globe}<span>${t('group.visibility_label')}</span></h3>
        <label for="stage-manage-visibility">${t('group.visibility_label')}<select id="stage-manage-visibility" class="nui-input" data-stage-visibility><option value="public" ${stage.visibility === 'public' ? 'selected' : ''}>${t('group.visibility.open')}</option><option value="private" ${stage.visibility === 'private' ? 'selected' : ''}>${t('stage.visibility_invited')}</option><option value="group" ${stage.visibility === 'group' ? 'selected' : ''}>${t('nav.groups')}</option></select></label>
        <label for="stage-manage-group" data-stage-manage-group-field ${stage.visibility === 'group' ? '' : 'hidden'}>${t('stage.group_field_label')}<select id="stage-manage-group" class="nui-input" data-stage-manage-group></select></label>
        <div class="user-invite-actions"><button class="settings-primary-button nui-button" type="submit" data-stage-visibility-submit>${t('common.save')}</button></div>
    </form>
    <form class="stage-manage-section user-invite-form" data-stage-manage-invite>
        <h3 class="stage-manage-heading">${ICONS.mention}<span>${t('stage.invite_section')}</span></h3>
        ${inviteFields('stage-manage-invite')}
    </form>
    <section class="stage-manage-section">
        <h3 class="stage-manage-heading">${ICONS.microphone}<span>${t('callview.role_speaker')}</span></h3>
        ${participants.length ? `<ul class="stage-speaker-list">${participants.map(speakerRow).join('')}</ul>` : ''}
        <details class="stage-form-options">
            <summary>${t('stagemanage.speaker_update_button')}</summary>
            <form class="user-invite-form" data-stage-manage-speakers>
                ${inviteFields('stage-manage-speaker', { buttonLabel: t('stagemanage.speaker_update_button'), note: t('stagemanage.speaker_note') })}
            </form>
        </details>
    </section>
    <section class="stage-manage-section">
        <h3 class="stage-manage-heading">${ICONS.phoneEnd}<span>${t('stagemanage.end_heading')}</span></h3>
        <div class="stage-manage-row"><p>${t('stagemanage.end_note')}</p><button type="button" class="settings-secondary-button nui-button-secondary stage-end-button" data-stage-status="ended">${t('stagemanage.end_button')}</button></div>
    </section>
    <p data-stage-manage-error class="stage-feedback" role="status"></p>`;
}

function bindStageManage(root, stage, stageId, { signal, onUpdated } = {}) {
    const report = error => {
        if (signal?.aborted) return;
        const target = root.querySelector('[data-stage-manage-error]');
        if (target) target.textContent = error.message;
    };
    let busy = false;
    const update = async payload => {
        if (busy) throw new Error(t('stagemanage.busy'));
        busy = true;
        try {
            const data = payload.status === 'ended'
                ? await endStage(stageId, { signal, confirm: confirmEndInManager })
                : await globalThis.NyaitterClientInstance.calls.updateStage(stageId, payload, { signal });
            if (!data) return false;
            if (!signal?.aborted) await onUpdated?.(data.stage);
            return true;
        } finally {
            busy = false;
        }
    };
    for (const button of root.querySelectorAll('[data-stage-status]')) button.onclick = async () => {
        if (busy || button.disabled) return;
        button.disabled = true;
        try { if (!await update({ status: button.dataset.stageStatus })) button.disabled = false; }
        catch (error) { report(error); button.disabled = false; }
    };
    const visibilityForm = root.querySelector('[data-stage-manage-visibility]');
    if (visibilityForm) {
        const visibilitySelect = visibilityForm.querySelector('[data-stage-visibility]');
        const groupField = visibilityForm.querySelector('[data-stage-manage-group-field]');
        const groupSelect = visibilityForm.querySelector('[data-stage-manage-group]');
        const visibilitySubmit = visibilityForm.querySelector('[data-stage-visibility-submit]');
        let groupsLoaded = false;
        const loadGroups = async () => {
            if (groupsLoaded) return;
            groupsLoaded = true;
            groupSelect.innerHTML = `<option value="">${t('post.loading_ellipsis')}</option>`;
            try {
                const data = await getJoinedGroups();
                const groups = Array.isArray(data?.groups) ? data.groups : [];
                groupSelect.innerHTML = groups.length
                    ? groups.map(group => `<option value="${escapeHTML(String(group.id))}" ${String(group.id) === String(stage.group_id ?? '') ? 'selected' : ''}>${escapeHTML(group.name || t('nav.groups'))}</option>`).join('')
                    : `<option value="">${t('stage.no_joined_groups_option')}</option>`;
            } catch (error) {
                if (!signal?.aborted) {
                    groupsLoaded = false;
                    groupSelect.innerHTML = `<option value="">${t('stage.groups_load_failed_option')}</option>`;
                }
            }
        };
        const syncVisibility = () => {
            const isGroup = visibilitySelect.value === 'group';
            groupField.hidden = !isGroup;
            if (isGroup) void loadGroups();
        };
        visibilitySelect.onchange = syncVisibility;
        syncVisibility();
        visibilityForm.onsubmit = async event => {
            event.preventDefault();
            if (busy) return;
            if (visibilitySelect.value === 'group' && !groupSelect.value) {
                report(new Error(t('stage.group_required')));
                return;
            }
            busy = true;
            visibilitySubmit.disabled = true;
            try {
                const data = await globalThis.NyaitterClientInstance.calls.updateStageVisibility(stageId, {
                    visibility: visibilitySelect.value,
                    groupId: visibilitySelect.value === 'group' ? groupSelect.value : null,
                });
                if (!signal?.aborted) await onUpdated?.(data.space);
            } catch (error) {
                report(error);
                visibilitySubmit.disabled = false;
            } finally {
                busy = false;
            }
        };
    }
    const guestToggle = root.querySelector('[data-stage-guest-toggle]');
    if (guestToggle) guestToggle.onchange = async () => {
        guestToggle.disabled = true;
        try { await update({ allow_guest_join: guestToggle.checked }); }
        catch (error) { guestToggle.checked = !guestToggle.checked; report(error); guestToggle.disabled = false; }
    };
    const inviteForm = root.querySelector('[data-stage-manage-invite]');
    if (inviteForm) {
        const submit = inviteForm.querySelector('[data-invite-submit]');
        const picker = createUserInvitePicker({
            input: inviteForm.querySelector('[data-invite-input]'),
            suggestions: inviteForm.querySelector('[data-invite-suggestions]'),
            selected: inviteForm.querySelector('[data-invite-selected]'),
            signal,
            onChange: size => { if (submit) submit.disabled = size === 0; },
        });
        if (submit) submit.disabled = true;
        inviteForm.onsubmit = async event => {
            event.preventDefault();
            if (!picker.size) return;
            if (submit) submit.disabled = true;
            try { await update({ invite_ids: picker.ids }); }
            catch (error) { report(error); if (submit) submit.disabled = false; }
        };
    }
    for (const button of root.querySelectorAll('[data-stage-speaker-toggle]')) button.onclick = async () => {
        if (busy || button.disabled) return;
        const userId = Number(button.dataset.stageSpeakerToggle);
        const current = (stage.speaker_ids || []).map(Number);
        const next = current.includes(userId) ? current.filter(id => id !== userId) : [...current, userId];
        button.disabled = true;
        try { await update({ speaker_ids: next }); }
        catch (error) { report(error); button.disabled = false; }
    };
    const speakerForm = root.querySelector('[data-stage-manage-speakers]');
    if (speakerForm) {
        const submit = speakerForm.querySelector('[data-invite-submit]');
        const picker = createUserInvitePicker({
            input: speakerForm.querySelector('[data-invite-input]'),
            suggestions: speakerForm.querySelector('[data-invite-suggestions]'),
            selected: speakerForm.querySelector('[data-invite-selected]'),
            signal,
            emptyText: t('stagemanage.speaker_empty'),
        });
        const ids = (stage.speaker_ids || []).map(Number);
        if (submit) submit.disabled = true;
        const finishSpeakerPreload = () => {
            if (!signal?.aborted && submit) submit.disabled = false;
        };
        if (ids.length) {
            void globalThis.NyaitterClientInstance.users.getBatch(ids, { signal })
                .then((data) => {
                    if (signal?.aborted) return;
                    for (const user of Array.isArray(data?.users) ? data.users : []) {
                        cacheUser(user);
                        picker.add(user);
                    }
                    finishSpeakerPreload();
                })
                .catch(report);
        } else {
            finishSpeakerPreload();
        }
        speakerForm.onsubmit = async event => {
            event.preventDefault();
            if (submit) submit.disabled = true;
            try { await update({ speaker_ids: picker.ids }); }
            catch (error) { report(error); if (submit) submit.disabled = false; }
        };
    }
}

export async function openStageManageModal(stageId, { onUpdated, signal } = {}) {
    const dialog = document.createElement('dialog');
    dialog.className = 'stage-manage-dialog';
    dialog.setAttribute('aria-labelledby', 'stage-manage-title');
    dialog.innerHTML = `<div class="stage-manage-card">
        <header class="stage-manage-header">
            <div class="stage-manage-title">
                <h2 id="stage-manage-title">${ICONS.sliders}<span>${t('stage.manage_button')}</span></h2>
                <p>${t('stagemanage.subtitle')}</p>
            </div>
            <button type="button" class="stage-manage-close" aria-label="${t('common.close')}">${ICONS.close}</button>
        </header>
        <div class="stage-manage-body" data-stage-manage-body><div class="spinner"></div></div>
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
    signal?.addEventListener('abort', close, { signal: controller.signal, once: true });
    dialog.querySelector('.stage-manage-close').onclick = close;
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
    const body = dialog.querySelector('[data-stage-manage-body]');
    const render = async () => {
        body.innerHTML = '<div class="spinner"></div>';
        let data;
        try { data = await globalThis.NyaitterClientInstance.calls.getStage(stageId, { signal: controller.signal }); }
        catch (error) {
            if (!controller.signal.aborted) body.innerHTML = `<p class="stage-feedback" role="alert">${escapeHTML(error.message)}</p>`;
            return;
        }
        if (controller.signal.aborted) return;
        if (!canManageStage(data)) {
            close();
            onUpdated?.(data.stage);
            return;
        }
        body.innerHTML = stageManageMarkup(data.stage, Array.isArray(data.participants) ? data.participants : []);
        bindStageManage(body, data.stage, stageId, {
            signal: controller.signal,
            onUpdated: async stage => {
                onUpdated?.(stage);
                if (stage?.status === 'ended') close();
                else await render();
            },
        });
    };
    dialog.showModal();
    await render();
    return { close };
}
