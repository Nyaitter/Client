// Nyaitter Sounds Pack manifest and track loading with Cache Storage.

export const SOUNDS_BASE_URL = 'https://sounds.nyaitter.jp/';
export const SOUNDS_MANIFEST_URL = `${SOUNDS_BASE_URL}sounds.json`;
export const SOUNDS_CACHE_NAME = 'nyaitter-sounds-v1';
export const PACK_ID_PREFIX = 'pack:';

export function encodePath(file) {
    return String(file || '').split('/').map((segment) => encodeURIComponent(segment)).join('/');
}

export function resolveTrackUrl(file, base = SOUNDS_BASE_URL) {
    try {
        return new URL(encodePath(file), base).href;
    } catch (_) {
        return `${base}${encodePath(file)}`;
    }
}

export function normalizeManifest(json) {
    const tracks = Array.isArray(json?.tracks) ? json.tracks : [];
    return {
        version: Number(json?.version) || 1,
        tracks: tracks
            .filter((track) => track && typeof track.id === 'string' && typeof track.file === 'string')
            .map((track) => ({
                id: track.id,
                name: String(track.name || track.id),
                file: track.file,
                url: resolveTrackUrl(track.file),
                ringtoneId: `${PACK_ID_PREFIX}${track.id}`,
            })),
    };
}

async function openCache(cacheStorage) {
    try {
        if (!cacheStorage?.open) return null;
        return await cacheStorage.open(SOUNDS_CACHE_NAME);
    } catch (_) {
        return null;
    }
}

export async function loadSoundsManifest({ fetchImpl = globalThis.fetch, cacheStorage = globalThis.caches, url = SOUNDS_MANIFEST_URL } = {}) {
    const cache = await openCache(cacheStorage);
    try {
        const response = await fetchImpl(url, { mode: 'cors', credentials: 'omit' });
        if (!response.ok) throw new Error(`sounds manifest ${response.status}`);
        const json = await response.json();
        if (cache) {
            try {
                await cache.put(url, new Response(JSON.stringify(json), { headers: { 'Content-Type': 'application/json' } }));
            } catch (_) {}
        }
        return normalizeManifest(json);
    } catch (error) {
        if (cache) {
            try {
                const hit = await cache.match(url);
                if (hit) return normalizeManifest(await hit.json());
            } catch (_) {}
        }
        throw error;
    }
}

export async function fetchTrackBlob(track, { fetchImpl = globalThis.fetch, cacheStorage = globalThis.caches, signal } = {}) {
    if (!track?.url) throw new Error('track url missing');
    const cache = await openCache(cacheStorage);
    if (cache) {
        try {
            const hit = await cache.match(track.url);
            if (hit) return await hit.blob();
        } catch (_) {}
    }
    const response = await fetchImpl(track.url, { mode: 'cors', credentials: 'omit', signal });
    if (!response.ok) throw new Error(`sound ${response.status}`);
    if (cache) {
        try {
            await cache.put(track.url, response.clone());
        } catch (_) {}
    }
    return await response.blob();
}
