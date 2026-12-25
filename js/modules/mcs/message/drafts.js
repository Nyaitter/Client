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

export function createDraftStore(storage = safeStorage(), key = DRAFTS_STORAGE_KEY) {
    const backend = storage || createMemoryStorage();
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
            const value = all[String(dmId)];
            return typeof value === 'string' ? value : '';
        },
        set(dmId, text) {
            const value = String(text ?? '');
            const all = readAll();
            if (!value) delete all[String(dmId)];
            else all[String(dmId)] = value;
            return writeAll(all);
        },
        remove(dmId) {
            const all = readAll();
            if (!(String(dmId) in all)) return true;
            delete all[String(dmId)];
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
