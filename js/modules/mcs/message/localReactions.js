// Reactions kept on this device only.
// The server has no DM reaction endpoint yet, so reactions are stored locally
// and never pretend to be shared with other members.

export const REACTIONS_STORAGE_KEY = 'nyaitter_mcs_message_reactions_v1';

export const REACTION_EMOJIS = Object.freeze(['👍', '❤️', '😂', '🎉', '👀', '🙏']);

const MAX_EMOJI_LENGTH = 8;

export function reactionKey(dmId, messageId) {
    return `${String(dmId)}\u0001${String(messageId)}`;
}

export function createReactionStore(storage = globalThis.localStorage, key = REACTIONS_STORAGE_KEY) {
    const readAll = () => {
        try {
            const text = storage?.getItem?.(key);
            if (!text) return {};
            const parsed = JSON.parse(text);
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch (_) {
            return {};
        }
    };
    const writeAll = (all) => {
        try {
            if (Object.keys(all).length === 0) storage?.removeItem?.(key);
            else storage?.setItem?.(key, JSON.stringify(all));
            return true;
        } catch (_) {
            return false;
        }
    };
    return {
        get(dmId, messageId) {
            const value = readAll()[reactionKey(dmId, messageId)];
            return Array.isArray(value) ? value.filter((emoji) => typeof emoji === 'string') : [];
        },
        toggle(dmId, messageId, emoji) {
            const normalized = String(emoji || '').slice(0, MAX_EMOJI_LENGTH);
            if (!normalized) return this.get(dmId, messageId);
            const all = readAll();
            const mapKey = reactionKey(dmId, messageId);
            const current = Array.isArray(all[mapKey]) ? all[mapKey] : [];
            const next = current.includes(normalized)
                ? current.filter((item) => item !== normalized)
                : [...current, normalized];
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
                storage?.removeItem?.(key);
                return true;
            } catch (_) {
                return false;
            }
        },
    };
}
