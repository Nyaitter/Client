// Adaptive WebRTC audio engine: Opus SDP tuning, dynamic bitrate/jitter buffer, and active speaker detection.

export const AUDIO_PROFILES = {
    low: {
        id: 'low',
        audioBitrate: 28000,
        videoBitrate: 450000,
        screenBitrate: 900000,
        framerate: 20,
        stereo: false,
        dtx: true,
        fec: true,
        ptime: 20,
        minptime: 10,
        baseJitterMs: 140,
        labelKey: 'callview.quality_low',
        badge: '省帯域',
    },
    middle: {
        id: 'middle',
        audioBitrate: 64000,
        videoBitrate: 1400000,
        screenBitrate: 2200000,
        framerate: 30,
        stereo: false,
        dtx: false,
        fec: true,
        ptime: 20,
        minptime: 10,
        baseJitterMs: 70,
        labelKey: 'callview.quality_middle',
        badge: '標準',
    },
    high: {
        id: 'high',
        audioBitrate: 128000,
        videoBitrate: 2800000,
        screenBitrate: 3800000,
        framerate: 30,
        stereo: false,
        dtx: false,
        fec: true,
        ptime: 20,
        minptime: 10,
        baseJitterMs: 45,
        labelKey: 'callview.quality_high',
        badge: '高音質',
    },
    studio: {
        id: 'studio',
        audioBitrate: 192000,
        videoBitrate: 3500000,
        screenBitrate: 4500000,
        framerate: 30,
        stereo: true,
        dtx: false,
        fec: true,
        ptime: 20,
        minptime: 10,
        baseJitterMs: 40,
        labelKey: 'callview.quality_high',
        badge: 'スタジオ',
    },
};

export const AUDIO_MODES = {
    voice: {
        id: 'voice',
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: 48000,
        contentHint: 'speech',
    },
    music: {
        id: 'music',
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 2,
        sampleRate: 48000,
        contentHint: 'music',
    },
};

export const QUALITY_TIERS_ORDERED = ['low', 'middle', 'high', 'studio'];

export function getAudioProfile(id) {
    return AUDIO_PROFILES[id] || AUDIO_PROFILES.middle;
}

export function getAudioCaptureConstraints(deviceId = '', audioMode = 'voice') {
    const mode = AUDIO_MODES[audioMode] || AUDIO_MODES.voice;
    return {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        echoCancellation: mode.echoCancellation,
        noiseSuppression: mode.noiseSuppression,
        autoGainControl: mode.autoGainControl,
        channelCount: { ideal: mode.channelCount },
        sampleRate: { ideal: mode.sampleRate },
        sampleSize: { ideal: 16 },
    };
}

export function getVideoCaptureConstraints(deviceId = '') {
    return {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 30, max: 30 },
    };
}

/**
 * Tunes Opus fmtp parameters in an SDP string for quality + packet-loss resilience.
 * Safe no-op if Opus is absent.
 */
export function tuneOpusSdp(sdp, profileId = 'middle', audioMode = 'voice') {
    if (!sdp || typeof sdp !== 'string') return sdp;
    const profile = getAudioProfile(profileId);
    const useStereo = profile.stereo || audioMode === 'music';
    const lines = sdp.split(/\r\n/);
    const opusPayloads = new Set();

    for (const line of lines) {
        const match = /^a=rtpmap:(\d+)\s+opus\/48000(?:\/\d+)?$/i.exec(line);
        if (match) opusPayloads.add(match[1]);
    }
    if (!opusPayloads.size) return sdp;

    const desired = {
        minptime: String(profile.minptime ?? 10),
        ptime: String(profile.ptime ?? 20),
        useinbandfec: profile.fec ? '1' : '0',
        usedtx: profile.dtx && !useStereo ? '1' : '0',
        maxaveragebitrate: String(profile.audioBitrate),
        maxplaybackrate: '48000',
        cbr: '0',
        stereo: useStereo ? '1' : '0',
        'sprop-stereo': useStereo ? '1' : '0',
    };

    const mergeFmtp = (existingParams) => {
        const map = new Map();
        for (const part of existingParams.split(';')) {
            const trimmed = part.trim();
            if (!trimmed) continue;
            const eq = trimmed.indexOf('=');
            if (eq === -1) map.set(trimmed, null);
            else map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
        }
        for (const [k, v] of Object.entries(desired)) {
            if (k === 'ptime') continue; // ptime is a separate SDP attribute
            map.set(k, v);
        }
        return [...map.entries()].map(([k, v]) => (v === null ? k : `${k}=${v}`)).join(';');
    };

    const seenFmtp = new Set();
    const out = [];
    for (const line of lines) {
        const fmtpMatch = /^a=fmtp:(\d+)\s+(.*)$/i.exec(line);
        if (fmtpMatch && opusPayloads.has(fmtpMatch[1])) {
            seenFmtp.add(fmtpMatch[1]);
            out.push(`a=fmtp:${fmtpMatch[1]} ${mergeFmtp(fmtpMatch[2])}`);
            continue;
        }
        out.push(line);
        const rtpmapMatch = /^a=rtpmap:(\d+)\s+opus\/48000(?:\/\d+)?$/i.exec(line);
        if (rtpmapMatch && !lines.some((l) => l.startsWith(`a=fmtp:${rtpmapMatch[1]} `))) {
            seenFmtp.add(rtpmapMatch[1]);
            out.push(`a=fmtp:${rtpmapMatch[1]} ${mergeFmtp('')}`);
        }
    }
    return out.join('\r\n');
}

export function applyJitterBufferTarget(receiver, targetMs = 70) {
    if (!receiver) return;
    const clampedMs = Math.max(30, Math.min(260, Math.round(targetMs)));
    if ('jitterBufferTarget' in receiver) {
        try { receiver.jitterBufferTarget = clampedMs; } catch (_) {}
    }
    if ('playoutDelayHint' in receiver) {
        try { receiver.playoutDelayHint = Number((clampedMs / 1000).toFixed(3)); } catch (_) {}
    }
}

export function computeAdaptiveJitterMs(rttSec = 0, loss = 0, jitterSec = 0, baseMs = 60) {
    // 3x measured jitter + loss penalty, floored at baseMs and capped at 240ms.
    const jitterTerm = Math.max(0, jitterSec * 1000 * 3);
    const lossTerm = loss >= 0.08 ? 80 : loss >= 0.04 ? 45 : loss >= 0.015 ? 20 : 0;
    const rttTerm = rttSec >= 0.35 ? 35 : rttSec >= 0.2 ? 15 : 0;
    return Math.max(baseMs, Math.min(240, Math.round(baseMs * 0.6 + jitterTerm + lossTerm + rttTerm)));
}

/**
 * Smoothly selects optimal quality tier with hysteresis:
 * drops quickly on congestion, climbs slowly when network stays clean.
 */
export function createAdaptiveQualityController({ onChange } = {}) {
    let emaRtt = 0;
    let emaLoss = 0;
    let emaJitter = 0;
    let availableBitrate = Infinity;
    let currentTier = 'high';
    let lastUpgradeAt = Date.now();
    let stableSamples = 0;
    let initialized = false;

    const reset = () => {
        emaRtt = 0;
        emaLoss = 0;
        emaJitter = 0;
        availableBitrate = Infinity;
        currentTier = 'high';
        lastUpgradeAt = Date.now();
        stableSamples = 0;
        initialized = false;
    };

    const pickTargetTier = (audioMode = 'voice', manualLevel = 'auto') => {
        if (manualLevel !== 'auto' && AUDIO_PROFILES[manualLevel]) return manualLevel;
        const maxTier = audioMode === 'music' ? 'studio' : 'high';
        const congested = emaLoss >= 0.06 || emaRtt >= 0.42 || emaJitter >= 0.05 || availableBitrate < 120000;
        const moderate = emaLoss >= 0.025 || emaRtt >= 0.24 || emaJitter >= 0.03 || availableBitrate < 320000;
        const veryClean = emaLoss < 0.008 && emaRtt < 0.12 && emaJitter < 0.018 && availableBitrate > 600000;
        if (congested) return 'low';
        if (moderate) return 'middle';
        if (veryClean) return maxTier;
        return audioMode === 'music' ? 'high' : 'middle';
    };

    const update = (sample = {}, { audioMode = 'voice', manualLevel = 'auto' } = {}) => {
        const rtt = Number.isFinite(sample.rtt) ? Math.max(0, sample.rtt) : 0;
        const loss = Number.isFinite(sample.loss) ? Math.max(0, Math.min(1, sample.loss)) : 0;
        const jitter = Number.isFinite(sample.jitter) ? Math.max(0, sample.jitter) : 0;
        const avail = Number.isFinite(sample.availableOutgoingBitrate) ? sample.availableOutgoingBitrate : Infinity;

        if (!initialized) {
            emaRtt = rtt;
            emaLoss = loss;
            emaJitter = jitter;
            availableBitrate = avail;
            initialized = true;
        } else {
            const alpha = loss > emaLoss || rtt > emaRtt ? 0.5 : 0.25;
            emaRtt = emaRtt * (1 - alpha) + rtt * alpha;
            emaLoss = emaLoss * (1 - alpha) + loss * alpha;
            emaJitter = emaJitter * (1 - alpha) + jitter * alpha;
            availableBitrate = avail;
        }

        const previous = currentTier;
        const prevIdx = QUALITY_TIERS_ORDERED.indexOf(previous);
        let nextTier = pickTargetTier(audioMode, manualLevel);
        const nextIdx = QUALITY_TIERS_ORDERED.indexOf(nextTier);

        if (manualLevel === 'auto') {
            if (nextIdx > prevIdx) {
                stableSamples += 1;
                if (stableSamples < 3 || Date.now() - lastUpgradeAt < 6000) {
                    nextTier = previous;
                } else {
                    lastUpgradeAt = Date.now();
                    stableSamples = 0;
                    // Step up gradually one tier at a time.
                    nextTier = QUALITY_TIERS_ORDERED[Math.min(nextIdx, prevIdx + 1)];
                }
            } else if (nextIdx < prevIdx) {
                stableSamples = 0;
            } else {
                stableSamples = Math.min(stableSamples + 1, 10);
            }
        }

        currentTier = nextTier;
        const profile = getAudioProfile(currentTier);
        const jitterMs = computeAdaptiveJitterMs(emaRtt, emaLoss, emaJitter, profile.baseJitterMs);
        const snapshot = {
            tier: currentTier,
            badge: profile.badge,
            auto: manualLevel === 'auto',
            audioBitrate: profile.audioBitrate,
            audioBitrateKbps: Math.round(profile.audioBitrate / 1000),
            jitterBufferMs: jitterMs,
            rttMs: Math.round(emaRtt * 1000),
            lossPct: Number((emaLoss * 100).toFixed(1)),
            jitterMs: Math.round(emaJitter * 1000),
        };
        if (currentTier !== previous) onChange?.(snapshot);
        return snapshot;
    };

    const getTier = () => currentTier;
    return { update, getTier, reset };
}

/**
 * Lightweight local microphone level meter (returns cleanup function).
 */
export function createMicLevelMonitor(stream, onLevel) {
    if (!stream || typeof onLevel !== 'function') return () => {};
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return () => {};
    let ctx;
    let rafId = null;
    let stopped = false;
    try {
        ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.65;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        let lastEmit = 0;
        const tick = (now) => {
            if (stopped) return;
            if (now - lastEmit >= 75) {
                lastEmit = now;
                analyser.getByteFrequencyData(data);
                let sum = 0;
                for (let i = 0; i < data.length; i++) sum += data[i];
                const avg = sum / (data.length * 255);
                onLevel(Math.min(1, avg * 2.2));
            }
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
    } catch (_) {
        return () => {};
    }
    return () => {
        stopped = true;
        if (rafId !== null) cancelAnimationFrame(rafId);
        try { ctx?.close(); } catch (_) {}
    };
}
