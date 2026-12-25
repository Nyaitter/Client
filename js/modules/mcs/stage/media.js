// Stage media layer: local capture, host-relay mesh peers, remote audio sinks,
// screen sharing, quality preset tuning and connection statistics.
// The mesh topology matches the existing server signaling: every listener and
// speaker connects to the host only; the host relays tracks between peers.

import {
    getAudioCaptureConstraints, getVideoCaptureConstraints, tuneOpusSdp,
    applyJitterBufferTarget, preferAudioCodecs, preferVideoCodecs,
} from '../call/rtc.js';
import { stagePresetParams, presetLabel, volumeToGain } from './settings.js';

const SPEAKING_ON = 0.04;
const SPEAKING_OFF = 0.02;
const SPEAKING_HOLD_MS = 1200;
const MAX_ICE_RESTARTS = 4;

const rtcSupported = () => typeof globalThis.RTCPeerConnection === 'function';
const captureSupported = () => typeof navigator?.mediaDevices?.getUserMedia === 'function';

function tracksOf(stream, kind) {
    return (stream?.getTracks?.() || []).filter((track) => !kind || track.kind === kind);
}

export function createStageMedia({
    transport,
    getState,
    getSettings,
    ice = {},
    audioSink = null,
    onLocalStream = () => {},
    onLocalChange = () => {},
    onRemoteStream = () => {},
    onRemoteStreamEnd = () => {},
    onStats = () => {},
    onSpeaking = () => {},
    onPlaybackBlocked = () => {},
    onError = () => {},
} = {}) {
    let localStream = typeof globalThis.MediaStream === 'function' ? new MediaStream() : null;
    let shareStream = null;
    let destroyed = false;
    let statsTimer = null;
    let speakingTimers = new Map();
    const peers = new Map();      // peerId -> peer record
    const remotes = new Map();    // `${userId}:${streamId}` -> { userId, streamId, stream, screen }
    const audioSinks = new Map(); // `${userId}:${streamId}` -> { el, userId, streamId }
    const statsByPeer = new Map();
    let bufferMs = 140;
    let volume = 1;

    const settings = () => {
        const s = getSettings?.() || {};
        return { preset: s.preset || 'auto', audioMode: s.audioMode || 'voice', volume: s.volume ?? 100, buffer: s.buffer ?? 50 };
    };

    const emitError = (error) => {
        if (!error || destroyed) return;
        onError(error.message || String(error));
    };

    const presetParams = () => stagePresetParams(settings().preset, { audioMode: settings().audioMode });

    function tuneSender(sender) {
        const track = sender?.track;
        if (!track || typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') return;
        try {
            const params = sender.getParameters();
            if (!Array.isArray(params.encodings) || !params.encodings.length) params.encodings = [{}];
            const encoding = params.encodings[0];
            const profile = presetParams();
            if (track.kind === 'audio') {
                encoding.maxBitrate = profile.audioBitrate;
                encoding.networkPriority = 'high';
                encoding.priority = 'high';
            } else {
                const screen = track.contentHint === 'detail' || track.contentHint === 'text';
                encoding.maxBitrate = screen ? profile.screenBitrate : profile.videoBitrate;
                encoding.maxFramerate = screen ? profile.screenFramerate : profile.framerate;
                encoding.networkPriority = 'high';
                encoding.priority = 'high';
                params.degradationPreference = screen ? profile.screenDegradationPreference : profile.degradationPreference;
            }
            const result = sender.setParameters(params);
            if (result && typeof result.catch === 'function') result.catch(() => {});
        } catch (_) {}
    }

    function tuneAllSenders() {
        for (const peer of peers.values()) {
            if (peer.closed || !peer.pc) continue;
            for (const sender of peer.pc.getSenders?.() || []) tuneSender(sender);
        }
    }

    function applyReceiverBuffer(receiver) {
        applyJitterBufferTarget(receiver, bufferMs);
    }

    function ensureAudioSink(stream, userId, streamId) {
        const key = `${userId}:${streamId}`;
        if (audioSinks.has(key)) return audioSinks.get(key);
        const audioTracks = tracksOf(stream, 'audio');
        if (!audioTracks.length) return null;
        const el = document.createElement('audio');
        el.autoplay = true;
        el.playsInline = true;
        el.dataset.stageRemoteAudio = key;
        el.srcObject = new globalThis.MediaStream(audioTracks);
        el.volume = volume;
        (audioSink || document.body).append(el);
        const record = { el, userId, streamId };
        audioSinks.set(key, record);
        try {
            const played = el.play();
            if (played && typeof played.catch === 'function') played.catch(() => onPlaybackBlocked());
        } catch (_) { onPlaybackBlocked(); }
        return record;
    }

    function removeAudioSink(key) {
        const record = audioSinks.get(key);
        if (!record) return;
        try { record.el.pause(); record.el.srcObject = null; } catch (_) {}
        record.el.remove();
        audioSinks.delete(key);
    }

    function classifyScreen(userId, streamId) {
        const state = getState?.();
        return Boolean(state?.screens?.[String(userId)]?.streamId && String(state.screens[String(userId)].streamId) === String(streamId));
    }

    function handleTrack(peerId, event) {
        const state = getState?.();
        if (!state || destroyed || !event?.track) return;
        const userId = String(peerId);
        const stream = (Array.isArray(event.streams) && event.streams[0]) || new globalThis.MediaStream([event.track]);
        const streamId = stream.id;
        const screen = classifyScreen(userId, streamId);
        if (state.role === 'host') {
            // The host only relays speakers' media, never listener uploads.
            const entry = state.rosterMap?.get(userId);
            if (!entry || entry.role === 'listener') return;
        }
        if (event.track.kind === 'audio' && event.receiver) applyReceiverBuffer(event.receiver);
        const key = `${userId}:${streamId}`;
        let remote = remotes.get(key);
        if (!remote) {
            remote = { userId, streamId, stream, screen, cleanups: [] };
            remotes.set(key, remote);
            ensureAudioSink(stream, userId, streamId);
            onRemoteStream({ userId, stream, streamId, screen });
        }
        if (state.role === 'host') {
            // Relay to every other peer (host-originated tracks go through the publisher path).
            for (const target of peers.values()) {
                if (target.id === userId || target.closed || !target.pc) continue;
                if (!target.pc.getSenders().some((sender) => sender.track === event.track)) {
                    try { target.pc.addTrack(event.track, stream); } catch (_) {}
                }
            }
        }
        const track = event.track;
        const onEnded = () => {
            for (const target of peers.values()) {
                if (target.closed || !target.pc) continue;
                const sender = target.pc.getSenders().find((item) => item.track === track);
                if (sender) { try { target.pc.removeTrack(sender); } catch (_) {} }
            }
            removeRemote(key);
        };
        track.addEventListener('ended', onEnded, { once: true });
        remote.cleanups.push(() => { try { track.removeEventListener('ended', onEnded); } catch (_) {} });
    }

    function removeRemote(key) {
        const remote = remotes.get(key);
        if (!remote) return;
        remotes.delete(key);
        for (const cleanup of remote.cleanups || []) { try { cleanup(); } catch (_) {} }
        removeAudioSink(key);
        onRemoteStreamEnd({ userId: remote.userId, streamId: remote.streamId, screen: remote.screen });
    }

    function closePeer(peerId) {
        const peer = peers.get(peerId);
        if (!peer) return;
        peer.closed = true;
        clearTimeout(peer.restartTimer);
        peer.restartTimer = null;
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
        for (const [key, remote] of [...remotes.entries()]) if (remote.userId === String(peerId)) removeRemote(key);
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
            polite: String(state.selfId).localeCompare(id) > 0, candidates: [], iceRestarts: 0, closed: false, restartTimer: null,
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
        pc.ontrack = (event) => handleTrack(id, event);

        const clearRestart = () => { if (peer.restartTimer) { clearTimeout(peer.restartTimer); peer.restartTimer = null; } };
        const scheduleRestart = (reason) => {
            if (peer.closed || destroyed || typeof pc.restartIce !== 'function' || peer.iceRestarts >= MAX_ICE_RESTARTS || peer.restartTimer) return;
            peer.restartTimer = setTimeout(() => {
                peer.restartTimer = null;
                if (peer.closed || destroyed || !['failed', 'disconnected'].includes(pc.iceConnectionState)) return;
                peer.iceRestarts += 1;
                try { pc.restartIce(); } catch (_) {}
                if (peer.iceRestarts < MAX_ICE_RESTARTS) scheduleRestart(reason);
            }, reason === 'failed' ? 1200 : 3000);
        };
        pc.onconnectionstatechange = () => {
            if (peer.closed) return;
            if (pc.connectionState === 'connected') { peer.iceRestarts = 0; clearRestart(); tuneAllSenders(); }
            else if (pc.connectionState === 'failed') scheduleRestart('failed');
            else if (pc.connectionState === 'disconnected') scheduleRestart('disconnected');
        };
        pc.oniceconnectionstatechange = () => {
            if (peer.closed) return;
            if (['connected', 'completed'].includes(pc.iceConnectionState)) { peer.iceRestarts = 0; clearRestart(); }
            else if (pc.iceConnectionState === 'failed') scheduleRestart('failed');
            else if (pc.iceConnectionState === 'disconnected') scheduleRestart('disconnected');
        };

        // 最初の offer を作る側だけが音声・映像の受け口を先に用意する。
        // 待つ側が先に作ると、受け取った offer の m-line が別のトランスシーバーに
        // 割り当てられ、m-line が重複する。
        if (!peer.polite) prepareReceiveTransceivers(peer);

        const publisher = state.role !== 'listener' && state.role !== 'requested';
        if (publisher) {
            for (const track of tracksOf(localStream)) {
                try { pc.addTrack(track, localStream); } catch (_) {}
            }
            for (const track of tracksOf(shareStream)) {
                try { pc.addTrack(track, shareStream); } catch (_) {}
            }
        }
        if (state.role === 'host') {
            for (const remote of remotes.values()) {
                if (remote.userId === id) continue;
                for (const track of tracksOf(remote.stream)) {
                    if (!pc.getSenders().some((sender) => sender.track === track)) {
                        try { pc.addTrack(track, remote.stream); } catch (_) {}
                    }
                }
            }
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
        tuneAllSenders();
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
            tuneAllSenders();
            transport.sendSignal(peer.id, { description: peer.pc.localDescription.toJSON() });
        } finally { peer.makingOffer = false; }
    }

    async function applyDescription(peer, description) {
        const { pc } = peer;
        if (peer.closed || destroyed) return;
        const ready = !peer.makingOffer && (pc.signalingState === 'stable' || peer.settingAnswer);
        const collision = description.type === 'offer' && !ready;
        peer.ignoreOffer = !peer.polite && collision;
        if (peer.ignoreOffer) return;
        peer.settingAnswer = description.type === 'answer';
        try {
            await pc.setRemoteDescription(description);
            if (description.type === 'offer') peer.negotiationRequested = false;
            for (const queued of peer.candidates.splice(0)) { try { await pc.addIceCandidate(queued); } catch (_) {} }
        } finally {
            peer.settingAnswer = false;
        }
        if (description.type !== 'offer' || peer.closed || destroyed) return;
        const answer = await pc.createAnswer();
        if (peer.closed || destroyed) return;
        const tuned = { type: answer.type, sdp: tuneOpusSdp(answer.sdp, settings().preset, settings().audioMode) };
        await pc.setLocalDescription(tuned);
        if (peer.closed || destroyed) return;
        tuneAllSenders();
        transport.sendSignal(peer.id, { description: pc.localDescription.toJSON() });
    }

    // 接続相手が作り直され、こちらの方が m-line の多い古い接続を持っていると
    // setRemoteDescription が m-line 順序の不一致で失敗する。その場合は自分側も
    // 接続を作り直して offer を適用し直す。
    async function processSignal(peer, event) {
        const payload = event?.data && typeof event.data === 'object' ? event.data : {};
        const { description, candidate } = payload;
        const state = getState?.();
        if (!state?.joined || destroyed) return;
        if (description) {
            try {
                await applyDescription(peer, description);
            } catch (error) {
                if (destroyed) return;
                console.warn('[stage] remote description did not fit, rebuilding connection:', error?.message || error);
                const carried = peer.candidates.splice(0);
                closePeer(peer.id);
                const rebuilt = createPeer(peer.id);
                if (!rebuilt) throw error;
                rebuilt.candidates.push(...carried);
                if (description.type === 'offer') await runPeerTask(rebuilt, () => applyDescription(rebuilt, description));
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
        for (const target of targets) createPeer(target);
    }

    function rebuildPeers() {
        closeAllPeers();
        syncPeers();
    }

    function addLocalTracksToPeers() {
        for (const peer of peers.values()) {
            if (peer.closed) continue;
            for (const track of tracksOf(localStream)) {
                if (!peer.pc.getSenders().some((sender) => sender.track === track)) {
                    try { peer.pc.addTrack(track, localStream); } catch (_) {}
                }
            }
        }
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

    async function startCapture({ audio = true, video = false, audioDeviceId = '', videoDeviceId = '' } = {}) {
        if (!captureSupported()) throw new Error('この端末ではマイク・カメラを使用できません');
        if (destroyed) return localStream;
        if (!localStream) localStream = new globalThis.MediaStream();
        const s = settings();
        const profile = presetParams();
        const q = profile.q;
        const existingAudio = tracksOf(localStream, 'audio').length > 0;
        const existingVideo = tracksOf(localStream, 'video').length > 0;
        const wantAudio = audio && !existingAudio;
        const wantVideo = video && !existingVideo;
        if (!wantAudio && !wantVideo) return localStream;
        const constraints = {};
        if (wantAudio) constraints.audio = getAudioCaptureConstraints(audioDeviceId, s.audioMode);
        if (wantVideo) constraints.video = getVideoCaptureConstraints(videoDeviceId, q);
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (destroyed) { stream.getTracks().forEach((track) => track.stop()); return localStream; }
        for (const track of stream.getTracks()) {
            if (track.kind === 'audio') track.contentHint = s.audioMode === 'music' ? 'music' : 'speech';
            else track.contentHint = 'motion';
            localStream.addTrack(track);
        }
        addLocalTracksToPeers();
        onLocalStream(localStream);
        onLocalChange({ audio: tracksOf(localStream, 'audio').length > 0, video: tracksOf(localStream, 'video').length > 0 });
        return localStream;
    }

    function stopCapture(kind) {
        const tracks = tracksOf(localStream, kind);
        if (!tracks.length) return;
        removeLocalTracksFromPeers((track) => track.kind === kind);
        for (const track of tracks) { track.stop(); localStream.removeTrack(track); }
        onLocalChange({ audio: tracksOf(localStream, 'audio').length > 0, video: tracksOf(localStream, 'video').length > 0 });
    }

    function setTrackEnabled(kind, enabled) {
        for (const track of tracksOf(localStream, kind)) track.enabled = Boolean(enabled);
    }

    function hasEnabled(kind) {
        return tracksOf(localStream, kind).some((track) => track.readyState === 'live' && track.enabled);
    }

    async function startShare() {
        if (shareStream) return shareStream;
        if (destroyed) throw new Error('stage media was destroyed');
        if (!navigator?.mediaDevices?.getDisplayMedia) throw new Error('この端末では画面共有を使用できません');
        const profile = presetParams();
        const stream = await navigator.mediaDevices.getDisplayMedia({
            video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { ideal: Math.min(30, profile.screenFramerate), max: 30 } },
            audio: false,
        });
        if (destroyed || shareStream) {
            stream.getTracks().forEach((item) => item.stop());
            return shareStream || stream;
        }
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
        if (!shareStream) return;
        const stream = shareStream;
        shareStream = null;
        if (notify) {
            try { transport.setScreen(false, stream.id); } catch (_) {}
        }
        removeLocalTracksFromPeers((track) => stream.getTracks().includes(track));
        for (const track of stream.getTracks()) { track.onended = null; track.stop(); }
    }

    function setVolume(nextVolume) {
        volume = volumeToGain(nextVolume);
        for (const record of audioSinks.values()) record.el.volume = volume;
    }

    function setBufferMs(ms) {
        const value = Math.max(20, Math.min(260, Math.round(Number(ms) || 140)));
        bufferMs = value;
        for (const peer of peers.values()) {
            for (const receiver of peer.pc.getReceivers?.() || []) applyReceiverBuffer(receiver);
        }
    }

    async function resumePlayback() {
        for (const record of audioSinks.values()) {
            try { await record.el.play(); } catch (_) {}
        }
    }

    function applyPreset() {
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
            const stats = { rtt: 0, loss: 0, jitter: 0, audioLevel: 0, audioBitrate: 0, outBitrate: 0, available: null };
            let inboundAudio = null;
            let remoteInbound = null;
            let pair = null;
            report.forEach((entry) => {
                if (entry.type === 'inbound-rtp' && entry.kind === 'audio') inboundAudio = entry;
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
            noteSpeaking(peer.id, stats.audioLevel);
            const aggregate = summarizeStats();
            onStats(aggregate);
        } catch (_) {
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
        let connection = 'idle';
        if (peers.size > 0) {
            const states = [...peers.values()].map((peer) => peer.pc.connectionState);
            connection = states.some((state) => state === 'connected') ? 'connected'
                : states.some((state) => state === 'connecting' || state === 'new') ? 'connecting' : 'reconnecting';
        }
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
        for (const key of [...remotes.keys()]) removeRemote(key);
        for (const key of [...audioSinks.keys()]) removeAudioSink(key);
        stopShare({ notify: false });
        for (const track of tracksOf(localStream)) { try { track.stop(); } catch (_) {} }
        localStream = typeof globalThis.MediaStream === 'function' ? new MediaStream() : null;
        statsByPeer.clear();
    }

    return {
        startCapture, stopCapture, setTrackEnabled, hasEnabled,
        startShare, stopShare,
        syncPeers, rebuildPeers, handleSignal,
        setVolume, setBufferMs, resumePlayback, applyPreset, startStats,
        localTracks: (kind) => tracksOf(localStream, kind),
        getLocalStream: () => localStream,
        getShareStream: () => shareStream,
        getStats: summarizeStats,
        destroy,
    };
}
