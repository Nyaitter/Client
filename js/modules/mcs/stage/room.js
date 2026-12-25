// Stage room runtime: fetches stage info, owns the transport adapter + media
// layer, drives the pure room model and the room view.

import { t } from '../../i18n.js';
import { getCurrentUser, getRealtimeChannel } from '../../../state.js';
import { connectGuestRealtime, stopGuestRealtime, waitForRealtimeOpen } from '../../realtime.js';
import { escapeHTML, showAppAlert, showAppConfirm } from '../../../utils/helpers.js';
import { createUserInvitePicker } from '../../userInvite.js';
import { cacheUser } from '../../cache.js';
import { createRoomView, isEmojiOnly } from './roomView.js';
import { createStageMedia } from './media.js';
import { createMeshStageTransport, createStageTransport } from './transport.js';
import {
    createRoomState, reduceRoom, raiseHand, cancelHand, approveHand, rejectHand,
    demoteUser, promoteUser, setLocalPin, sendReaction, canModerate, isRestrictedGuest,
} from './roomModel.js';
import { loadStageSettings, saveStageSettings, bufferToJitterMs } from './settings.js';
import { permissionsFor } from './roles.js';

let activeRoom = null;
let mountGeneration = 0;

/** Entry point used by calls.js to forward WS `call:*` events for `stage:*` rooms. */
export function handleStageEvent(rawEvent) {
    if (!activeRoom) return false;
    try { return activeRoom.transport.handleEvent(rawEvent); } catch (_) { return false; }
}

export function stageConnectionInterrupted() { activeRoom?.onInterrupted?.(); }
export function stageConnectionRestored() { activeRoom?.onRestored?.(); }
export function stageConnectionClosed() { activeRoom?.onClosed?.(); }

export async function mountStageRoom(stageId, container, context) {
    const generation = ++mountGeneration;
    const isCurrent = () => generation === mountGeneration && !context?.signal?.aborted;
    const id = String(stageId);
    const client = globalThis.NyaitterClientInstance;
    if (!client?.calls?.getStage) throw new Error(t('stage.page_title'));
    if (activeRoom) activeRoom.leave(false, { stay: true });

    const info = await client.calls.getStage(id, { signal: context?.signal });
    if (!isCurrent()) return { leave: () => {} };

    let guestId = null;
    let guestHost = false;
    if (!getCurrentUser()) {
        if (info.guest_host && info.guest_id) {
            // ゲストのホストは作成時のセッションをそのまま使う。
            guestHost = true;
            guestId = info.guest_id;
            await connectGuestRealtime();
        } else {
            if (info.stage?.status === 'ended' || info.stage?.visibility !== 'public' || !info.stage?.allow_guest_join) {
                throw new Error(t('call.login_required'));
            }
            const guest = await client.calls.createGuestSession(id, { signal: context?.signal });
            if (!isCurrent()) return { leave: () => {} };
            guestId = guest.guest_id;
            await connectGuestRealtime();
        }
    } else {
        await waitForRealtimeOpen();
    }
    if (!isCurrent()) return { leave: () => {} };

    let state = createRoomState(guestId ? { ...info, guest: true } : info, {
        selfId: guestId || getCurrentUser()?.id,
        capabilities: info.stage?.capabilities || {},
    });
    let settings = loadStageSettings(globalThis.localStorage);
    let pendingJoin = null;
    let joinSeq = 0;
    let cleaned = false;
    let inviteController = null;
    let leaving = false;
    let currentDevices = { audio: '', video: '' };

    const view = createRoomView({
        container, stageId: id, settings,
        onAction: (action, data) => {
            void handleAction(action, data).catch((error) => {
                if (!cleaned) view.setStatus(error?.message || String(error), 'error');
            });
        },
    });

    const wsSend = (type, payload = {}) => {
        const socket = getRealtimeChannel();
        if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error(t('call.disconnected'));
        socket.send(JSON.stringify({ type, ...payload }));
    };
    const transport = createMeshStageTransport({
        stageId: id,
        send: wsSend,
        capabilities: info.stage?.capabilities || {},
    });

    const media = createStageMedia({
        transport,
        getState: () => state,
        getSettings: () => settings,
        ice: {
            servers: info.ice_servers || [],
            transportPolicy: info.ice_transport_policy || 'all',
            bundlePolicy: info.bundle_policy || 'max-bundle',
            rtcpMuxPolicy: info.rtcp_mux_policy || 'require',
        },
        audioSink: view.audioSink,
        onLocalStream: (stream) => {
            view.setLocalMedia({ audioOn: media.hasEnabled('audio'), videoOn: media.hasEnabled('video') });
            view.attachVideo(`u:${state.selfId}`, stream);
        },
        onLocalChange: ({ audio, video }) => {
            view.setLocalMedia({ audioOn: audio && !state.forceMuted, videoOn: video && !state.forceCameraOff });
            view.attachVideo(`u:${state.selfId}`, media.getLocalStream());
        },
        onRemoteStream: ({ userId, stream, screen }) => {
            view.attachVideo(`${screen ? 's' : 'u'}:${userId}`, stream);
        },
        onRemoteStreamEnd: ({ userId, screen }) => {
            view.detachVideo(`${screen ? 's' : 'u'}:${userId}`);
        },
        onStats: (stats) => {
            view.updateStats(stats);
            if (stats.connection === 'connected' && state.connection === 'reconnecting') {
                state = { ...state, connection: 'connected' };
                view.update(state);
            }
        },
        onSpeaking: (userId, speaking) => view.setSpeaking(userId, speaking),
        onPlaybackBlocked: () => view.setPlaybackHint(true),
        onError: (message) => { if (!cleaned) view.setStatus(message, 'error'); },
    });
    media.setBufferMs(bufferToJitterMs(settings.buffer));
    media.setVolume(settings.volume);
    media.startStats();

    const unsubscribe = transport.subscribe((event) => handleTransportEvent(event));

    activeRoom = {
        transport,
        leave: (navigate, options) => leave(navigate, options),
        onInterrupted,
        onRestored,
        onClosed,
    };

    // --- helpers -----------------------------------------------------------------
    function sendState() {
        if (!state.joined) return;
        try {
            transport.sendState({
                muted: !media.hasEnabled('audio'),
                camera: media.hasEnabled('video'),
                transcription_enabled: false,
            });
        } catch (_) {}
    }

    function updateSettings(patch) {
        settings = saveStageSettings(globalThis.localStorage, patch);
        view.setSettings(settings);
        if (patch.volume !== undefined) media.setVolume(settings.volume);
        if (patch.buffer !== undefined) media.setBufferMs(bufferToJitterMs(settings.buffer));
        if (patch.preset !== undefined) media.applyPreset();
        const volOut = view.root.querySelector('[data-stage-volume-value]');
        if (volOut) volOut.textContent = `${settings.volume}%`;
        const bufOut = view.root.querySelector('[data-stage-buffer-value]');
        if (bufOut) bufOut.textContent = `${bufferToJitterMs(settings.buffer)} ms`;
    }

    function requestJoin() {
        if (pendingJoin || state.joined || state.ended || cleaned) return;
        const requestId = `${Date.now()}-${++joinSeq}`;
        const timer = setTimeout(() => {
            if (cleaned || pendingJoin?.id !== requestId) return;
            pendingJoin = null;
            try { transport.leave(); } catch (_) {}
            view.setStatus(t('call.join_failed_retry'), 'error');
            view.setRetryVisible(true);
            state = { ...state, connection: 'idle' };
            view.update(state);
        }, 10000);
        pendingJoin = { id: requestId, timer };
        view.setRetryVisible(false);
        state = { ...state, connection: 'joining', watching: false };
        view.update(state);
        try {
            transport.join({ request_id: requestId, muted: !media.hasEnabled('audio'), camera: media.hasEnabled('video') });
        } catch (error) {
            clearTimeout(timer);
            pendingJoin = null;
            view.setStatus(error.message || t('call.disconnected'), 'error');
            view.setRetryVisible(true);
        }
    }

    function startWatching() {
        state = { ...state, watching: true, connection: 'watching' };
        view.update(state);
        try {
            transport.watch();
        } catch (error) {
            view.setStatus(error.message || t('call.disconnected'), 'error');
            view.setRetryVisible(true);
        }
    }

    function stopLocalPublishing() {
        media.stopShare({ notify: true });
        media.stopCapture('audio');
        media.stopCapture('video');
        view.setLocalMedia({ audioOn: false, videoOn: false, sharing: false });
        view.detachVideo(`u:${state.selfId}`);
        view.detachVideo(`s:${state.selfId}`);
    }

    function runEffects(effects = []) {
        for (const effect of effects) {
            switch (effect.type) {
                case 'send-hand': {
                    try { transport.raiseHand(effect.raised); } catch (error) { view.setStatus(error.message, 'error'); }
                    if (effect.raised && !state.capabilities?.handQueue) view.setStatus(t('stageroom.hand_local_note'), 'info');
                    break;
                }
                case 'moderate': {
                    try { transport.sendModerate(effect.target, effect.action); } catch (error) { view.setStatus(error.message, 'error'); }
                    break;
                }
                case 'enforce-moderation': {
                    if (effect.action === 'mute') {
                        media.setTrackEnabled('audio', !effect.value);
                        view.setLocalMedia({ audioOn: media.hasEnabled('audio') && !effect.value });
                        sendState();
                        view.setStatus(effect.value ? t('call.host_muted') : t('call.host_mute_released'), 'info');
                    } else if (effect.action === 'camera') {
                        if (effect.value) {
                            media.stopCapture('video');
                            media.stopShare({ notify: true });
                            view.setLocalMedia({ videoOn: false, sharing: false });
                            view.detachVideo(`u:${state.selfId}`);
                            view.detachVideo(`s:${state.selfId}`);
                        }
                        sendState();
                        view.setStatus(effect.value ? t('call.host_camera_off_msg') : t('call.host_camera_released'), 'info');
                    } else if (effect.action === 'chat') {
                        view.setStatus(effect.value ? t('call.host_chat_disabled') : t('call.host_chat_released'), 'info');
                    }
                    break;
                }
                case 'auto-join': requestJoin(); break;
                case 'role-changed': {
                    const becameNonPublisher = effect.to === 'listener' || effect.to === 'requested';
                    if (becameNonPublisher) {
                        stopLocalPublishing();
                        view.setStatus(t('stageroom.demoted_to_listener'), 'info');
                    } else if (effect.to === 'speaker') {
                        view.setStatus(t('stageroom.promoted_to_speaker'), 'info');
                    }
                    media.rebuildPeers();
                    break;
                }
                case 'stage-ended':
                case 'ended': {
                    stopLocalPublishing();
                    media.syncPeers();
                    view.setStatus(t('call.stage_ended'), 'info');
                    break;
                }
                case 'kicked': {
                    stopLocalPublishing();
                    media.syncPeers();
                    void Promise.resolve(showAppAlert(effect.message || t('call.stage_ended'))).catch(() => {});
                    break;
                }
                case 'left': {
                    void leave(true);
                    break;
                }
                case 'toast': {
                    view.setStatus(effect.message, 'error');
                    break;
                }
                case 'reaction': {
                    try {
                        transport.sendReaction(effect.emoji);
                        view.spawnReaction(effect.emoji, { self: true });
                    } catch (error) { view.setStatus(error.message, 'error'); }
                    break;
                }
                default: break;
            }
        }
    }

    function applyReduction(reduced) {
        state = reduced.state;
        view.update(state);
        afterStateChange();
        runEffects(reduced.effects);
    }

    function afterStateChange() {
        if (cleaned) return;
        if (state.joined) {
            media.syncPeers();
            view.attachVideo(`u:${state.selfId}`, media.getLocalStream());
            if (media.getShareStream()) view.attachVideo(`s:${state.selfId}`, media.getShareStream());
        }
        if (view.getOpenSheet() === 'manage') {
            const hostEl = view.root.querySelector('[data-stage-manage-invite]');
            if (hostEl && !hostEl.firstElementChild) mountManageInvite();
        }
    }

    function handleTransportEvent(event) {
        if (cleaned || !event || typeof event !== 'object') return;
        switch (event.type) {
            case 'joined': {
                if (pendingJoin && event.requestId && pendingJoin.id !== event.requestId) return;
                if (pendingJoin) { clearTimeout(pendingJoin.timer); pendingJoin = null; }
                view.setRetryVisible(false);
                applyReduction(reduceRoom(state, event));
                media.rebuildPeers();
                break;
            }
            case 'roster': {
                const reduced = reduceRoom(state, event);
                const roleChanged = reduced.effects.some((effect) => effect.type === 'role-changed');
                applyReduction(reduced);
                if (roleChanged) media.rebuildPeers();
                break;
            }
            case 'signal': {
                void media.handleSignal(event).catch(() => {});
                break;
            }
            case 'screen': {
                applyReduction(reduceRoom(state, event));
                if (String(event.userId) === String(state.selfId) && !event.active && media.getShareStream()) {
                    media.stopShare({ notify: false });
                    view.setLocalMedia({ sharing: false });
                    view.detachVideo(`s:${state.selfId}`);
                }
                break;
            }
            case 'chat': {
                applyReduction(reduceRoom(state, event));
                if (isEmojiOnly(event.text) && String(event.userId) !== String(state.selfId)) {
                    view.spawnReaction(event.text.trim(), { self: false });
                }
                break;
            }
            case 'reaction': {
                applyReduction(reduceRoom(state, event));
                view.spawnReaction(event.emoji, { self: String(event.userId) === String(state.selfId) });
                break;
            }
            case 'error': {
                if (pendingJoin && (!event.requestId || event.requestId === pendingJoin.id)) {
                    clearTimeout(pendingJoin.timer);
                    pendingJoin = null;
                    view.setStatus(event.message || t('call.join_failed_retry'), 'error');
                    view.setRetryVisible(true);
                    return;
                }
                applyReduction(reduceRoom(state, event));
                break;
            }
            case 'moderated':
            case 'stage':
            case 'ended':
            case 'kicked':
            case 'watching':
            case 'hand':
            case 'hand-queue':
            case 'hand-reject':
            case 'chat-delete':
            case 'chat-clear': {
                applyReduction(reduceRoom(state, event));
                break;
            }
            default: break;
        }
    }

    // --- actions -----------------------------------------------------------------
    async function toggleMic() {
        if (!permissionsFor(state.role).publish || isRestrictedGuest(state)) return;
        if (state.forceMuted) { view.setStatus(t('call.host_muted'), 'info'); return; }
        try {
            const had = media.localTracks('audio').length > 0;
            if (!had) await media.startCapture({ audio: true, audioDeviceId: currentDevices.audio });
            if (cleaned) return;
            const nextOn = had ? !media.hasEnabled('audio') : true;
            media.setTrackEnabled('audio', nextOn);
            view.setLocalMedia({ audioOn: nextOn && !state.forceMuted });
            sendState();
        } catch (error) {
            if (!cleaned) view.setStatus(error.message || t('call.device_unusable', { message: '' }), 'error');
        }
    }

    async function toggleCamera() {
        if (!permissionsFor(state.role).publish || isRestrictedGuest(state)) return;
        if (state.forceCameraOff) { view.setStatus(t('call.host_camera_off_msg'), 'info'); return; }
        try {
            const had = media.localTracks('video').length > 0;
            if (!had) await media.startCapture({ audio: false, video: true, videoDeviceId: currentDevices.video });
            if (cleaned) return;
            const nextOn = had ? !media.hasEnabled('video') : true;
            media.setTrackEnabled('video', nextOn);
            view.setLocalMedia({ videoOn: nextOn && !state.forceCameraOff });
            view.attachVideo(`u:${state.selfId}`, media.getLocalStream());
            sendState();
        } catch (error) {
            if (!cleaned) view.setStatus(error.message || t('call.device_unusable', { message: '' }), 'error');
        }
    }

    async function toggleShare() {
        if (!permissionsFor(state.role).screenShare || isRestrictedGuest(state)) return;
        if (media.getShareStream()) {
            media.stopShare({ notify: true });
            view.setLocalMedia({ sharing: false });
            view.detachVideo(`s:${state.selfId}`);
            sendState();
            return;
        }
        try {
            const stream = await media.startShare();
            if (cleaned) return;
            view.setLocalMedia({ sharing: true });
            view.attachVideo(`s:${state.selfId}`, stream);
            sendState();
        } catch (error) {
            if (!cleaned && error?.name !== 'NotAllowedError') view.setStatus(error.message || t('call.share_unsupported'), 'error');
        }
    }

    function toggleHand() {
        if (state.handRaised || state.role === 'requested') {
            applyReduction(cancelHand(state));
        } else {
            applyReduction(raiseHand(state));
        }
    }

    async function refreshDevices() {
        const body = view.root.querySelector('[data-stage-devices]');
        if (!body || !navigator.mediaDevices?.enumerateDevices) return;
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            for (const kind of ['audio', 'video']) {
                const select = body.querySelector(`[data-stage-device="${kind}"]`);
                if (!select) continue;
                const browserKind = kind === 'audio' ? 'audioinput' : 'videoinput';
                const list = devices.filter((device) => device.kind === browserKind);
                select.innerHTML = `<option value="">${escapeHTML(t('call.device_default'))}</option>${list.map((device, index) => `<option value="${escapeHTML(device.deviceId)}" ${currentDevices[kind] === device.deviceId ? 'selected' : ''}>${escapeHTML(device.label || `${t(kind === 'audio' ? 'call.device_microphone' : 'call.device_camera')} ${index + 1}`)}</option>`).join('')}`;
            }
        } catch (_) {}
    }

    async function switchDevice(kind, deviceId) {
        currentDevices = { ...currentDevices, [kind]: deviceId };
        if (!permissionsFor(state.role).publish || isRestrictedGuest(state)) return;
        const hadTracks = media.localTracks(kind).length > 0;
        const wasOn = media.hasEnabled(kind);
        media.stopCapture(kind);
        if (cleaned) return;
        try {
            if (hadTracks) {
                if (kind === 'audio') await media.startCapture({ audio: true, audioDeviceId: deviceId });
                else await media.startCapture({ audio: false, video: true, videoDeviceId: deviceId });
                if (cleaned) return;
                if (!wasOn) media.setTrackEnabled(kind, false);
                view.setLocalMedia(kind === 'audio' ? { audioOn: media.hasEnabled(kind) } : { videoOn: media.hasEnabled(kind) });
                if (kind === 'video') view.attachVideo(`u:${state.selfId}`, media.getLocalStream());
                sendState();
            }
        } catch (error) {
            if (!cleaned) view.setStatus(error.message || t('call.device_change_failed', { message: '' }), 'error');
        }
    }

    async function updateStage(patch) {
        if (cleaned) return null;
        try {
            const data = await globalThis.NyaitterClientInstance.calls.updateStage(id, patch);
            if (cleaned) return data;
            if (data?.stage) {
                state = {
                    ...state,
                    status: data.stage.status || state.status,
                    allowGuestJoin: data.stage.allow_guest_join !== undefined ? Boolean(data.stage.allow_guest_join) : state.allowGuestJoin,
                    ended: data.stage.status === 'ended' ? true : state.ended,
                };
                view.update(state);
            }
            return data;
        } catch (error) {
            view.setStatus(error.message || t('stagemanage.busy'), 'error');
            return null;
        }
    }

    function mountManageInvite() {
        const hostEl = view.root.querySelector('[data-stage-manage-invite]');
        if (!hostEl || !canModerate(state)) return;
        inviteController?.abort();
        inviteController = new AbortController();
        hostEl.innerHTML = `<div class="mcs-stage-invite-form">
            <label class="mcs-field"><span>${t('stageroom.manage_invite_label')}</span><input class="mcs-input nui-input" type="search" autocomplete="off" placeholder="${t('group.invite_id_placeholder')}" data-invite-input></label>
            <div class="user-invite-suggestions" data-invite-suggestions role="listbox" aria-label="${t('group.invite_suggestions_label')}"></div>
            <div class="user-invite-selected" data-invite-selected aria-live="polite"></div>
            <div class="mcs-stage-invite-actions"><button type="button" class="mcs-btn mcs-btn-secondary mcs-stage-btn-sm" data-invite-submit disabled>${t('stageroom.manage_invite_add')}</button></div>
        </div>`;
        const submit = hostEl.querySelector('[data-invite-submit]');
        const picker = createUserInvitePicker({
            input: hostEl.querySelector('[data-invite-input]'),
            suggestions: hostEl.querySelector('[data-invite-suggestions]'),
            selected: hostEl.querySelector('[data-invite-selected]'),
            signal: inviteController.signal,
            excludeIds: state.speakers.filter((entry) => entry.role !== 'host').map((entry) => Number(entry.user_id)).filter(Number.isFinite),
            onChange: (size) => { if (submit) submit.disabled = size === 0; },
        });
        submit.addEventListener('click', async () => {
            if (!picker.ids.length) return;
            submit.disabled = true;
            const existing = state.speakers.filter((entry) => entry.role !== 'host').map((entry) => Number(entry.user_id));
            const ids = [...new Set([...existing, ...picker.ids.map(Number)])];
            const data = await globalThis.NyaitterClientInstance.calls.updateStage(id, { speaker_ids: ids }).catch((error) => {
                view.setStatus(error.message, 'error');
                return null;
            });
            if (data) {
                picker.reset?.();
                view.setStatus(t('stageroom.manage_invite_done'), 'info');
            } else if (submit.isConnected) submit.disabled = false;
        }, { signal: inviteController.signal });
    }

    async function handleAction(action, data = {}) {
        if (cleaned && !['leave'].includes(action)) return;
        switch (action) {
            case 'leave': void leave(true); break;
            case 'retry-join': {
                if (state.watching) startWatching(); else requestJoin();
                break;
            }
            case 'toggle-chat': view.setChatOpen(view.root.dataset.chatOpen !== 'true'); break;
            case 'open-chat': view.setChatOpen(true); break;
            case 'toggle-listeners': view.toggleListeners(); break;
            case 'toggle-reactions': view.toggleReactionPicker(); break;
            case 'react': {
                view.closeReactionPicker();
                if (data.emoji) applyReduction(sendReaction(state, data.emoji));
                break;
            }
            case 'toggle-mic': void toggleMic(); break;
            case 'toggle-camera': void toggleCamera(); break;
            case 'toggle-share': void toggleShare(); break;
            case 'toggle-hand': toggleHand(); break;
            case 'open-settings': view.openSheet('settings'); void refreshDevices(); break;
            case 'open-manage': view.openSheet('manage'); mountManageInvite(); break;
            case 'open-more': view.openSheet('more'); break;
            case 'close-sheet': view.closeSheet(); break;
            case 'set-preset': {
                if (data.preset) updateSettings({ preset: data.preset });
                view.root.querySelectorAll('[data-stage-preset-group] .mcs-seg-btn').forEach((btn) => {
                    const active = btn.dataset.preset === settings.preset;
                    btn.classList.toggle('is-active', active);
                    btn.setAttribute('aria-pressed', String(active));
                });
                break;
            }
            case 'set-volume': updateSettings({ volume: Number(data.value) }); break;
            case 'set-buffer': updateSettings({ buffer: Number(data.value) }); break;
            case 'set-device': void switchDevice(data.kind, data.deviceId); break;
            case 'toggle-guest-join': {
                if (state.guestHost) { view.update(state); break; }
                const next = await updateStage({ allow_guest_join: Boolean(data.checked) });
                if (!next) view.update(state);
                break;
            }
            case 'start-stage': await updateStage({ status: 'live' }); break;
            case 'end-stage': {
                if (!canModerate(state)) break;
                if (!await showAppConfirm(t('stagemanage.end_confirm'))) break;
                if (cleaned) break;
                const data2 = await updateStage({ status: 'ended' });
                if (data2 && !cleaned) { state = { ...state, ended: true, joined: false, connection: 'ended', status: 'ended' }; view.update(state); }
                break;
            }
            case 'approve-hand': {
                if (data.userId) applyReduction(approveHand(state, data.userId));
                break;
            }
            case 'reject-hand': {
                if (data.userId) applyReduction(rejectHand(state, data.userId));
                break;
            }
            case 'demote-user': {
                if (data.userId) applyReduction(demoteUser(state, data.userId));
                break;
            }
            case 'promote-user': {
                if (data.userId) applyReduction(promoteUser(state, data.userId));
                break;
            }
            case 'moderate-mute': {
                if (data.userId) { try { transport.sendModerate(data.userId, 'mute'); } catch (error) { view.setStatus(error.message, 'error'); } }
                break;
            }
            case 'moderate-camera': {
                if (data.userId) { try { transport.sendModerate(data.userId, 'camera'); } catch (error) { view.setStatus(error.message, 'error'); } }
                break;
            }
            case 'moderate-chat': {
                if (data.userId) { try { transport.sendModerate(data.userId, 'chat'); } catch (error) { view.setStatus(error.message, 'error'); } }
                break;
            }
            case 'kick-user': {
                if (!data.userId) break;
                if (!await showAppConfirm(t('stageroom.manage_kick_confirm'))) break;
                if (cleaned) break;
                try { transport.sendModerate(data.userId, 'kick'); } catch (error) { view.setStatus(error.message, 'error'); }
                break;
            }
            case 'pin-user': {
                if (data.userId) { state = setLocalPin(state, data.userId); view.update(state); }
                break;
            }
            case 'delete-chat': {
                if (data.chatId) { try { transport.deleteChat(data.chatId); } catch (error) { view.setStatus(error.message, 'error'); } }
                break;
            }
            case 'send-chat': {
                const text = String(data.text || '').trim();
                if (!text) break;
                try { transport.sendChat(text); } catch (error) { view.setStatus(error.message, 'error'); }
                break;
            }
            case 'resume-audio': {
                void media.resumePlayback();
                view.setPlaybackHint(false);
                break;
            }
            case 'tile-menu': {
                const key = String(data.tileKey || '');
                const userId = key.replace(/^[us]:/, '');
                if (userId) view.openPersonSheet(userId);
                break;
            }
            case 'listener-menu': {
                if (data.userId) view.openPersonSheet(data.userId);
                break;
            }
            default: break;
        }
    }

    // --- lifecycle ---------------------------------------------------------------
    function onInterrupted() {
        if (cleaned) return;
        if (!state.joined && !state.watching) return;
        state = { ...state, connection: 'reconnecting' };
        view.update(state);
        view.setStatus(t('call.reconnecting'), 'info');
    }

    function onRestored() {
        if (cleaned) return;
        if (state.ended || state.connection === 'ended') return;
        if (state.watching && !state.joined) { startWatching(); return; }
        if (!state.joined && state.connection !== 'reconnecting') return;
        media.rebuildPeers();
        state = { ...state, joined: false, connection: 'connecting' };
        view.update(state);
        requestJoin();
        if (media.getShareStream()) {
            const track = media.getShareStream().getVideoTracks()[0];
            try { transport.setScreen(true, media.getShareStream().id, track?.id || null); } catch (_) {}
        }
        sendState();
    }

    function onClosed() {
        if (cleaned) return;
        view.setStatus(t('call.disconnected'), 'error');
        media.syncPeers();
    }

    function onOnline() {
        if (cleaned) return;
        // Resync after the socket comes back: rebuild peers and re-join/re-watch as needed.
        if (state.joined || state.watching || state.connection === 'reconnecting') onRestored();
    }

    function onOffline() {
        onInterrupted();
    }

    function onVisibilityChange() {
        if (cleaned || document.hidden) return;
        try {
            if (state.joined) media.syncPeers();
            void media.resumePlayback().catch(() => {});
        } catch (_) {}
    }

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibilityChange);

    function cleanup() {
        if (cleaned) return;
        cleaned = true;
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        clearTimeout(pendingJoin?.timer);
        pendingJoin = null;
        inviteController?.abort();
        inviteController = null;
        try { unsubscribe?.(); } catch (_) {}
        try { media.destroy(); } catch (_) {}
        try { transport.destroy(); } catch (_) {}
        try { view.destroy(); } catch (_) {}
        if (guestId) {
            if (!guestHost) {
                try { void globalThis.NyaitterClientInstance.calls.deleteGuestSession().catch(() => {}); } catch (_) {}
            }
            try { stopGuestRealtime(); } catch (_) {}
        }
        if (activeRoom?.transport === transport) activeRoom = null;
    }

    async function leave(navigate = true, { stay = false } = {}) {
        if (leaving) return;
        leaving = true;
        try { transport.leave(); } catch (_) {}
        cleanup();
        if (navigate && !stay) window.location.hash = `#stage/${encodeURIComponent(id)}`;
    }

    const onAbort = () => { if (!leaving) { try { transport.leave(); } catch (_) {} cleanup(); } };
    if (context?.signal) {
        if (context.signal.aborted) onAbort();
        else context.signal.addEventListener('abort', onAbort, { once: true });
    }

    // --- start -------------------------------------------------------------------
    view.update(state);
    if (state.ended || info.stage?.status === 'ended') {
        state = { ...state, ended: true, connection: 'ended' };
        view.update(state);
        return { leave: () => cleanup() };
    }
    if (info.stage?.status === 'scheduled' && state.serverRole === 'listener' && !state.guest) {
        startWatching();
    } else if (isRestrictedGuest(state) && info.stage?.status === 'scheduled') {
        startWatching();
    } else {
        requestJoin();
    }
    return { leave: (navigate = true) => leave(navigate) };
}
