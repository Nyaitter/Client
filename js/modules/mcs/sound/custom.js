// Custom ringtone validation and local (IndexedDB) storage.

export const CUSTOM_ID_PREFIX = 'custom:';
export const CUSTOM_DB_NAME = 'nyaitter-sound-custom';
export const CUSTOM_DB_VERSION = 1;
export const CUSTOM_STORE = 'ringtones';

export const CUSTOM_LIMITS = Object.freeze({
    maxBytes: 2 * 1024 * 1024,
    minDurationSec: 1,
    maxDurationSec: 30,
    maxCount: 5,
    maxTotalBytes: 10 * 1024 * 1024,
    maxNameLength: 40,
});

export const ALLOWED_CUSTOM_TYPES = Object.freeze([
    'audio/mpeg',
    'audio/ogg',
    'audio/wav',
    'audio/x-wav',
    'audio/wave',
    'audio/mp4',
    'audio/x-m4a',
    'audio/aac',
    'audio/webm',
]);

export const ALLOWED_CUSTOM_EXTENSIONS = Object.freeze(['.mp3', '.ogg', '.opus', '.wav', '.m4a', '.aac', '.webm']);

export function normalizeFileName(name) {
    const base = String(name || '').split(/[\\/]/).pop()?.trim() || '';
    const chars = Array.from(base);
    if (chars.length <= CUSTOM_LIMITS.maxNameLength) return base;
    return `${chars.slice(0, CUSTOM_LIMITS.maxNameLength - 1).join('')}…`;
}

function extensionOf(name) {
    const base = String(name || '').toLowerCase();
    const dot = base.lastIndexOf('.');
    return dot === -1 ? '' : base.slice(dot);
}

export function validateCustomFile({ name = '', type = '', size = 0 } = {}) {
    const mime = String(type || '').toLowerCase().split(';')[0].trim();
    const extension = extensionOf(name);
    const typeOk = ALLOWED_CUSTOM_TYPES.includes(mime) || ALLOWED_CUSTOM_EXTENSIONS.includes(extension);
    if (!typeOk) return { ok: false, error: 'type' };
    if (!Number.isFinite(size) || size <= 0) return { ok: false, error: 'empty' };
    if (size > CUSTOM_LIMITS.maxBytes) return { ok: false, error: 'size' };
    return { ok: true };
}

export function validateDecodedDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return { ok: false, error: 'decode' };
    if (seconds < CUSTOM_LIMITS.minDurationSec) return { ok: false, error: 'short' };
    if (seconds > CUSTOM_LIMITS.maxDurationSec) return { ok: false, error: 'long' };
    return { ok: true };
}

function openDb() {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('indexedDB unavailable'));
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(CUSTOM_DB_NAME, CUSTOM_DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(CUSTOM_STORE)) db.createObjectStore(CUSTOM_STORE, { keyPath: 'id' });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('indexedDB open failed'));
    });
}

function runTransaction(mode, run) {
    return openDb().then((db) => new Promise((resolve, reject) => {
        const tx = db.transaction(CUSTOM_STORE, mode);
        const store = tx.objectStore(CUSTOM_STORE);
        let result;
        try { result = run(store); } catch (error) { reject(error); return; }
        tx.oncomplete = () => { db.close(); resolve(result); };
        tx.onerror = () => { db.close(); reject(tx.error || new Error('indexedDB transaction failed')); };
        tx.onabort = () => { db.close(); reject(tx.error || new Error('indexedDB transaction aborted')); };
    }));
}

export async function listCustomRingtones() {
    try {
        const db = await openDb();
        const items = await new Promise((resolve, reject) => {
            const tx = db.transaction(CUSTOM_STORE, 'readonly');
            const request = tx.objectStore(CUSTOM_STORE).getAll();
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => reject(request.error);
        });
        db.close();
        return items
            .map((item) => ({ id: item.id, name: item.name, durationSec: item.durationSec, size: item.size, createdAt: item.createdAt, ringtoneId: `${CUSTOM_ID_PREFIX}${item.id}` }))
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } catch (_) {
        return [];
    }
}

export async function getCustomRingtone(id) {
    try {
        const db = await openDb();
        const key = String(id || '').replace(CUSTOM_ID_PREFIX, '');
        const item = await new Promise((resolve, reject) => {
            const tx = db.transaction(CUSTOM_STORE, 'readonly');
            const request = tx.objectStore(CUSTOM_STORE).get(key);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => reject(request.error);
        });
        db.close();
        return item || null;
    } catch (_) {
        return null;
    }
}

export async function saveCustomRingtone({ name, blob, durationSec }) {
    const existing = await listCustomRingtones();
    if (existing.length >= CUSTOM_LIMITS.maxCount) return { ok: false, error: 'count' };
    const total = existing.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    if (total + (blob?.size || 0) > CUSTOM_LIMITS.maxTotalBytes) return { ok: false, error: 'quota' };
    const uuid = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const record = {
        id: uuid,
        name: normalizeFileName(name),
        blob,
        durationSec: Number(durationSec) || 0,
        size: blob?.size || 0,
        createdAt: Date.now(),
    };
    try {
        await runTransaction('readwrite', (store) => { store.put(record); });
    } catch (_) {
        return { ok: false, error: 'storage' };
    }
    return { ok: true, ringtone: { ...record, ringtoneId: `${CUSTOM_ID_PREFIX}${uuid}` } };
}

export async function deleteCustomRingtone(id) {
    try {
        const key = String(id || '').replace(CUSTOM_ID_PREFIX, '');
        await runTransaction('readwrite', (store) => { store.delete(key); });
        return true;
    } catch (_) {
        return false;
    }
}
