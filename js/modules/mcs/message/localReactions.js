// Reactions kept on this device only.
// The server has no DM reaction endpoint yet, so reactions are stored locally
// and never pretend to be shared with other members.

import { safeStorage } from './util.js';

export const REACTIONS_STORAGE_KEY = 'nyaitter_mcs_message_reactions_v1';

export const REACTION_EMOJIS = Object.freeze(['👍', '❤️', '😂', '🎉', '👀', '🙏']);

const MAX_EMOJI_LENGTH = 8;
const MAX_PER_MESSAGE = 20;

const normalizeEmojiList = (value) => (Array.isArray(value)
    ? value
        .filter((emoji) => typeof emoji === 'string'
            && emoji.length > 0
            && emoji.length <= MAX_EMOJI_LENGTH
            && !/[<>"'&\u0000-\u001f\u007f]/.test(emoji))
        .slice(0, MAX_PER_MESSAGE)
    : []);

export function reactionKey(dmId, messageId) {
    return `${String(dmId)}\u0001${String(messageId)}`;
}

function createMemoryStorage() {
    const map = new Map();
    return {
        getItem: (name) => (map.has(name) ? map.get(name) : null),
        setItem: (name, value) => { map.set(name, String(value)); },
        removeItem: (name) => { map.delete(name); },
    };
}

export function createReactionStore(storage = safeStorage(), key = REACTIONS_STORAGE_KEY) {
    const backend = storage ?? safeStorage() ?? createMemoryStorage();
    const readAll = () => {
        try {
            const text = backend.getItem?.(key);
            if (!text) return {};
            const parsed = JSON.parse(text);
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch (_) {
            return {};
        }
    };
    const writeAll = (all) => {
        try {
            if (Object.keys(all).length === 0) backend.removeItem?.(key);
            else backend.setItem?.(key, JSON.stringify(all));
            return true;
        } catch (_) {
            return false;
        }
    };
    const store = {
        get(dmId, messageId) {
            return normalizeEmojiList(readAll()[reactionKey(dmId, messageId)]);
        },
        toggle(dmId, messageId, emoji) {
            const normalized = String(emoji || '').slice(0, MAX_EMOJI_LENGTH);
            if (!normalized) return store.get(dmId, messageId);
            const all = readAll();
            const mapKey = reactionKey(dmId, messageId);
            const current = normalizeEmojiList(all[mapKey]);
            const next = current.includes(normalized)
                ? current.filter((item) => item !== normalized)
                : [...current, normalized].slice(0, MAX_PER_MESSAGE);
            if (next.length === 0) delete all[mapKey];
            else all[mapKey] = next;
            writeAll(all);
            return next;
        },
        removeMessage(dmId, messageId) {
            const all = readAll();
            const mapKey = reactionKey(dmId, messageId);
            if (!(mapKey in all)) return;
            delete all[mapKey];
            writeAll(all);
        },
        clear() {
            try {
                backend.removeItem?.(key);
                return true;
            } catch (_) {
                return false;
            }
        },
    };
    return store;
}
