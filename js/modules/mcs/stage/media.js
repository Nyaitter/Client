// Stage media layer: local capture, host-relay mesh peers, remote audio sinks,
// screen sharing, quality preset tuning and connection statistics.
// The mesh topology matches the existing server signaling: every listener and
// speaker connects to the host only; the host relays tracks between peers.

import {
    getAudioCaptureConstraints, getVideoCaptureConstraints, getScreenCaptureConstraints, updateVideoCapture, tuneOpusSdp,
    applyJitterBufferTarget, preferAudioCodecs, preferVideoCodecs,
} from '../call/rtc.js';
import { createRecovery, pendingSenders } from '../call/recovery.js';
import { tuneEncoding } from '../call/encoding.js';
import { createCapture } from '../call/capture.js';
import { createAudioPlayback, watchRemoteTrack } from '../call/playback.js';
import { stagePresetParams, presetLabel, volumeToGain } from './settings.js';

const SPEAKING_ON = 0.04;
const SPEAKING_OFF = 0.02;
const SPEAKING_HOLD_MS = 1200;

const rtcSupported = () => typeof globalThis.RTCPeerConnection === 'function';

function tracksOf(stream, kind) {
    return (stream?.getTracks?.() || []).filter((track) => !kind || track.kind === kind);
}

export function createStageMedia({
    transport,
    getState,
    getSettings,
    ice = {},
    audioSink = null,
    onShareEnd = () => {},
    onLocalChange = () => {},
    onRemoteStream = () => {},
    onRemoteStreamEnd = () => {},
    onStats = () => {},
    onSpeaking = () => {},
    onPlaybackBlocked = () => {},
    onRecovery = () => {},
    onError = () => {},
} = {}) {
    const localStream = typeof globalThis.MediaStream === 'function' ? new MediaStream() : null;
    let shareStream = null;
    let shareRequest = null;
    let destroyed = false;
    let statsTimer = null;
    let speakingTimers = new Map();
    const peers = new Map();      // peerId -> peer record
    const remotes = new Map(); // receiver track -> source and relay
    const playback = createAudioPlayback(audioSink || document.body, onPlaybackBlocked);
    const statsByPeer = new Map();
    let bufferMs = 140;
    const preferences = new Map();

    const settings = () => {
        const s = getSettings?.() || {};
        return { preset: s.preset || 'auto', audioMode: s.audioMode || 'voice', volume: s.volume ?? 100, buffer: s.buffer ?? 50 };
    };

    const emitError = (error) => {
        if (!error || destroyed) return;
        onError(error.message || String(error));
    };

    const presetParams = () => stagePresetParams(settings().preset, { audioMode: settings().audioMode });

    function canPublish(kind) {
        const state = getState();
        return !destroyed && state.joined && !state.ended && (state.role === 'host' || state.role === 'speaker')
            && !(kind === 'audio' ? state.forceMuted : state.forceCameraOff);
    }

    const capture = createCapture({
        stream: localStream, peers, allowed: canPublish,
        constraints: (kind, id) => kind === 'audio'
            ? getAudioCaptureConstraints(id, settings().audioMode)
            : getVideoCaptureConstraints(id, presetParams().q),
        hint: kind => kind === 'video' ? 'motion' : settings().audioMode === 'music' ? 'music' : 'speech',
        changed: (kind, event) => onLocalChange({ kind, event, audio: capture.active('audio'), video: capture.active('video') }),
    });

    function tunePeer(peer) {
        if (peer.closed) return;
        const senders = peer.pc.getSenders();
        const videoCount = senders.filter(item => item.track?.kind === 'video').length;
        const audioCount = senders.filter(item => item.track?.kind === 'audio').length;
        const profile = presetParams();
        const available = statsByPeer.get(peer.id)?.available;
        const videoCap = available && videoCount ? (available * .84 - profile.audioBitrate * audioCount) / videoCount : Infinity;
        for (const sender of senders) {
            const screen = remotes.get(sender.track)?.screen || shareStream?.getTracks().includes(sender.track);
            tuneEncoding(sender, profile, { screen, videoCap });
        }
    }

    function tuneAllSenders() {
        for (const peer of peers.values()) tunePeer(peer);
    }

    function applyReceiverBuffer(receiver) {
        applyJitterBufferTarget(receiver, bufferMs);
    }

    function classifyScreen(userId, streamId) {
        return String(getState()?.screens?.[userId]?.streamId || '') === streamId;
    }

    // Keep each publisher's identity across the host relay. Track IDs can change
    // during forwarding, so associate sources with negotiated media sections.
    function signalDescription(peer) {
        const data = { description: peer.pc.localDescription.toJSON() };
        if (getState().role === 'host') {
            data.sources = {};
            for (const { mid, sender } of peer.pc.getTransceivers()) {
                const source = remotes.get(sender.track);
                if (mid != null && source) data.sources[mid] = { userId: source.userId, screen: source.screen };
            }
        }
        transport.sendSignal(peer.id, data);
    }

    function relayTo(target, remote) {
        if (target.closed || target.id === remote.peerId || remote.track.readyState !== 'live') return;
        try {
            if (!target.pc.getSenders().some(sender => sender.track === remote.track)) {
                target.pc.addTrack(remote.track, remote.stream);
            }
        } catch (error) { emitError(error); }
    }

    function handleTrack(peer, event) {
        const state = getState();
        if (!state?.joined || destroyed || peer.closed || !event.track) return;
        const { track } = event;
        const stream = event.streams?.[0] || new MediaStream([track]);
        const streamId = stream.id;
        const hosting = state.role === 'host';
        const publisher = state.rosterMap.get(peer.id);
        if (hosting && publisher?.role !== 'speaker') return;
        const source = !hosting && peer.sources?.[event.transceiver?.mid];
        const userId = source?.userId != null ? String(source.userId) : peer.id;
        if (userId === String(state.selfId)) return;
        const screen = track.kind === 'video' && (source?.screen === true || classifyScreen(userId, streamId));
        const previous = remotes.get(track);
        if (previous?.stream === stream && previous.userId === userId && previous.screen === screen) return;
        previous?.stop();
        const remote = { peerId: peer.id, userId, streamId, stream, screen, track };
        remotes.set(track, remote);
        if (hosting) track.enabled = track.kind === 'audio' ? !publisher.force_muted : !publisher.force_camera_off;
        if (track.kind === 'audio') {
            applyReceiverBuffer(event.receiver);
            playback.attach(track, userId, preferences.get(userId));
        } else {
            onRemoteStream(remote);
        }
        if (hosting) for (const target of peers.values()) relayTo(target, remote);
        remote.stop = watchRemoteTrack(track, stream, () => {
            remotes.delete(track);
            if (track.kind === 'audio') playback.remove(track);
            else onRemoteStreamEnd(remote);
            for (const target of peers.values()) {
                if (target.closed) continue;
                const sender = target.pc.getSenders().find(item => item.track === track);
                if (sender) target.pc.removeTrack(sender);
            }
        });
    }

    function closePeer(peerId) {
        const peer = peers.get(peerId);
        if (!peer) return;
        peer.closed = true;
        clearTimeout(peer.firstOfferTimer);
        peer.firstOfferTimer = null;
        peer.candidates.length = 0;
        try {
            const { pc } = peer;
            pc.onnegotiationneeded = null;
            pc.ontrack = null;
            pc.onicecandidate = null;
            pc.onconnectionstatechange = null;
            pc.oniceconnectionstatechange = null;
            pc.close();
        } catch (_) {}
        peers.delete(peerId);
        for (const remote of remotes.values()) if (remote.peerId === String(peerId)) remote.stop();
        statsByPeer.delete(String(peerId));
    }

    function closeAllPeers() {
        for (const peerId of [...peers.keys()]) closePeer(peerId);
    }

    function createPeer(peerId) {
        if (!rtcSupported() || destroyed) return null;
        const id = String(peerId);
        if (peers.has(id)) return peers.get(id);
        const state = getState?.();
        if (!state) return null;
        let pc;
        try {
            pc = new globalThis.RTCPeerConnection({
                iceServers: ice.servers || [],
                iceTransportPolicy: ice.transportPolicy || 'all',
                bundlePolicy: ice.bundlePolicy || 'max-bundle',
                rtcpMuxPolicy: ice.rtcpMuxPolicy || 'require',
            });
        } catch (error) { emitError(error); return null; }
        const peer = {
            id, pc, makingOffer: false, ignoreOffer: false, settingAnswer: false, negotiationRequested: false,
            queue: Promise.resolve(),
            polite: String(state.selfId) > id, candidates: [], closed: false, recovery: createRecovery(),
        };
        peers.set(id, peer);
        const sendSignal = (data) => {
            try { transport.sendSignal(id, data); } catch (error) { emitError(error); }
        };

        pc.onicecandidate = ({ candidate }) => {
            if (candidate && !peer.closed && !destroyed) sendSignal({ candidate: candidate.toJSON() });
        };
        pc.onnegotiationneeded = () => {
            peer.negotiationRequested = true;
            runPeerTask(peer, () => negotiate(peer), error => emitError(error));
        };
        pc.ontrack = (event) => handleTrack(peer, event);

        pc.onconnectionstatechange = () => {
            if (!peer.closed && pc.connectionState === 'connected') tunePeer(peer);
        };

        // 最初の offer を作る側だけが音声・映像の受け口を先に用意する。
        // 待つ側が先に作ると、受け取った offer の m-line が別のトランスシーバーに
        // 割り当てられ、m-line が重複する。
        if (!peer.polite) prepareReceiveTransceivers(peer);

        const publisher = state.role === 'host' || state.role === 'speaker';
        if (publisher) {
            for (const track of tracksOf(localStream)) {
                if (canPublish(track.kind)) pc.addTrack(track, localStream);
            }
            for (const track of tracksOf(shareStream)) {
                if (canPublish('video')) pc.addTrack(track, shareStream);
            }
        }
        if (state.role === 'host') {
            for (const remote of remotes.values()) relayTo(peer, remote);
        }
        // 待つ側は相手の offer を少し待ち、来なければ自分から offer する
        // （相手だけが接続を作り直した場合に備える）。
        if (peer.polite && !peer.firstOfferTimer) {
            peer.firstOfferTimer = setTimeout(() => {
                peer.firstOfferTimer = null;
                if (peer.closed || destroyed || pc.remoteDescription || !getState?.()?.joined) return;
                prepareReceiveTransceivers(peer);
                peer.negotiationRequested = true;
                runPeerTask(peer, () => negotiate(peer, true), error => emitError(error));
            }, FIRST_OFFER_WAIT_MS);
        }
        tunePeer(peer);
        return peer;
    }

    function prepareReceiveTransceivers(peer) {
        if (!peer?.pc) return;
        try {
            const kinds = new Set(peer.pc.getTransceivers().map((t) => t.receiver?.track?.kind || t.sender?.track?.kind));
            if (!kinds.has('audio')) preferAudioCodecs(peer.pc.addTransceiver('audio', { direction: 'recvonly' }));
            if (!kinds.has('video')) preferVideoCodecs(peer.pc.addTransceiver('video', { direction: 'recvonly' }));
        } catch (_) {}
    }

    // 待つ側が最初の offer を待つ時間。過ぎたら自分からも offer する。
    const FIRST_OFFER_WAIT_MS = 700;

    // 同じピアへのシグナル処理を到着順に直列化する。
    function runPeerTask(peer, task, onError) {
        const run = peer.queue.then(task, task);
        peer.queue = run.then(() => {}, () => {});
        if (onError) run.catch(onError);
        return run;
    }

    async function negotiate(peer, waited = false) {
        const state = getState?.();
        if (peer.closed || destroyed || !state?.joined) return;
        if (!peer.negotiationRequested) return;
        // polite 側は最初の offer を待つ。両側が同時に offer すると rollback で
        // トランスシーバーが作り直され、m-line が倍に増えてしまう。
        if (peer.polite && !peer.pc.remoteDescription && !waited) return;
        if (peer.pc.signalingState !== 'stable' || peer.settingAnswer) return;
        peer.negotiationRequested = false;
        peer.makingOffer = true;
        try {
            const offer = await peer.pc.createOffer();
            if (peer.closed || destroyed) return;
            const tuned = { type: offer.type, sdp: tuneOpusSdp(offer.sdp, settings().preset, settings().audioMode) };
            await peer.pc.setLocalDescription(tuned);
            if (peer.closed || destroyed) return;
            tunePeer(peer);
            signalDescription(peer);
        } finally { peer.makingOffer = false; }
    }

    async function applyDescription(peer, description, sources) {
        const { pc } = peer;
        if (peer.closed || destroyed) return;
        const ready = !peer.makingOffer && (pc.signalingState === 'stable' || peer.settingAnswer);
        const collision = description.type === 'offer' && !ready;
        peer.ignoreOffer = !peer.polite && collision;
        if (peer.ignoreOffer) return;
        if (description.type === 'answer' && pc.signalingState !== 'have-local-offer') return;
        const pending = collision || peer.negotiationRequested;
        peer.settingAnswer = description.type === 'answer';
        try {
            peer.sources = sources;
            await pc.setRemoteDescription(description);
            if (description.type === 'offer') peer.negotiationRequested = false;
            for (const queued of peer.candidates.splice(0)) { try { await pc.addIceCandidate(queued); } catch (_) {} }
        } finally {
            peer.settingAnswer = false;
        }
        if (peer.closed || destroyed) return;
        if (description.type === 'answer') {
            tunePeer(peer);
            if (peer.negotiationRequested) await negotiate(peer);
            return;
        }
        const answer = await pc.createAnswer();
        if (peer.closed || destroyed) return;
        const tuned = { type: answer.type, sdp: tuneOpusSdp(answer.sdp, settings().preset, settings().audioMode) };
        await pc.setLocalDescription(tuned);
        if (peer.closed || destroyed) return;
        tunePeer(peer);
        signalDescription(peer);
        if (pending && pendingSenders(pc)) {
            peer.negotiationRequested = true;
            await negotiate(peer);
        }
    }

    // 接続相手が作り直され、こちらの方が m-line の多い古い接続を持っていると
    // setRemoteDescription が m-line 順序の不一致で失敗する。その場合は自分側も
    // 接続を作り直して offer を適用し直す。
    async function processSignal(peer, event) {
        const payload = event?.data && typeof event.data === 'object' ? event.data : {};
        const { description, candidate } = payload;
        const state = getState?.();
        if (!state?.joined || destroyed || peer.closed) return;
        if (payload.reset === true) {
            closePeer(peer.id);
            createPeer(peer.id);
            return;
        }
        if (description) {
            try {
                await applyDescription(peer, description, payload.sources);
            } catch (error) {
                if (destroyed || peer.closed) return;
                console.warn('[stage] remote description did not fit, rebuilding connection:', error?.message || error);
                const carried = peer.candidates.splice(0);
                closePeer(peer.id);
                const rebuilt = createPeer(peer.id);
                if (!rebuilt) throw error;
                rebuilt.candidates.push(...carried);
                if (description.type === 'offer') await runPeerTask(rebuilt, () => applyDescription(rebuilt, description, payload.sources));
            }
        } else if (candidate && !peer.ignoreOffer) {
            if (peer.pc.remoteDescription) { try { await peer.pc.addIceCandidate(candidate); } catch (_) {} }
            else peer.candidates.push(candidate);
        }
    }

    async function handleSignal(event) {
        try {
            const state = getState?.();
            if (!state?.joined || destroyed) return;
            const from = String(event?.from ?? '');
            if (!from || from === String(state.selfId)) return;
            // Listeners and speakers only accept signaling from the host.
            if (state.role !== 'host' && from !== String(state.hostId)) return;
            if (!state.rosterMap.has(from)) return;
            const peer = createPeer(from);
            if (!peer) return;
            await runPeerTask(peer, () => processSignal(peer, event), error => emitError(error));
        } catch (error) { emitError(error); }
    }

    /** Aligns peer connections with the roster (called after roster/role changes). */
    function syncPeers() {
        const state = getState?.();
        if (!state || destroyed) return;
        if (!state.joined || state.connection === 'ended') { closeAllPeers(); return; }
        const selfId = String(state.selfId);
        const roster = Array.isArray(state.roster) ? state.roster : [];
        let targets;
        if (state.role === 'host') {
            targets = roster
                .filter((entry) => entry && String(entry.user_id) !== selfId)
                .map((entry) => String(entry.user_id));
        } else {
            const hostId = String(state.hostId ?? '');
            targets = hostId && hostId !== selfId && roster.some((entry) => String(entry?.user_id) === hostId) ? [hostId] : [];
        }
        for (const peerId of [...peers.keys()]) {
            if (!targets.includes(peerId)) closePeer(peerId);
        }
        for (const remote of remotes.values()) {
            const publisher = state.rosterMap.get(remote.userId);
            if (state.role === 'host') {
                if (publisher?.role !== 'speaker') { remote.stop(); continue; }
                remote.track.enabled = remote.track.kind === 'audio' ? !publisher.force_muted : !publisher.force_camera_off;
            }
        }
        for (const target of targets) createPeer(target);
    }

    function removeLocalTracksFromPeers(filter) {
        for (const peer of peers.values()) {
            for (const sender of peer.pc.getSenders()) {
                if (sender.track && filter(sender.track)) {
                    try { peer.pc.removeTrack(sender); } catch (_) {}
                }
            }
        }
    }

    async function startShare() {
        if (shareStream) return shareStream;
        if (shareRequest || !canPublish('video')) return null;
        if (!navigator?.mediaDevices?.getDisplayMedia) throw new Error('この端末では画面共有を使用できません');
        const profile = presetParams();
        const request = {};
        shareRequest = request;
        const stream = await navigator.mediaDevices.getDisplayMedia({
            video: getScreenCaptureConstraints(profile),
            audio: false,
        }).catch(error => {
            if (shareRequest === request) shareRequest = null;
            throw error;
        });
        if (shareRequest !== request || !canPublish('video')) {
            if (shareRequest === request) shareRequest = null;
            stream.getTracks().forEach((item) => item.stop());
            return null;
        }
        shareRequest = null;
        for (const track of stream.getVideoTracks()) track.contentHint = 'detail';
        shareStream = stream;
        const track = stream.getVideoTracks()[0];
        try {
            transport.setScreen(true, stream.id, track?.id || null);
        } catch (error) {
            shareStream = null;
            stream.getTracks().forEach((item) => item.stop());
            throw error;
        }
        for (const peer of peers.values()) {
            if (peer.closed || !peer.pc) continue;
            for (const item of tracksOf(stream)) {
                if (!peer.pc.getSenders().some((sender) => sender.track === item)) {
                    try { peer.pc.addTrack(item, stream); } catch (_) {}
                }
            }
        }
        if (track) track.onended = () => { void stopShare(); };
        return stream;
    }

    function stopShare({ notify = true } = {}) {
        shareRequest = null;
        if (!shareStream) return;
        const stream = shareStream;
        shareStream = null;
        if (notify) {
            try { transport.setScreen(false, stream.id); } catch (_) {}
        }
        removeLocalTracksFromPeers((track) => stream.getTracks().includes(track));
        for (const track of stream.getTracks()) { track.onended = null; track.stop(); }
        if (!destroyed) onShareEnd();
    }

    function setVolume(nextVolume) {
        playback.setMaster({ volume: volumeToGain(nextVolume) });
    }

    function setPersonVolume(userId, prefs) {
        preferences.set(String(userId), prefs);
        playback.configure(userId, prefs);
    }

    function repair(peer, manual = false) {
        if (peer.closed || !getState()?.joined || destroyed) return;
        transport.sendSignal(peer.id, { reset: true });
        closePeer(peer.id);
        const next = createPeer(peer.id);
        if (next && !manual) next.recovery = peer.recovery;
    }

    function reconnect(userId) {
        const target = getState().role === 'host' ? userId : getState().hostId;
        if (target != null) {
            const peer = peers.get(String(target));
            if (peer) repair(peer, true);
        } else {
            for (const peer of [...peers.values()]) if (peer.recovery.recovering) repair(peer, true);
        }
        void playback.resume();
    }

    function setBufferMs(ms) {
        const value = Math.max(20, Math.min(260, Math.round(Number(ms) || 140)));
        bufferMs = value;
        for (const peer of peers.values()) {
            for (const receiver of peer.pc.getReceivers?.() || []) applyReceiverBuffer(receiver);
        }
    }

    function resumePlayback() {
        return playback.resume();
    }

    function applyPreset() {
        updateVideoCapture(localStream, shareStream, presetParams());
        tuneAllSenders();
    }

    function noteSpeaking(userId, level) {
        const id = String(userId);
        const active = level >= SPEAKING_ON;
        const current = speakingTimers.get(id);
        if (active) {
            if (current?.speaking) {
                clearTimeout(current.timer);
                current.timer = setTimeout(() => {
                    current.speaking = false;
                    onSpeaking(id, false);
                }, SPEAKING_HOLD_MS);
                return;
            }
            clearTimeout(current?.timer);
            const record = { speaking: true, timer: null };
            record.timer = setTimeout(() => {
                record.speaking = false;
                onSpeaking(id, false);
            }, SPEAKING_HOLD_MS);
            speakingTimers.set(id, record);
            onSpeaking(id, true);
        } else if (current?.speaking && level < SPEAKING_OFF) {
            // hold handled by the timer
        }
    }

    async function collectPeerStats(peer) {
        if (peer.closed || peer.statsBusy || !peer.pc.getStats) return;
        peer.statsBusy = true;
        try {
            const report = await peer.pc.getStats();
            if (peer.closed) return;
            const state = getState();
            if (state.joined && state.connection === 'connected') {
                const expected = state.roster.filter(person => (person.role === 'speaker' || person.role === 'host')
                    && !person.muted && !person.force_muted && String(person.user_id) !== String(state.selfId)
                    && (state.role !== 'host' || String(person.user_id) === peer.id)).map(person => String(person.user_id));
                const received = [...remotes.values()].filter(item => item.peerId === peer.id && item.track.kind === 'audio');
                const action = peer.recovery.check({ pc: peer.pc, report, expected, received });
                if (action) {
                    if (action === 'ice') peer.pc.restartIce();
                    if (action === 'reset') repair(peer);
                    if (action !== 'recovered' || ![...peers.values()].some(other => other.recovery.recovering)) onRecovery(action);
                    if (peer.closed) return;
                }
            }
            const stats = { rtt: 0, loss: 0, jitter: 0, audioLevel: 0, audioBitrate: 0, outBitrate: 0, available: null };
            let inboundAudio = null;
            let remoteInbound = null;
            let pair = null;
            report.forEach((entry) => {
                if (entry.type === 'inbound-rtp' && entry.kind === 'audio') {
                    const source = [...remotes.values()].find(remote => remote.peerId === peer.id && remote.track.id === entry.trackIdentifier);
                    noteSpeaking(source?.userId ?? peer.id, Number(entry.audioLevel) || 0);
                    if (!inboundAudio || entry.bytesReceived > inboundAudio.bytesReceived) inboundAudio = entry;
                }
                if (entry.type === 'remote-inbound-rtp' && entry.kind === 'audio') remoteInbound = entry;
                if (entry.type === 'candidate-pair' && (entry.nominated || entry.state === 'succeeded')) pair = entry;
            });
            if (inboundAudio) {
                stats.jitter = Number(inboundAudio.jitter) || 0;
                const lost = Number(inboundAudio.packetsLost) || 0;
                const received = Number(inboundAudio.packetsReceived) || 0;
                stats.loss = received + Math.max(0, lost) > 0 ? Math.max(0, lost) / (received + Math.max(0, lost)) : 0;
                stats.audioLevel = Number(inboundAudio.audioLevel) || 0;
                const bytes = Number(inboundAudio.bytesReceived) || 0;
                const prev = peer.prevInbound || { bytes, at: Date.now() };
                const dt = (Date.now() - prev.at) / 1000;
                if (dt > 0 && bytes >= prev.bytes) stats.audioBitrate = Math.max(0, (bytes - prev.bytes) * 8 / dt);
                peer.prevInbound = { bytes, at: Date.now() };
            }
            if (remoteInbound) {
                stats.rtt = Math.max(stats.rtt, Number(remoteInbound.roundTripTime) || 0);
                const fraction = Number(remoteInbound.fractionLost) || 0;
                stats.loss = Math.max(stats.loss, fraction);
            }
            if (pair) {
                if (pair.currentRoundTripTime) stats.rtt = Math.max(stats.rtt, Number(pair.currentRoundTripTime) || 0);
                if (pair.availableOutgoingBitrate) stats.available = Number(pair.availableOutgoingBitrate) || null;
            }
            statsByPeer.set(peer.id, stats);
            tunePeer(peer);


        } catch (error) {
            if (!peer.closed && !peer.statsError) console.warn('[stage] media stats unavailable', error);
            peer.statsError = true;
        } finally {
            peer.statsBusy = false;
        }
    }

    function summarizeStats() {
        let rtt = 0; let loss = 0; let jitter = 0; let audioBitrate = 0; let available = Infinity;
        for (const stats of statsByPeer.values()) {
            rtt = Math.max(rtt, stats.rtt);
            loss = Math.max(loss, stats.loss);
            jitter = Math.max(jitter, stats.jitter);
            audioBitrate = Math.max(audioBitrate, stats.audioBitrate);
            if (stats.available) available = Math.min(available, stats.available);
        }
        const state = getState();
        let connection = state.joined && state.role === 'host' ? 'connected' : 'connecting';
        if (peers.size > 0) {
            const states = [...peers.values()].map((peer) => peer.pc.connectionState);
            connection = states.some((state) => state === 'connected') ? 'connected'
                : states.some((state) => state === 'connecting' || state === 'new') ? 'connecting' : 'reconnecting';
        }
        if (state.connection === 'reconnecting' || [...peers.values()].some(peer => peer.recovery.recovering)) connection = 'reconnecting';
        return {
            peers: peers.size,
            rttMs: Math.round(rtt * 1000),
            lossPct: Number((loss * 100).toFixed(1)),
            jitterMs: Math.round(jitter * 1000),
            audioBitrateKbps: Math.round(audioBitrate / 1000),
            availableKbps: Number.isFinite(available) ? Math.round(available / 1000) : null,
            bufferMs,
            connection,
            preset: presetLabel(settings().preset),
            updatedAt: Date.now(),
        };
    }

    // getStats is bounded per tick regardless of audience size: the host always
    // samples its speaker peers and rotates through at most 6 listener peers.
    let statsRotation = 0;
    function pickStatsPeers() {
        const state = getState?.();
        const all = [...peers.values()].filter((peer) => !peer.closed && !peer.statsBusy);
        const priority = [];
        const rest = [];
        for (const peer of all) {
            const entry = state?.rosterMap?.get(peer.id);
            if (state?.role === 'host' && entry?.role === 'listener') rest.push(peer);
            else priority.push(peer);
        }
        const slice = [];
        if (rest.length) {
            const count = Math.min(6, rest.length);
            for (let i = 0; i < count; i += 1) slice.push(rest[(statsRotation + i) % rest.length]);
            statsRotation = (statsRotation + count) % rest.length;
        }
        return [...priority.slice(0, 8), ...slice];
    }

    function startStats() {
        if (statsTimer) return;
        statsTimer = setInterval(() => {
            if (destroyed) return;
            try {
                if (!peers.size) { onStats(summarizeStats()); return; }
                for (const peer of pickStatsPeers()) {
                    void collectPeerStats(peer).catch(() => {});
                }
                onStats(summarizeStats());
            } catch (_) {
                // A single bad stats tick must never break the interval.
            }
        }, 1000);
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        clearInterval(statsTimer);
        statsTimer = null;
        for (const timer of speakingTimers.values()) clearTimeout(timer?.timer || timer);
        speakingTimers.clear();
        closeAllPeers();
        playback.destroy();
        stopShare({ notify: false });
        capture.destroy();
        statsByPeer.clear();
    }

    return {
        capture, hasEnabled: capture.active,
        startShare, stopShare,
        syncPeers, handleSignal,
        setVolume, setPersonVolume, setOutput: playback.setOutput, reconnect, setBufferMs, resumePlayback, applyPreset, startStats,
        localTracks: (kind) => tracksOf(localStream, kind),
        getLocalStream: () => localStream,
        getShareStream: () => shareStream,
        getStats: summarizeStats,
        destroy,
    };
}
