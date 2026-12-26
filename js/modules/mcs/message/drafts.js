// Per-conversation drafts stored on this device only.

import { safeStorage } from './util.js';

export const DRAFTS_STORAGE_KEY = 'nyaitter_mcs_message_drafts_v1';

function createMemoryStorage() {
    const map = new Map();
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => { map.set(key, String(value)); },
        removeItem: (key) => { map.delete(key); },
    };
}

export function createDraftStore(storage = safeStorage(), ownerId = '') {
    const backend = storage || createMemoryStorage();
    const key = DRAFTS_STORAGE_KEY;
    const roomKey = (dmId) => `${ownerId}:${dmId}`;
    const readAll = () => {
        try {
            const text = backend.getItem(key);
            if (!text) return {};
            const parsed = JSON.parse(text);
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch (_) {
            return {};
        }
    };
    const writeAll = (all) => {
        try {
            if (Object.keys(all).length === 0) backend.removeItem(key);
            else backend.setItem(key, JSON.stringify(all));
            return true;
        } catch (_) {
            return false;
        }
    };
    return {
        get(dmId) {
            const all = readAll();
            const value = all[roomKey(dmId)];
            return {
                text: typeof value?.text === 'string' ? value.text : '',
                replyTo: typeof value?.replyTo === 'string' ? value.replyTo : null,
            };
        },
        set(dmId, { text, replyTo }) {
            const all = readAll();
            if (!text && !replyTo) delete all[roomKey(dmId)];
            else all[roomKey(dmId)] = { text, replyTo };
            return writeAll(all);
        },
        remove(dmId) {
            const all = readAll();
            if (!(roomKey(dmId) in all)) return true;
            delete all[roomKey(dmId)];
            return writeAll(all);
        },
        clear() {
            try {
                backend.removeItem(key);
                return true;
            } catch (_) {
                return false;
            }
        },
        entries() {
            return Object.entries(readAll());
        },
    };
}
