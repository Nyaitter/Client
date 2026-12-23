import { t } from './i18n.js';

export const DEFAULT_RINGTONE_ID = 'dusk';
export const CUSTOM_RINGTONE_ID = 'custom';
const CUSTOM_RINGTONE_KEY = 'nyaitter-custom-ringtone';
const CUSTOM_RINGTONE_NAME_KEY = 'nyaitter-custom-ringtone-name';

let soundsCache = null;
let soundsPromise = null;

function soundBaseUrl() {
    const base = String(globalThis.NyaitterClientConfig?.soundUrl || '').trim();
    if (!base) return null;
    return base.endsWith('/') ? base : `${base}/`;
}

function normalizeTracks(data) {
    if (!data || !Array.isArray(data.tracks)) return [];
    const seen = new Set();
    const tracks = [];
    for (const entry of data.tracks) {
        const id = String(entry?.id || '').trim();
        const name = String(entry?.name || '').trim();
        const file = String(entry?.file || '').trim();
        if (!id || !name || !file || seen.has(id)) continue;
        seen.add(id);
        tracks.push({ id, name, file });
    }
    return tracks;
}

export async function loadSounds() {
    if (soundsCache) return soundsCache;
    if (!soundsPromise) {
        soundsPromise = (async () => {
            const base = soundBaseUrl();
            if (!base) return { version: 1, tracks: [] };
            try {
                const response = await fetch(new URL('sounds.json', base).href, { credentials: 'omit' });
                if (!response.ok) return { version: 1, tracks: [] };
                const data = await response.json();
                soundsCache = { version: 1, tracks: normalizeTracks(data) };
                return soundsCache;
            } catch (_) {
                return { version: 1, tracks: [] };
            }
        })();
    }
    return soundsPromise;
}

export function getCustomRingtone() {
    try {
        const dataUrl = window.localStorage.getItem(CUSTOM_RINGTONE_KEY) || '';
        const name = window.localStorage.getItem(CUSTOM_RINGTONE_NAME_KEY) || '';
        if (!dataUrl.startsWith('data:')) return null;
        return { dataUrl, name };
    } catch (_) {
        return null;
    }
}

export function hasCustomRingtone() {
    return Boolean(getCustomRingtone());
}

export async function saveCustomRingtone(file) {
    const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error(t('settings.ringtone.custom_read_failed')));
        reader.readAsDataURL(file);
    });
    try {
        window.localStorage.setItem(CUSTOM_RINGTONE_KEY, dataUrl);
        window.localStorage.setItem(CUSTOM_RINGTONE_NAME_KEY, file.name || '');
    } catch (_) {
        throw new Error(t('settings.ringtone.custom_too_large'));
    }
    return dataUrl;
}

export function normalizeRingtoneId(value) {
    const id = String(value || '').trim();
    if (!id) return DEFAULT_RINGTONE_ID;
    if (id === CUSTOM_RINGTONE_ID) return hasCustomRingtone() ? id : DEFAULT_RINGTONE_ID;
    return id;
}

export async function resolveRingtoneUrl(ringtoneId) {
    const id = normalizeRingtoneId(ringtoneId);
    if (id === CUSTOM_RINGTONE_ID) {
        const custom = getCustomRingtone();
        if (custom) return custom.dataUrl;
    }
    const { tracks } = await loadSounds();
    const track = tracks.find((entry) => entry.id === id)
        || tracks.find((entry) => entry.id === DEFAULT_RINGTONE_ID);
    if (!track) return null;
    const base = soundBaseUrl();
    if (!base) return null;
    try {
        return new URL(track.file, base).href;
    } catch (_) {
        return null;
    }
}

let ringtoneAudio = null;

export async function playRingtone(ringtoneId) {
    stopRingtone();
    const url = await resolveRingtoneUrl(ringtoneId);
    if (!url) return false;
    try {
        const audio = new Audio(url);
        audio.loop = true;
        ringtoneAudio = audio;
        await audio.play();
        return true;
    } catch (_) {
        ringtoneAudio = null;
        return false;
    }
}

export function stopRingtone() {
    if (!ringtoneAudio) return;
    const audio = ringtoneAudio;
    ringtoneAudio = null;
    try {
        audio.pause();
    } catch (_) {}
    audio.src = '';
}
