// RTC tuning: Opus SDP (a=ptime, in-band FEC, RED), codec preferences and jitter buffer hints.

import { normalizeQualityMode, buildQualityParams, clamp01 } from './quality.js';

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

export function getVideoCaptureConstraints(deviceId = '', quality = 0.5) {
    const params = buildQualityParams(quality);
    const height = params.videoHeight;
    const width = Math.round(height * 16 / 9 / 2) * 2;
    return {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        width: { ideal: width, max: Math.max(1920, width) },
        height: { ideal: height, max: Math.max(1080, height) },
        frameRate: { ideal: Math.min(30, params.framerate), max: params.framerate },
    };
}

function audioSectionOf(lines) {
    const start = lines.findIndex((line) => line.startsWith('m=audio'));
    if (start === -1) return null;
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
        if (lines[i].startsWith('m=')) { end = i; break; }
    }
    return { start, end };
}

function resolveParams(quality, audioMode) {
    if (quality && typeof quality === 'object') {
        if (typeof quality.audioBitrate === 'number' && typeof quality.ptime === 'number') return quality;
        return buildQualityParams(typeof quality.q === 'number' ? quality.q : 0.5, { audioMode });
    }
    if (typeof quality === 'number' && Number.isFinite(quality)) return buildQualityParams(clamp01(quality), { audioMode });
    const mode = normalizeQualityMode(quality);
    return buildQualityParams(mode === 'fast' ? 0 : mode === 'super' ? 1 : 0.5, { audioMode });
}

/**
 * Puts the RED payload type ahead of the primary audio codec when the SDP offers it.
 */
export function enableRedInSdp(sdp) {
    if (!sdp || typeof sdp !== 'string') return sdp;
    const lines = sdp.split(/\r\n/);
    const section = audioSectionOf(lines);
    if (!section) return sdp;
    let redPayload = null;
    for (let i = section.start; i < section.end; i++) {
        const match = /^a=rtpmap:(\d+)\s+red\/48000(?:\/\d+)?$/i.exec(lines[i]);
        if (match) { redPayload = match[1]; break; }
    }
    if (!redPayload) return sdp;
    const parts = lines[section.start].split(' ');
    const payloads = parts.slice(3);
    if (payloads[0] === redPayload) return sdp;
    lines[section.start] = `${parts[0]} ${parts[1]} ${parts[2]} ${[redPayload, ...payloads.filter((item) => item !== redPayload)].join(' ')}`;
    return lines.join('\r\n');
}

/**
 * Rewrites Opus fmtp parameters and inserts an explicit a=ptime line in the audio section.
 * Accepts a mode ('fast' | 'auto' | 'super'), a q number or a params object.
 */
export function tuneOpusSdp(sdp, quality = 'auto', audioMode = 'voice') {
    if (!sdp || typeof sdp !== 'string') return sdp;
    const params = resolveParams(quality, audioMode);
    const useStereo = Boolean(params.stereo) || audioMode === 'music';
    const lines = sdp.split(/\r\n/);
    const section = audioSectionOf(lines);
    if (!section) return sdp;
    const opusPayloads = new Set();
    for (let i = section.start; i < section.end; i++) {
        const match = /^a=rtpmap:(\d+)\s+opus\/48000(?:\/\d+)?$/i.exec(lines[i]);
        if (match) opusPayloads.add(match[1]);
    }
    if (!opusPayloads.size) return sdp;

    const desired = {
        minptime: String(params.minptime ?? 10),
        useinbandfec: params.fec === false ? '0' : '1',
        usedtx: params.dtx && !useStereo ? '1' : '0',
        maxaveragebitrate: String(params.audioBitrate),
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
        map.delete('ptime');
        for (const [k, v] of Object.entries(desired)) map.set(k, v);
        return [...map.entries()].map(([k, v]) => (v === null ? k : `${k}=${v}`)).join(';');
    };

    const out = [];
    let ptimeLineIndex = -1;
    let ptimeInsertIndex = -1;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (i >= section.start && i < section.end) {
            const fmtpMatch = /^a=fmtp:(\d+)\s+(.*)$/i.exec(line);
            if (fmtpMatch && opusPayloads.has(fmtpMatch[1])) {
                out.push(`a=fmtp:${fmtpMatch[1]} ${mergeFmtp(fmtpMatch[2])}`);
                ptimeInsertIndex = out.length;
                continue;
            }
            if (/^a=ptime:/i.test(line)) { if (ptimeLineIndex === -1) { ptimeLineIndex = out.length; out.push(''); } continue; }
            out.push(line);
            const rtpmapMatch = /^a=rtpmap:(\d+)\s+opus\/48000(?:\/\d+)?$/i.exec(line);
            if (rtpmapMatch) {
                if (ptimeInsertIndex === -1) ptimeInsertIndex = out.length;
                if (!lines.some((l) => l.startsWith(`a=fmtp:${rtpmapMatch[1]} `))) {
                    out.push(`a=fmtp:${rtpmapMatch[1]} ${mergeFmtp('')}`);
                    ptimeInsertIndex = out.length;
                }
            }
            continue;
        }
        out.push(line);
    }
    const ptimeLine = `a=ptime:${params.ptime ?? 20}`;
    if (ptimeLineIndex !== -1) {
        out[ptimeLineIndex] = ptimeLine;
    } else if (ptimeInsertIndex !== -1) {
        out.splice(ptimeInsertIndex, 0, ptimeLine);
    }
    let tuned = out.join('\r\n');
    if (params.red) tuned = enableRedInSdp(tuned);
    return tuned;
}

export function applyJitterBufferTarget(receiver, targetMs = 70) {
    if (!receiver) return;
    const clampedMs = Math.max(20, Math.min(260, Math.round(targetMs)));
    if ('jitterBufferTarget' in receiver) {
        try { receiver.jitterBufferTarget = clampedMs; } catch (_) {}
    }
    if ('playoutDelayHint' in receiver) {
        try { receiver.playoutDelayHint = Number((clampedMs / 1000).toFixed(3)); } catch (_) {}
    }
}

/**
 * Orders audio codecs so Opus is preferred (RED next when offered). No-op when unsupported.
 */
export function preferAudioCodecs(transceiver, { red = true } = {}) {
    if (!transceiver || typeof transceiver.setCodecPreferences !== 'function') return false;
    try {
        const caps = globalThis.RTCRtpSender?.getCapabilities?.('audio');
        if (!caps?.codecs?.length) return false;
        const rank = (codec) => {
            const mime = String(codec.mimeType || '').toLowerCase();
            if (mime === 'audio/opus') return 0;
            if (mime === 'audio/red') return red ? 1 : 4;
            if (mime === 'audio/pcmu' || mime === 'audio/pcma') return 2;
            if (mime === 'audio/cn' || mime === 'audio/telephone-event') return 3;
            return 3;
        };
        transceiver.setCodecPreferences([...caps.codecs].sort((a, b) => rank(a) - rank(b)));
        return true;
    } catch (_) {
        return false;
    }
}

/**
 * Orders video codecs AV1 > VP9 > H.264 > VP8, keeping RTX next to its codec. No-op when unsupported.
 */
export function preferVideoCodecs(transceiver) {
    if (!transceiver || typeof transceiver.setCodecPreferences !== 'function') return false;
    try {
        const caps = globalThis.RTCRtpSender?.getCapabilities?.('video');
        if (!caps?.codecs?.length) return false;
        const rankOf = (codec) => {
            const mime = String(codec.mimeType || '').toLowerCase();
            if (mime === 'video/av1') return 0;
            if (mime === 'video/vp9') return 1;
            if (mime === 'video/h264') return 2;
            if (mime === 'video/vp8') return 3;
            return 4;
        };
        const rtxFor = new Map();
        for (const codec of caps.codecs) {
            if (String(codec.mimeType || '').toLowerCase() !== 'video/rtx') continue;
            const match = /apt=(\d+)/i.exec(codec.sdpFmtpLine || '');
            if (match) rtxFor.set(match[1], codec);
        }
        const used = new Set();
        const ordered = [];
        const push = (codec) => {
            if (!codec || used.has(codec)) return;
            used.add(codec);
            ordered.push(codec);
        };
        const primaries = caps.codecs
            .filter((codec) => String(codec.mimeType || '').toLowerCase() !== 'video/rtx')
            .sort((a, b) => rankOf(a) - rankOf(b));
        for (const codec of primaries) {
            push(codec);
            push(rtxFor.get(String(codec.payloadType)));
        }
        for (const codec of caps.codecs) push(codec);
        transceiver.setCodecPreferences(ordered);
        return true;
    } catch (_) {
        return false;
    }
}
