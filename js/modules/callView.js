import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import { rankAvatarAttributes } from './rankAvatarIntegration.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import { escapeHTML, getUserDisplayId } from '../utils/helpers.js';
import { RINGTONES, getSelectedRingtone } from './callRingtone.js';
import '../iconsExtra.js';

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
    const image = id && !String(id).startsWith('guest:') ? `<img ${rankAvatarAttributes({ ...person, id })} ${userAvatarAttributes({ ...person, id })} alt="" loading="lazy">` : initial(name);
    return `<span class="call-avatar nui-avatar ${extra}" aria-hidden="true">${image}</span>`;
};

const tool = (action, icon, label, attributes = '') =>
    `<button type="button" class="call-tool-button" data-call-action="${action}" title="${label}" aria-label="${label}" ${attributes}>${icon}<span>${label}</span></button>`;

const device = (kind, label, icon, enabled) =>
    `<label class="call-device-toggle" title="${label}"><input type="checkbox" aria-label="${label}" data-call-device="${kind}" ${enabled ? '' : 'disabled'}>${icon}<span class="call-device-label">${label}</span></label>`;

const inputSelect = (kind, label) =>
    `<label class="call-device-select"><span>${label}</span><select data-call-input-select="${kind}" aria-label="${t('callview.select_label', { label })}"></select></label>`;

const settingsModal = (audience, suffix = '') => `<div class="call-settings-modal" data-call-settings hidden role="dialog" aria-modal="true" aria-labelledby="call-settings-title${suffix}">
    <div class="call-settings-card">
        <header class="call-settings-header">
            <h3 id="call-settings-title${suffix}">${t('callview.settings_title')}</h3>
            <button type="button" class="call-settings-close" data-call-action="close-settings" aria-label="${t('common.close')}">${ICONS.close}</button>
        </header>
        <div class="call-settings-body">
            <section class="call-settings-section">
                <div class="call-settings-row">
                    <span>音質・通信制御</span>
                    <output data-call-quality-value>自動</output>
                </div>
                <div class="call-segmented" role="radiogroup" aria-label="音質プリセット" data-call-quality-group>
                    <button type="button" class="call-seg-btn is-active" data-quality-preset="auto" aria-pressed="true">自動</button>
                    <button type="button" class="call-seg-btn" data-quality-preset="low" aria-pressed="false">省帯域</button>
                    <button type="button" class="call-seg-btn" data-quality-preset="middle" aria-pressed="false">標準</button>
                    <button type="button" class="call-seg-btn" data-quality-preset="high" aria-pressed="false">高音質</button>
                    <button type="button" class="call-seg-btn" data-quality-preset="studio" aria-pressed="false">スタジオ</button>
                </div>
                <div class="call-metrics-grid" data-call-metrics>
                    <div class="call-metric"><span>音声帯域</span><strong data-metric-bitrate>--</strong></div>
                    <div class="call-metric"><span>バッファ</span><strong data-metric-jitter>--</strong></div>
                    <div class="call-metric"><span>遅延</span><strong data-metric-rtt>--</strong></div>
                    <div class="call-metric"><span>ロス</span><strong data-metric-loss>--</strong></div>
                </div>
            </section>
            <section class="call-settings-section" data-call-audio-mode-section ${audience ? 'hidden' : ''}>
                <h4>音声モード</h4>
                <div class="call-segmented" role="radiogroup" aria-label="音声モード" data-call-audio-mode-group>
                    <button type="button" class="call-seg-btn is-active" data-audio-mode="voice" aria-pressed="true">通話クリア</button>
                    <button type="button" class="call-seg-btn" data-audio-mode="music" aria-pressed="false">音楽・原音</button>
                </div>
            </section>
            <section class="call-settings-section" data-call-settings-devices ${audience ? 'hidden' : ''}>
                <h4>${t('callview.devices_heading')}</h4>
                <div class="call-device-selectors">${inputSelect('audio', t('call.device_microphone'))}${inputSelect('video', t('call.device_camera'))}</div>
            </section>
            <section class="call-settings-section">
                <h4>着信音</h4>
                <ul class="nui-list call-ringtone-list" data-nui="list" data-call-ringtone-list role="radiogroup" aria-label="着信音">
                    ${RINGTONES.map((tone) => {
                        const selected = getSelectedRingtone() === tone.id;
                        return `<li class="nui-list-item call-ringtone-item${selected ? ' is-selected' : ''}" data-nui="list-item">
                            <button type="button" class="nui-list-link call-ringtone-btn" data-ringtone-select="${escapeHTML(tone.id)}" role="radio" aria-checked="${selected}">
                                <span class="nui-list-copy call-ringtone-copy">
                                    <span class="nui-list-title">${escapeHTML(tone.name)}</span>
                                    <span class="nui-list-meta">${escapeHTML(tone.desc)}</span>
                                </span>
                                <span class="call-ringtone-indicator" aria-hidden="true">${selected ? '適用中' : '試聴'}</span>
                            </button>
                        </li>`;
                    }).join('')}
                </ul>
            </section>
        </div>
    </div>
</div>`;

const aspectObservers = new WeakMap();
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
    } catch (error) {
        console.error('callView: aspect observer unavailable', error);
    }
}

export function releaseCallView(panel) {
    aspectObservers.get(panel)?.disconnect();
    aspectObservers.delete(panel);
}

export function callMarkup(kind, info, user, canCapture, uid = '') {
    const suffix = uid === '' ? '' : `-${uid}`;
    const isStage = kind === 'stage';
    const audience = info.role === 'audience';
    const waiting = isStage && audience && info.stage?.status === 'scheduled';
    const liveListener = isStage && audience && info.stage?.status === 'live';
    const title = info.stage?.name || info.title || t('call.title_fallback');
    return `
        <header class="call-panel-header">
            <div class="call-window-title">
                <span class="call-window-icon${isStage ? ' is-stage' : ''}" aria-hidden="true">${isStage ? ICONS.activity : ICONS.phone}</span>
                <div class="call-window-copy">
                    <h2 id="call-title${suffix}">${escapeHTML(title)}</h2>
                    <p class="call-window-meta">
                        <span>${isStage ? t('stage.page_title') : t('call.title_fallback')}</span>
                        <span class="call-header-count" data-call-header-count></span>
                    </p>
                </div>
            </div>
            <button type="button" class="call-quality-pill" data-call-quality-pill data-call-action="settings" data-tier="high" title="音質・通信設定を開く" hidden>
                <span class="call-quality-dot" aria-hidden="true"></span>
                <span data-call-quality-pill-text>自動・高音質</span>
            </button>
        </header>
        <div class="call-panel-body">
            <p class="call-status" data-call-status role="status" aria-live="polite"></p>
            <div class="call-join-retry" data-call-join-retry hidden><button type="button" class="settings-secondary-button nui-button-secondary" data-call-action="join-retry">${t('common.retry')}</button></div>
            <div class="call-media-parking" data-call-media-parking aria-hidden="true" style="position:absolute;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none"></div>
            ${waiting ? `<section class="call-waiting" data-call-waiting>
                <div class="call-waiting-pulse" aria-hidden="true">${ICONS.activity}</div>
                <h3>${t('callview.waiting_title')}</h3>
                <button type="button" class="settings-secondary-button nui-button-secondary" data-call-action="cancel">${t('common.cancel')}</button>
            </section>` : `<div class="call-prejoin" data-call-prejoin ${liveListener ? 'hidden' : ''}>
                <div class="call-prejoin-preview">
                    <div class="call-media-tile call-local-tile" data-local-tile>
                        <div class="call-preview-placeholder">${avatar(user, 'call-avatar-large')}</div>
                        <video data-local-preview autoplay muted playsinline></video>
                    </div>
                    <div class="call-mic-meter" aria-hidden="true"><div class="call-mic-meter-fill" data-call-mic-meter></div></div>
                </div>
                <div class="call-prejoin-devices">
                    <div class="call-device-controls" data-call-device-controls ${audience ? 'hidden' : ''}>${device('audio', t('call.device_microphone'), ICONS.microphone, canCapture)}${device('video', t('call.device_camera'), ICONS.camera, canCapture)}</div>
                    <button type="button" class="call-prejoin-settings" data-call-action="settings" title="${t('nav.settings')}" aria-label="${t('callview.settings_title')}">${ICONS.settings}</button>
                </div>
                <div class="call-prejoin-actions">
                    <button type="button" class="settings-primary-button nui-button call-join-btn" data-call-action="join">${t('group.join_button')}</button>
                    <button type="button" class="settings-secondary-button nui-button-secondary" data-call-action="cancel">${t('common.cancel')}</button>
                </div>
            </div>`}
            <div class="call-room" data-kind="${kind}" data-call-in-session hidden>
                <div class="call-stage-area">
                    <section class="call-participants"><ul class="nui-list" data-call-roster></ul></section>
                    <div class="call-bottom-rail" data-empty="true">
                        <section class="call-secondary-participants"><ul class="nui-list" data-call-secondary></ul></section>
                        ${isStage ? '<section class="call-listeners" data-call-listeners hidden></section>' : ''}
                    </div>
                </div>
                <section class="call-chat" aria-labelledby="call-chat-title${suffix}">
                    <header>
                        <h3 id="call-chat-title${suffix}">${isStage ? t('call.action_comment') : t('call.action_chat')}</h3>
                        <button type="button" class="call-chat-close" data-call-action="chat" aria-label="${isStage ? t('callview.close_comments') : t('callview.close_chat')}">${ICONS.close}</button>
                    </header>
                    <div data-call-messages role="log" aria-live="polite" data-empty-text="${t('callview.chat_empty')}"></div>
                    <form data-call-chat>
                        <label class="sr-only" for="call-message-input${suffix}">${isStage ? t('call.action_comment') : t('callview.message_label')}</label>
                        <input id="call-message-input${suffix}" name="message" maxlength="2000" placeholder="${isStage ? t('callview.comment_placeholder') : t('callview.message_placeholder')}" required disabled>
                        <button class="call-send-button" aria-label="${t('common.send')}" disabled>${ICONS.send}</button>
                    </form>
                </section>
            </div>
        </div>
        <footer class="call-panel-footer" data-call-in-session hidden>
            <div class="call-dock">
                <div class="call-footer-devices" data-call-device-target></div>
                <div class="call-tools" data-call-publisher-tools hidden>${tool('share', ICONS.screenShare, t('callview.share_screen_label'), 'aria-pressed="false" hidden')}</div>
                <div class="call-footer-actions">
                    ${tool('transcribe', ICONS.captions, t('call.action_transcribe_show'), 'aria-pressed="false"')}
                    ${tool('play', ICONS.phone, t('callview.tool_play_audio'), 'hidden')}
                    ${tool('chat', ICONS.dm, isStage ? t('call.action_comment') : t('call.action_chat'), 'aria-pressed="true"')}
                    ${isStage && info.role === 'host' ? tool('manage-stage', ICONS.sliders, t('callview.manage_stage')) : ''}
                    ${tool('settings', ICONS.settings, t('nav.settings'))}
                </div>
                <div class="call-footer-utility">
                    <button type="button" class="call-leave-button" data-call-action="leave" title="${t('callview.leave')}">${ICONS.exit}<span>${t('callview.leave')}</span></button>
                    ${isStage && info.role === 'host' && !info.guest ? `<button type="button" class="call-leave-button call-end-stage-button" data-call-action="end-stage" title="${t('callview.end_stage')}" aria-label="${t('callview.end_stage')}">${ICONS.phoneEnd}<span>${t('callview.end_stage')}</span></button>` : ''}
                </div>
            </div>
        </footer>
        <div class="call-person-sheet" data-call-person-sheet hidden role="dialog" aria-modal="true" aria-labelledby="call-person-sheet-title${suffix}">
            <div class="call-sheet-backdrop" data-sheet-close></div>
            <div class="call-sheet-card">
                <header class="call-sheet-header"><h3 id="call-person-sheet-title${suffix}" data-sheet-name></h3><button type="button" class="call-sheet-close" data-sheet-close aria-label="${t('common.close')}">${ICONS.close}</button></header>
                <div class="call-sheet-body" data-sheet-body></div>
            </div>
        </div>
        ${settingsModal(audience, suffix)}`;
}

export function renderParticipants(panel, roster, kind, userId, screenShares = new Map(), isHost = false, preferences = {}) {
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
    const bottomRail = panel.querySelector('.call-bottom-rail');
    const headerCount = panel.querySelector('[data-call-header-count]');
    if (headerCount) headerCount.textContent = t('callview.count_people', { count: roster.length });

    const pinned = speakers.filter((person) => (preferences[String(person.user_id)]?.pinned || person.force_pinned) && !preferences[String(person.user_id)]?.hidden);
    const mainSpeakers = pinned.length ? pinned : speakers.filter((person) => !preferences[String(person.user_id)]?.hidden);
    const secondary = speakers.filter((person) => !mainSpeakers.includes(person));
    if (bottomRail) bottomRail.dataset.empty = String(secondary.length === 0 && listeners.length === 0);
    const stageArea = panel.querySelector('.call-stage-area');
    if (stageArea) stageArea.dataset.speakersEmpty = String(mainSpeakers.length === 0);

    const card = (person) => {
        const ownerId = person.owner_user_id ?? person.user_id;
        const panelId = String(person.user_id);
        const displayHandle = person.guest ? person.name : `@${person.name || t('call.participant_fallback')}${person.isScreen ? t('callview.screen_suffix') : ''}`;
        const displayId = getUserDisplayId({ id: ownerId, nyaitter_id: person.nyaitter_id, handle_id: person.handle_id });
        const showId = !person.guest;
        const title = `${displayHandle}${showId ? displayId : ''}`;
        const remoteVideo = person.role !== 'audience' ? `<div class="call-person-video" data-person-video="${escapeHTML(panelId)}"></div>` : '';
        const pref = preferences[panelId] || {};
        const chatHidden = preferences[String(ownerId)]?.chatHidden || false;
        const personAvatar = avatar({ ...person, user_id: ownerId });
        const roleTag = kind === 'stage' && !person.isScreen && person.role === 'host'
            ? `<span class="call-role-pill">${escapeHTML(t('dm.host_badge'))}</span>`
            : '';
        return `<li class="call-person nui-list-item${person.isScreen ? ' call-person-screen' : ''}" data-nui="list-item" data-user-id="${escapeHTML(String(ownerId))}" data-panel-id="${escapeHTML(panelId)}" data-muted="${Boolean(person.muted)}" data-hidden-by-me="${Boolean(pref.hidden)}" data-pinned="${Boolean(pref.pinned)}" data-person-camera-hidden="${Boolean(pref.cameraHidden)}" data-person-chat-hidden="${Boolean(chatHidden)}" data-transcript-user="${escapeHTML(panelId)}"><span class="call-person-avatar">${personAvatar}</span>${remoteVideo}${roleTag}<div class="call-person-caption"><div class="call-transcript-box" data-transcript-box hidden></div><span class="call-person-name" title="${escapeHTML(title)}">${escapeHTML(displayHandle)}${showId ? `<span class="call-person-id">${escapeHTML(displayId)}</span>` : ''}</span><span class="call-person-mic" aria-label="${person.isScreen ? t('callview.share_screen_label') : person.muted ? t('callview.mic_muted') : t('callview.mic_on')}" title="${person.isScreen ? t('callview.share_screen_label') : person.muted ? t('callview.mic_muted') : t('callview.mic_on')}">${person.isScreen ? ICONS.screenShare : ICONS.microphone}</span></div></li>`;
    };

    const parking = panel.querySelector('[data-call-media-parking]');
    if (parking) {
        for (const media of panel.querySelectorAll('[data-call-roster] .call-local-tile, [data-call-roster] .call-person-camera, [data-call-secondary] .call-local-tile, [data-call-secondary] .call-person-camera')) {
            if (media.parentElement !== parking) parking.append(media);
        }
    }
    const rosterEl = panel.querySelector('[data-call-roster]');
    if (rosterEl) rosterEl.innerHTML = mainSpeakers.map(card).join('');
    const secondaryEl = panel.querySelector('[data-call-secondary]');
    if (secondaryEl) secondaryEl.innerHTML = secondary.map(card).join('');
    if (bottomRail) bottomRail.classList.toggle('has-secondary', secondary.length > 0);
    const audience = panel.querySelector('[data-call-listeners]');
    if (audience) {
        audience.hidden = !listeners.length;
        audience.innerHTML = `<h3>${t('callview.role_audience')} <span class="nui-badge">${listeners.length}</span></h3><ul class="nui-list">${listeners.map((person) => {
            const handle = person.guest ? person.name : `@${person.name || t('call.participant_fallback')}`;
            const id = getUserDisplayId({ id: person.user_id, nyaitter_id: person.nyaitter_id, handle_id: person.handle_id });
            const pref = preferences[String(person.user_id)] || {};
            return `<li class="nui-list-item" data-nui="list-item" data-user-id="${escapeHTML(String(person.user_id))}" data-hidden-by-me="${Boolean(pref.hidden)}" data-pinned="${Boolean(pref.pinned)}">${avatar(person)}<span class="call-listener-caption"><span class="call-listener-name" title="${escapeHTML(`${handle}${person.guest ? '' : id}`)}">${escapeHTML(handle)}${person.guest ? '' : `<span class="call-listener-id">${escapeHTML(id)}</span>`}</span></span></li>`;
        }).join('')}</ul>`;
    }
}
