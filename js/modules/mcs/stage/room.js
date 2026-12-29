// Stage room runtime: fetches stage info, owns the transport adapter + media
// layer, drives the pure room model and the room view.

import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import { replaceHash } from '../../hashNav.js';
import { callBarContainer } from '../call/barHost.js';
import { setCallWakeLockOwner } from '../call/screenWakeLock.js';
import { getCurrentUser, getRealtimeChannel } from '../../../state.js';
import { connectGuestRealtime, stopGuestRealtime, waitForRealtimeOpen } from '../../realtime.js';
import { escapeHTML, showAppAlert, showAppConfirm } from '../../../utils/helpers.js';
import { createUserInvitePicker } from '../../userInvite.js';
import { copyEntityUrl } from '../../share.js';
import { createRoomView, isEmojiOnly } from './roomView.js';
import { deviceError } from '../call/deviceError.js';
import { createStageMedia } from './media.js';
import { createMeshStageTransport } from './transport.js';
import {
    createRoomState, reduceRoom, raiseHand, cancelHand, approveHand, rejectHand,
    demoteUser, promoteUser, setLocalPin, sendReaction, canModerate, isRestrictedGuest, viewerCount,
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
    const id = String(stageId);
    const existing = activeRoom;
    if (existing && existing.stageId === id && existing.isMinimized()) {
        existing.restore(container, context);
        return { leave: (navigate = true) => existing.leave(navigate) };
    }
    const generation = ++mountGeneration;
    const isCurrent = () => generation === mountGeneration && !context?.signal?.aborted;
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
    let settings = loadStageSettings();
    let pendingJoin = null;
    let joinSeq = 0;
    let cleaned = false;
    const wakeOwner = {};
    let inviteController = null;
    let leaving = false;
    let minimized = false;
    let miniBar = null;
    let parkHost = null;
    let routeSignal = null;
    let routeAbortHandler = null;
    const currentDevices = { audio: '', video: '' };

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
        onShareEnd: () => {
            view.setLocalMedia({ sharing: false });
            view.detachVideo(`s:${state.selfId}`);
        },
        onLocalChange: ({ kind, event, audio, video }) => {
            view.setLocalMedia({ audioOn: audio, videoOn: video, audioPending: media.capture.starting('audio'), videoPending: media.capture.starting('video') });
            updateMiniBar();
            if (kind === 'video') {
                if (video) view.attachVideo(`u:${state.selfId}`, media.getLocalStream());
                else view.detachVideo(`u:${state.selfId}`);
            }
            if (event === 'ended') {
                currentDevices[kind] = '';
                view.setStatus(t(kind === 'audio' ? 'call.mic_ended' : 'call.camera_ended'), 'error');
                void refreshDevices();
                sendState();
            }
        },
        onRemoteStream: ({ userId, stream, screen }) => {
            view.attachVideo(`${screen ? 's' : 'u'}:${userId}`, stream);
        },
        onRemoteStreamEnd: ({ userId, screen }) => {
            view.detachVideo(`${screen ? 's' : 'u'}:${userId}`);
        },
        onStats: stats => view.updateStats(stats),
        onSpeaking: (userId, speaking) => view.setSpeaking(userId, speaking),
        onPlaybackBlocked: blocked => view.setPlaybackHint(blocked),
        onRecovery: action => {
            const failed = action === 'failed';
            view.setRetryVisible(failed);
            view.setStatus(action === 'recovered' ? '' : t(failed ? 'call.repair_failed' : 'call.repairing'), failed ? 'error' : 'info');
        },
        onError: (message) => { if (!cleaned) view.setStatus(message, 'error'); },
    });
    media.setBufferMs(bufferToJitterMs(settings.buffer));
    media.setVolume(settings.volume);
    media.startStats();

    const unsubscribe = transport.subscribe((event) => handleTransportEvent(event));

    activeRoom = {
        stageId: id,
        transport,
        leave: (navigate, options) => leave(navigate, options),
        onInterrupted,
        onRestored,
        onClosed,
        minimize,
        restore,
        isMinimized: () => minimized,
    };
    bindRouteAbort(context);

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
        settings = saveStageSettings(undefined, patch);
        view.setSettings(settings);
        if (patch.volume !== undefined) media.setVolume(settings.volume);
        if (patch.buffer !== undefined) media.setBufferMs(bufferToJitterMs(settings.buffer));
        if (patch.preset !== undefined) media.applyPreset();
        const volOut = view.root.querySelector('[data-stage-volume-value]');
        if (volOut) volOut.textContent = `${settings.volume}%`;
        const bufOut = view.root.querySelector('[data-stage-buffer-value]');
        if (bufOut) bufOut.textContent = `${bufferToJitterMs(settings.buffer)} ms`;
    }

    function render() {
        setCallWakeLockOwner(wakeOwner, !cleaned && state.joined && !state.ended && state.connection !== 'ended');
        view.update(state);
        updateMiniBar();
    }

    // --- minimized player ----------------------------------------------------------

    function miniBarStatus() {
        if (state.ended || state.connection === 'ended') return t('stageroom.ended');
        if (state.connection === 'reconnecting') return t('call.reconnecting');
        const count = t('callview.count_people', { count: viewerCount(state) });
        return state.status === 'live' ? count : `${t('stage.tab_scheduled')}・${count}`;
    }

    function updateMiniBar() {
        if (!miniBar) return;
        miniBar.querySelector('[data-stage-bar-title]').textContent = state.title || t('stage.page_title');
        miniBar.querySelector('[data-stage-bar-status]').textContent = miniBarStatus();
        const mute = miniBar.querySelector('[data-stage-bar-action="mute"]');
        const canMute = permissionsFor(state.role).publish && !isRestrictedGuest(state) && !state.ended;
        mute.hidden = !canMute;
        if (canMute) {
            const active = media.hasEnabled('audio') && !state.forceMuted;
            mute.innerHTML = `${ICONS.microphone}<span>${active ? t('callview.mic_on') : t('callview.mic_muted')}</span>`;
            mute.classList.toggle('is-muted', !active);
            mute.disabled = Boolean(state.forceMuted);
            mute.setAttribute('aria-pressed', String(!active));
            mute.setAttribute('aria-label', t('call.device_microphone'));
        }
    }

    function showMiniBar() {
        if (miniBar?.isConnected) { updateMiniBar(); return; }
        const bar = document.createElement('div');
        bar.className = 'call-floating-bar mcs-stage-mini';
        bar.dataset.stageId = id;
        bar.innerHTML = `
            <button type="button" class="call-floating-bar-main" data-stage-bar-action="return" aria-label="${t('call.bar_return')}">
                <span class="call-floating-bar-icon" aria-hidden="true">${ICONS.activity}</span>
                <span class="call-floating-bar-copy"><strong data-stage-bar-title></strong><span data-stage-bar-status></span></span>
            </button>
            <button type="button" class="call-floating-bar-button" data-stage-bar-action="mute" hidden></button>
            <button type="button" class="call-floating-bar-button call-floating-bar-leave" data-stage-bar-action="leave">${ICONS.exit}<span>${t('callview.leave')}</span></button>`;
        bar.addEventListener('click', (event) => {
            const action = event.target.closest('[data-stage-bar-action]')?.dataset.stageBarAction;
            if (!action || cleaned) return;
            if (action === 'return') replaceHash(`#call/stage/${encodeURIComponent(id)}`);
            else if (action === 'leave') leave(false);
            else if (action === 'mute') void toggleDevice('audio').then(updateMiniBar);
        });
        miniBar = bar;
        callBarContainer().append(bar);
        updateMiniBar();
    }

    function hideMiniBar() {
        miniBar?.remove();
        miniBar = null;
    }

    function parkRoot() {
        if (!parkHost) {
            parkHost = document.createElement('div');
            parkHost.id = 'mcs-stage-park';
            parkHost.className = 'mcs-stage-park';
            parkHost.setAttribute('aria-hidden', 'true');
        }
        if (!parkHost.isConnected) document.body.append(parkHost);
        if (view.root.parentNode !== parkHost) parkHost.append(view.root);
    }

    function bindRouteAbort(context) {
        if (routeSignal && routeAbortHandler) routeSignal.removeEventListener('abort', routeAbortHandler);
        routeSignal = context?.signal || null;
        routeAbortHandler = () => { if (!cleaned && !leaving) minimize(); };
        if (!routeSignal) return;
        if (routeSignal.aborted) routeAbortHandler();
        else routeSignal.addEventListener('abort', routeAbortHandler, { once: true });
    }

    function minimize() {
        if (cleaned || leaving || minimized) return;
        minimized = true;
        view.closeSheet();
        view.closeReactionPicker();
        parkRoot();
        showMiniBar();
    }

    function restore(container, context) {
        if (cleaned) return;
        minimized = false;
        bindRouteAbort(context);
        if (container && view.root.parentNode !== container) container.replaceChildren(view.root);
        parkHost?.remove();
        parkHost = null;
        hideMiniBar();
        render();
    }

    function minimizeAndExit() {
        if (cleaned || leaving) return;
        if (state?.ended || state?.connection === 'ended') { leave(true); return; }
        minimize();
        const canGoBack = window.history.length > 1 && window.navigation?.canGoBack !== false;
        if (canGoBack) window.history.back();
        else replaceHash('#stages');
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
            render();
        }, 10000);
        pendingJoin = { id: requestId, timer };
        view.setRetryVisible(false);
        state = { ...state, connection: 'joining', watching: false };
        render();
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
        render();
        try {
            transport.watch();
        } catch (error) {
            view.setStatus(error.message || t('call.disconnected'), 'error');
            view.setRetryVisible(true);
        }
    }

    function stopLocalPublishing() {
        media.stopShare({ notify: true });
        media.capture.stop('audio');
        media.capture.stop('video');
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
                case 'hand-reject': {
                    try { transport.sendModerate(effect.target, 'reject-hand'); } catch (error) { view.setStatus(error.message, 'error'); }
                    break;
                }
                case 'moderate': {
                    try { transport.sendModerate(effect.target, effect.action); } catch (error) { view.setStatus(error.message, 'error'); }
                    break;
                }
                case 'enforce-moderation': {
                    if (effect.action === 'mute') {
                        if (effect.value) media.capture.stop('audio');
                        view.setLocalMedia({ audioOn: media.hasEnabled('audio') && !effect.value });
                        sendState();
                        view.setStatus(effect.value ? t('call.host_muted') : t('call.host_mute_released'), 'info');
                    } else if (effect.action === 'camera') {
                        if (effect.value) {
                            media.capture.stop('video');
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
                        if (transport.sendReaction(effect.emoji) === 'chat') view.spawnReaction(effect.emoji, { self: true });
                    } catch (error) { view.setStatus(error.message, 'error'); }
                    break;
                }
                default: break;
            }
        }
    }

    function applyReduction(reduced) {
        state = reduced.state;
        // Apply role and device restrictions before adding tracks to new peers.
        runEffects(reduced.effects);
        render();
        afterStateChange();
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
                if (event.requestId && pendingJoin?.id !== event.requestId) return;
                if (pendingJoin) { clearTimeout(pendingJoin.timer); pendingJoin = null; }
                view.setRetryVisible(false);
                view.setStatus('');
                applyReduction(reduceRoom(state, event));
                if (state.handRaised && state.role === 'requested') transport.raiseHand(true);
                const share = media.getShareStream();
                if (share) transport.setScreen(true, share.id, share.getVideoTracks()[0]?.id);
                sendState();
                break;
            }
            case 'roster': {
                const reduced = reduceRoom(state, event);
                applyReduction(reduced);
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
            case 'hand-reject': {
                applyReduction(reduceRoom(state, event));
                if (String(event.userId) === state.selfId) view.setStatus(t('stageroom.hand_declined'), 'info');
                break;
            }
            case 'moderated':
            case 'stage':
            case 'ended':
            case 'kicked':
            case 'watching':
            case 'hand':
            case 'hand-queue':
            case 'chat-delete':
            case 'chat-clear': {
                applyReduction(reduceRoom(state, event));
                break;
            }
            default: break;
        }
    }

    // --- actions -----------------------------------------------------------------
    async function toggleDevice(kind) {
        if (!permissionsFor(state.role).publish || isRestrictedGuest(state)) return;
        const audio = kind === 'audio';
        if (audio ? state.forceMuted : state.forceCameraOff) {
            view.setStatus(t(audio ? 'call.host_muted' : 'call.host_camera_off_msg'), 'info');
            return;
        }
        try {
            if (media.hasEnabled(kind) || media.capture.starting(kind)) media.capture.stop(kind, { mute: audio });
            else if (!await media.capture.start(kind, currentDevices[kind])) return;
            if (cleaned) return;
            view.setStatus('');
            sendState();
        } catch (error) {
            if (!cleaned) view.setStatus(deviceError(kind, error), 'error');
        }
    }

    async function toggleShare() {
        if (state.forceCameraOff || !permissionsFor(state.role).screenShare || isRestrictedGuest(state)) return;
        if (media.getShareStream()) {
            media.stopShare({ notify: true });
            view.setLocalMedia({ sharing: false });
            view.detachVideo(`s:${state.selfId}`);
            sendState();
            return;
        }
        try {
            const stream = await media.startShare();
            if (cleaned || !stream) return;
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
        if (!permissionsFor(state.role).publish || isRestrictedGuest(state)) return;
        try {
            if (media.localTracks(kind).length && !await media.capture.start(kind, deviceId, { replace: true })) return;
            currentDevices[kind] = deviceId;
            view.setStatus('');
        } catch (error) {
            if (!cleaned) {
                view.setStatus(deviceError(kind, error), 'error');
                void refreshDevices();
            }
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
                render();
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
            case 'minimize': minimizeAndExit(); break;
            case 'close-chat': view.setChatOpen(false); break;
            case 'retry-join': {
                await waitForRealtimeOpen();
                if (cleaned || pendingJoin) return;
                if (state.joined) {
                    media.reconnect();
                    view.setStatus('');
                    view.setRetryVisible(false);
                } else if (state.watching) startWatching(); else requestJoin();
                break;
            }
            case 'toggle-chat': view.setChatOpen(view.root.dataset.chatOpen !== 'true'); break;
            case 'open-chat': view.setChatOpen(true); break;
            case 'share-stage': await copyEntityUrl('stage', id); break;
            case 'toggle-listeners': view.toggleListeners(); break;
            case 'toggle-reactions': view.toggleReactionPicker(); break;
            case 'react': {
                view.closeReactionPicker();
                if (data.emoji) applyReduction(sendReaction(state, data.emoji));
                break;
            }
            case 'toggle-mic': void toggleDevice('audio'); break;
            case 'toggle-camera': void toggleDevice('video'); break;
            case 'toggle-share': void toggleShare(); break;
            case 'toggle-hand': toggleHand(); break;
            case 'person-volume': media.setPersonVolume(data.userId, data.prefs); break;
            case 'repair':
                media.reconnect(data.userId);
                view.closeSheet();
                view.setRetryVisible(false);
                view.setStatus('');
                break;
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
                if (state.guestHost) { render(); break; }
                const next = await updateStage({ allow_guest_join: Boolean(data.checked) });
                if (!next) render();
                break;
            }
            case 'start-stage': await updateStage({ status: 'live' }); break;
            case 'end-stage': {
                if (!canModerate(state)) break;
                if (!await showAppConfirm(t('stagemanage.end_confirm'))) break;
                if (cleaned) break;
                const data2 = await updateStage({ status: 'ended' });
                if (data2 && !cleaned) { state = { ...state, ended: true, joined: false, connection: 'ended', status: 'ended' }; render(); }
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
                if (data.userId) { state = setLocalPin(state, data.userId); render(); }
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
                await media.resumePlayback();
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
        if (cleaned || state.ended || (!state.joined && !state.watching && !pendingJoin)) return;
        clearTimeout(pendingJoin?.timer);
        pendingJoin = null;
        state = { ...state, connection: 'reconnecting' };
        render();
        view.setStatus(t('call.reconnecting'), 'info');
    }

    function onRestored() {
        if (cleaned || state.ended || state.connection !== 'reconnecting' || pendingJoin) return;
        if (getRealtimeChannel()?.readyState !== WebSocket.OPEN) return;
        if (state.watching) { startWatching(); return; }
        state = { ...state, joined: false, connection: 'connecting' };
        media.syncPeers();
        requestJoin();
    }

    function onClosed() {
        if (cleaned) return;
        state = { ...state, joined: false, watching: false, connection: 'ended', error: t('call.disconnected') };
        stopLocalPublishing();
        media.syncPeers();
        render();
        view.setStatus(t('call.disconnected'), 'error');
    }

    function onOnline() {
        if (cleaned || state.connection !== 'reconnecting') return;
        void waitForRealtimeOpen().then(onRestored, () => {
            if (!cleaned && state.connection === 'reconnecting') view.setRetryVisible(true);
        });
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

    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibilityChange);

    function cleanup() {
        if (cleaned) return;
        cleaned = true;
        setCallWakeLockOwner(wakeOwner, false);
        navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        clearTimeout(pendingJoin?.timer);
        pendingJoin = null;
        inviteController?.abort();
        inviteController = null;
        if (routeSignal && routeAbortHandler) routeSignal.removeEventListener('abort', routeAbortHandler);
        routeSignal = null;
        routeAbortHandler = null;
        try { unsubscribe?.(); } catch (_) {}
        try { media.destroy(); } catch (_) {}
        try { transport.destroy(); } catch (_) {}
        try { view.destroy(); } catch (_) {}
        hideMiniBar();
        parkHost?.remove();
        parkHost = null;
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
        minimized = false;
        try { transport.leave(); } catch (_) {}
        cleanup();
        if (navigate && !stay) window.location.hash = `#stage/${encodeURIComponent(id)}`;
    }

    // --- start -------------------------------------------------------------------
    render();
    if (state.ended || info.stage?.status === 'ended') {
        state = { ...state, ended: true, connection: 'ended' };
        render();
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
