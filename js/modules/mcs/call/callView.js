// Call panel markup and keyed participant list rendering.

import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import { rankAvatarAttributes } from '../../rankAvatarIntegration.js';
import { escapeHTML, getUserDisplayId } from '../../../utils/helpers.js';
import { getUserIconUrl } from '../../../utils/userAvatar.js';
import '../../../iconsExtra.js';

export const roleName = (role) => ({
    host: t('dm.host_badge'),
    speaker: t('callview.role_speaker'),
    audience: t('callview.role_audience'),
    member: t('call.participant_fallback'),
})[role] || t('call.participant_fallback');

const initial = (name) => escapeHTML(Array.from(name || '?')[0]);

export const avatar = (person, extra = '') => {
    const name = typeof person === 'string' ? person : person?.name;
    const id = person?.id ?? person?.user_id;
    const image = id && !String(id).startsWith('guest:')
        ? `<img data-user-avatar ${rankAvatarAttributes({ ...person, id })} src="${escapeHTML(getUserIconUrl({ ...person, id }))}" alt="" decoding="async">`
        : initial(name);
    return `<span class="mcs-avatar ${extra}" aria-hidden="true">${image}</span>`;
};

const tool = (action, icon, label, attributes = '') =>
    `<button type="button" class="mcs-tool" data-call-action="${action}" title="${label}" aria-label="${label}" ${attributes}>${icon}<span>${label}</span></button>`;

const device = (kind, label, icon, enabled) =>
    `<label class="mcs-device-toggle" title="${label}"><input type="checkbox" aria-label="${label}" data-call-device="${kind}" ${enabled ? '' : 'disabled'}>${icon}<span class="mcs-device-label">${label}</span></label>`;

const inputSelect = (kind, label) =>
    `<label class="mcs-field"><span>${label}</span><span class="mcs-select-wrap"><select class="mcs-select nui-input" data-call-input-select="${kind}" aria-label="${t('callview.select_label', { label })}"></select></span></label>`;

const qualitySlider = () => `<div class="mcs-quality">
    <h4>${t('callview.quality_label')}</h4>
    <input type="range" class="mcs-quality-slider" min="0" max="2" step="1" value="1" data-call-quality aria-label="${t('callview.quality_label')}">
    <div class="mcs-quality-ticks" aria-hidden="true">
        <span data-quality-tick="fast">${t('callview.quality_fast')}</span>
        <span data-quality-tick="auto">${t('callview.quality_auto')}</span>
        <span data-quality-tick="super">${t('callview.quality_super')}</span>
    </div>
    <p class="mcs-quality-desc" data-call-quality-desc></p>
</div>`;

const settingsModal = (audience, suffix = '') => `<div class="mcs-settings-overlay" data-call-settings hidden role="dialog" aria-modal="true" aria-labelledby="mcs-settings-title${suffix}">
    <div class="mcs-settings-card nui-modal">
        <header class="mcs-settings-header">
            <h3 id="mcs-settings-title${suffix}">${t('callview.settings_title')}</h3>
            <button type="button" class="mcs-icon-button" data-call-action="close-settings" aria-label="${t('common.close')}">${ICONS.close}</button>
        </header>
        <div class="mcs-settings-body">
            <section class="mcs-settings-section">
                ${qualitySlider()}
                <button data-call-action="repair" type="button" class="mcs-btn mcs-btn-secondary" hidden>${t('call.repair')}</button>
            </section>
            <section class="mcs-settings-section" data-call-audio-mode-section ${audience ? 'hidden' : ''}>
                <h4>${t('call.audio_mode')}</h4>
                <div class="mcs-segmented" role="radiogroup" aria-label="${t('call.audio_mode')}" data-call-audio-mode-group>
                    <button type="button" class="mcs-seg-btn is-active" data-audio-mode="voice" aria-pressed="true">${t('call.clear_voice')}</button>
                    <button type="button" class="mcs-seg-btn" data-audio-mode="music" aria-pressed="false">${t('call.original_sound')}</button>
                </div>
            </section>
            <section class="mcs-settings-section" data-call-output-section hidden>
                <div class="mcs-fields">${inputSelect('output', t('call.speaker'))}</div>
            </section>
            <section class="mcs-settings-section" data-call-settings-devices ${audience ? 'hidden' : ''}>
                <h4>${t('callview.devices_heading')}</h4>
                <div class="mcs-fields">${inputSelect('audio', t('call.device_microphone'))}${inputSelect('video', t('call.device_camera'))}</div>
            </section>
            <section class="mcs-settings-section">
                <label class="mcs-field"><span>${t('call.appearance')}</span><select class="mcs-select nui-input" data-call-appearance>
                    <option value="night">${t('call.night')}</option>
                    <option value="day">${t('call.day')}</option>
                    <option value="system">${t('call.match_app')}</option>
                </select></label>
            </section>
        </div>
    </div>
</div>`;

const rosterCaches = new WeakMap();

export function releaseCallView(panel) {
    rosterCaches.delete(panel);
}

export function callMarkup(kind, info, user, canCapture, uid = '') {
    const suffix = uid === '' ? '' : `-${uid}`;
    const isStage = kind === 'stage';
    const audience = info.role === 'audience';
    const waiting = isStage && audience && info.stage?.status === 'scheduled';
    const liveListener = isStage && audience && info.stage?.status === 'live';
    const title = info.stage?.name || info.title || t('call.title_fallback');
    return `
        <header class="mcs-call-header">
            <div class="mcs-header-title">
                <span class="mcs-header-icon" aria-hidden="true">${isStage ? ICONS.activity : ICONS.phone}</span>
                <div class="mcs-header-copy">
                    <h2 id="call-title${suffix}">${escapeHTML(title)}</h2>
                    <p class="mcs-header-meta">
                        <span data-call-connection>${isStage ? t('stage.page_title') : t('call.title_fallback')}</span>
                        <span data-call-header-count></span>
                        <time data-call-timer></time>
                    </p>
                </div>
            </div>
            <button type="button" class="mcs-quality-pill" data-call-quality-pill data-call-action="settings" data-mode="auto" title="${t('callview.settings_title')}" aria-label="${t('callview.settings_title')}" hidden>
                <span class="mcs-quality-dot" aria-hidden="true">${ICONS.callSignal}</span>
                <span data-call-quality-pill-text>${t('callview.quality_auto')}</span>
            </button>
        </header>
        <div class="mcs-call-body">
            <p class="mcs-call-status" data-call-status role="status" aria-live="polite"></p>
            <div class="mcs-call-retry" data-call-join-retry hidden><button type="button" class="mcs-btn mcs-btn-secondary" data-call-action="join-retry">${t('common.retry')}</button><button type="button" class="mcs-btn mcs-btn-secondary" data-call-action="cancel">${t('common.close')}</button></div>
            <button type="button" class="mcs-btn mcs-btn-primary mcs-play-audio" data-call-action="play" hidden>${t('callview.tool_play_audio')}</button>
            <div class="mcs-call-parking" data-call-media-parking aria-hidden="true" style="position:absolute;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none"></div>
            ${waiting ? `<section class="mcs-waiting" data-call-waiting>
                <div class="mcs-waiting-icon" aria-hidden="true">${ICONS.activity}</div>
                <h3>${t('callview.waiting_title')}</h3>
                <button type="button" class="mcs-btn mcs-btn-secondary" data-call-action="cancel">${t('common.cancel')}</button>
            </section>` : `<div class="mcs-prejoin" data-call-prejoin ${liveListener ? 'hidden' : ''}>
                <div class="mcs-prejoin-preview">
                    <div class="mcs-media-tile mcs-local-tile" data-local-tile>
                        <div class="mcs-preview-placeholder">${avatar(user, 'mcs-avatar-large')}</div>
                        <video data-local-preview autoplay muted playsinline></video>
                    </div>
                    <div class="mcs-mic-meter" aria-hidden="true"><div class="mcs-mic-meter-fill" data-call-mic-meter></div></div>
                </div>
                <div class="mcs-prejoin-devices">
                    <div class="mcs-device-controls" data-call-device-controls ${audience ? 'hidden' : ''}>${device('audio', t('call.device_microphone'), ICONS.microphone, canCapture)}${device('video', t('call.device_camera'), ICONS.camera, canCapture)}</div>
                    <button type="button" class="mcs-icon-button mcs-icon-button-bordered" data-call-action="settings" title="${t('nav.settings')}" aria-label="${t('callview.settings_title')}">${ICONS.settings}</button>
                </div>
                <div class="mcs-prejoin-actions">
                    ${!isStage && canCapture ? `<button type="button" class="mcs-btn mcs-btn-primary mcs-join-btn" data-call-action="join-mic">${ICONS.microphone}${t(info.active ? 'call.mic_join' : 'call.mic_call')}</button>` : ''}
                    <button type="button" class="mcs-btn mcs-btn-primary mcs-join-btn" data-call-action="join">${t('group.join_button')}</button>
                    <button type="button" class="mcs-btn mcs-btn-secondary" data-call-action="cancel">${t('common.cancel')}</button>
                </div>
            </div>`}
            <div class="mcs-room" data-kind="${kind}" data-call-in-session hidden>
                <div class="mcs-stage-area">
                    <section class="mcs-participants"><ul class="mcs-roster" data-call-roster></ul></section>
                    <div class="mcs-rail" data-empty="true">
                        <section class="mcs-secondary"><ul class="mcs-roster mcs-roster-compact" data-call-secondary></ul></section>
                        ${isStage ? `<section class="mcs-listeners" data-call-listeners hidden>
                            <h3>${t('callview.role_audience')} <span class="mcs-count" data-call-listener-count></span></h3>
                            <ul class="mcs-roster mcs-roster-listeners" data-call-listeners-list></ul>
                        </section>` : ''}
                    </div>
                </div>
                <section class="mcs-chat${isStage ? '' : ' mcs-call-messages'}" aria-labelledby="mcs-chat-title${suffix}">
                    <header>
                        <h3 id="mcs-chat-title${suffix}">${isStage ? t('call.action_comment') : t('nav.dm')}</h3>
                        ${isStage ? '' : '<div class="mcs-call-thread-toolbar" data-call-dm-header></div>'}
                        <button type="button" class="mcs-icon-button" data-call-action="chat" aria-label="${isStage ? t('callview.close_comments') : t('callview.close_chat')}">${ICONS.close}</button>
                    </header>
                    ${isStage ? `<div class="mcs-chat-log" data-call-messages role="log" aria-live="polite" data-empty-text="${t('callview.chat_empty')}"></div>
                    <button type="button" class="mcs-chat-latest" data-call-action="chat-latest" hidden>${t('call.latest')}</button>
                    <form class="mcs-chat-form" data-call-chat>
                        <label class="mcs-sr-only" for="call-message-input${suffix}">${isStage ? t('call.action_comment') : t('callview.message_label')}</label>
                        <input id="call-message-input${suffix}" name="message" maxlength="2000" placeholder="${isStage ? t('callview.comment_placeholder') : t('callview.message_placeholder')}" required disabled>
                        <button class="mcs-send" aria-label="${t('common.send')}" disabled>${ICONS.send}</button>
                    </form>` : '<div class="mcs-call-thread-host" data-call-dm-thread></div>'}
                </section>
            </div>
        </div>
        <footer class="mcs-call-footer" data-call-in-session hidden>
            <div class="mcs-dock">
                <div class="mcs-footer-devices" data-call-device-target></div>
                <div class="mcs-tools" data-call-publisher-tools hidden>${tool('share', ICONS.screenShare, t('callview.share_screen_label'), 'aria-pressed="false" hidden')}</div>
                <div class="mcs-footer-actions">
                    ${tool('chat', isStage ? ICONS.reply : ICONS.dm, isStage ? t('call.action_comment') : t('nav.dm'), 'aria-pressed="false"')}
                    ${tool('more', ICONS.more, t('call.more'), 'aria-expanded="false"')}
                    <div class="mcs-call-more" data-call-more hidden>
                        ${tool('listen', ICONS.listen, t('call.quiet'), 'aria-pressed="false"')}
                        ${tool('layout', ICONS.callGrid, t('call.grid'), 'aria-pressed="false"')}
                        ${tool('fullscreen', ICONS.callExpand, t('call.fullscreen'))}
                        ${tool('transcribe', ICONS.captions, t('call.action_transcribe_show'), 'aria-pressed="false"')}
                        ${isStage && info.role === 'host' ? tool('manage-stage', ICONS.sliders, t('callview.manage_stage')) : ''}
                        ${tool('settings', ICONS.settings, t('callview.settings_title'))}
                    </div>
                </div>
                <div class="mcs-footer-utility">
                    <button type="button" class="mcs-leave" data-call-action="leave" title="${t('callview.leave')}" aria-label="${t('callview.leave')}">${ICONS.phoneEnd}<span>${t('callview.leave')}</span></button>
                    ${isStage && info.role === 'host' && !info.guest ? `<button type="button" class="mcs-leave mcs-end-stage" data-call-action="end-stage" title="${t('callview.end_stage')}" aria-label="${t('callview.end_stage')}">${ICONS.phoneEnd}<span>${t('callview.end_stage')}</span></button>` : ''}
                </div>
            </div>
        </footer>
        <div class="mcs-sheet" data-call-person-sheet hidden role="dialog" aria-modal="true" aria-labelledby="mcs-sheet-title${suffix}">
            <div class="mcs-sheet-backdrop" data-sheet-close></div>
            <div class="mcs-sheet-card" tabindex="-1">
                <header class="mcs-sheet-header"><div data-sheet-avatar></div><div class="mcs-sheet-identity"><h3 id="mcs-sheet-title${suffix}" data-sheet-name></h3><span data-sheet-handle></span></div><button type="button" class="mcs-icon-button" data-sheet-close aria-label="${t('common.close')}">${ICONS.close}</button></header>
                <div class="mcs-sheet-body" data-sheet-body></div>
            </div>
        </div>
        ${settingsModal(audience, suffix)}`;
}

function parkMediaIn(node, parking) {
    if (!node || !parking) return;
    for (const media of node.querySelectorAll('.mcs-person-camera, .mcs-local-tile')) {
        if (media.parentElement !== parking) parking.append(media);
    }
}

function syncKeyedList(container, items, parking) {
    if (!container) return;
    let map = rosterCaches.get(container);
    if (!map) { map = new Map(); rosterCaches.set(container, map); }
    const seen = new Set();
    let index = 0;
    for (const item of items) {
        seen.add(item.key);
        let entry = map.get(item.key);
        if (!entry || entry.sig !== item.sig) {
            const template = document.createElement('template');
            template.innerHTML = item.render().trim();
            const node = template.content.firstElementChild;
            if (!node) continue;
            if (entry?.node) {
                parkMediaIn(entry.node, parking);
                const focused = document.activeElement === entry.node;
                entry.node.replaceWith(node);
                if (focused) node.focus({ preventScroll: true });
            }
            entry = { sig: item.sig, node };
            map.set(item.key, entry);
        }
        const current = container.children[index] || null;
        if (entry.node !== current) container.insertBefore(entry.node, current);
        index += 1;
    }
    for (const [key, entry] of map) {
        if (seen.has(key)) continue;
        parkMediaIn(entry.node, parking);
        entry.node.remove();
        map.delete(key);
    }
}

export function renderParticipants(panel, roster, kind, userId, screenShares = new Map(), isHost = false, preferences = {}) {
    if (!panel) return;
    roster = Array.isArray(roster) ? roster : [];
    preferences = preferences && typeof preferences === 'object' ? preferences : {};
    if (!(screenShares instanceof Map)) screenShares = new Map();
    const speakers = [];
    const featuredAudience = [];
    const listeners = [];
    const screenOwners = new Map();
    let joinedCount = 0;
    for (const person of roster) {
        const id = String(person.user_id);
        if (screenShares.size && !screenOwners.has(id)) screenOwners.set(id, person);
        if (!person.calling) joinedCount += 1;
        if (kind !== 'stage' || person.role !== 'audience') speakers.push(person);
        else if (preferences[id]?.pinned || preferences[id]?.hidden || person.force_pinned) featuredAudience.push(person);
        else listeners.push(person);
    }
    for (const person of featuredAudience) speakers.push(person);
    for (const [screenUserId, share] of screenShares) {
        const owner = screenOwners.get(String(screenUserId));
        if (owner) speakers.push({ ...owner, user_id: `screen:${screenUserId}`, owner_user_id: owner.user_id, role: 'speaker', muted: true, camera: true, isScreen: true, screen_label: share.label, name: owner.name });
    }
    const bottomRail = panel.querySelector('.mcs-rail');
    const headerCount = panel.querySelector('[data-call-header-count]');
    const countText = roster.length > 2 ? t('callview.count_people', { count: joinedCount }) : '';
    if (headerCount && headerCount.textContent !== countText) headerCount.textContent = countText;

    const pinned = [];
    const visible = [];
    const screens = [];
    const selfId = String(userId);
    let self = null;
    for (const person of speakers) {
        const id = String(person.user_id);
        const pref = preferences[id];
        if (pref?.hidden) continue;
        visible.push(person);
        if (pref?.pinned || person.force_pinned) pinned.push(person);
        if (person.isScreen) screens.push(person);
        if (id === selfId) self = person;
    }
    const auto = panel.dataset.grid !== 'true' && kind === 'dm' && !pinned.length;
    const duo = auto && !screens.length && visible.length === 2 && self !== null;
    const mainSpeakers = pinned.length ? pinned : auto && screens.length ? screens
        : duo ? visible.filter(person => String(person.user_id) !== selfId) : visible;
    const layout = duo ? 'duo' : mainSpeakers.length > 1 ? 'grid' : 'focus';
    if (panel.dataset.layout !== layout) panel.dataset.layout = layout;
    const mainSet = new Set(mainSpeakers);
    const secondary = speakers.filter((person) => !mainSet.has(person));
    const railEmpty = String(secondary.length === 0 && listeners.length === 0);
    if (bottomRail && bottomRail.dataset.empty !== railEmpty) bottomRail.dataset.empty = railEmpty;
    const stageArea = panel.querySelector('.mcs-stage-area');
    const speakersEmpty = String(mainSpeakers.length === 0);
    if (stageArea && stageArea.dataset.speakersEmpty !== speakersEmpty) stageArea.dataset.speakersEmpty = speakersEmpty;

    const cardHtml = (person) => {
        const ownerId = person.owner_user_id ?? person.user_id;
        const panelId = String(person.user_id);
        const displayHandle = person.guest ? person.name : `@${person.name || t('call.participant_fallback')}${person.isScreen ? t('callview.screen_suffix') : ''}`;
        const displayId = getUserDisplayId({ id: ownerId, nyaitter_id: person.nyaitter_id, handle_id: person.handle_id });
        const showId = !person.guest;
        const title = `${displayHandle}${showId ? displayId : ''}`;
        const self = String(ownerId) === String(userId) && !person.isScreen;
        const pref = preferences[panelId] || {};
        const chatHidden = preferences[String(ownerId)]?.chatHidden || false;
        const personAvatar = avatar({ ...person, user_id: ownerId });
        const roleTag = kind === 'stage' && !person.isScreen && person.role === 'host'
            ? `<span class="mcs-role-pill">${escapeHTML(t('dm.host_badge'))}</span>`
            : '';
        const calling = Boolean(person.calling);
        const micLabel = calling ? t('call.calling') : person.isScreen ? t('callview.share_screen_label') : person.muted ? t('callview.mic_muted') : t('callview.mic_on');
        const name = self ? t('call.you') : person.name || t('call.participant_fallback');
        const label = person.isScreen ? person.screen_label || displayHandle : name;
        const role = calling ? '' : `role="button" tabindex="0" aria-haspopup="dialog" aria-label="${escapeHTML(t('call.person_options', { name: label }))}"`;
        return `<li class="mcs-person${person.isScreen ? ' mcs-person-screen' : ''}" ${role}
            data-user-id="${escapeHTML(String(ownerId))}" data-panel-id="${escapeHTML(panelId)}"
            data-self="${self}" data-muted="${!calling && Boolean(person.muted)}" data-calling="${calling}"
            data-hidden-by-me="${Boolean(pref.hidden)}" data-pinned="${Boolean(pref.pinned)}"
            data-person-camera-hidden="${Boolean(pref.cameraHidden)}" data-person-chat-hidden="${Boolean(chatHidden)}"
            data-transcript-user="${escapeHTML(panelId)}">
            <span class="mcs-person-avatar">${personAvatar}</span>${roleTag}
            <div class="mcs-person-caption">
                <div class="mcs-transcript-box" data-transcript-box hidden></div>
                <span class="mcs-person-name" title="${escapeHTML(title)}">${escapeHTML(label)}</span>
                <span class="mcs-person-mic" aria-label="${escapeHTML(micLabel)}" title="${escapeHTML(micLabel)}">${calling ? ICONS.phone : person.isScreen ? ICONS.screenShare : ICONS.microphone}</span>
                ${calling ? '' : `<span class="mcs-person-more" aria-hidden="true">${ICONS.more}</span>`}
            </div>
        </li>`;
    };

    const cardItem = (person) => {
        const panelId = String(person.user_id);
        const ownerId = person.owner_user_id ?? person.user_id;
        const pref = preferences[panelId] || {};
        const chatHidden = preferences[String(ownerId)]?.chatHidden || false;
        const sig = [ownerId, person.name, person.guest ? 'g' : 'u', person.role, Boolean(person.muted), Boolean(person.camera), person.isScreen ? 's' : '', person.screen_label || '', pref.hidden, pref.pinned, pref.cameraHidden, Boolean(pref.muted), chatHidden, person.force_pinned, person.nyaitter_id || '', person.handle_id || '', kind, person.calling ? 'calling' : ''].join('|');
        return { key: panelId, sig, render: () => cardHtml(person) };
    };

    const main = panel.querySelector('[data-call-roster]');
    const sec = panel.querySelector('[data-call-secondary]');
    const parking = panel.querySelector('[data-call-media-parking]');
    const columns = String(Math.min(4, Math.ceil(Math.sqrt(mainSpeakers.length || 1))));
    if (main.style.getPropertyValue('--columns') !== columns) main.style.setProperty('--columns', columns);
    const size = mainSpeakers.length <= 2 ? 'small' : mainSpeakers.length <= 6 ? 'medium' : 'large';
    if (main.dataset.size !== size) main.dataset.size = size;
    syncKeyedList(main, mainSpeakers.map(cardItem), parking);
    syncKeyedList(sec, secondary.map(cardItem), parking);
    if (bottomRail && bottomRail.classList.contains('has-secondary') !== (secondary.length > 0)) {
        bottomRail.classList.toggle('has-secondary', secondary.length > 0);
    }

    const audienceEl = panel.querySelector('[data-call-listeners]');
    if (audienceEl) {
        if (audienceEl.hidden !== !listeners.length) audienceEl.hidden = !listeners.length;
        const count = audienceEl.querySelector('[data-call-listener-count]');
        const listenerCount = String(listeners.length);
        if (count.textContent !== listenerCount) count.textContent = listenerCount;
        const ul = audienceEl.querySelector('[data-call-listeners-list]');
        syncKeyedList(ul, listeners.map((person) => {
            const handle = person.guest ? person.name : `@${person.name || t('call.participant_fallback')}`;
            const id = getUserDisplayId({ id: person.user_id, nyaitter_id: person.nyaitter_id, handle_id: person.handle_id });
            const pref = preferences[String(person.user_id)] || {};
            const sig = [handle, id, pref.hidden, pref.pinned, Boolean(person.force_pinned), person.guest ? 'g' : 'u'].join('|');
            return {
                key: String(person.user_id),
                sig,
                render: () => `<li class="mcs-listener" data-user-id="${escapeHTML(String(person.user_id))}" data-hidden-by-me="${Boolean(pref.hidden)}" data-pinned="${Boolean(pref.pinned)}">${avatar(person)}<span class="mcs-listener-name" title="${escapeHTML(`${handle}${person.guest ? '' : id}`)}">${escapeHTML(handle)}${person.guest ? '' : `<span class="mcs-listener-id">${escapeHTML(id)}</span>`}</span></li>`,
            };
        }), parking);
    }
}
