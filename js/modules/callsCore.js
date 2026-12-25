import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import { callMarkup, renderParticipants, releaseCallView } from './mcs/call/callView.js';
import { AppWindow } from './appWindow.js';
import { replaceHash } from './hashNav.js';

import { getCurrentUser, getRealtimeChannel } from '../state.js';
import { escapeHTML, getUserDisplayId, showAppAlert } from '../utils/helpers.js';
import { getUserIconUrl } from '../utils/userAvatar.js';
import { registerRankAvatar } from './rankAvatarIntegration.js';
import { connectGuestRealtime, stopGuestRealtime, waitForRealtimeOpen } from './realtime.js';
import { endStage, openStageManageModal } from './stageManage.js';
import {
    normalizeQualityMode,
    modeToSlider,
    sliderToMode,
    modeLabel,
    createAdaptiveQualityController,
} from './mcs/call/quality.js';
import {
    getAudioCaptureConstraints,
    getVideoCaptureConstraints,
    tuneOpusSdp,
    applyJitterBufferTarget,
    preferAudioCodecs,
    preferVideoCodecs,
} from './mcs/call/rtc.js';
import { createMicLevelMonitor } from './mcs/call/micMeter.js';
import { createCallingState, applyJoinedToCalling, applyDeclineToCalling, CALLING_TIMEOUT_MS } from './mcs/call/calling.js';
import { stopIncomingRingtone, startIncomingRingtone, startOutgoingCallSound, stopOutgoingCallSound } from './mcs/sound/ringtones.js';
import '../iconsExtra.js';

// 複数の通話/ステージへ同時参加できるよう、状態はルームキー単位の record で持つ。
// record = { key, session, panel, window, pending }
// session は通話1件分のメディア/ロスター状態、panel は対応する dialog。
const calls = new Map();
const openingKeys = new Set();
let requestSequence = 0;
let panelSequence = 0;
const captureSupported = () => typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof globalThis.MediaStream === 'function';
const rtcSupported = () => typeof globalThis.RTCPeerConnection === 'function';
const localTracks = (current, kind) => (current?.local?.getTracks() || []).filter(track => !kind || track.kind === kind);
const keyFor = (kind, id) => `${kind}:${id}`;

// --- WebRTC 送受信の品質・帯域・遅延チューニング -------------------------------
// カメラは動き優先、画面共有は解像度（文字）優先で符号化する。contentHint を
// 取得時にトラックへ付け、送信パラメータ側で maxBitrate 等を決める目印にする。
const QUALITY_STORAGE_KEY = 'nyaitter_call_quality';
const isScreenTrack = track => track?.kind === 'video' && (track.contentHint === 'detail' || track.contentHint === 'text');

function loadQualityMode() {
    try { return normalizeQualityMode(localStorage.getItem(QUALITY_STORAGE_KEY)); } catch (_) { return 'auto'; }
}
function saveQualityMode(mode) {
    try { localStorage.setItem(QUALITY_STORAGE_KEY, normalizeQualityMode(mode)); } catch (_) {}
}
const qualitySnapshot = current => current?.autoController?.getSnapshot?.() || null;
const qualityParams = current => qualitySnapshot(current)?.params || null;
const effectiveQuality = current => current?.autoController?.getQ?.() ?? 0.5;
const senderParamWarned = new WeakSet();

function applyRangeFill(input) {
    if (!input) return;
    const min = Number(input.min) || 0;
    const max = Number(input.max);
    const value = Number(input.value);
    if (!Number.isFinite(max) || max <= min || !Number.isFinite(value)) return;
    const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
    input.style.setProperty('--mcs-range-pct', `${pct.toFixed(1)}%`);
}

function warnSenderParams(sender, error) {
    if (!sender || typeof sender !== 'object' || senderParamWarned.has(sender)) return;
    senderParamWarned.add(sender);
    console.warn('[calls] could not apply sender parameters:', error?.message || error);
}

function updateQualityUi(record, snapshot = null) {
    const panel = record?.panel;
    const current = record?.session;
    if (!panel || !current) return;
    const state = snapshot || qualitySnapshot(current);
    const mode = normalizeQualityMode(state?.mode || current.qualityMode);
    const kbps = state?.audioBitrateKbps ?? 96;
    const pill = panel.querySelector('[data-call-quality-pill]');
    if (pill) {
        pill.hidden = !current.joined;
        pill.dataset.mode = mode;
        pill.dataset.fallback = String(Boolean(state?.superFallback));
        const text = pill.querySelector('[data-call-quality-pill-text]');
        if (text) text.textContent = `${modeLabel(mode)} · ${kbps} kbps`;
    }
    const slider = panel.querySelector('[data-call-quality]');
    if (slider) {
        slider.value = String(modeToSlider(mode));
        slider.setAttribute('aria-valuetext', modeLabel(mode));
        applyRangeFill(slider);
    }
    for (const tick of panel.querySelectorAll('[data-quality-tick]')) {
        tick.classList.toggle('is-active', tick.dataset.qualityTick === mode);
    }
    const desc = panel.querySelector('[data-call-quality-desc]');
    if (desc) {
        desc.textContent = state && mode === 'auto'
            ? t('callview.quality_status_auto', { kbps: state.audioBitrateKbps, rtt: state.rttMs })
            : t(`callview.quality_desc_${mode}`);
    }
    for (const btn of panel.querySelectorAll('[data-audio-mode]')) {
        const active = btn.dataset.audioMode === (current.audioMode || 'voice');
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
    }
}

function tuneSender(sender, current, videoBitrateCap = Infinity) {
    const track = sender?.track;
    if (!track || typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') return;
    try {
        const params = sender.getParameters();
        if (!Array.isArray(params.encodings) || !params.encodings.length) params.encodings = [{}];
        const encoding = params.encodings[0];
        const profile = qualityParams(current);
        if (!profile) return;
        if (track.kind === 'audio') {
            encoding.maxBitrate = profile.audioBitrate;
            encoding.networkPriority = 'high';
            encoding.priority = 'high';
        } else {
            const screen = isScreenTrack(track);
            const profileBitrate = screen ? profile.screenBitrate : profile.videoBitrate;
            encoding.maxBitrate = Math.max(120000, Math.min(profileBitrate, videoBitrateCap));
            encoding.maxFramerate = screen
                ? profile.screenFramerate
                : videoBitrateCap < 500000 ? Math.min(profile.framerate, 15) : profile.framerate;
            encoding.networkPriority = 'high';
            encoding.priority = 'high';
            params.degradationPreference = screen
                ? profile.screenDegradationPreference
                : videoBitrateCap < 500000 ? 'maintain-framerate' : profile.degradationPreference;
        }
        const result = sender.setParameters(params);
        if (result && typeof result.catch === 'function') result.catch(error => warnSenderParams(sender, error));
    } catch (error) {
        warnSenderParams(sender, error);
    }
}
function tunePeerSenders(peer, current) {
    for (const sender of peer?.pc?.getSenders?.() || []) {
        tuneSender(sender, current, peer.videoBitrateCap ?? Infinity);
    }
}

const statNonNegative = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
};
const statLoss = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
};

async function adaptPeerSenders(peer, current, record) {
    if (!peer || peer.closed || peer.statsInFlight || peer.current !== current) return;
    if (!peer.pc || peer.pc.connectionState !== 'connected' || typeof peer.pc.getStats !== 'function') return;
    peer.statsInFlight = true;
    try {
        const stats = await peer.pc.getStats();
        if (peer.closed || peer.current !== current) return;
        if (!stats || typeof stats.values !== 'function') return;
        peer.statsErrorLogged = false;
        let availableBitrate = Infinity;
        let packetLoss = 0;
        let roundTripTime = 0;
        let jitter = 0;
        let remoteSpeaking = false;
        for (const report of stats.values()) {
            if (!report) continue;
            if (report.type === 'candidate-pair'
                && (report.selected || (report.nominated && report.state === 'succeeded'))
                && typeof report.availableOutgoingBitrate === 'number'
                && Number.isFinite(report.availableOutgoingBitrate) && report.availableOutgoingBitrate >= 0) {
                availableBitrate = Math.min(availableBitrate, report.availableOutgoingBitrate);
            }
            if (report.type === 'remote-inbound-rtp') {
                packetLoss = Math.max(packetLoss, statLoss(report.fractionLost));
                roundTripTime = Math.max(roundTripTime, statNonNegative(report.roundTripTime));
                jitter = Math.max(jitter, statNonNegative(report.jitter));
            }
            if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                jitter = Math.max(jitter, statNonNegative(report.jitter));
                const level = Number(report.audioLevel);
                if (Number.isFinite(level) && level > 0.04) remoteSpeaking = true;
            }
        }
        const remoteCard = findPersonCard(record, peer.id);
        if (remoteCard) remoteCard.dataset.speaking = String(remoteSpeaking);

        const snapshot = current.autoController?.update(
            { rtt: roundTripTime, loss: packetLoss, jitter, availableOutgoingBitrate: availableBitrate },
            { audioMode: current.audioMode || 'voice', mode: current.qualityMode || 'auto' },
        );
        if (snapshot) {
            for (const receiver of peer.pc.getReceivers?.() || []) {
                if (receiver.track?.kind === 'audio') {
                    applyJitterBufferTarget(receiver, snapshot.jitterBufferMs);
                }
            }
            if (record) updateQualityUi(record, snapshot);
        }

        const videoSenderCount = (peer.pc.getSenders?.() || [])
            .filter(sender => sender?.track?.kind === 'video').length;
        const connectedVideoPeers = [...current.peers.values()].filter(candidate =>
            candidate?.pc?.connectionState === 'connected'
            && (candidate.pc.getSenders?.() || []).some(sender => sender?.track?.kind === 'video'),
        ).length;
        let nextCap = Infinity;
        if (videoSenderCount && Number.isFinite(availableBitrate)) {
            nextCap = Math.max(
                120000,
                availableBitrate * 0.75 / videoSenderCount / Math.max(1, connectedVideoPeers),
            );
        }
        if (packetLoss >= 0.1) nextCap *= 0.7;
        else if (packetLoss >= 0.04) nextCap *= 0.85;
        if (roundTripTime >= 0.5) nextCap *= 0.75;
        else if (roundTripTime >= 0.3) nextCap *= 0.9;

        const previousCap = peer.videoBitrateCap ?? Infinity;
        if (Number.isFinite(nextCap) !== Number.isFinite(previousCap)
            || (Number.isFinite(nextCap) && Math.abs(nextCap - previousCap) / Math.max(previousCap, 1) >= 0.15)
            || snapshot) {
            peer.videoBitrateCap = nextCap;
            tunePeerSenders(peer, current);
        }
    } catch (error) {
        if (!peer.closed && peer.current === current && !peer.statsErrorLogged) {
            console.warn('[calls] media adaptation stats unavailable:', error);
            peer.statsErrorLogged = true;
        }
    } finally {
        peer.statsInFlight = false;
    }
}

const videoCaptureConstraints = (deviceId = '', quality = 0.5) => getVideoCaptureConstraints(deviceId, quality);
const audioCaptureConstraints = (deviceId = '', mode = 'voice') => getAudioCaptureConstraints(deviceId, mode);

function send(record, type, data = {}) {
    const socket = getRealtimeChannel();
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error(t('call.disconnected'));
    socket.send(JSON.stringify({ type, kind: record.session?.kind, id: record.session?.id, ...data }));
}

function status(record, message) {
    if (message) console.log(message);
    const element = record?.panel?.querySelector('[data-call-status]');
    if (element) element.textContent = message || (record.session?.waitingForOther ? t('call.waiting_for_other') : '');
    syncCallBar(record);
}

function setJoinRetryVisible(record, visible) {
    const retry = record?.panel?.querySelector('[data-call-join-retry]');
    if (retry) retry.hidden = !visible;
}

function updateWaitingForOther(record) {
    const session = record.session;
    if (!session) return;
    session.waitingForOther = Boolean(
        session.joined
        && session.kind === 'dm'
        && session.roster.length === 1
        && String(session.roster[0]?.user_id) === String(session.localUserId),
    );
    const element = record.panel?.querySelector('[data-call-status]');
    if (!element) return;
    const calling = Boolean(session.calling?.active);
    if (session.waitingForOther) element.textContent = calling ? t('call.calling') : t('call.waiting_for_other');
    else if (element.textContent === t('call.waiting_for_other') || element.textContent === t('call.calling')) element.textContent = '';
}

// 発信中の相手をグレーの参加者として見せるための仮の名簿。
function callingPlaceholders(record) {
    const session = record.session;
    const calling = session?.calling;
    if (!calling?.active || !calling.targets?.length) return [];
    const byId = new Map((session.dmMembers || []).map((member) => [String(member.id), member]));
    const present = new Set((session.roster || []).map((person) => String(person.user_id)));
    return calling.targets
        .filter((id) => !present.has(String(id)))
        .map((id) => {
            const member = byId.get(String(id));
            return {
                user_id: id,
                name: member?.name || t('call.participant_fallback'),
                role: 'member',
                guest: false,
                muted: true,
                camera: false,
                calling: true,
                display_ranks: member?.display_ranks,
            };
        });
}

function rosterForDisplay(record) {
    const session = record.session;
    return [...(session?.roster || []), ...callingPlaceholders(record)];
}

function beginCalling(record) {
    const session = record.session;
    if (!session || session.kind !== 'dm' || session.calling) return;
    const state = createCallingState({
        members: session.dmMembers,
        selfId: session.localUserId,
        joinedIds: session.roster.map((person) => person.user_id),
        declinedIds: [...(session.declinedIds || [])],
    });
    if (!state) return;
    session.calling = state;
    startOutgoingCallSound({ maxMs: CALLING_TIMEOUT_MS });
    clearTimeout(session.callingTimer);
    session.callingTimer = setTimeout(() => endCalling(record, 'timeout'), Math.max(0, state.until - Date.now()));
    try { send(record, 'call:ring'); } catch (_) {}
    rerenderRoster(record);
    updateWaitingForOther(record);
}

function endCalling(record, reason = '') {
    const session = record.session;
    if (!session?.calling) return;
    session.calling = null;
    if (session.callingTimer) { clearTimeout(session.callingTimer); session.callingTimer = null; }
    stopOutgoingCallSound();
    if (reason !== 'leave' && record.session === session && record.panel) {
        rerenderRoster(record);
        updateWaitingForOther(record);
    }
}

function handleCallDeclined(record, fromUserId) {
    const session = record.session;
    if (!session?.calling) return;
    const next = applyDeclineToCalling(session.calling, fromUserId);
    if (next === session.calling) return;
    session.calling = next;
    (session.declinedIds ||= new Set()).add(String(fromUserId));
    if (!next) {
        if (session.callingTimer) { clearTimeout(session.callingTimer); session.callingTimer = null; }
        stopOutgoingCallSound();
        if (record.panel) status(record, '');
    }
    if (record.session === session && record.panel) rerenderRoster(record);
    updateWaitingForOther(record);
}

// Keep a live media node inside the document (but hidden) instead of detaching it.
// A detached <video> is paused and stops decoding, so videoWidth collapses to 0 and
// readiness checks can never turn back on.
function parkMedia(record, node) {
    const parking = record.panel?.querySelector('[data-call-media-parking]');
    if (parking && node && node.parentElement !== parking) parking.append(node);
}

function rerenderRoster(record) {
    const session = record.session;
    const panel = record.panel;
    if (!session || !panel) return;
    renderParticipants(panel, rosterForDisplay(record), session.kind, session.localUserId, session.screenShares, session.role === 'host', session.preferences);
    placeLocalTiles(record);
    applyPersonPreferences(record);
    // Per-person camera-hide is a presentation-only preference (CSS via
    // data-person-camera-hidden). Keep the media node attached so it keeps decoding
    // instead of removing it, otherwise unhiding would show a black/dead tile.
    for (const remote of session.streams.values()) {
        placeVideoInCard(record, remote, session);
        remote.refreshVideo?.();
    }
    renderTranscripts(record);
    renderPersonSheet(record);
}

function applyPersonPreferences(record) {
    const session = record.session;
    const panel = record.panel;
    if (!session || !panel) return;
    for (const [id, pref] of Object.entries(session.preferences || {})) {
        for (const video of panel.querySelectorAll(`.mcs-person[data-panel-id="${CSS.escape(id)}"] video`)) {
            if (!video.matches('[data-local-preview]')) {
                video.muted = Boolean(pref.muted);
                video.volume = Number.isFinite(pref.volume) ? pref.volume : 1;
            }
        }
        for (const card of panel.querySelectorAll(`.mcs-person[data-panel-id="${CSS.escape(id)}"]`)) {
            card.dataset.personCameraHidden = String(Boolean(pref.cameraHidden));
        }
        const slider = panel.querySelector(`.mcs-person[data-panel-id="${CSS.escape(id)}"] [data-person-volume]`);
        if (slider) slider.value = String(Math.round((pref.volume ?? 1) * 100));
    }
    for (const card of panel.querySelectorAll('.mcs-person[data-user-id]')) card.dataset.personChatHidden = String(Boolean(session.preferences[String(card.dataset.userId)]?.chatHidden));
    for (const message of panel.querySelectorAll('.mcs-message[data-user-id]')) message.hidden = Boolean(session.preferences[String(message.dataset.userId)]?.chatHidden);
}

async function hostModerate(record, userId, action) {
    const session = record.session;
    if (!session || session.role !== 'host') return;
    if (String(userId) === String(session.localUserId) && action !== 'pin') { console.log('自分にはこの操作を実行できません。'); return; }
    if (action === 'kick' && !globalThis.confirm(t('call.kick_confirm'))) return;
    try {
        send(record, 'call:moderate', { target: userId, action });
    } catch (error) { status(record, error.message); }
}

// 参加者への操作はシートに集約する。ホバーや右クリックには依存しない。
function openPersonSheet(record, panelId, userId) {
    const sheet = record.panel?.querySelector('[data-call-person-sheet]');
    if (!sheet || !record.session) return;
    sheet.dataset.panelId = String(panelId);
    sheet.dataset.userId = String(userId);
    sheet.hidden = false;
    renderPersonSheet(record);
}

function closePersonSheet(record) {
    const sheet = record.panel?.querySelector('[data-call-person-sheet]');
    if (sheet) sheet.hidden = true;
}

function renderPersonSheet(record) {
    const panel = record.panel;
    const sheet = panel?.querySelector('[data-call-person-sheet]');
    const session = record.session;
    if (!sheet || sheet.hidden || !session) return;
    const panelId = sheet.dataset.panelId;
    const userId = sheet.dataset.userId;
    const person = session.roster.find(entry => String(entry.user_id) === String(userId));
    const isScreen = String(panelId).startsWith('screen:');
    const isSelf = String(userId) === String(session.localUserId) && !isScreen;
    if (!person && !isSelf) { closePersonSheet(record); return; }
    const name = person ? (person.guest ? person.name : `@${person.name || t('call.participant_fallback')}`) : '';
    sheet.querySelector('[data-sheet-name]').textContent = isScreen ? t('callview.share_screen_label') : name;
    const prefs = { ...(session.preferences[String(panelId)] || {}), chatHidden: Boolean(session.preferences[String(userId)]?.chatHidden) };
    const row = (attrs, label, active, danger = false) => `<button type="button" class="mcs-sheet-row${active ? ' is-active' : ''}${danger ? ' is-danger' : ''}" ${attrs}><span>${escapeHTML(label)}</span>${active !== null ? `<span class="mcs-sheet-state">${active ? t('callview.device_on') : t('callview.device_off')}</span>` : ''}</button>`;
    const rows = [];
    if (!isSelf) {
        const volume = Math.max(0, Math.min(200, Math.round((Number.isFinite(prefs.volume) ? prefs.volume : 1) * 100)));
        rows.push(`<label class="mcs-sheet-volume"><span>${t('callview.volume')}</span><input type="range" min="0" max="200" step="5" value="${volume}" style="--mcs-range-pct:${(volume / 2).toFixed(1)}%" data-person-volume aria-label="${t('callview.person_volume_label', { name: escapeHTML(name) })}"></label>`);
    }
    rows.push(row('data-person-action="mute"', prefs.muted ? t('call.pref_unmute') : t('call.pref_mute'), Boolean(prefs.muted)));
    rows.push(row('data-person-action="camera"', prefs.cameraHidden ? t('call.pref_show_video') : t('call.pref_hide_video'), Boolean(prefs.cameraHidden)));
    rows.push(row('data-person-action="chat"', prefs.chatHidden ? t('call.pref_show_chat') : t('call.pref_hide_chat'), Boolean(prefs.chatHidden)));
    rows.push(row('data-person-action="pin"', prefs.pinned ? t('call.pref_unpin') : t('call.pref_pin'), Boolean(prefs.pinned)));
    rows.push(row('data-person-action="hide"', prefs.hidden ? t('call.pref_show') : t('call.pref_shelve'), Boolean(prefs.hidden)));
    if (session.role === 'host' && person) {
        if (isSelf) {
            rows.push(row('data-host-action="pin"', person.force_pinned ? t('call.host_unpin') : t('call.host_pin'), Boolean(person.force_pinned)));
        } else {
            rows.push(row('data-host-action="mute"', t('call.host_mute'), Boolean(person.force_muted)));
            rows.push(row('data-host-action="camera"', t('call.host_camera_off'), Boolean(person.force_camera_off)));
            rows.push(row('data-host-action="chat"', t('call.host_chat_off'), Boolean(person.chat_disabled)));
            rows.push(row('data-host-action="pin"', person.force_pinned ? t('call.host_unpin') : t('call.host_pin'), Boolean(person.force_pinned)));
            if (person.role === 'audience') rows.push(row('data-host-action="promote"', t('call.host_promote'), null));
            else if (person.role === 'speaker') rows.push(row('data-host-action="demote"', t('call.host_demote'), null));
            rows.push(row('data-host-action="kick"', t('call.host_kick'), null, true));
        }
    }
    const body = sheet.querySelector('[data-sheet-body]');
    body.dataset.panelId = String(panelId);
    body.dataset.userId = String(userId);
    body.innerHTML = rows.join('');
}

function actionLabel(record, action, label, active = false) {
    const panel = record.panel;
    const button = panel?.querySelector(`.mcs-call-footer [data-call-action="${action}"]`) || panel?.querySelector(`[data-call-action="${action}"]`);
    if (!button) return;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.classList.toggle('is-active', active);
    if (action === 'share' || action === 'transcribe' || action === 'chat') button.setAttribute('aria-pressed', String(active));
    const text = button.querySelector('[data-call-label]') || button.querySelector('span');
    if (text) text.textContent = label;
}

function createPanel(record) {
    if (record.panel) return record.panel;
    const panel = document.createElement('dialog');
    record.panel = panel;
    panel.className = 'call-panel mcs-call';
    panel.setAttribute('aria-labelledby', `call-title-${record.uid}`);
    document.body.append(panel);
    panel.addEventListener('click', event => {
        const settingsDialog = panel.querySelector('[data-call-settings]');
        if (settingsDialog && !settingsDialog.hidden && event.target === settingsDialog) { setSettingsOpen(record, false); return; }
        if (event.target.closest('[data-sheet-close]')) { closePersonSheet(record); return; }
        const personControl = event.target.closest('[data-person-action], [data-host-action]');
        if (personControl) {
            const card = personControl.closest('[data-user-id]');
            if (!card || !record.session) return;
            const session = record.session;
            const id = card.dataset.userId;
            const panelId = card.dataset.panelId || id;
            if (personControl.dataset.hostAction) {
                void hostModerate(record, id, personControl.dataset.hostAction);
                renderPersonSheet(record);
                return;
            }
            const prefs = session.preferences[panelId] ||= {};
            const action = personControl.dataset.personAction;
            if (action === 'mute') {
                prefs.muted = !prefs.muted;
                const self = panelId === String(session.localUserId) && !panelId.startsWith('screen:');
                if (self && session.forceMuted && !prefs.muted) { prefs.muted = true; return; }
                panel.querySelectorAll(`.mcs-person[data-panel-id="${CSS.escape(panelId)}"] video`).forEach(video => { if (!video.matches('[data-local-preview]')) video.muted = prefs.muted; });
                if (self) {
                    for (const track of localTracks(session, 'audio')) track.enabled = !prefs.muted;
                    if (prefs.muted) stopLocalTranscription(session); else startLocalTranscription(record, session);
                    sendState(record);
                    syncDeviceInputs(record, session);
                }
                panel.querySelectorAll(`[data-panel-id="${CSS.escape(panelId)}"] [data-person-action="mute"]`).forEach(button => button.classList.toggle('is-active', prefs.muted));
                rerenderRoster(record);
            } else if (action === 'camera') {
                const self = panelId === String(session.localUserId) && !panelId.startsWith('screen:');
                if (self && session.forceCameraOff) { prefs.cameraHidden = true; rerenderRoster(record); return; }
                prefs.cameraHidden = !prefs.cameraHidden;
                panel.querySelectorAll(`.mcs-person[data-panel-id="${CSS.escape(panelId)}"]`).forEach(node => node.dataset.personCameraHidden = String(prefs.cameraHidden));
                panel.querySelectorAll(`[data-panel-id="${CSS.escape(panelId)}"] [data-person-action="camera"]`).forEach(button => button.classList.toggle('is-active', prefs.cameraHidden));
                rerenderRoster(record);
            } else if (action === 'chat') {
                const chatPrefs = session.preferences[id] ||= {};
                chatPrefs.chatHidden = !chatPrefs.chatHidden;
                panel.querySelectorAll(`.mcs-message[data-user-id="${CSS.escape(id)}"]`).forEach(node => { node.hidden = chatPrefs.chatHidden; });
                panel.querySelectorAll(`.mcs-person[data-user-id="${CSS.escape(id)}"]`).forEach(node => node.dataset.personChatHidden = String(chatPrefs.chatHidden));
                panel.querySelectorAll(`[data-user-id="${CSS.escape(id)}"] [data-person-action="chat"]`).forEach(button => button.classList.toggle('is-active', chatPrefs.chatHidden));
                rerenderRoster(record);
            } else if (action === 'pin') { prefs.pinned = !prefs.pinned; prefs.hidden = false; rerenderRoster(record); }
            else if (action === 'hide') { prefs.hidden = !prefs.hidden; if (prefs.hidden) prefs.pinned = false; rerenderRoster(record); }
            else rerenderRoster(record);
            renderPersonSheet(record);
            return;
        }
        const personCard = event.target.closest('.mcs-person, .mcs-listeners li');
        if (personCard && !event.target.closest('button, input, a')) {
            if (record.session) openPersonSheet(record, personCard.dataset.panelId || personCard.dataset.userId, personCard.dataset.userId);
            return;
        }
        const action = event.target.closest('[data-call-action]')?.dataset.callAction;
        if (event.target.closest('[data-audio-mode]')) {
            const mode = event.target.closest('[data-audio-mode]').dataset.audioMode;
            void applyAudioMode(record, mode).catch(error => status(record, error.message));
            return;
        }
        if (!action) return;
        void perform(record, action).catch(error => {
            if (action === 'share') console.error(error);
            else status(record, error.message);
        });
    });
    panel.addEventListener('change', event => {
        if (event.target.matches('[data-call-device]')) {
            const kind = event.target.dataset.callDevice;
            void updateDevices(record, { [kind]: event.target.checked }).catch(error => status(record, error.message));
        }
        if (event.target.matches('[data-call-input-select]')) {
            void switchInputDevice(record, event.target.dataset.callInputSelect, event.target.value).catch(error => status(record, error.message));
        }
        if (event.target.matches('[data-person-volume]')) {
            applyRangeFill(event.target);
            const id = event.target.closest('[data-panel-id], [data-user-id]')?.dataset.panelId || event.target.closest('[data-user-id]')?.dataset.userId;
            if (id && record.session) {
                const volume = Math.max(0, Math.min(2, Number(event.target.value) / 100 || 0));
                record.session.preferences[id] ||= {}; record.session.preferences[id].volume = volume;
                panel.querySelectorAll(`.mcs-person[data-panel-id="${CSS.escape(id)}"] video`).forEach(video => { if (!video.matches('[data-local-preview]')) video.volume = volume; });
            }
        }
    });
    panel.addEventListener('input', event => {
        if (!event.target.matches('[data-call-quality]')) return;
        applyQuality(record, sliderToMode(Number(event.target.value)));
    });
    panel.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        const sheet = panel.querySelector('[data-call-person-sheet]');
        if (sheet && !sheet.hidden) { event.stopPropagation(); closePersonSheet(record); return; }
        if (panel.querySelector('[data-call-settings]')?.hidden) return;
        event.stopPropagation();
        setSettingsOpen(record, false);
    }, true);
    panel.addEventListener('submit', event => {
        if (!event.target.matches('[data-call-chat]')) return;
        event.preventDefault();
        const input = event.target.elements.message;
        try { send(record, 'call:chat', { text: input.value }); input.value = ''; }
        catch (error) { status(record, error.message); }
    });
    return panel;
}

function showPanel(record) {
    createPanel(record);
    record.window?.show();
}

function minimize(record) {
    record.window?.minimize();
}

// --- フローティング通話バー ---------------------------------------------------
// 通話画面を離れても参加中の通話は続け、バーから状態の確認とミュート・退出ができる。
const callBarContainer = () => {
    let container = document.getElementById('call-floating-bars');
    if (!container) {
        container = document.createElement('div');
        container.id = 'call-floating-bars';
        container.className = 'call-floating-bars';
        document.body.append(container);
    }
    return container;
};

const callRouteFor = record => `#call/${record.session?.kind === 'stage' ? 'stage' : 'dm'}/${encodeURIComponent(String(record.session?.id ?? ''))}`;

function callBarStatusText(record) {
    const session = record.session;
    if (!session) return '';
    if (session.reconnecting) return t('call.reconnecting');
    if (session.waitingForOther) return t('call.waiting_for_other');
    return `${t('dm.call_active')}・${t('callview.count_people', { count: session.roster.length })}`;
}

function syncCallBar(record) {
    const session = record?.session;
    if (!session?.joined || !record.backgrounded) {
        record?.bar?.remove();
        if (record) record.bar = null;
        return;
    }
    if (!record.bar) {
        const bar = document.createElement('div');
        bar.className = 'call-floating-bar';
        bar.innerHTML = `
            <button type="button" class="call-floating-bar-main" data-call-bar-action="return" aria-label="${t('call.bar_return')}">
                <span class="call-floating-bar-icon" aria-hidden="true">${ICONS.phone}</span>
                <span class="call-floating-bar-copy"><strong data-call-bar-title></strong><span data-call-bar-status></span></span>
            </button>
            <button type="button" class="call-floating-bar-button" data-call-bar-action="mute"></button>
            <button type="button" class="call-floating-bar-button call-floating-bar-leave" data-call-bar-action="leave">${ICONS.exit}<span>${t('callview.leave')}</span></button>`;
        // ドラッグ直後のクリックはボタンの操作として扱わない。
        let barDragClickSuppressUntil = 0;
        bar.addEventListener('click', event => {
            if (Date.now() < barDragClickSuppressUntil) return;
            const action = event.target.closest('[data-call-bar-action]')?.dataset.callBarAction;
            if (!action || record.session !== session) return;
            if (action === 'return') replaceHash(callRouteFor(record));
            else if (action === 'leave') leaveCall(record);
            else if (action === 'mute') void updateDevices(record, { audio: !hasActiveMicrophone(session) }).catch(error => status(record, error.message));
        });
        // バーはドラッグで動かせる。少し動いた分からをドラッグとして扱い、タップと区別する。
        let barOffsetX = 0;
        let barOffsetY = 0;
        let barDrag = null;
        const onBarDragMove = event => {
            if (!barDrag || event.pointerId !== barDrag.pointerId) return;
            const dx = event.clientX - barDrag.startX;
            const dy = event.clientY - barDrag.startY;
            if (!barDrag.moved) {
                if (Math.hypot(dx, dy) <= 6) return;
                barDrag.moved = true;
                bar.classList.add('is-dragging');
            }
            const rect = barDrag.rect;
            const shiftX = Math.min(window.innerWidth - rect.right, Math.max(-rect.left, dx));
            const shiftY = Math.min(window.innerHeight - rect.bottom, Math.max(-rect.top, dy));
            barOffsetX = barDrag.baseX + shiftX / barDrag.scale;
            barOffsetY = barDrag.baseY + shiftY / barDrag.scale;
            bar.style.translate = `${barOffsetX}px ${barOffsetY}px`;
            event.preventDefault();
        };
        const endBarDrag = event => {
            if (!barDrag || event.pointerId !== barDrag.pointerId) return;
            if (barDrag.moved) barDragClickSuppressUntil = Date.now() + 500;
            barDrag = null;
            bar.classList.remove('is-dragging');
            document.removeEventListener('pointermove', onBarDragMove, true);
            document.removeEventListener('pointerup', endBarDrag, true);
            document.removeEventListener('pointercancel', endBarDrag, true);
        };
        bar.addEventListener('pointerdown', event => {
            if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
            const rect = bar.getBoundingClientRect();
            barDrag = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                baseX: barOffsetX,
                baseY: barOffsetY,
                rect,
                // rect と clientX は表示座標、translate はレイアウト座標。表示倍率を測って換算する。
                scale: bar.offsetWidth ? rect.width / bar.offsetWidth : 1,
                moved: false,
            };
            document.addEventListener('pointermove', onBarDragMove, true);
            document.addEventListener('pointerup', endBarDrag, true);
            document.addEventListener('pointercancel', endBarDrag, true);
        });
        record.bar = bar;
        callBarContainer().append(bar);
    }
    const bar = record.bar;
    bar.querySelector('[data-call-bar-title]').textContent = record.window?.title || t('call.title_fallback');
    bar.querySelector('[data-call-bar-status]').textContent = callBarStatusText(record);
    const mute = bar.querySelector('[data-call-bar-action="mute"]');
    const canMute = session.role !== 'audience';
    mute.hidden = !canMute;
    if (canMute) {
        const active = hasActiveMicrophone(session);
        mute.innerHTML = `${ICONS.microphone}<span>${active ? t('callview.mic_on') : t('callview.mic_muted')}</span>`;
        mute.classList.toggle('is-muted', !active);
        mute.disabled = Boolean(session.forceMuted);
        mute.setAttribute('aria-pressed', String(!active));
        mute.setAttribute('aria-label', t('call.device_microphone'));
    }
}

// 通話画面を離れたときの処理。参加中の通話は終わらせず、バーを出して続ける。
// 参加前なら従来どおり取り消す。
export function backgroundCall(kind, id) {
    const record = calls.get(keyFor(kind, id));
    if (!record) return;
    if (record.session?.joined) {
        record.backgrounded = true;
        syncCallBar(record);
    } else {
        leaveCall(record);
    }
}

export function foregroundCall(kind, id) {
    const record = calls.get(keyFor(kind, id));
    if (!record) return;
    record.backgrounded = false;
    syncCallBar(record);
}

export async function openCall(kind, id, options = {}) {
    stopIncomingRingtone();
    if (kind === 'dm') void import('./mcs/call/incomingCall.js').then((module) => module.handleCallOpened('dm', id)).catch(() => {});
    const key = keyFor(kind, id);
    const existing = calls.get(key);
    if (existing) {
        showPanel(existing);
        if (options.autoJoin && kind === 'dm' && !existing.session?.joined && !existing.session?.guest) {
            void perform(existing, 'join').catch(error => status(existing, error.message));
        }
        return;
    }
    if (openingKeys.has(key)) return;
    openingKeys.add(key);
    let info;
    let guestId = null;
    try {
        info = kind === 'stage'
            ? await globalThis.NyaitterClientInstance.calls.getStage(id)
            : await globalThis.NyaitterClientInstance.calls.getDmCall(id);
        if (options.requireActive && info.active === false) throw new Error(t('call.ended'));
        if (!getCurrentUser()) {
            if (kind !== 'stage' || !info.guest) throw new Error(t('call.login_required'));
            const guest = await globalThis.NyaitterClientInstance.calls.createGuestSession(id);
            guestId = guest.guest_id;
        }
    } finally { openingKeys.delete(key); }
    if (calls.has(key)) { showPanel(calls.get(key)); return; }
    const role = info.role || 'member';
    const canPublish = role !== 'audience';
    const canCapture = canPublish && captureSupported();
    const session = { kind, id: String(id), key, role, owner: info.stage?.owner_id, guest: Boolean(guestId), guestId, localUserId: guestId || getCurrentUser()?.id, preferences: Object.create(null),
        ice: info.ice_servers || [], iceTransportPolicy: info.ice_transport_policy || 'all', bundlePolicy: info.bundle_policy || 'max-bundle', rtcpMuxPolicy: info.rtcp_mux_policy || 'require', peers: new Map(), roster: [], streams: new Map(),
        qualityMode: loadQualityMode(), audioMode: 'voice', autoController: null, stopMicMeter: null,
        waitingForOther: false, inputDevices: { audio: '', video: '' },
        dmMembers: Array.isArray(info.members) ? info.members : [], calling: null, callingTimer: null, declinedIds: new Set(),
        local: typeof globalThis.MediaStream === 'function' ? new globalThis.MediaStream() : null, screen: null, joined: false, recognition: null, transcriptionEnabled: false, transcriptByUser: new Map(), screenShares: new Map(), captureVersion: 0 };
    const record = { key, uid: ++panelSequence, session, panel: null, window: null, pending: null, bar: null, backgrounded: false };
    session.autoController = createAdaptiveQualityController({
        onChange: (snapshot) => {
            if (record.session !== session) return;
            for (const peer of session.peers.values()) {
                tunePeerSenders(peer, session);
                applyReceiverJitter(peer, snapshot);
            }
            updateQualityUi(record, snapshot);
        },
    });
    session.autoController.setMode(session.qualityMode, { audioMode: session.audioMode });
    const stacked = calls.size > 0;
    calls.set(key, record);
    const node = createPanel(record);
    node.dataset.joined = 'false';
    node.dataset.kind = kind;
    node.dataset.chatOpen = 'true';
    node.innerHTML = callMarkup(kind, info, getCurrentUser(), canCapture, record.uid);
    session.localTile = node.querySelector('[data-local-tile]');
    actionLabel(record, 'transcribe', t('call.action_transcribe_show'));
    void refreshDeviceOptions(record);
    const shareButton = node.querySelector('[data-call-action="share"]');
    if (!rtcSupported() || !navigator.mediaDevices?.getDisplayMedia) {
        shareButton.disabled = true;
        actionLabel(record, 'share', t('call.action_share_unsupported'));
    }
    const localPreview = node.querySelector('[data-local-preview]');
    if (localPreview) {
        localPreview.srcObject = session.local;
        const currentSession = session;
        const updateLocalPreview = () => {
            if (record.session !== currentSession) return;
            currentSession.localFrameReady = localPreview.videoWidth > 0 && localPreview.videoHeight > 0;
            placeLocalTiles(record, currentSession);
        };
        const checkLocalPreview = () => {
            updateLocalPreview();
            // Keep checking while the camera track is live even if it has not produced
            // its first frame yet (a muted MediaStreamTrack is common during startup).
            const activeVideo = localTracks(currentSession, 'video').some(track => track.readyState === 'live' && track.enabled);
            if (activeVideo && !currentSession.localFrameReady) currentSession.localPreviewTimer = setTimeout(checkLocalPreview, 120);
            else currentSession.localPreviewTimer = null;
        };
        currentSession.refreshLocalPreview = () => {
            if (record.panel !== node) return;
            clearTimeout(currentSession.localPreviewTimer);
            const videoTracks = localTracks(currentSession, 'video').filter(track => track.readyState === 'live' && track.enabled);
            // Rebind a video-only stream only when the underlying track set actually
            // changed. Reassigning srcObject reloads the element and resets
            // videoWidth/videoHeight to 0, which would make placeLocalTiles hide the tile
            // on every device change until (and unless) a new frame arrives.
            if (typeof globalThis.MediaStream === 'function') {
                const currentIds = (localPreview.srcObject?.getVideoTracks?.() || []).map(track => track.id).join(',');
                const nextIds = videoTracks.map(track => track.id).join(',');
                if (currentIds !== nextIds) localPreview.srcObject = new globalThis.MediaStream(videoTracks);
            }
            if (videoTracks.length) void localPreview.play().catch(() => {});
            checkLocalPreview();
        };
        localPreview.addEventListener('loadeddata', updateLocalPreview);
        localPreview.addEventListener('loadedmetadata', updateLocalPreview);
        localPreview.addEventListener('canplay', updateLocalPreview);
        localPreview.addEventListener('playing', updateLocalPreview);
        localPreview.addEventListener('resize', updateLocalPreview);
    }
    record.window = new AppWindow({ element: node, header: node.querySelector('.mcs-call-header'), title: info.stage?.name || info.title || t('call.title_fallback'), onClose: () => leaveCall(record), onMinimize: () => backgroundCall(kind, id), maximized: !stacked });
    if (stacked) {
        const offset = ((calls.size - 1) % 5) * 28;
        record.window.bounds.x = Math.min(innerWidth - record.window.bounds.width, 24 + offset);
        record.window.bounds.y = Math.min(innerHeight - record.window.bounds.height, 24 + offset);
        record.window.render();
    }
    record.window.controls.querySelector('[data-window-action="close"]').title = t('common.close');
    showPanel(record);
    if (guestId) {
        const chatInput = node.querySelector('[data-call-chat] input');
        const chatButton = node.querySelector('[data-call-chat] button');
        if (chatInput) chatInput.disabled = true;
        if (chatButton) chatButton.disabled = true;
        node.querySelector('[data-call-chat]')?.insertAdjacentHTML('beforebegin', `<p class="call-guest-chat-note nui-help-text">${t('call.guest_chat_note')}</p>`);
        const guestSession = session;
        void connectGuestRealtime().then(() => {
            if (record.session !== guestSession) return;
            if (info.stage?.status === 'scheduled') { guestSession.watching = true; send(record, 'call:watch'); }
            else if (info.stage?.status === 'live') return perform(record, 'join');
        }).catch(error => { if (record.session?.guestId === guestId) status(record, error.message); });
    } else if (kind === 'stage' && info.stage?.status === 'scheduled' && role === 'audience') {
        void waitForRealtimeOpen().then(() => {
            if (record.session !== session) return;
            session.watching = true;
            send(record, 'call:watch');
        }).catch(error => status(record, error.message));
    }
    if (info.stage?.status === 'ended') {
        node.querySelector('[data-call-action="join"]')?.setAttribute('disabled', '');
        status(record, t('call.stage_ended'));
    } else if (!guestId && info.stage?.status === 'live' && role === 'audience') {
        void perform(record, 'join').catch(error => status(record, error.message));
    }
    if (options.autoJoin && kind === 'dm' && !guestId && !session.joined) {
        void perform(record, 'join').catch(error => status(record, error.message));
    }
}

function syncDeviceInputs(record, current = record.session) {
    const panel = record.panel;
    if (!panel || !current) return;
    for (const kind of ['audio', 'video']) {
        const active = localTracks(current, kind).some(track => track.readyState === 'live' && track.enabled);
        for (const input of panel.querySelectorAll(`[data-call-device="${kind}"]`)) {
            input.checked = active;
            input.disabled = current.role === 'audience' || !captureSupported()
                || (kind === 'audio' && current.forceMuted)
                || (kind === 'video' && current.forceCameraOff);
        }
    }
    syncCallBar(record);
}

async function refreshDeviceOptions(record) {
    const panel = record?.panel;
    if (!panel || typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (record.panel !== panel || !Array.isArray(devices)) return;
        const current = record.session;
        if (!current) return;
        for (const kind of ['audio', 'video']) {
            const list = devices.filter(item => item && item.kind === (kind === 'audio' ? 'audioinput' : 'videoinput'));
            for (const select of panel.querySelectorAll(`[data-call-input-select="${kind}"]`)) {
                const chosen = current.inputDevices?.[kind] || select.value || '';
                select.innerHTML = `<option value="">${t('call.device_default')}</option>${list.map((item, index) => `<option value="${escapeHTML(item.deviceId || '')}">${escapeHTML(item.label || `${kind === 'audio' ? t('call.device_microphone') : t('call.device_camera')} ${index + 1}`)}</option>`).join('')}`;
                select.value = list.some(item => item.deviceId === chosen) ? chosen : '';
            }
        }
    } catch (error) {
        console.warn('[calls] device list unavailable:', error?.message || error);
    }
}

async function switchInputDevice(record, kind, deviceId) {
    const current = record.session;
    if (!current || current.role === 'audience') return;
    current.inputDevices[kind] = deviceId || '';
    const previous = localTracks(current, kind).find(track => track.readyState === 'live');
    if (!previous || !captureSupported()) return;
    const version = ++current.captureVersion;
    let replacement = null;
    try {
        const constraints = kind === 'audio'
            ? { audio: audioCaptureConstraints(deviceId, current.audioMode || 'voice') }
            : { video: videoCaptureConstraints(deviceId, effectiveQuality(current)) };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        replacement = stream;
        if (record.session !== current || current.captureVersion !== version) { stream.getTracks().forEach(track => track.stop()); return; }
        const next = stream.getTracks().find(track => track.kind === kind);
        if (!next) { stream.getTracks().forEach(track => track.stop()); return; }
        next.contentHint = kind === 'audio' ? 'speech' : 'motion';
        next.enabled = previous.enabled;
        const replaced = [];
        const rollback = async () => {
            for (const sender of replaced) {
                try { await sender.replaceTrack(previous); } catch (_) {}
            }
        };
        try {
            for (const peer of current.peers.values()) {
                if (peer.closed) continue;
                const sender = peer.pc.getSenders().find(item => item.track === previous);
                if (!sender) continue;
                await sender.replaceTrack(next);
                replaced.push(sender);
                if (record.session !== current || current.captureVersion !== version) break;
            }
        } catch (error) {
            await rollback();
            throw error;
        }
        if (record.session !== current || current.captureVersion !== version) {
            await rollback();
            stream.getTracks().forEach(track => track.stop());
            return;
        }
        next.enabled = previous.enabled;
        current.local.removeTrack(previous);
        previous.stop();
        current.local.addTrack(next);
        for (const peer of current.peers.values()) addTrack(peer, next, current.local);
        if (kind === 'audio') { stopLocalTranscription(current); startLocalTranscription(record, current); }
        current.refreshLocalPreview?.();
        if (current.joined) sendState(record);
        status(record, '');
    } catch (error) {
        for (const track of replacement?.getTracks() || []) if (!localTracks(current).includes(track)) track.stop();
        if (record.session === current) status(record, t('call.device_change_failed', { message: error.message }));
    }
    if (record.session === current) {
        syncDeviceInputs(record, current);
        void refreshDeviceOptions(record);
    }
}

function applyReceiverJitter(peer, snapshot) {
    if (!peer?.pc || !snapshot) return;
    for (const receiver of peer.pc.getReceivers?.() || []) {
        if (receiver.track?.kind === 'audio') applyJitterBufferTarget(receiver, snapshot.jitterBufferMs);
    }
}

function applyQuality(record, mode) {
    const current = record.session;
    if (!current) return;
    const next = normalizeQualityMode(mode);
    current.qualityMode = next;
    saveQualityMode(next);
    const snapshot = current.autoController?.setMode(next, { audioMode: current.audioMode || 'voice' }) || null;
    for (const peer of current.peers.values()) {
        tunePeerSenders(peer, current);
        applyReceiverJitter(peer, snapshot);
        if (next === 'auto' && peer.pc.connectionState === 'connected') {
            void adaptPeerSenders(peer, current, record);
        }
    }
    updateQualityUi(record, snapshot);
}

async function applyAudioMode(record, mode) {
    const current = record.session;
    if (!current || (mode !== 'voice' && mode !== 'music')) return;
    if (current.audioMode === mode) return;
    current.audioMode = mode;
    const snapshot = current.autoController?.setMode(current.qualityMode, { audioMode: mode }) || null;
    updateQualityUi(record, snapshot);
    const previous = localTracks(current, 'audio').find(track => track.readyState === 'live');
    if (previous && captureSupported()) {
        await switchInputDevice(record, 'audio', current.inputDevices?.audio || '');
    }
    for (const peer of current.peers.values()) {
        tunePeerSenders(peer, current);
    }
}

function setSettingsOpen(record, open) {
    const panel = record.panel;
    const modal = panel?.querySelector('[data-call-settings]');
    if (!modal) return;
    modal.hidden = !open;
    if (open) {
        updateQualityUi(record);
        void refreshDeviceOptions(record);
    } else {
        panel.querySelector('[data-call-action="settings"]')?.focus();
    }
}

async function updateDevices(record, requested) {
    const panel = record.panel;
    const current = record.session;
    if (!current || current.role === 'audience') return;
    if (!captureSupported() || !current.local) {
        for (const input of panel.querySelectorAll('[data-call-device]')) { input.checked = false; input.disabled = true; }
        return;
    }
    const version = ++current.captureVersion;
    const wanted = kind => requested?.[kind] ?? Boolean(panel.querySelector(`[data-call-device="${kind}"]`)?.checked);
    for (const kind of ['audio', 'video']) {
        const track = localTracks(current).find(t => t.kind === kind);
        if (!wanted(kind) && track) {
            // マイクのオフは機器の停止ではなくミュートにする（トラックと送信は残し、無効化だけする）。
            if (kind === 'audio') {
                for (const audioTrack of localTracks(current, 'audio')) audioTrack.enabled = false;
                stopLocalTranscription(current);
                (current.preferences[String(current.localUserId)] ||= {}).muted = true;
                continue;
            }
            for (const peer of current.peers.values()) {
                const sender = peer.pc.getSenders().find(s => s.track === track);
                if (sender) peer.pc.removeTrack(sender);
            }
            track.stop(); current.local.removeTrack(track);
        }
    }
    try {
        const wantAudio = wanted('audio') && !localTracks(current, 'audio').length;
        const wantVideo = wanted('video') && !localTracks(current, 'video').length;
        if (wantAudio || wantVideo) {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: wantAudio ? audioCaptureConstraints(current.inputDevices?.audio || '', current.audioMode || 'voice') : false,
                video: wantVideo ? videoCaptureConstraints(current.inputDevices?.video || '', effectiveQuality(current)) : false,
            });
            for (const track of stream.getTracks()) track.contentHint = track.kind === 'audio' ? (current.audioMode === 'music' ? 'music' : 'speech') : 'motion';
            if (record.session !== current || current.captureVersion !== version) { stream.getTracks().forEach(t => t.stop()); return; }
            for (const track of stream.getTracks()) {
                if (!wanted(track.kind)) { track.stop(); continue; }
                current.local.addTrack(track);
                for (const peer of current.peers.values()) peer.pc.addTrack(track, current.local);
            }
            if (wantAudio && localTracks(current, 'audio').length) {
                current.stopMicMeter?.();
                const audioStream = new globalThis.MediaStream(localTracks(current, 'audio'));
                current.stopMicMeter = createMicLevelMonitor(audioStream, (level) => {
                    const meter = record.panel?.querySelector('[data-call-mic-meter]');
                    if (meter) meter.style.transform = `scaleX(${Math.max(0.02, level).toFixed(3)})`;
                    const localCard = findPersonCard(record, current.localUserId);
                    if (localCard) localCard.dataset.speaking = String(level > 0.14 && hasActiveMicrophone(current));
                });
            }
        }
        if (wanted('audio') && !current.forceMuted) {
            for (const audioTrack of localTracks(current, 'audio')) audioTrack.enabled = true;
        }
        status(record, '');
    } catch (error) {
        console.error('[calls] device capture failed', error);
        status(record, t('call.device_unusable', { message: error.message }));
    }
    if (record.session !== current) return;
    syncDeviceInputs(record, current);
    void refreshDeviceOptions(record);
    if (wanted('audio') && hasActiveMicrophone(current)) (current.preferences[String(current.localUserId)] ||= {}).muted = false;
    const localVideo = current.localTile?.querySelector('video');
    current.localFrameReady = Boolean(localVideo?.videoWidth && localVideo?.videoHeight);
    placeLocalTiles(record, current);
    current.refreshLocalPreview?.();
    if (current.joined) sendState(record);
    if (wanted('audio')) startLocalTranscription(record, current);
}

function sendState(record) {
    const session = record.session;
    if (session?.joined) send(record, 'call:state', { muted: !hasActiveMicrophone(session), camera: !!localTracks(session, 'video').length, transcription_enabled: session.transcriptionEnabled });
}

function hasActiveMicrophone(current) {
    return localTracks(current, 'audio').some(track => track.readyState === 'live' && track.enabled);
}

async function requestJoin(record) {
    const current = record.session;
    if (!current || record.pending || current.joined) return;
    await waitForRealtimeOpen();
    if (record.session !== current || record.pending || current.joined) return;
    await new Promise((resolve, reject) => {
        const id = `${Date.now()}-${++requestSequence}`;
        const timeout = setTimeout(() => { if (record.pending?.id === id) { record.pending = null; try { send(record, 'call:leave'); } catch (_) {} reject(new Error(t('call.join_failed_retry'))); } }, 10000);
        record.pending = { id, resolve: () => { clearTimeout(timeout); resolve(); }, reject: error => { clearTimeout(timeout); reject(error); } };
        try { send(record, 'call:join', { request_id: id, muted: !hasActiveMicrophone(current), camera: localTracks(current, 'video').some(track => track.readyState === 'live' && track.enabled) }); }
        catch (error) { record.pending.reject(error); record.pending = null; }
    });
}

// 切断中はサーバー側の参加が外れているため、接続を作り直して参加し直す。
// ローカルのマイク・カメラ・画面共有は保持され、新しい接続へ載せ直される。
async function rejoinRecord(record) {
    const session = record.session;
    if (!session) return;
    if (session.rejoinPromise) return session.rejoinPromise;
    session.rejoinPromise = (async () => {
        if (session.watching && !session.joined) {
            send(record, 'call:watch');
            return;
        }
        if (!session.joined && !session.everJoined) return;
        for (const id of [...session.peers.keys()]) closePeer(record, id);
        session.joined = false;
        await requestJoin(record);
        if (record.session !== session || !session.joined) return;
        if (session.screen) {
            try { send(record, 'call:screen', { active: true, stream_id: session.screen.id, track_id: session.screen.getVideoTracks()[0]?.id }); } catch (_) {}
        }
        sendState(record);
        status(record, '');
    })();
    try {
        await session.rejoinPromise;
    } finally {
        session.rejoinPromise = null;
    }
}

function startLocalTranscription(record, current) {
    if (!current?.transcriptionEnabled || current.role === 'audience' || current.recognition || !hasActiveMicrophone(current)) return;
    const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = 'ja-JP';
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = event => {
        if (record.session !== current || !current.transcriptionEnabled || current.role === 'audience' || !hasActiveMicrophone(current)) return;
        for (let i = event.resultIndex; i < event.results.length; i++) {
            if (!event.results[i].isFinal) continue;
            try { send(record, 'call:transcript', { text: event.results[i][0].transcript.slice(0, 2000) }); }
            catch (error) { status(record, error.message); }
        }
    };
    recognition.onerror = () => {
        if (current.recognition !== recognition) return;
        current.recognition = null;
        status(record, t('call.transcribe_start_failed'));
    };
    recognition.onend = () => {
        if (current.recognition !== recognition) return;
        current.recognition = null;
        if (record.session === current && current.transcriptionEnabled && hasActiveMicrophone(current)) setTimeout(() => startLocalTranscription(record, current), 300);
    };
    current.recognition = recognition;
    try { recognition.start(); }
    catch (_) { current.recognition = null; }
}

function stopLocalTranscription(current) {
    if (!current?.recognition) return;
    const recognition = current.recognition;
    current.recognition = null;
    recognition.onend = null;
    recognition.onerror = null;
    try { recognition.stop(); } catch (_) {}
}

function renderTranscripts(record, current = record.session) {
    const panel = record.panel;
    if (!current || !panel) return;
    panel.querySelectorAll('[data-transcript-user]').forEach(card => {
        const box = card.querySelector('[data-transcript-box]');
        if (!box) return;
        box.hidden = !current.transcriptionEnabled || card.classList.contains('mcs-person-screen');
        box.textContent = current.transcriptByUser.get(card.dataset.transcriptUser) || '';
        box.scrollTop = box.scrollHeight;
    });
}

function syncScreenShares(current, roster) {
    const present = new Set(roster.map(person => String(person.user_id)));
    for (const id of current.screenShares.keys()) if (!present.has(String(id))) current.screenShares.delete(id);
    for (const person of roster) {
        if (person.screen_stream_id) current.screenShares.set(String(person.user_id), { streamId: person.screen_stream_id, label: person.screen_label || t('call.screen_label', { handle: String(person.handle || person.name).replace(/^@/, '') }) });
        else current.screenShares.delete(String(person.user_id));
    }
}

function addTrack(peer, track, stream) {
    if (!peer?.pc || !track) return;
    try {
        if (!peer.pc.getSenders().some(sender => sender.track === track)) peer.pc.addTrack(track, stream);
    } catch (error) {
        if (!peer.trackErrorLogged) { peer.trackErrorLogged = true; console.warn('[calls] addTrack failed:', error?.message || error); }
    }
}

function findPersonCard(record, userId, screen = false) {
    const expectedId = screen ? `screen:${userId}` : String(userId);
    return [...(record.panel?.querySelectorAll('.mcs-person[data-transcript-user]') || [])]
        .find(card => card.dataset.transcriptUser === expectedId);
}

function placeVideoInCard(record, remote, current) {
    const share = current.screenShares.get(String(remote.userId));
    const isScreen = remote.screenStream || share?.streamId === remote.streamId;
    if (share?.streamId === remote.streamId) remote.screenStream = true;
    remote.tile.dataset.panelId = isScreen ? `screen:${remote.userId}` : String(remote.userId);
    const cameraHidden = Boolean(current.preferences[String(remote.userId)]?.cameraHidden);
    const cameraAllowed = !cameraHidden && (isScreen || current.roster.find(person => String(person.user_id) === String(remote.userId))?.camera === true);
    if (!cameraAllowed || remote.tile.dataset.video !== 'true') {
        const card = findPersonCard(record, remote.userId, isScreen);
        if (card && !card.querySelector('.mcs-person-avatar') && remote.fallback) {
            card.prepend(remote.fallback);
            remote.fallback = null;
        }
        card?.classList.remove('has-camera');
        // Keep the video element in the document (hidden) so it keeps decoding and can
        // reappear without waiting for a fresh load.
        parkMedia(record, remote.tile);
        return;
    }
    const card = findPersonCard(record, remote.userId, isScreen);
    if (!card) return;
    const fallback = card.querySelector('.mcs-person-avatar');
    if (fallback && fallback !== remote.tile) {
        remote.fallback = fallback.cloneNode(true);
        fallback.replaceWith(remote.tile);
    } else if (remote.tile.parentElement !== card) {
        const prior = card.querySelector('.mcs-person-avatar');
        if (prior) {
            remote.fallback = prior.cloneNode(true);
            prior.replaceWith(remote.tile);
        } else {
            card.append(remote.tile);
        }
    }
    remote.tile.classList.toggle('mcs-person-screen', isScreen);
    remote.tile.querySelector('.mcs-person-camera-label')?.remove();
    remote.tile.closest('.mcs-person')?.classList.toggle('has-camera', remote.tile.dataset.video === 'true');
}

function placeLocalTiles(record, current = record.session) {
    const panel = record.panel;
    if (!current || !panel) return;
    const localCard = findPersonCard(record, current.localUserId);
    const localTile = current.localTile;
    const preview = localTile?.querySelector('video');
    const activeVideo = localTracks(current, 'video').some(track => track.readyState === 'live' && !track.muted && track.enabled);
    localTile?.classList.toggle('is-capturing', activeVideo);
    const cameraHidden = Boolean(current.preferences[String(current.localUserId)]?.cameraHidden);
    const hasVideo = Boolean(!cameraHidden && current.localFrameReady && preview?.videoWidth > 0 && preview?.videoHeight > 0 && activeVideo);
    localTile?.classList.toggle('has-video', hasVideo);
    if (localTile && localCard && current.role !== 'audience') {
        if (hasVideo) {
            const avatar = localCard.querySelector('.mcs-person-avatar');
            if (avatar) { current.localFallback = avatar.cloneNode(true); avatar.replaceWith(localTile); }
            else if (localTile.parentElement !== localCard) localCard.append(localTile);
            localCard.classList.add('has-camera');
        } else {
            // Camera off/not ready: restore the avatar and keep the preview element in
            // the document (parked) so it keeps decoding and can be re-shown instantly.
            if (localTile.parentElement?.classList?.contains('mcs-person')) {
                const parent = localTile.parentElement;
                const fallback = current.localFallback || parent.querySelector('.mcs-person-avatar');
                if (fallback) localTile.replaceWith(fallback.cloneNode(true));
                parent.classList.remove('has-camera');
                parkMedia(record, localTile);
            }
            localCard.classList.remove('has-camera');
        }
    } else if (localTile && current.role === 'audience' && localTile.parentElement?.classList?.contains('mcs-person')) {
        parkMedia(record, localTile);
    }
    if (current.screenPreview) {
        const screenCard = findPersonCard(record, current.localUserId, true);
        if (screenCard) {
            const screenAvatar = screenCard.querySelector('.mcs-person-avatar');
            if (screenAvatar) { current.screenFallback = screenAvatar.cloneNode(true); screenAvatar.replaceWith(current.screenPreview); }
            else if (current.screenPreview.parentElement !== screenCard) screenCard.append(current.screenPreview);
            screenCard.classList.add('has-camera');
        } else {
            parkMedia(record, current.screenPreview);
        }
        current.screenPreview.dataset.panelId = `screen:${current.localUserId}`;
    }
}

function createPeer(record, userId) {
    if (!rtcSupported()) return null;
    const current = record.session;
    if (!current) return null;
    if (current.peers.has(userId)) return current.peers.get(userId);
    let pc;
    try {
        pc = new globalThis.RTCPeerConnection({
            iceServers: current.ice,
            iceTransportPolicy: current.iceTransportPolicy,
            // max-bundle で音声・映像・画面共有を単一トランスポートへ集約し、
            // ICE candidate 数・SDP サイズ・接続確立時間を削減する。
            bundlePolicy: current.bundlePolicy || 'max-bundle',
            rtcpMuxPolicy: current.rtcpMuxPolicy || 'require',
        });
    } catch (error) {
        console.warn('[calls] could not create peer connection:', error?.message || error);
        return null;
    }
    const peer = { pc, id: userId, makingOffer: false, ignoreOffer: false, settingAnswer: false, negotiationRequested: false,
        queue: Promise.resolve(), polite: String(current.localUserId).localeCompare(String(userId)) > 0, candidates: [], current };
    current.peers.set(userId, peer);
    peer.statsTimer = setInterval(() => { void adaptPeerSenders(peer, current, record); }, 1000);
    pc.onicecandidate = ({ candidate }) => {
        if (!candidate || record.session !== current || !current.joined) return;
        try { send(record, 'call:signal', { to: userId, data: { candidate: candidate.toJSON() } }); }
        catch (error) { if (!peer.candidateErrorLogged) { peer.candidateErrorLogged = true; console.warn('[calls] candidate send failed:', error?.message || error); } }
    };
    pc.onicecandidateerror = event => {
        // STUN/TURN への到達失敗。4xx は一時的なものも多く、致命的ではないため
        // 一度だけ警告に留める(接続は他経路で確立しうる)。
        if (Number(event?.errorCode) >= 400 && Number(event?.errorCode) < 500) return;
        if (!peer.iceErrorLogged) {
            peer.iceErrorLogged = true;
            console.warn('[calls] ICE candidate error', event?.errorCode, event?.errorText || event?.url || '');
        }
    };
    pc.onnegotiationneeded = () => {
        peer.negotiationRequested = true;
        runPeerTask(peer, () => negotiate(record, peer, current), error => {
            if (record.session === current && !peer.closed) status(record, t('call.connect_failed', { message: error.message }));
        });
    };
    pc.ontrack = event => {
        if (record.session !== current) return;
        if (current.kind === 'stage' && current.role === 'host' && current.roster.find(r => r.user_id === userId)?.role !== 'speaker') return;
        if (event.track.kind === 'audio' && event.receiver) {
            applyJitterBufferTarget(event.receiver, qualitySnapshot(current)?.jitterBufferMs ?? 60);
        }
        const stream = event.streams[0] || new globalThis.MediaStream([event.track]);
        const streamKey = `${userId}:${stream.id}`;
        let remote = current.streams.get(streamKey);
        if (!remote) {
            remote = { stream, streamId: stream.id, userId, tile: document.createElement('div'), receivedFrame: false };
            remote.tile.className = 'mcs-person-camera';
            remote.tile.dataset.userId = String(userId);
            remote.tile.dataset.streamId = stream.id;
            const video = document.createElement('video');
            video.autoplay = true; video.playsInline = true; video.srcObject = stream;
            remote.tile.append(video);
            current.streams.set(streamKey, remote);
            placeVideoInCard(record, remote, current);
            void video.play().catch(() => {
                if (record.session !== current) return;
                const playButton = record.panel?.querySelector('[data-call-action="play"]');
                if (playButton) playButton.hidden = false;
                status(record, t('call.play_audio_hint'));
            });
        }
        const video = remote.tile.querySelector('video');
    const pref = current.preferences[String(remote.userId)] || {};
    video.muted = Boolean(pref.muted);
    video.volume = Number.isFinite(pref.volume) ? pref.volume : 1;
        const updateVideo = () => {
            if (record.session !== current || current.streams.get(streamKey) !== remote) return;
            const isScreen = current.screenShares.get(String(userId))?.streamId === remote.streamId;
            // 受信側でも種別を contentHint に反映し、ステージのホストが転送する
            // 際のビットレート／劣化方針を画面共有向けに最適化する。
            const hint = isScreen ? 'detail' : 'motion';
            for (const track of stream.getVideoTracks()) if (track.contentHint !== hint) track.contentHint = hint;
            const cameraHidden = Boolean(current.preferences[String(userId)]?.cameraHidden);
            const peerCameraEnabled = !cameraHidden && (isScreen || current.roster.find(person => String(person.user_id) === String(userId))?.camera === true);
            const activeVideo = peerCameraEnabled && remote.receivedFrame && video.videoWidth > 0 && video.videoHeight > 0 && stream.getVideoTracks().some(track => track.readyState === 'live' && !track.muted);
            remote.tile.dataset.video = String(activeVideo);
            if (activeVideo) {
                const desired = findPersonCard(record, userId, isScreen);
                // Re-place whenever the tile was parked or wiped by a roster re-render.
                if (desired && remote.tile.parentElement !== desired) placeVideoInCard(record, remote, current);
                desired?.classList.add('has-camera');
                if (!remote.observing) observeFrame();
            } else {
                const card = findPersonCard(record, userId, isScreen);
                if (card && remote.tile.parentElement === card) {
                    if (remote.fallback && !card.querySelector('.mcs-person-avatar')) card.prepend(remote.fallback.cloneNode(true));
                    card.classList.remove('has-camera');
                }
                // Never detach the video element: keep it decoded but hidden so it can
                // become ready again without a fresh load.
                parkMedia(record, remote.tile);
            }
        };
        remote.refreshVideo = updateVideo;
        const observeFrame = () => {
            if (typeof video.requestVideoFrameCallback !== 'function') return;
            remote.observing = true;
            video.requestVideoFrameCallback((_now, metadata) => {
                if (record.session !== current || !current.streams.has(streamKey)) { remote.observing = false; return; }
                remote.receivedFrame = metadata.width > 0 && metadata.height > 0;
                updateVideo();
                // Keep observing until the first real frame; later readiness changes are
                // picked up by the resize/playing listeners and roster refreshes.
                if (!remote.receivedFrame && stream.getVideoTracks().some(track => track.readyState === 'live' && !track.muted)) observeFrame();
                else remote.observing = false;
            });
        };
        video.addEventListener('loadeddata', () => { remote.receivedFrame = video.videoWidth > 0 && video.videoHeight > 0; updateVideo(); });
        video.addEventListener('playing', () => { remote.receivedFrame = video.videoWidth > 0 && video.videoHeight > 0; updateVideo(); });
        // Dimension changes (e.g. after a DOM move) may surface as resize, not rVFC.
        video.addEventListener('resize', () => { remote.receivedFrame = video.videoWidth > 0 && video.videoHeight > 0; updateVideo(); });
        observeFrame();
        updateVideo();
        event.track.addEventListener('mute', () => { remote.receivedFrame = false; updateVideo(); });
        event.track.addEventListener('unmute', () => { observeFrame(); updateVideo(); });
        event.track.addEventListener('ended', updateVideo);
        if (current.kind === 'stage' && current.role === 'host') {
            for (const target of current.peers.values()) if (target.id !== userId) addTrack(target, event.track, stream);
        }
        event.track.onended = () => {
            for (const target of current.peers.values()) {
                const sender = target.pc.getSenders().find(s => s.track === event.track);
                if (sender) target.pc.removeTrack(sender);
            }
            if (!stream.getTracks().some(track => track.readyState === 'live')) {
                const personCard = remote.tile.closest('.mcs-person');
                if (personCard && remote.fallback && !personCard.querySelector('.mcs-person-avatar')) personCard.prepend(remote.fallback.cloneNode(true));
                personCard?.classList.remove('has-camera');
                remote.tile.remove();
                current.streams.delete(streamKey);
            }
        };
    };
    // ICE 再起動: failed は速やかに、disconnected は自己回復を少し待ってから。
    // 有界リトライにして、復旧不能な経路で無限に再起動しないようにする。
    const clearIceRestart = () => {
        if (!peer.restartTimer) return;
        clearTimeout(peer.restartTimer);
        peer.restartTimer = null;
    };
    const scheduleIceRestart = reason => {
        if (peer.closed || typeof pc.restartIce !== 'function') return;
        if ((peer.iceRestarts || 0) >= 4) return;
        if (peer.restartTimer) return;
        peer.restartTimer = setTimeout(() => {
            peer.restartTimer = null;
            if (record.session !== current || !current.joined || peer.pc !== pc || peer.closed) return;
            const state = pc.iceConnectionState;
            if (state !== 'failed' && state !== 'disconnected') return; // 既に回復済み。
            peer.iceRestarts = (peer.iceRestarts || 0) + 1;
            try { pc.restartIce(); } catch (_) { /* 未対応ブラウザは放置。 */ }
            // 再起動後も failed のままなら次を予約する(最大4回で打ち切り)。
            // 途中で回復(checking/connected)すれば次回チェックで停止する。
            if ((peer.iceRestarts || 0) < 4) scheduleIceRestart(reason);
        }, reason === 'failed' ? 1200 : 3000);
    };
    pc.onconnectionstatechange = () => {
        if (peer.closed) return;
        const state = pc.connectionState;
        if (state === 'connected') {
            peer.iceRestarts = 0;
            clearIceRestart();
            void adaptPeerSenders(peer, current, record);
        } else if (state === 'failed') {
            status(record, t('call.media_connect_failed'));
            scheduleIceRestart('failed');
        } else if (state === 'disconnected') {
            scheduleIceRestart('disconnected');
        } else if (state === 'closed') {
            clearIceRestart();
        }
    };
    // 一部ブラウザは connectionState の反映が遅れるため、ICE 状態でも補完する。
    pc.oniceconnectionstatechange = () => {
        if (peer.closed) return;
        const state = pc.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
            peer.iceRestarts = 0;
            clearIceRestart();
        } else if (state === 'failed') {
            scheduleIceRestart('failed');
        } else if (state === 'disconnected') {
            scheduleIceRestart('disconnected');
        }
    };
    // 最初の offer を作る側だけが音声・映像の受け口を先に用意する。
    // 待つ側が先に作ると、受け取った offer の m-line が別のトランスシーバーに
    // 割り当てられ、m-line が重複する。
    if (!peer.polite) prepareReceiveTransceivers(peer);
    if (current.role !== 'audience') {
        for (const track of localTracks(current)) addTrack(peer, track, current.local);
        for (const track of current.screen?.getTracks() || []) addTrack(peer, track, current.screen);
    }
    if (current.kind === 'stage' && current.role === 'host') {
        for (const remote of current.streams.values()) if (remote.userId !== userId) {
            for (const track of remote.stream.getTracks()) addTrack(peer, track, remote.stream);
        }
    }
    // 待つ側は相手の offer を少し待ち、来なければ自分から offer する
    // （相手だけが接続を作り直した場合に備える）。
    if (peer.polite && !peer.firstOfferTimer) {
        peer.firstOfferTimer = setTimeout(() => {
            peer.firstOfferTimer = null;
            if (peer.closed || peer.current !== current || record.session !== current || !current.joined || pc.remoteDescription) return;
            prepareReceiveTransceivers(peer);
            peer.negotiationRequested = true;
            runPeerTask(peer, () => negotiate(record, peer, current, true), error => {
                if (record.session === current && !peer.closed) status(record, t('call.connect_failed', { message: error.message }));
            });
        }, FIRST_OFFER_WAIT_MS);
    }
    // 交渉前のベストエフォート適用（交渉後に onnegotiationneeded / signal で再適用される）。
    tunePeerSenders(peer, current);
    return peer;
}

function prepareReceiveTransceivers(peer) {
    if (!peer?.pc) return;
    try {
        const kinds = new Set(peer.pc.getTransceivers().map(t => t.receiver?.track?.kind || t.sender?.track?.kind));
        if (!kinds.has('audio')) preferAudioCodecs(peer.pc.addTransceiver('audio', { direction: 'recvonly' }));
        if (!kinds.has('video')) preferVideoCodecs(peer.pc.addTransceiver('video', { direction: 'recvonly' }));
    } catch (error) {
        console.warn('[calls] transceiver setup failed:', error?.message || error);
    }
}

function closePeer(record, userId) {
    const current = record.session;
    const peer = current?.peers.get(userId);
    if (!peer) return;
    peer.closed = true;
    peer.current = null;
    try {
        peer.pc.onnegotiationneeded = null;
        peer.pc.ontrack = null;
        peer.pc.onicecandidate = null;
        peer.pc.onicecandidateerror = null;
        peer.pc.onconnectionstatechange = null;
        peer.pc.oniceconnectionstatechange = null;
    } catch (_) {}
    clearTimeout(peer.restartTimer);
    peer.restartTimer = null;
    clearTimeout(peer.firstOfferTimer);
    peer.firstOfferTimer = null;
    clearInterval(peer.statsTimer);
    try { peer.pc.close(); } catch (_) {}
    current.peers.delete(userId);
    for (const [key, remote] of current.streams) if (remote.userId === userId) {
        for (const track of remote.stream.getTracks()) {
            for (const other of current.peers.values()) {
                const sender = other.pc.getSenders().find(s => s.track === track);
                if (sender) other.pc.removeTrack(sender);
            }
        }
        const video = remote.tile.querySelector('video');
        if (video) { video.pause(); video.srcObject = null; }
        remote.tile.remove(); current.streams.delete(key);
    }
}

function applyRoster(record, roster) {
    const panel = record.panel;
    if (!record.session?.joined || !panel) return;
    const current = record.session;
    const previous = current.roster;
    current.roster = Array.isArray(roster) ? roster : [];
    roster = current.roster;
    if (current.calling) {
        // 誰か1人でも参加したら、発信中のグレー表示とコール音を止める。
        const next = applyJoinedToCalling(current.calling, roster.map((person) => person.user_id));
        if (next !== current.calling) {
            current.calling = next;
            if (!next) {
                clearTimeout(current.callingTimer);
                current.callingTimer = null;
                stopOutgoingCallSound();
            }
        }
    }
    const mine = roster.find(entry => String(entry.user_id) === String(current.localUserId));
    if (!mine) { leaveCall(record); return; }
    const changedRole = current.role !== mine.role;
    current.role = mine.role;
    current.forceMuted = Boolean(mine.force_muted);
    current.forceCameraOff = Boolean(mine.force_camera_off);
    if (changedRole) {
        ++current.captureVersion;
        localTracks(current).forEach(track => { track.stop(); current.local.removeTrack(track); });
        stopSharing(record); stopLocalTranscription(current);
        for (const input of panel.querySelectorAll('[data-call-device]')) { input.checked = false; input.disabled = mine.role === 'audience' || !captureSupported(); }
        for (const id of [...current.peers.keys()]) closePeer(record, id);
        current.localFrameReady = false;
        current.refreshLocalPreview?.();
        status(record, mine.role === 'audience' ? t('call.role_audience') : t('call.role_speaker'));
    }
    // Enforce host force-actions even when they arrive through the roster alone
    // (e.g. reconnect): the local capture tracks must actually stop/disable.
    if (current.forceMuted) {
        for (const track of localTracks(current, 'audio')) track.enabled = false;
        stopLocalTranscription(current);
    }
    if (current.forceCameraOff) {
        for (const track of localTracks(current, 'video')) {
            for (const peer of current.peers.values()) {
                const sender = peer.pc.getSenders().find(item => item.track === track);
                if (sender) peer.pc.removeTrack(sender);
            }
            track.stop(); current.local.removeTrack(track);
        }
        if (current.localFrameReady) current.localFrameReady = false;
        current.refreshLocalPreview?.();
    }
    const targets = roster.filter(r => String(r.user_id) !== String(current.localUserId) &&
        (current.kind !== 'stage' || current.role === 'host' || r.role === 'host'));
    for (const id of [...current.peers.keys()]) {
        const before = previous.find(r => r.user_id === id);
        const after = roster.find(r => r.user_id === id);
        if (!targets.some(t => t.user_id === id) || before?.role !== after?.role) closePeer(record, id);
    }
    for (const target of targets) createPeer(record, target.user_id);
    syncScreenShares(current, roster);
    renderParticipants(panel, rosterForDisplay(record), current.kind, current.localUserId, current.screenShares, current.role === 'host', current.preferences);
    placeLocalTiles(record);
    applyPersonPreferences(record);
    for (const remote of current.streams.values()) {
        placeVideoInCard(record, remote, current);
        remote.refreshVideo?.();
    }
    renderTranscripts(record);
    const deviceControls = panel.querySelector('[data-call-device-controls]');
    if (deviceControls) deviceControls.hidden = current.role === 'audience';
    const settingsDevices = panel.querySelector('[data-call-settings-devices]');
    if (settingsDevices) settingsDevices.hidden = current.role === 'audience';
    const localTile = current.localTile;
    if (localTile) {
        localTile.hidden = current.role === 'audience' || !captureSupported();
        placeLocalTiles(record);
    }
    panel.querySelector('[data-call-publisher-tools]').hidden = current.role === 'audience';
    panel.querySelector('[data-call-action="share"]').hidden = current.role === 'audience';
    const chatDisabled = Boolean(mine.chat_disabled || current.guest);
    for (const input of panel.querySelectorAll('[data-call-chat] input, [data-call-chat] button')) input.disabled = chatDisabled;
    syncDeviceInputs(record, current);
    if (changedRole && current.role !== 'audience') startLocalTranscription(record, current);
    updateWaitingForOther(record);
    syncCallBar(record);
}

async function addRemoteCandidate(peer, candidate) {
    try {
        await peer.pc.addIceCandidate(candidate);
    } catch (error) {
        if (!peer.candidateErrorLogged) {
            peer.candidateErrorLogged = true;
            console.warn('[calls] rejected remote ICE candidate:', error?.message || error);
        }
    }
}

// 待つ側が最初の offer を待つ時間。過ぎたら自分からも offer する
// （相手だけが接続を作り直した場合に備える）。
const FIRST_OFFER_WAIT_MS = 700;

// 同じピアへのシグナル処理を到着順に直列化する。offer/answer と候補の処理が
// 並行すると setRemoteDescription が割り込み、状態が壊れる。
function runPeerTask(peer, task, onError) {
    const run = peer.queue.then(task, task);
    peer.queue = run.then(() => {}, () => {});
    if (onError) run.catch(onError);
    return run;
}

async function negotiate(record, peer, current, waited = false) {
    if (peer.closed || peer.current !== current || record.session !== current || !current.joined) return;
    if (!peer.negotiationRequested) return;
    // polite 側は最初の offer を待つ。両側が同時に offer すると rollback で
    // トランスシーバーが作り直され、m-line が倍に増えてしまう。
    if (peer.polite && !peer.pc.remoteDescription && !waited) return;
    if (peer.pc.signalingState !== 'stable' || peer.settingAnswer) return;
    peer.negotiationRequested = false;
    peer.makingOffer = true;
    try {
        const offer = await peer.pc.createOffer();
        if (peer.closed || peer.current !== current) return;
        const tunedOffer = { type: offer.type, sdp: tuneOpusSdp(offer.sdp, effectiveQuality(current), current.audioMode || 'voice') };
        await peer.pc.setLocalDescription(tunedOffer);
        tunePeerSenders(peer, current);
        if (record.session === current && current.joined && !peer.closed) send(record, 'call:signal', { to: peer.id, data: { description: peer.pc.localDescription.toJSON() } });
    } finally { peer.makingOffer = false; }
}

async function applyDescription(record, peer, description) {
    const current = record.session;
    const { pc } = peer;
    if (peer.closed || peer.current !== current || !current?.joined) return;
    const ready = !peer.makingOffer && (pc.signalingState === 'stable' || peer.settingAnswer);
    const collision = description.type === 'offer' && !ready;
    peer.ignoreOffer = !peer.polite && collision;
    if (peer.ignoreOffer) return;
    peer.settingAnswer = description.type === 'answer';
    try {
        await pc.setRemoteDescription(description);
        if (description.type === 'offer') peer.negotiationRequested = false;
        for (const queued of peer.candidates.splice(0)) await addRemoteCandidate(peer, queued);
    } finally {
        peer.settingAnswer = false;
    }
    if (description.type !== 'offer' || peer.closed || peer.current !== current) return;
    const answer = await pc.createAnswer();
    if (peer.closed || peer.current !== current) return;
    const tunedAnswer = { type: answer.type, sdp: tuneOpusSdp(answer.sdp, effectiveQuality(current), current.audioMode || 'voice') };
    await pc.setLocalDescription(tunedAnswer);
    tunePeerSenders(peer, current);
    if (record.session === current && !peer.closed) send(record, 'call:signal', { to: peer.id, data: { description: pc.localDescription.toJSON() } });
}

function rebuildPeer(record, userId) {
    closePeer(record, userId);
    return createPeer(record, userId);
}

// 接続相手が作り直され、こちらの方が m-line の多い古い接続を持っていると
// setRemoteDescription が m-line 順序の不一致で失敗する。その場合は自分側も
// 接続を作り直して offer を適用し直す。
async function applySignalDescription(record, peer, description) {
    const current = record.session;
    try {
        await applyDescription(record, peer, description);
    } catch (error) {
        if (record.session !== current) throw error;
        console.warn('[calls] remote description did not fit, rebuilding connection:', error?.message || error);
        const carried = peer.candidates.splice(0);
        const rebuilt = rebuildPeer(record, peer.id);
        if (!rebuilt) throw error;
        rebuilt.candidates.push(...carried);
        if (description.type === 'offer') await runPeerTask(rebuilt, () => applyDescription(record, rebuilt, description));
    }
}

async function signal(record, event) {
    const current = record.session;
    if (!current?.joined || !current.roster.some(r => r.user_id === event.from)) return;
    if (current.kind === 'stage' && current.role !== 'host' && event.from !== current.owner) return;
    const data = event.data && typeof event.data === 'object' ? event.data : null;
    if (!data) return;
    const { description, candidate } = data;
    if (!description && !candidate) return;
    if (description && (typeof description !== 'object' || typeof description.type !== 'string' || typeof description.sdp !== 'string')) {
        console.warn('[calls] ignored malformed session description');
        return;
    }
    const peer = current.peers.get(event.from) || createPeer(record, event.from);
    if (!peer || peer.closed || peer.current !== current) return;
    if (description) {
        await applySignalDescription(record, peer, description);
    } else if (candidate && !peer.ignoreOffer) {
        if (peer.pc.remoteDescription) await addRemoteCandidate(peer, candidate);
        else peer.candidates.push(candidate);
    }
}

function queueSignal(record, event) {
    const current = record.session;
    if (!current?.joined || !current.roster.some(r => r.user_id === event.from)) return;
    if (current.kind === 'stage' && current.role !== 'host' && event.from !== current.owner) return;
    const peer = createPeer(record, event.from);
    if (!peer) return;
    runPeerTask(peer, () => signal(record, event), error => {
        if (record.session === current) status(record, t('call.signal_error', { message: error.message }));
    });
}

function appendMessage(record, event) {
    const log = record.panel?.querySelector('[data-call-messages]');
    if (!log) return;
    log.querySelector('.mcs-chat-empty')?.remove();
    const line = document.createElement('div');
    line.className = 'mcs-message';
    line.dataset.userId = String(event.user_id);
    const name = String(event.name || t('call.participant_fallback'));
    const avatar = document.createElement('span');
    avatar.className = 'mcs-message-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    const userId = event.user_id;
    if (userId && !String(userId).startsWith('guest:')) {
        const image = document.createElement('img');
        image.alt = '';
        image.loading = 'lazy';
        image.src = getUserIconUrl({ id: userId });
        registerRankAvatar(image, { id: userId, display_ranks: event.display_ranks });
        image.addEventListener('error', () => {
            avatar.textContent = Array.from(name)[0] || '?';
        }, { once: true });
        avatar.append(image);
    } else {
        avatar.textContent = Array.from(name)[0] || '?';
    }
    const content = document.createElement('div');
    content.className = 'mcs-message-content';
    const author = document.createElement('div');
    author.className = 'mcs-message-author';
    const handle = event.guest ? '' : String(event.name || t('call.participant_fallback'));
    const displayName = document.createElement('strong');
    displayName.textContent = handle ? `@${handle}` : name;
    author.append(displayName);
    if (!event.guest && !String(event.user_id || '').startsWith('guest:')) {
        const nyaitterId = document.createElement('span');
        nyaitterId.className = 'mcs-message-id';
        nyaitterId.textContent = getUserDisplayId({ id: event.user_id, nyaitter_id: event.nyaitter_id, handle_id: event.handle_id });
        author.append(nyaitterId);
    }
    if (!event.guest && handle) author.setAttribute('aria-label', `${displayName.textContent}${getUserDisplayId({ id: event.user_id, nyaitter_id: event.nyaitter_id, handle_id: event.handle_id })}`);
    const text = document.createElement('p');
    text.textContent = event.text;
    content.append(author, text);
    line.append(avatar, content);
    log.append(line);
    if (record.session?.preferences[String(event.user_id)]?.chatHidden) line.hidden = true;
    while (log.childElementCount > 300) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
}

function appendTranscript(record, event) {
    const current = record.session;
    const panel = record.panel;
    if (!current?.transcriptionEnabled || !panel) return;
    const key = String(event.user_id);
    const previous = current.transcriptByUser.get(key) || '';
    current.transcriptByUser.set(key, `${previous}${previous ? ' ' : ''}${String(event.text || '')}`.slice(-600));
    const card = [...panel.querySelectorAll('[data-transcript-user]')].find(node => node.dataset.transcriptUser === key);
    const box = card?.querySelector('[data-transcript-box]');
    if (box) { box.hidden = false; box.textContent = current.transcriptByUser.get(key); box.scrollTop = box.scrollHeight; }
}

function handleScreenShare(record, event) {
    const current = record.session;
    const panel = record.panel;
    if (!current || !panel) return;
    const userId = String(event.user_id);
    if (event.active && event.stream_id) current.screenShares.set(userId, { streamId: String(event.stream_id), label: String(event.label || t('call.screen_fallback')) });
    else current.screenShares.delete(userId);
    renderParticipants(panel, rosterForDisplay(record), current.kind, current.localUserId, current.screenShares, current.role === 'host', current.preferences);
    placeLocalTiles(record, current);
    applyPersonPreferences(record);
    for (const remote of current.streams.values()) {
        placeVideoInCard(record, remote, current);
        remote.refreshVideo?.();
    }
    renderTranscripts(record);
}

export function handleCallEvent(event) {
    if (typeof event?.type !== 'string' || !event.type.startsWith('call:')) return false;
    if (event.type === 'call:ring') {
        const kind = event.kind === 'stage' ? 'stage' : 'dm';
        const callKey = event.room || (event.id != null ? keyFor(kind, event.id) : null);
        if (callKey && calls.has(callKey)) return true;
        if (kind === 'dm' && event.id != null) {
            void import('./mcs/call/incomingCall.js')
                .then((module) => module.receiveIncomingCall({
                    kind: 'dm',
                    id: event.id,
                    fromId: event.from ?? null,
                    fromName: event.from_name || '',
                    title: event.title || '',
                    ringMs: Number(event.ring_ms) || null,
                }))
                .catch(() => {});
            return true;
        }
        handleIncomingRing(event);
        return true;
    }
    if (event.type === 'call:error') {
        let target = null;
        for (const candidate of calls.values()) {
            if (candidate.pending && candidate.pending.id === event.request_id) { target = candidate; candidate.pending.reject(new Error(event.message)); candidate.pending = null; }
        }
        if (!target && calls.size === 1) target = [...calls.values()][0];
        if (target) status(target, event.message);
        return true;
    }
    const record = calls.get(event.room);
    if (!record) return true;
    const session = record.session;
    const panel = record.panel;
    if (event.type === 'call:stage') {
        if (event.status === 'live') {
            panel.querySelector('[data-call-waiting]')?.remove();
            status(record, '');
            if (!session.joined) void perform(record, 'join').catch(error => status(record, error.message));
        } else if (event.status === 'ended') {
            leaveCall(record);
            void showAppAlert(t('call.stage_ended'));
        }
    } else if (event.type === 'call:joined') {
        if (!record.pending || event.request_id !== record.pending.id) return true;
        session.joined = true; session.everJoined = true; session.role = event.role; session.owner = event.owner_id;
        record.pending.resolve(); record.pending = null;
        panel.dataset.joined = 'true';
        const prejoin = panel.querySelector('[data-call-prejoin]');
        if (prejoin) prejoin.hidden = true;
        const deviceControls = panel.querySelector('[data-call-device-controls]');
        if (deviceControls) panel.querySelector('[data-call-device-target]').append(deviceControls);
        panel.dataset.chatOpen = String(panel.clientWidth >= 760);
        actionLabel(record, 'chat', session.kind === 'stage' ? t('call.action_comment') : t('call.action_chat'), panel.dataset.chatOpen === 'true');
        record.window.controls.querySelector('[data-window-action="close"]').title = t('call.close_leave');
        for (const section of panel.querySelectorAll('[data-call-in-session]')) section.hidden = false;
        for (const element of panel.querySelectorAll('[data-call-chat] input, [data-call-chat] button')) element.disabled = Boolean(session.guest);
        setJoinRetryVisible(record, false);
        stopIncomingRingtone();
        updateQualityUi(record);
        applyRoster(record, event.roster); status(record, '');
        if (session.kind === 'dm' && !session.guest) {
            const others = session.roster.some((person) => String(person.user_id) !== String(session.localUserId));
            if (others) endCalling(record, 'joined');
            else beginCalling(record);
        }
    } else if (event.type === 'call:roster') applyRoster(record, event.roster);
    else if (event.type === 'call:declined') handleCallDeclined(record, event.from);
    else if (event.type === 'call:moderated') {
        if (event.action === 'mute') {
            const forced = event.value === undefined ? true : Boolean(event.value);
            session.forceMuted = forced;
            if (forced) {
                ++session.captureVersion;
                for (const track of localTracks(session, 'audio')) track.enabled = false;
                const input = panel.querySelector('[data-call-device="audio"]'); if (input) { input.checked = false; input.disabled = true; }
                stopLocalTranscription(session);
            } else {
                const input = panel.querySelector('[data-call-device="audio"]'); if (input) { input.disabled = session.role === 'audience' || !captureSupported(); }
                syncDeviceInputs(record, session);
            }
            sendState(record);
        } else if (event.action === 'camera') {
            const forced = event.value === undefined ? true : Boolean(event.value);
            session.forceCameraOff = forced;
            if (forced) {
                ++session.captureVersion;
                for (const track of localTracks(session, 'video')) { for (const peer of session.peers.values()) { const sender = peer.pc.getSenders().find(item => item.track === track); if (sender) peer.pc.removeTrack(sender); } track.stop(); session.local.removeTrack(track); }
                const input = panel.querySelector('[data-call-device="video"]'); if (input) { input.checked = false; input.disabled = true; }
                session.localFrameReady = false;
                session.refreshLocalPreview?.();
                placeLocalTiles(record, session);
            } else {
                const input = panel.querySelector('[data-call-device="video"]'); if (input) { input.disabled = session.role === 'audience' || !captureSupported(); }
                syncDeviceInputs(record, session);
                session.refreshLocalPreview?.();
                placeLocalTiles(record, session);
            }
            sendState(record);
        } else if (event.action === 'chat') {
            const disabled = event.value === undefined ? true : Boolean(event.value);
            for (const input of panel.querySelectorAll('[data-call-chat] input, [data-call-chat] button')) input.disabled = disabled || Boolean(session.guest);
        }
        const messages = { chat: t('call.host_chat_disabled'), mute: t('call.host_muted'), camera: t('call.host_camera_off_msg'), pin: t('call.host_pinned'), promote: t('call.host_promoted'), demote: t('call.host_demoted') };
        const released = { chat: t('call.host_chat_released'), mute: t('call.host_mute_released'), camera: t('call.host_camera_released') };
        status(record, (event.value === false && released[event.action]) || messages[event.action] || t('call.host_settings_changed'));
    }
    else if (event.type === 'call:kicked') { const message = event.message; leaveCall(record); void showAppAlert(message); }
    else if (event.type === 'call:screen') handleScreenShare(record, event);
    else if (event.type === 'call:signal') queueSignal(record, event);
    else if (event.type === 'call:chat') appendMessage(record, event);
    else if (event.type === 'call:transcript') appendTranscript(record, event);
    else if (event.type === 'call:ended') { const message = event.message; leaveCall(record); void showAppAlert(message); }
    return true;
}

export function handleIncomingRing(event = {}) {
    const kind = event.kind === 'stage' ? 'stage' : 'dm';
    const callKey = event.room || (event.id != null ? keyFor(kind, event.id) : null);
    if (callKey && calls.has(callKey)) return false;
    return startIncomingRingtone({ maxMs: Number(event.ring_ms) || undefined });
}

function stopSharing(record, notify = true) {
    const session = record.session;
    const panel = record.panel;
    if (!session?.screen || !panel) return;
    const current = session;
    const stream = current.screen; current.screen = null;
    try { if (notify) send(record, 'call:screen', { active: false, stream_id: stream.id }); } catch (_) {}
    current.screenShares.delete(String(current.localUserId));
    current.screenPreview?.remove(); current.screenPreview = null;
    renderParticipants(panel, rosterForDisplay(record), current.kind, current.localUserId, current.screenShares, current.role === 'host', current.preferences);
    placeLocalTiles(record, current);
    applyPersonPreferences(record);
    for (const remote of current.streams.values()) { placeVideoInCard(record, remote, current); remote.refreshVideo?.(); }
    for (const track of stream.getTracks()) {
        track.onended = null;
        for (const peer of current.peers.values()) {
            const sender = peer.pc.getSenders().find(s => s.track === track);
            if (sender) peer.pc.removeTrack(sender);
        }
        track.stop();
    }
    actionLabel(record, 'share', t('call.action_share'));
}

async function perform(record, action) {
    const session = record.session;
    const panel = record.panel;
    if (action === 'join-retry') action = 'join';
    if (action === 'leave' || action === 'cancel') { leaveCall(record); return; }
    if (action === 'settings') { setSettingsOpen(record, true); return; }
    if (action === 'close-settings') { setSettingsOpen(record, false); return; }
    if (action === 'manage-stage') {
        if (!session || session.kind !== 'stage' || session.role !== 'host') return;
        if (record.managingStage) return;
        record.managingStage = true;
        try {
            record.stageManage?.close();
            const modal = await openStageManageModal(session.id, { onUpdated: stage => {
                if (stage?.status === 'ended' && record.session === session) leaveCall(record);
            } });
            if (record.session === session) record.stageManage = modal;
            else modal.close();
        } finally { record.managingStage = false; }
        return;
    }
    if (action === 'end-stage') {
        if (!session?.joined || session.kind !== 'stage' || session.role !== 'host' || session.guest || record.endingStage) return;
        record.endingStage = true;
        const controller = new AbortController();
        record.stageEndController = controller;
        const button = panel.querySelector('[data-call-action="end-stage"]');
        if (button) button.disabled = true;
        try {
            const result = await endStage(session.id, { signal: controller.signal });
            if (result && record.session === session) leaveCall(record);
        } catch (error) {
            if (record.session === session) await showAppAlert(error.message || t('call.stage_end_failed'));
        } finally {
            record.endingStage = false;
            if (record.stageEndController === controller) record.stageEndController = null;
            if (button?.isConnected) button.disabled = false;
        }
        return;
    }
    if (action === 'chat') {
        panel.dataset.chatOpen = String(panel.dataset.chatOpen !== 'true');
        actionLabel(record, 'chat', session?.kind === 'stage' ? t('call.action_comment') : t('call.action_chat'), panel.dataset.chatOpen === 'true');
        return;
    }
    if (action === 'minimize') { minimize(record); return; }
    const current = session;
    if (!current) return;
    if (action === 'join') {
        if (record.pending || current.joined) return;
        const button = panel.querySelector('[data-call-action="join"]');
        if (button) button.disabled = true;
        setJoinRetryVisible(record, false);
        try { await requestJoin(record); }
        catch (error) { status(record, error.message); setJoinRetryVisible(record, true); }
        finally { if (button?.isConnected) button.disabled = false; }
    } else if (action === 'share' && current.joined && current.role !== 'audience') {
        if (current.screen) { stopSharing(record); return; }
        if (!navigator.mediaDevices?.getDisplayMedia) throw new Error(t('call.share_unsupported'));
        const stream = await navigator.mediaDevices.getDisplayMedia({
            video: {
                width: { max: 1920 },
                height: { max: 1080 },
                frameRate: { ideal: 15, max: 30 },
            },
            audio: false,
        });
        for (const track of stream.getVideoTracks()) track.contentHint = 'detail';
        if (record.session !== current || current.role === 'audience') { stream.getTracks().forEach(t => t.stop()); return; }
        current.screen = stream;
        const user = getCurrentUser();
        const screenLabel = t('call.screen_label', { handle: String(user?.handle || user?.nyaitter_id || user?.name || t('post.user_fallback')).replace(/^@/, '') });
        try { send(record, 'call:screen', { active: true, stream_id: stream.id, track_id: stream.getVideoTracks()[0]?.id }); }
        catch (error) { current.screen = null; stream.getTracks().forEach(track => track.stop()); throw error; }
        current.screenShares.set(String(current.localUserId), { streamId: stream.id, label: screenLabel });
        const preview = document.createElement('div');
        preview.className = 'mcs-person-camera mcs-person-screen has-video';
        preview.dataset.localScreen = '';
        const video = document.createElement('video');
        video.autoplay = true; video.muted = true; video.playsInline = true; video.srcObject = stream;
        const label = document.createElement('span');
        label.textContent = screenLabel;
        preview.append(video, label);
        preview.dataset.userId = String(current.localUserId);
        preview.dataset.panelId = `screen:${current.localUserId}`;
        preview.dataset.streamId = stream.id;
        current.screenPreview = preview;
        renderParticipants(panel, rosterForDisplay(record), current.kind, current.localUserId, current.screenShares, current.role === 'host', current.preferences);
        placeLocalTiles(record, current);
        applyPersonPreferences(record);
        for (const peer of current.peers.values()) for (const track of stream.getTracks()) addTrack(peer, track, stream);
        stream.getVideoTracks()[0].onended = () => stopSharing(record);
        actionLabel(record, 'share', t('call.action_share_stop'), true);
    } else if (action === 'transcribe' && current.joined) {
        current.transcriptionEnabled = !current.transcriptionEnabled;
        if (current.transcriptionEnabled) startLocalTranscription(record, current);
        else {
            stopLocalTranscription(current);
            current.transcriptByUser.clear();
        }
        sendState(record);
        renderTranscripts(record, current);
        actionLabel(record, 'transcribe', current.transcriptionEnabled ? t('call.action_transcribe_hide') : t('call.action_transcribe_show'), current.transcriptionEnabled);
    } else if (action === 'play') {
        await Promise.all([...panel.querySelectorAll('video')].map(video => video.play()));
    }
}

function closeRecord(record) {
    const session = record.session;
    if (!session) return;
    const leavingKind = session?.kind;
    const leavingId = session?.id;
    const leavingCallHash = leavingId
        ? `#call/${leavingKind === 'stage' ? 'stage' : 'dm'}/${encodeURIComponent(String(leavingId))}`
        : null;
    closePersonSheet(record);
    record.stageEndController?.abort(); record.stageEndController = null;
    record.stageManage?.close(); record.stageManage = null;
    const wasJoining = Boolean(record.pending);
    if (record.pending) { record.pending.reject(new Error(t('call.join_cancelled'))); record.pending = null; }
    try { if (session && (session.joined || wasJoining || session.watching)) send(record, 'call:leave'); } catch (_) { /* 切断時も機器を解放する。 */ }
    if (session) {
        clearTimeout(session.localPreviewTimer);
        session.stopMicMeter?.(); session.stopMicMeter = null;
        stopIncomingRingtone();
        stopOutgoingCallSound();
        clearTimeout(session.callingTimer);
        session.callingTimer = null;
        session.calling = null;
        ++session.captureVersion;
        stopLocalTranscription(session);
        stopSharing(record, false);
        localTracks(session).forEach(track => track.stop());
        for (const id of [...session.peers.keys()]) closePeer(record, id);
        for (const video of record.panel?.querySelectorAll('video') || []) { video.pause(); video.srcObject = null; }
    }
    calls.delete(record.key);
    record.bar?.remove(); record.bar = null;
    record.window?.destroy(); record.window = null;
    if (record.panel) releaseCallView(record.panel);
    record.panel?.remove(); record.panel = null;
    const wasGuest = session?.guest;
    const otherGuest = [...calls.values()].some(other => other.session?.guest);
    record.session = null;
    if (wasGuest && !otherGuest) {
        void globalThis.NyaitterClientInstance.calls.deleteGuestSession().catch(() => {});
        // 共有リアルタイム接続は他に開いている通話がある間は止めない。
        if (calls.size === 0) stopGuestRealtime();
    }
    // タブUIでは通話は画面全体を占有しているため、退出後に同じ通話ルートへ
    // 留まると #call-content が空のまま空白画面になる。対応する詳細画面へ
    // 置き換えて戻し、Back で通話画面へ戻るループを作らない。
    if (leavingCallHash && window.location.hash === leavingCallHash) {
        replaceHash(leavingKind === 'stage'
            ? `#stage/${encodeURIComponent(String(leavingId))}`
            : `#dm/${encodeURIComponent(String(leavingId))}`);
    }
}

export function leaveCall(record) {
    if (!record) { for (const active of [...calls.values()]) closeRecord(active); return; }
    closeRecord(record);
}

export function callConnectionClosed() {
    if (!calls.size) return;
    for (const active of [...calls.values()]) closeRecord(active);
    void showAppAlert(t('call.disconnected'));
}

// シグナリングが切れても通話は終わらせない。メディアと画面は保持し、
// 再接続後に rejoinRecord で参加し直す。
export function callConnectionInterrupted() {
    for (const record of calls.values()) {
        const session = record.session;
        if (!session) continue;
        if (record.pending) { record.pending.reject(new Error(t('call.disconnected'))); record.pending = null; }
        if (session.joined || session.watching || session.everJoined || session.rejoinPromise) {
            session.reconnecting = true;
            status(record, t('call.reconnecting'));
        }
    }
}

export function callConnectionRestored() {
    for (const record of [...calls.values()]) {
        const session = record.session;
        if (!session?.reconnecting) continue;
        session.reconnecting = false;
        void rejoinRecord(record).catch(() => { if (record.session === session) status(record, t('call.disconnected')); });
    }
}

window.addEventListener('pagehide', () => leaveCall());
window.addEventListener('online', () => { if (calls.size) void waitForRealtimeOpen().catch(() => {}); });

// 端末の抜挿を検知したら、開いている通話の選択肢を短い間隔でまとめて更新する。
let deviceChangeTimer = null;
navigator.mediaDevices?.addEventListener?.('devicechange', () => {
    if (!calls.size) return;
    clearTimeout(deviceChangeTimer);
    deviceChangeTimer = setTimeout(() => {
        for (const record of [...calls.values()]) {
            if (!record.session || !record.panel?.isConnected) continue;
            void refreshDeviceOptions(record).catch(() => {});
        }
    }, 250);
});
// バックグラウンドから戻ったら、切れた接続の回復を待たずに促す。
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !calls.size) return;
    void waitForRealtimeOpen().catch(() => {});
    for (const record of calls.values()) {
        for (const peer of record.session?.peers.values() || []) {
            const state = peer.pc.iceConnectionState;
            if ((state === 'failed' || state === 'disconnected') && typeof peer.pc.restartIce === 'function') {
                try { peer.pc.restartIce(); } catch (_) {}
            }
        }
    }
});
