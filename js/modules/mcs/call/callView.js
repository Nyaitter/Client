// Call panel markup and keyed participant list rendering.

import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import { rankAvatarAttributes } from '../../rankAvatarIntegration.js';
import { escapeHTML, getUserDisplayId, getUserIconUrl } from '../../../utils/helpers.js';
import '../../../iconsExtra.js';

export const roleName = (role) => ({
    host: t('dm.host_badge'),
    speaker: t('callview.role_speaker'),
    audience: t('callview.role_audience'),
    member: t('call.participant_fallback'),
})[role] || t('call.participant_fallback');

const initial = (name) => escapeHTML(Array.from(name || '?')[0]);

const avatar = (person, extra = '') => {
    const name = typeof person === 'string' ? person : person?.name;
    const id = person?.id ?? person?.user_id;
    const image = id && !String(id).startsWith('guest:')
        ? `<img ${rankAvatarAttributes({ ...person, id })} src="${escapeHTML(getUserIconUrl({ ...person, id }))}" alt="" loading="lazy">`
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
    <div class="mcs-settings-row">
        <h4>音質</h4>
        <output class="mcs-quality-value" data-call-quality-value>Auto</output>
    </div>
    <input type="range" class="mcs-quality-slider" min="0" max="2" step="1" value="1" data-call-quality aria-label="音質">
    <div class="mcs-quality-ticks" aria-hidden="true">
        <span data-quality-tick="fast">Fast</span>
        <span data-quality-tick="auto">Auto</span>
        <span data-quality-tick="super">Super</span>
    </div>
    <p class="mcs-quality-desc" data-call-quality-desc></p>
    <div class="mcs-metrics" data-call-metrics>
        <div class="mcs-metric"><span>音声帯域</span><strong data-metric-bitrate>--</strong></div>
        <div class="mcs-metric"><span>バッファ</span><strong data-metric-jitter>--</strong></div>
        <div class="mcs-metric"><span>遅延</span><strong data-metric-rtt>--</strong></div>
        <div class="mcs-metric"><span>ロス</span><strong data-metric-loss>--</strong></div>
    </div>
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
            </section>
            <section class="mcs-settings-section" data-call-audio-mode-section ${audience ? 'hidden' : ''}>
                <h4>音声モード</h4>
                <div class="mcs-segmented" role="radiogroup" aria-label="音声モード" data-call-audio-mode-group>
                    <button type="button" class="mcs-seg-btn is-active" data-audio-mode="voice" aria-pressed="true">通話クリア</button>
                    <button type="button" class="mcs-seg-btn" data-audio-mode="music" aria-pressed="false">音楽・原音</button>
                </div>
            </section>
            <section class="mcs-settings-section" data-call-settings-devices ${audience ? 'hidden' : ''}>
                <h4>${t('callview.devices_heading')}</h4>
                <div class="mcs-fields">${inputSelect('audio', t('call.device_microphone'))}${inputSelect('video', t('call.device_camera'))}</div>
            </section>
        </div>
    </div>
</div>`;

const aspectObservers = new WeakMap();
const rosterCaches = new WeakMap();

const aspectOf = (width, height) => {
    if (!width || !height) return null;
    const ratio = width / height;
    if (ratio >= 1.3) return 'wide';
    if (ratio <= 1) return 'portrait';
    return 'square';
};

function observePanelAspect(panel) {
    const apply = () => {
        const aspect = aspectOf(panel.clientWidth, panel.clientHeight);
        if (aspect) panel.dataset.aspect = aspect;
    };
    apply();
    if (aspectObservers.has(panel) || typeof ResizeObserver === 'undefined') return;
    try {
        const observer = new ResizeObserver(apply);
        observer.observe(panel);
        aspectObservers.set(panel, observer);
    } catch (_) {}
}

export function releaseCallView(panel) {
    aspectObservers.get(panel)?.disconnect();
    aspectObservers.delete(panel);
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
                        <span>${isStage ? t('stage.page_title') : t('call.title_fallback')}</span>
                        <span data-call-header-count></span>
                    </p>
                </div>
            </div>
            <button type="button" class="mcs-quality-pill" data-call-quality-pill data-call-action="settings" data-mode="auto" title="音質・通信設定を開く" hidden>
                <span class="mcs-quality-dot" aria-hidden="true"></span>
                <span data-call-quality-pill-text>Auto</span>
            </button>
        </header>
        <div class="mcs-call-body">
            <p class="mcs-call-status" data-call-status role="status" aria-live="polite"></p>
            <div class="mcs-call-retry" data-call-join-retry hidden><button type="button" class="mcs-btn mcs-btn-secondary" data-call-action="join-retry">${t('common.retry')}</button></div>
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
                    <button type="button" class="mcs-btn mcs-btn-primary mcs-join-btn" data-call-action="join">${t('group.join_button')}</button>
                    <button type="button" class="mcs-btn mcs-btn-secondary" data-call-action="cancel">${t('common.cancel')}</button>
                </div>
            </div>`}
            <div class="mcs-room" data-kind="${kind}" data-call-in-session hidden>
                <div class="mcs-stage-area">
                    <section class="mcs-participants"><ul class="mcs-roster" data-call-roster></ul></section>
                    <div class="mcs-rail" data-empty="true">
                        <section class="mcs-secondary"><ul class="mcs-roster mcs-roster-compact" data-call-secondary></ul></section>
                        ${isStage ? '<section class="mcs-listeners" data-call-listeners hidden></section>' : ''}
                    </div>
                </div>
                <section class="mcs-chat" aria-labelledby="mcs-chat-title${suffix}">
                    <header>
                        <h3 id="mcs-chat-title${suffix}">${isStage ? t('call.action_comment') : t('call.action_chat')}</h3>
                        <button type="button" class="mcs-icon-button" data-call-action="chat" aria-label="${isStage ? t('callview.close_comments') : t('callview.close_chat')}">${ICONS.close}</button>
                    </header>
                    <div class="mcs-chat-log" data-call-messages role="log" aria-live="polite" data-empty-text="${t('callview.chat_empty')}"></div>
                    <form class="mcs-chat-form" data-call-chat>
                        <label class="mcs-sr-only" for="call-message-input${suffix}">${isStage ? t('call.action_comment') : t('callview.message_label')}</label>
                        <input id="call-message-input${suffix}" name="message" maxlength="2000" placeholder="${isStage ? t('callview.comment_placeholder') : t('callview.message_placeholder')}" required disabled>
                        <button class="mcs-send" aria-label="${t('common.send')}" disabled>${ICONS.send}</button>
                    </form>
                </section>
            </div>
        </div>
        <footer class="mcs-call-footer" data-call-in-session hidden>
            <div class="mcs-dock">
                <div class="mcs-footer-devices" data-call-device-target></div>
                <div class="mcs-tools" data-call-publisher-tools hidden>${tool('share', ICONS.screenShare, t('callview.share_screen_label'), 'aria-pressed="false" hidden')}</div>
                <div class="mcs-footer-actions">
                    ${tool('transcribe', ICONS.captions, t('call.action_transcribe_show'), 'aria-pressed="false"')}
                    ${tool('play', ICONS.phone, t('callview.tool_play_audio'), 'hidden')}
                    ${tool('chat', ICONS.dm, isStage ? t('call.action_comment') : t('call.action_chat'), 'aria-pressed="true"')}
                    ${isStage && info.role === 'host' ? tool('manage-stage', ICONS.sliders, t('callview.manage_stage')) : ''}
                    ${tool('settings', ICONS.settings, t('nav.settings'))}
                </div>
                <div class="mcs-footer-utility">
                    <button type="button" class="mcs-leave" data-call-action="leave" title="${t('callview.leave')}">${ICONS.exit}<span>${t('callview.leave')}</span></button>
                    ${isStage && info.role === 'host' && !info.guest ? `<button type="button" class="mcs-leave mcs-end-stage" data-call-action="end-stage" title="${t('callview.end_stage')}" aria-label="${t('callview.end_stage')}">${ICONS.phoneEnd}<span>${t('callview.end_stage')}</span></button>` : ''}
                </div>
            </div>
        </footer>
        <div class="mcs-sheet" data-call-person-sheet hidden role="dialog" aria-modal="true" aria-labelledby="mcs-sheet-title${suffix}">
            <div class="mcs-sheet-backdrop" data-sheet-close></div>
            <div class="mcs-sheet-card">
                <header class="mcs-sheet-header"><h3 id="mcs-sheet-title${suffix}" data-sheet-name></h3><button type="button" class="mcs-icon-button" data-sheet-close aria-label="${t('common.close')}">${ICONS.close}</button></header>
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
            template.innerHTML = String(item.html || '').trim();
            const node = template.content.firstElementChild;
            if (!node) continue;
            if (entry?.node) {
                parkMediaIn(entry.node, parking);
                entry.node.replaceWith(node);
            }
            entry = { sig: item.sig, node };
            map.set(item.key, entry);
        }
        const current = container.children[index] || null;
        if (entry.node !== current) container.insertBefore(entry.node, current);
        index += 1;
    }
    for (const [key, entry] of [...map.entries()]) {
        if (seen.has(key)) continue;
        parkMediaIn(entry.node, parking);
        entry.node.remove();
        map.delete(key);
    }
}

export function renderParticipants(panel, roster, kind, userId, screenShares = new Map(), isHost = false, preferences = {}) {
    if (!panel) return;
    const people = Array.isArray(roster) ? roster : [];
    const prefs = preferences && typeof preferences === 'object' ? preferences : {};
    roster = people;
    preferences = prefs;
    if (!(screenShares instanceof Map)) screenShares = new Map();
    observePanelAspect(panel);
    const speakers = kind === 'stage' ? roster.filter((person) => person.role !== 'audience') : [...roster];
    if (kind === 'stage') {
        speakers.push(...roster.filter((person) => person.role === 'audience' && (preferences[String(person.user_id)]?.pinned || preferences[String(person.user_id)]?.hidden || person.force_pinned)));
    }
    for (const [screenUserId, share] of screenShares) {
        const owner = roster.find((person) => String(person.user_id) === String(screenUserId));
        if (owner) speakers.push({ ...owner, user_id: `screen:${screenUserId}`, owner_user_id: owner.user_id, role: 'speaker', muted: true, camera: true, isScreen: true, screen_label: share.label, name: owner.name });
    }
    const listeners = kind === 'stage' ? roster.filter((person) => person.role === 'audience' && !preferences[String(person.user_id)]?.pinned && !preferences[String(person.user_id)]?.hidden && !person.force_pinned) : [];
    const bottomRail = panel.querySelector('.mcs-rail');
    const headerCount = panel.querySelector('[data-call-header-count]');
    if (headerCount) headerCount.textContent = t('callview.count_people', { count: roster.length });

    const pinned = speakers.filter((person) => (preferences[String(person.user_id)]?.pinned || person.force_pinned) && !preferences[String(person.user_id)]?.hidden);
    const mainSpeakers = pinned.length ? pinned : speakers.filter((person) => !preferences[String(person.user_id)]?.hidden);
    const secondary = speakers.filter((person) => !mainSpeakers.includes(person));
    if (bottomRail) bottomRail.dataset.empty = String(secondary.length === 0 && listeners.length === 0);
    const stageArea = panel.querySelector('.mcs-stage-area');
    if (stageArea) stageArea.dataset.speakersEmpty = String(mainSpeakers.length === 0);

    const cardHtml = (person) => {
        const ownerId = person.owner_user_id ?? person.user_id;
        const panelId = String(person.user_id);
        const displayHandle = person.guest ? person.name : `@${person.name || t('call.participant_fallback')}${person.isScreen ? t('callview.screen_suffix') : ''}`;
        const displayId = getUserDisplayId({ id: ownerId, nyaitter_id: person.nyaitter_id, handle_id: person.handle_id });
        const showId = !person.guest;
        const title = `${displayHandle}${showId ? displayId : ''}`;
        const remoteVideo = person.role !== 'audience' ? `<div class="mcs-person-video" data-person-video="${escapeHTML(panelId)}"></div>` : '';
        const pref = preferences[panelId] || {};
        const chatHidden = preferences[String(ownerId)]?.chatHidden || false;
        const personAvatar = avatar({ ...person, user_id: ownerId });
        const roleTag = kind === 'stage' && !person.isScreen && person.role === 'host'
            ? `<span class="mcs-role-pill">${escapeHTML(t('dm.host_badge'))}</span>`
            : '';
        return `<li class="mcs-person${person.isScreen ? ' mcs-person-screen' : ''}" data-user-id="${escapeHTML(String(ownerId))}" data-panel-id="${escapeHTML(panelId)}" data-muted="${Boolean(person.muted)}" data-hidden-by-me="${Boolean(pref.hidden)}" data-pinned="${Boolean(pref.pinned)}" data-person-camera-hidden="${Boolean(pref.cameraHidden)}" data-person-chat-hidden="${Boolean(chatHidden)}" data-transcript-user="${escapeHTML(panelId)}"><span class="mcs-person-avatar">${personAvatar}</span>${remoteVideo}${roleTag}<div class="mcs-person-caption"><div class="mcs-transcript-box" data-transcript-box hidden></div><span class="mcs-person-name" title="${escapeHTML(title)}">${escapeHTML(displayHandle)}${showId ? `<span class="mcs-person-id">${escapeHTML(displayId)}</span>` : ''}</span><span class="mcs-person-mic" aria-label="${person.isScreen ? t('callview.share_screen_label') : person.muted ? t('callview.mic_muted') : t('callview.mic_on')}" title="${person.isScreen ? t('callview.share_screen_label') : person.muted ? t('callview.mic_muted') : t('callview.mic_on')}">${person.isScreen ? ICONS.screenShare : ICONS.microphone}</span></div></li>`;
    };

    const cardItem = (person) => {
        const panelId = String(person.user_id);
        const ownerId = person.owner_user_id ?? person.user_id;
        const pref = preferences[panelId] || {};
        const chatHidden = preferences[String(ownerId)]?.chatHidden || false;
        const sig = [ownerId, person.name, person.guest ? 'g' : 'u', person.role, Boolean(person.muted), Boolean(person.camera), person.isScreen ? 's' : '', person.screen_label || '', pref.hidden, pref.pinned, pref.cameraHidden, chatHidden, person.force_pinned, person.nyaitter_id || '', person.handle_id || '', kind].join('|');
        return { key: panelId, sig, html: cardHtml(person) };
    };

    const main = panel.querySelector('[data-call-roster]');
    const sec = panel.querySelector('[data-call-secondary]');
    const parking = panel.querySelector('[data-call-media-parking]');
    syncKeyedList(main, mainSpeakers.map(cardItem), parking);
    syncKeyedList(sec, secondary.map(cardItem), parking);
    if (bottomRail) bottomRail.classList.toggle('has-secondary', secondary.length > 0);

    const audienceEl = panel.querySelector('[data-call-listeners]');
    if (audienceEl) {
        audienceEl.hidden = !listeners.length;
        let title = audienceEl.querySelector('h3');
        if (!title) {
            audienceEl.innerHTML = '';
            title = document.createElement('h3');
            audienceEl.append(title);
            const ul = document.createElement('ul');
            ul.className = 'mcs-roster mcs-roster-listeners';
            ul.dataset.callListenersList = '';
            audienceEl.append(ul);
        }
        title.innerHTML = `${t('callview.role_audience')} <span class="mcs-count">${listeners.length}</span>`;
        const ul = audienceEl.querySelector('[data-call-listeners-list]');
        syncKeyedList(ul, listeners.map((person) => {
            const handle = person.guest ? person.name : `@${person.name || t('call.participant_fallback')}`;
            const id = getUserDisplayId({ id: person.user_id, nyaitter_id: person.nyaitter_id, handle_id: person.handle_id });
            const pref = preferences[String(person.user_id)] || {};
            const sig = [handle, id, pref.hidden, pref.pinned, Boolean(person.force_pinned), person.guest ? 'g' : 'u'].join('|');
            return {
                key: String(person.user_id),
                sig,
                html: `<li class="mcs-listener" data-user-id="${escapeHTML(String(person.user_id))}" data-hidden-by-me="${Boolean(pref.hidden)}" data-pinned="${Boolean(pref.pinned)}">${avatar(person)}<span class="mcs-listener-name" title="${escapeHTML(`${handle}${person.guest ? '' : id}`)}">${escapeHTML(handle)}${person.guest ? '' : `<span class="mcs-listener-id">${escapeHTML(id)}</span>`}</span></li>`,
            };
        }), parking);
    }
}
