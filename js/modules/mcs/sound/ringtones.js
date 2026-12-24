// Call ringtones: built-in synth tones, Nyaitter Sounds Pack tracks and custom ringtones.

import { getAudioContext, installAudioUnlock } from './engine.js';
import { loadSoundsManifest, fetchTrackBlob, PACK_ID_PREFIX } from './pack.js';
import {
    CUSTOM_ID_PREFIX,
    listCustomRingtones,
    getCustomRingtone,
    saveCustomRingtone,
    deleteCustomRingtone,
    validateCustomFile,
    validateDecodedDuration,
    normalizeFileName,
} from './custom.js';

const STORAGE_KEY = 'nyaitter_call_ringtone';
const SOUND_SETTINGS_KEY = 'nyaitter_sound_settings';
const LEADER_KEY = 'nyaitter_call_ring_lock';
const LEADER_TTL_MS = 6000;
const LOOP_MS = 2400;
const PREVIEW_MAX_MS = 15000;
const INCOMING_MAX_MS = 45000;
const MAX_VOLUME = 100;
const TAB_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const BUILTIN_RINGTONES = [
    { id: 'classic', name: 'クラシック', desc: '温かみのある標準コール' },
    { id: 'chime', name: 'チャイム', desc: '透明感のある明るい和音' },
    { id: 'soft', name: 'ソフト', desc: '控えめで穏やかな響き' },
    { id: 'pulse', name: 'パルス', desc: '軽快なモダンリズム' },
    { id: 'retro', name: 'レトロ', desc: '懐かしい電子ベル' },
];

export const SILENT_RINGTONE = { id: 'mute', name: 'サイレント', desc: '着信音を鳴らさない' };

const RINGTONES = [...BUILTIN_RINGTONES, SILENT_RINGTONE];
const builtinIds = new Set(RINGTONES.map((tone) => tone.id));

export function isKnownRingtoneId(id) {
    if (typeof id !== 'string' || !id) return false;
    if (builtinIds.has(id)) return true;
    if (id.startsWith(PACK_ID_PREFIX)) return id.length > PACK_ID_PREFIX.length;
    if (id.startsWith(CUSTOM_ID_PREFIX)) return id.length > CUSTOM_ID_PREFIX.length;
    return false;
}

export function getSelectedRingtone() {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored && isKnownRingtoneId(stored)) return stored;
    } catch (_) {}
    return 'classic';
}

export function setSelectedRingtone(id) {
    const valid = isKnownRingtoneId(id) ? id : 'classic';
    try { localStorage.setItem(STORAGE_KEY, valid); } catch (_) {}
    return valid;
}

// --- Sound settings (volume / mute) -----------------------------------------

const clampVolume = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return 80;
    return Math.max(0, Math.min(MAX_VOLUME, Math.round(n)));
};

export function getSoundSettings() {
    try {
        const raw = JSON.parse(localStorage.getItem(SOUND_SETTINGS_KEY) || '{}');
        return { volume: clampVolume(raw?.volume ?? 80), muted: Boolean(raw?.muted) };
    } catch (_) {
        return { volume: 80, muted: false };
    }
}

function writeSoundSettings(next) {
    try { localStorage.setItem(SOUND_SETTINGS_KEY, JSON.stringify(next)); } catch (_) {}
    if (playback.gain) playback.gain.gain.value = next.muted ? 0 : next.volume / 100;
    return next;
}

export function setSoundVolume(volume) {
    const current = getSoundSettings();
    return writeSoundSettings({ ...current, volume: clampVolume(volume) });
}

export function setSoundMuted(muted) {
    const current = getSoundSettings();
    return writeSoundSettings({ ...current, muted: Boolean(muted) });
}

// --- Audio synthesis ---------------------------------------------------------

function playTone(ctx, output, freq, startOffset, duration, { type = 'sine', gain = 0.14, attack = 0.012, release = 0.12 } = {}) {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(attack + 0.02, duration + release));
    osc.connect(env);
    env.connect(output || ctx.destination);
    osc.start(now);
    osc.stop(now + duration + release + 0.03);
}

const PATTERNS = {
    classic(ctx, output) {
        playTone(ctx, output, 523.25, 0.00, 0.18, { type: 'triangle', gain: 0.16 });
        playTone(ctx, output, 659.25, 0.16, 0.18, { type: 'triangle', gain: 0.16 });
        playTone(ctx, output, 783.99, 0.32, 0.28, { type: 'triangle', gain: 0.16 });
        playTone(ctx, output, 1046.5, 0.48, 0.45, { type: 'sine', gain: 0.12, release: 0.25 });
    },
    chime(ctx, output) {
        [587.33, 880.0, 1174.66, 1318.51].forEach((freq, i) => {
            playTone(ctx, output, freq, i * 0.11, 0.38, { type: 'sine', gain: 0.12, attack: 0.008, release: 0.3 });
        });
    },
    soft(ctx, output) {
        playTone(ctx, output, 440.0, 0.00, 0.24, { type: 'sine', gain: 0.10, attack: 0.04, release: 0.22 });
        playTone(ctx, output, 554.37, 0.22, 0.32, { type: 'sine', gain: 0.10, attack: 0.04, release: 0.25 });
        playTone(ctx, output, 659.25, 0.46, 0.36, { type: 'sine', gain: 0.09, attack: 0.04, release: 0.3 });
    },
    pulse(ctx, output) {
        [0, 0.14, 0.36, 0.50].forEach((t, i) => {
            playTone(ctx, output, i >= 2 ? 784.0 : 587.33, t, 0.10, { type: 'triangle', gain: 0.14, attack: 0.006, release: 0.08 });
        });
    },
    retro(ctx, output) {
        for (let i = 0; i < 4; i++) {
            playTone(ctx, output, i % 2 === 0 ? 960 : 720, i * 0.12, 0.09, { type: 'square', gain: 0.05, attack: 0.004, release: 0.04 });
        }
    },
};

// --- Sounds Pack ---------------------------------------------------------------

let packTracks = [];
let packRequest = null;

export async function loadSoundsPack({ force = false } = {}) {
    if (packRequest && !force) return packRequest;
    packRequest = loadSoundsManifest()
        .then((manifest) => {
            packTracks = manifest.tracks;
            return manifest;
        })
        .catch((error) => {
            packRequest = null;
            throw error;
        });
    return packRequest;
}

export function getSoundsPackTracks() {
    return packTracks;
}

async function resolveRingtoneBlob(id, { signal } = {}) {
    if (id.startsWith(PACK_ID_PREFIX)) {
        const trackId = id.slice(PACK_ID_PREFIX.length);
        let track = packTracks.find((item) => item.id === trackId);
        if (!track) {
            const manifest = await loadSoundsPack();
            track = manifest.tracks.find((item) => item.id === trackId);
        }
        if (!track) return null;
        return fetchTrackBlob(track, { signal });
    }
    if (id.startsWith(CUSTOM_ID_PREFIX)) {
        const item = await getCustomRingtone(id.slice(CUSTOM_ID_PREFIX.length));
        return item?.blob || null;
    }
    return null;
}

export async function describeRingtone(id) {
    const builtin = RINGTONES.find((tone) => tone.id === id);
    if (builtin) return { id, name: builtin.name, source: id === 'mute' ? 'silent' : 'builtin' };
    if (id.startsWith(PACK_ID_PREFIX)) {
        try {
            if (!packTracks.length) await loadSoundsPack();
        } catch (_) {}
        const track = packTracks.find((item) => item.id === id.slice(PACK_ID_PREFIX.length));
        return { id, name: track?.name || id.slice(PACK_ID_PREFIX.length), source: 'pack' };
    }
    if (id.startsWith(CUSTOM_ID_PREFIX)) {
        const custom = (await listCustomRingtones()).find((item) => item.ringtoneId === id);
        return { id, name: custom?.name || 'カスタム', source: 'custom' };
    }
    return { id, name: id, source: 'unknown' };
}

// --- Playback ------------------------------------------------------------------

const playback = {
    token: 0,
    id: null,
    playing: false,
    loading: false,
    incoming: false,
    source: null,
    gain: null,
    repeatTimer: null,
    timeout: null,
    abort: null,
};
const previewListeners = new Set();
let incomingLockTimer = null;
let incomingMaxTimer = null;

function emitPreview() {
    const state = getPreviewState();
    for (const listener of previewListeners) {
        try { listener(state); } catch (_) {}
    }
}

export function subscribePreviewState(listener) {
    previewListeners.add(listener);
    return () => previewListeners.delete(listener);
}

export function getPreviewState() {
    return { id: playback.id, playing: playback.playing, loading: playback.loading, incoming: playback.incoming };
}

function stopPlaybackInternal() {
    playback.token += 1;
    if (playback.abort) { try { playback.abort.abort(); } catch (_) {} playback.abort = null; }
    if (playback.repeatTimer !== null) { clearInterval(playback.repeatTimer); playback.repeatTimer = null; }
    if (playback.timeout !== null) { clearTimeout(playback.timeout); playback.timeout = null; }
    if (playback.source) {
        try { playback.source.onended = null; playback.source.stop(); } catch (_) {}
        try { playback.source.disconnect(); } catch (_) {}
        playback.source = null;
    }
    if (playback.gain) {
        try { playback.gain.disconnect(); } catch (_) {}
        playback.gain = null;
    }
    playback.id = null;
    playback.playing = false;
    playback.loading = false;
    playback.incoming = false;
    emitPreview();
}

async function startRingtone(id, options = {}) {
    const loop = Boolean(options?.loop);
    const incoming = Boolean(options?.incoming);
    const requestedMax = Number(options?.maxMs);
    const maxMs = Number.isFinite(requestedMax) && requestedMax > 0 ? Math.min(requestedMax, 300000) : PREVIEW_MAX_MS;
    let token = playback.token;
    stopPlaybackInternal();
    if (!id || id === 'mute') return false;
    const settings = getSoundSettings();
    if (settings.muted) return false;
    const ctx = getAudioContext();
    if (!ctx) return false;
    token = playback.token;
    playback.id = id;
    playback.loading = true;
    playback.incoming = incoming;
    emitPreview();
    let gain = null;
    try {
        if (ctx.state !== 'running') {
            try { await ctx.resume(); } catch (_) {}
            if (token !== playback.token) return false;
            if (ctx.state !== 'running') {
                playback.id = null;
                playback.loading = false;
                playback.incoming = false;
                emitPreview();
                return false;
            }
        }
        gain = ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(1, settings.volume / MAX_VOLUME));
        gain.connect(ctx.destination);
        playback.gain = gain;
        const finish = () => { if (token === playback.token) stopPlaybackInternal(); };
        if (builtinIds.has(id)) {
            playback.loading = false;
            playback.playing = true;
            emitPreview();
            const pattern = PATTERNS[id] || PATTERNS.classic;
            pattern(ctx, gain);
            if (loop) {
                playback.repeatTimer = setInterval(() => { if (token === playback.token) pattern(ctx, gain); }, LOOP_MS);
            }
            playback.timeout = setTimeout(finish, loop ? maxMs : Math.min(maxMs, LOOP_MS));
            return true;
        }
        const abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
        playback.abort = abort;
        const blob = await resolveRingtoneBlob(id, { signal: abort?.signal });
        if (token !== playback.token) return false;
        if (!blob) throw new Error('ringtone blob missing');
        const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
        if (token !== playback.token) return false;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(gain);
        playback.source = source;
        playback.loading = false;
        playback.playing = true;
        emitPreview();
        source.onended = () => { if (playback.source === source && playback.token === token) finish(); };
        source.start();
        playback.timeout = setTimeout(finish, maxMs);
        return true;
    } catch (_) {
        if (token === playback.token) stopPlaybackInternal();
        else if (gain) { try { gain.disconnect(); } catch (_) {} }
        return false;
    }
}

export function previewRingtone(id = getSelectedRingtone(), options = {}) {
    return startRingtone(id, { loop: Boolean(options.loop), maxMs: options.maxMs ?? PREVIEW_MAX_MS, incoming: false });
}

export function stopPreview() {
    if (playback.incoming) stopIncomingRingtone();
    else stopPlaybackInternal();
}

// --- Multi-tab leader lock -----------------------------------------------------

function readLock() {
    try {
        const raw = JSON.parse(localStorage.getItem(LEADER_KEY) || 'null');
        if (!raw || typeof raw !== 'object' || typeof raw.tab !== 'string') return null;
        if (Number(raw.exp) > Date.now()) return raw;
        // 期限切れのロックは回収して再取得できるようにする。
        try { localStorage.removeItem(LEADER_KEY); } catch (_) {}
        return null;
    } catch (_) {
        return null;
    }
}

function writeLock() {
    try { localStorage.setItem(LEADER_KEY, JSON.stringify({ tab: TAB_ID, exp: Date.now() + LEADER_TTL_MS })); } catch (_) {}
}

function acquireLock() {
    const current = readLock();
    if (current && current.tab !== TAB_ID) return false;
    writeLock();
    return true;
}

function releaseLock() {
    const current = readLock();
    if (current?.tab === TAB_ID) {
        try { localStorage.removeItem(LEADER_KEY); } catch (_) {}
    }
}

export function startIncomingRingtone(options = {}) {
    if (getSoundSettings().muted) return false;
    const id = getSelectedRingtone();
    if (id === 'mute') return false;
    if (!acquireLock()) return false;
    stopIncomingTimers();
    const requestedMax = Number(options?.maxMs);
    const maxMs = Number.isFinite(requestedMax) && requestedMax > 0 ? Math.min(requestedMax, 120000) : INCOMING_MAX_MS;
    incomingLockTimer = setInterval(() => {
        const current = readLock();
        if (current && current.tab !== TAB_ID) { stopIncomingRingtone(); return; }
        writeLock();
    }, LOOP_MS);
    incomingMaxTimer = setTimeout(() => stopIncomingRingtone(), maxMs);
    void startRingtone(id, { loop: true, maxMs, incoming: true }).then((ok) => {
        if (ok || playback.incoming) return;
        stopIncomingTimers();
        releaseLock();
    });
    return true;
}

function stopIncomingTimers() {
    if (incomingLockTimer !== null) { clearInterval(incomingLockTimer); incomingLockTimer = null; }
    if (incomingMaxTimer !== null) { clearTimeout(incomingMaxTimer); incomingMaxTimer = null; }
}

export function stopIncomingRingtone() {
    stopIncomingTimers();
    releaseLock();
    if (playback.incoming) stopPlaybackInternal();
}

// --- Custom ringtones ------------------------------------------------------------

export { normalizeFileName, validateCustomFile };

export async function addCustomRingtone(file) {
    const check = validateCustomFile({ name: file?.name, type: file?.type, size: file?.size });
    if (!check.ok) return check;
    const ctx = getAudioContext();
    if (!ctx || typeof ctx.decodeAudioData !== 'function' || typeof file?.arrayBuffer !== 'function') return { ok: false, error: 'decode' };
    let buffer;
    try {
        buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    } catch (_) {
        return { ok: false, error: 'decode' };
    }
    if (!buffer) return { ok: false, error: 'decode' };
    const duration = validateDecodedDuration(buffer.duration);
    if (!duration.ok) return duration;
    let saved;
    try {
        saved = await saveCustomRingtone({ name: normalizeFileName(file.name), blob: file, durationSec: buffer.duration });
    } catch (_) {
        return { ok: false, error: 'storage' };
    }
    if (!saved.ok) return saved;
    return {
        ok: true,
        ringtone: {
            id: saved.ringtone.ringtoneId,
            name: saved.ringtone.name,
            durationSec: saved.ringtone.durationSec,
            size: saved.ringtone.size,
            createdAt: saved.ringtone.createdAt,
        },
    };
}

export async function removeCustomRingtone(id) {
    const removed = await deleteCustomRingtone(id);
    if (removed && getSelectedRingtone() === id) setSelectedRingtone('classic');
    return removed;
}

export { listCustomRingtones };

installAudioUnlock();
