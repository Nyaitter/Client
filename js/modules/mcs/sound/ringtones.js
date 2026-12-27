// Call sounds: Nyaitter Sounds Pack tracks, custom sounds and the silent option.
// Incoming ringtone and outgoing calling sound are stored and played separately.

import { getAudioContext, installAudioUnlock, unlockAudio } from './engine.js';
import {
    loadSoundsManifest,
    fetchTrackBlob,
    purgeCachedTrack,
    PACK_ID_PREFIX,
} from './pack.js';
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

export const INCOMING_STORAGE_KEY = 'nyaitter_call_ringtone';
export const OUTGOING_STORAGE_KEY = 'nyaitter_call_calling_sound';
const LEADER_KEY = 'nyaitter_call_ring_lock';
const LEADER_TTL_MS = 6000;
const PREVIEW_MAX_MS = 15000;
const INCOMING_MAX_MS = 45000;
export const CALLING_MAX_MS = 30000;
const MAX_VOLUME = 100;
const RESUME_TIMEOUT_MS = 700;

export const DEFAULT_INCOMING_RINGTONE_ID = `${PACK_ID_PREFIX}dusk`;
export const DEFAULT_OUTGOING_RINGTONE_ID = `${PACK_ID_PREFIX}dawn`;

export const SILENT_RINGTONE = { id: 'mute', name: 'サイレント', desc: '音を鳴らさない' };

const TAB_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function defaultRingtoneIdFor(kind = 'incoming') {
    return kind === 'outgoing' ? DEFAULT_OUTGOING_RINGTONE_ID : DEFAULT_INCOMING_RINGTONE_ID;
}

function storageKeyFor(kind) {
    return kind === 'outgoing' ? OUTGOING_STORAGE_KEY : INCOMING_STORAGE_KEY;
}

export function isKnownRingtoneId(id) {
    if (typeof id !== 'string' || !id) return false;
    if (id === SILENT_RINGTONE.id) return true;
    if (id.startsWith(PACK_ID_PREFIX)) return id.length > PACK_ID_PREFIX.length;
    if (id.startsWith(CUSTOM_ID_PREFIX)) return id.length > CUSTOM_ID_PREFIX.length;
    return false;
}

// 以前の合成音の ID や未知の値は、その種類の既定の音に戻す。
export function normalizeRingtoneId(id, kind = 'incoming') {
    return isKnownRingtoneId(id) ? id : defaultRingtoneIdFor(kind);
}

export function getSelectedRingtone(kind = 'incoming') {
    try {
        const stored = localStorage.getItem(storageKeyFor(kind));
        if (stored) return normalizeRingtoneId(stored, kind);
    } catch (_) {}
    return defaultRingtoneIdFor(kind);
}

export function setSelectedRingtone(id, kind = 'incoming') {
    const valid = normalizeRingtoneId(id, kind);
    try { localStorage.setItem(storageKeyFor(kind), valid); } catch (_) {}
    return valid;
}

export const getIncomingRingtone = () => getSelectedRingtone('incoming');
export const getOutgoingRingtone = () => getSelectedRingtone('outgoing');

// --- Sound settings (volume / mute) -----------------------------------------

const clampVolume = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return 80;
    return Math.max(0, Math.min(MAX_VOLUME, Math.round(n)));
};

export function getSoundSettings() {
    try {
        const raw = JSON.parse(localStorage.getItem('nyaitter_sound_settings') || '{}');
        return { volume: clampVolume(raw?.volume ?? 80), muted: Boolean(raw?.muted) };
    } catch (_) {
        return { volume: 80, muted: false };
    }
}

function writeSoundSettings(next) {
    try { localStorage.setItem('nyaitter_sound_settings', JSON.stringify(next)); } catch (_) {}
    const level = next.muted ? 0 : next.volume / MAX_VOLUME;
    if (playback.gain) playback.gain.gain.value = level;
    if (playback.audio) playback.audio.volume = Math.max(0, Math.min(1, level));
    return next;
}

export function setSoundVolume(volume) {
    return writeSoundSettings({ ...getSoundSettings(), volume: clampVolume(volume) });
}

export function setSoundMuted(muted) {
    return writeSoundSettings({ ...getSoundSettings(), muted: Boolean(muted) });
}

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

// テスト用: マニフェストを読み込まずにパック曲を登録する。
export function setSoundsPackForTests(tracks = []) {
    packTracks = Array.isArray(tracks) ? tracks : [];
    packRequest = Promise.resolve({ tracks: packTracks });
    return packTracks;
}

// テスト用: 再生状態とタイマーを初期化する。
export function resetRingtonePlaybackForTests() {
    stopIncomingTimers();
    releaseLock();
    stopPlaybackInternal();
}

function findPackTrack(id) {
    const trackId = id.startsWith(PACK_ID_PREFIX) ? id.slice(PACK_ID_PREFIX.length) : '';
    return packTracks.find((item) => item.id === trackId) || null;
}

// 保存された値が今も存在する音か確かめ、無ければその種類の既定へ戻す。
export async function resolveRingtoneSelection(kind = 'incoming') {
    const id = getSelectedRingtone(kind);
    if (id === SILENT_RINGTONE.id) return id;
    if (id.startsWith(PACK_ID_PREFIX)) {
        try {
            await loadSoundsPack();
        } catch (_) {
            return id;
        }
        if (findPackTrack(id)) return id;
        return setSelectedRingtone(defaultRingtoneIdFor(kind), kind);
    }
    if (id.startsWith(CUSTOM_ID_PREFIX)) {
        const customs = await listCustomRingtones();
        if (customs.some((item) => item.ringtoneId === id)) return id;
        return setSelectedRingtone(defaultRingtoneIdFor(kind), kind);
    }
    return setSelectedRingtone(defaultRingtoneIdFor(kind), kind);
}

async function resolveRingtoneSource(id, { signal, force = false } = {}) {
    if (id.startsWith(PACK_ID_PREFIX)) {
        let track = findPackTrack(id);
        if (!track) {
            const manifest = await loadSoundsPack();
            track = manifest.tracks.find((item) => item.ringtoneId === id) || null;
        }
        if (!track) return null;
        const blob = await fetchTrackBlob(track, { signal, force });
        return { blob, url: track.url, track };
    }
    if (id.startsWith(CUSTOM_ID_PREFIX)) {
        const item = await getCustomRingtone(id.slice(CUSTOM_ID_PREFIX.length));
        if (!item?.blob) return null;
        return { blob: item.blob, url: '', track: null };
    }
    return null;
}

export async function describeRingtone(id, kind = 'incoming') {
    if (id === SILENT_RINGTONE.id) return { id, name: SILENT_RINGTONE.name, source: 'silent' };
    if (id.startsWith(PACK_ID_PREFIX)) {
        try {
            if (!packTracks.length) await loadSoundsPack();
        } catch (_) {}
        const track = findPackTrack(id);
        return { id, name: track?.name || id.slice(PACK_ID_PREFIX.length), source: 'pack' };
    }
    if (id.startsWith(CUSTOM_ID_PREFIX)) {
        const custom = (await listCustomRingtones()).find((item) => item.ringtoneId === id);
        return { id, name: custom?.name || 'カスタム', source: 'custom' };
    }
    return { id, name: defaultRingtoneIdFor(kind) === id ? id : id, source: 'unknown' };
}

// --- Playback ------------------------------------------------------------------

const playback = {
    token: 0,
    id: null,
    role: null,
    playing: false,
    loading: false,
    source: null,
    audio: null,
    audioUrl: '',
    gain: null,
    timeout: null,
    abort: null,
    error: '',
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
    return {
        id: playback.id,
        role: playback.role,
        playing: playback.playing,
        loading: playback.loading,
        incoming: playback.role === 'incoming',
        error: playback.error,
    };
}

export function getLastPlaybackError() {
    return playback.error;
}

function stopPlaybackInternal() {
    playback.token += 1;
    if (playback.abort) { try { playback.abort.abort(); } catch (_) {} playback.abort = null; }
    if (playback.timeout !== null) { clearTimeout(playback.timeout); playback.timeout = null; }
    if (playback.source) {
        try { playback.source.onended = null; playback.source.stop(); } catch (_) {}
        try { playback.source.disconnect(); } catch (_) {}
        playback.source = null;
    }
    if (playback.audio) {
        const audio = playback.audio;
        playback.audio = null;
        try { audio.pause(); audio.onended = null; audio.onerror = null; audio.removeAttribute('src'); audio.load(); } catch (_) {}
    }
    if (playback.audioUrl) {
        try { URL.revokeObjectURL(playback.audioUrl); } catch (_) {}
        playback.audioUrl = '';
    }
    if (playback.gain) {
        try { playback.gain.disconnect(); } catch (_) {}
        playback.gain = null;
    }
    playback.id = null;
    playback.role = null;
    playback.playing = false;
    playback.loading = false;
    emitPreview();
}

function waitForContext(ctx, timeoutMs = RESUME_TIMEOUT_MS) {
    if (ctx.state === 'running') return Promise.resolve(true);
    return new Promise((resolve) => {
        let settled = false;
        const done = (value) => { if (!settled) { settled = true; resolve(value); } };
        const timer = setTimeout(() => done(ctx.state === 'running'), timeoutMs);
        const onChange = () => {
            if (ctx.state === 'running') {
                clearTimeout(timer);
                ctx.removeEventListener?.('statechange', onChange);
                done(true);
            }
        };
        try { ctx.addEventListener('statechange', onChange); } catch (_) {}
        try {
            Promise.resolve(ctx.resume()).then(() => {
                clearTimeout(timer);
                ctx.removeEventListener?.('statechange', onChange);
                done(ctx.state === 'running');
            }, () => {
                clearTimeout(timer);
                done(ctx.state === 'running');
            });
        } catch (_) {
            clearTimeout(timer);
            done(ctx.state === 'running');
        }
    });
}

function mergeAudioSettings(state) {
    const settings = getSoundSettings();
    const level = Math.max(0, Math.min(1, settings.volume / MAX_VOLUME));
    if (state.gain) state.gain.gain.value = level;
    if (state.audio) state.audio.volume = level;
}

function finishIfCurrent(token) {
    if (token === playback.token) stopPlaybackInternal();
}

function failPlayback(token, error) {
    if (token !== playback.token) return false;
    playback.error = String(error?.message || error || 'playback failed');
    stopPlaybackInternal();
    return false;
}

async function startAudioElement(token, url, { loop, maxMs }) {
    if (!url) throw new Error('audio url missing');
    const audio = new Audio(url);
    audio.crossOrigin = 'anonymous';
    audio.loop = Boolean(loop);
    audio.preload = 'auto';
    audio.volume = Math.max(0, Math.min(1, getSoundSettings().volume / MAX_VOLUME));
    playback.audio = audio;
    const started = new Promise((resolve, reject) => {
        const onPlaying = () => { cleanup(); resolve(true); };
        const onError = () => { cleanup(); reject(new Error('audio element failed')); };
        const cleanup = () => {
            audio.removeEventListener('playing', onPlaying);
            audio.removeEventListener('error', onError);
        };
        audio.addEventListener('playing', onPlaying);
        audio.addEventListener('error', onError);
        setTimeout(() => { cleanup(); reject(new Error('audio element timeout')); }, 4000);
    });
    audio.src = url;
    try {
        await audio.play();
        await started.catch(() => true);
    } catch (error) {
        if (token !== playback.token) return false;
        throw error;
    }
    if (token !== playback.token) return false;
    playback.audio = audio;
    playback.loading = false;
    playback.playing = true;
    playback.error = '';
    emitPreview();
    if (!loop) audio.onended = () => finishIfCurrent(token);
    playback.timeout = setTimeout(() => finishIfCurrent(token), maxMs);
    return true;
}

async function startRingtone(id, options = {}) {
    const loop = Boolean(options?.loop);
    const role = options?.role === 'incoming' || options?.role === 'outgoing' ? options.role : 'preview';
    const kind = options?.kind === 'outgoing' ? 'outgoing' : (role === 'outgoing' ? 'outgoing' : 'incoming');
    const requestedMax = Number(options?.maxMs);
    const maxMs = Number.isFinite(requestedMax) && requestedMax > 0 ? Math.min(requestedMax, 300000) : PREVIEW_MAX_MS;
    stopPlaybackInternal();
    if (!id || id === SILENT_RINGTONE.id) return false;
    if (getSoundSettings().muted) return false;
    const token = playback.token;
    playback.id = id;
    playback.role = role;
    playback.loading = true;
    playback.error = '';
    emitPreview();
    let gain = null;
    let source = null;
    try {
        // ユーザー操作の中では AudioContext の再開を同期的に始める。
        const ctx = getAudioContext();
        const resumePromise = ctx ? waitForContext(ctx) : Promise.resolve(false);
        const abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
        playback.abort = abort;
        let resolved = await resolveRingtoneSource(id, { signal: abort?.signal });
        if (token !== playback.token) return false;
        if (!resolved) throw new Error('sound unavailable');
        let buffer = null;
        let webAudioOk = false;
        if (ctx) {
            const running = await resumePromise;
            if (token !== playback.token) return false;
            if (running) {
                try {
                    buffer = await ctx.decodeAudioData(await resolved.blob.arrayBuffer());
                } catch (decodeError) {
                    if (resolved.track) {
                        // 壊れた・古いキャッシュを捨てて、ネットワークから取り直す。
                        await purgeCachedTrack(resolved.track);
                        resolved = await resolveRingtoneSource(id, { signal: abort?.signal, force: true });
                        if (token !== playback.token) return false;
                        try { buffer = await ctx.decodeAudioData(await resolved.blob.arrayBuffer()); } catch (_) { buffer = null; }
                    }
                }
                webAudioOk = Boolean(buffer);
            }
        }
        if (webAudioOk) {
            gain = ctx.createGain();
            gain.gain.value = Math.max(0, Math.min(1, getSoundSettings().volume / MAX_VOLUME));
            gain.connect(ctx.destination);
            playback.gain = gain;
            source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = Boolean(loop);
            source.connect(gain);
            playback.source = source;
            playback.loading = false;
            playback.playing = true;
            playback.error = '';
            emitPreview();
            source.onended = () => { if (playback.source === source && playback.token === token) finishIfCurrent(token); };
            source.start();
            playback.timeout = setTimeout(() => finishIfCurrent(token), maxMs);
            return true;
        }
        // WebAudio で再生できない環境では <audio> 要素で鳴らす。
        let elementUrl = '';
        if (resolved.url) elementUrl = resolved.url;
        else {
            elementUrl = URL.createObjectURL(resolved.blob);
            playback.audioUrl = elementUrl;
        }
        const ok = await startAudioElement(token, elementUrl, { loop, maxMs });
        if (token !== playback.token) return false;
        if (!ok) throw new Error('playback failed');
        return true;
    } catch (error) {
        return failPlayback(token, error);
    }
}

export function previewRingtone(id = getSelectedRingtone('incoming'), options = {}) {
    const kind = options?.kind === 'outgoing' ? 'outgoing' : 'incoming';
    return startRingtone(id, { loop: Boolean(options?.loop), maxMs: options?.maxMs ?? PREVIEW_MAX_MS, role: 'preview', kind });
}

export const previewIncomingRingtone = (id = getSelectedRingtone('incoming'), options = {}) => previewRingtone(id, { ...options, kind: 'incoming' });
export const previewOutgoingRingtone = (id = getSelectedRingtone('outgoing'), options = {}) => previewRingtone(id, { ...options, kind: 'outgoing' });

export function stopPreview() {
    if (playback.role === 'incoming') stopIncomingRingtone();
    else if (playback.role === 'outgoing') stopOutgoingCallSound();
    else stopPlaybackInternal();
}

// --- Multi-tab leader lock (incoming only) -------------------------------------

function readLock() {
    try {
        const raw = JSON.parse(localStorage.getItem(LEADER_KEY) || 'null');
        if (!raw || typeof raw !== 'object' || typeof raw.tab !== 'string') return null;
        if (Number(raw.exp) > Date.now()) return raw;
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

function stopIncomingTimers() {
    if (incomingLockTimer !== null) { clearInterval(incomingLockTimer); incomingLockTimer = null; }
    if (incomingMaxTimer !== null) { clearTimeout(incomingMaxTimer); incomingMaxTimer = null; }
}

export function startIncomingRingtone(options = {}) {
    if (getSoundSettings().muted) return false;
    if (getSelectedRingtone('incoming') === SILENT_RINGTONE.id) return false;
    if (!acquireLock()) return false;
    stopIncomingTimers();
    const requestedMax = Number(options?.maxMs);
    const maxMs = Number.isFinite(requestedMax) && requestedMax > 0 ? Math.min(requestedMax, 120000) : INCOMING_MAX_MS;
    incomingLockTimer = setInterval(() => {
        const current = readLock();
        if (current && current.tab !== TAB_ID) { stopIncomingRingtone(); return; }
        writeLock();
    }, LEADER_TTL_MS - 1000);
    incomingMaxTimer = setTimeout(() => stopIncomingRingtone(), maxMs);
    void resolveRingtoneSelection('incoming')
        .then((id) => {
            if (id === SILENT_RINGTONE.id) return false;
            return startRingtone(id, { loop: true, maxMs, role: 'incoming', kind: 'incoming' });
        })
        .then((ok) => {
            if (ok || (playback.role === 'incoming' && playback.loading)) return;
            stopIncomingTimers();
            releaseLock();
        })
        .catch(() => { stopIncomingTimers(); releaseLock(); });
    return true;
}

export function stopIncomingRingtone() {
    stopIncomingTimers();
    releaseLock();
    if (playback.role === 'incoming') stopPlaybackInternal();
}

// 発信中のコール音。参加・拒否・タイムアウト・切断で必ず呼び出して止める。
let outgoingRequest = 0;

export function startOutgoingCallSound(options = {}) {
    if (getSoundSettings().muted) return false;
    if (getSelectedRingtone('outgoing') === SILENT_RINGTONE.id) return false;
    const requestedMax = Number(options?.maxMs);
    const maxMs = Number.isFinite(requestedMax) && requestedMax > 0 ? Math.min(requestedMax, 120000) : CALLING_MAX_MS;
    const request = ++outgoingRequest;
    void resolveRingtoneSelection('outgoing')
        .then((id) => {
            if (id === SILENT_RINGTONE.id || request !== outgoingRequest) return false;
            return startRingtone(id, { loop: true, maxMs, role: 'outgoing', kind: 'outgoing' });
        })
        .catch(() => {});
    return true;
}

export function stopOutgoingCallSound() {
    outgoingRequest += 1;
    if (playback.role === 'outgoing') stopPlaybackInternal();
}

export function isPlayingRole(role) {
    return playback.role === role && (playback.playing || playback.loading);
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
    if (removed) {
        for (const kind of ['incoming', 'outgoing']) {
            if (getSelectedRingtone(kind) === id) setSelectedRingtone(defaultRingtoneIdFor(kind), kind);
        }
    }
    return removed;
}

export { listCustomRingtones };

installAudioUnlock();
export { unlockAudio };
