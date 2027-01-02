// Server-backed message reactions. Messages carry
// [{ emoji, users: [userId] }] from the DM conversation API.

export const REACTION_EMOJIS = Object.freeze(['👍', '❤️', '😂', '🎉', '👀', '🙏']);

const MAX_EMOJI_LENGTH = 16;
const MAX_EMOJI_CODE_POINTS = 8;
const CUSTOM_REACTION_TOKEN = /^_(?:[A-Za-z0-9_-]{1,80}|[A-Za-z0-9_-]{1,40}:[A-Za-z0-9_-]{1,40})_$/;
const MAX_REACTIONS = 20;

export function normalizeEmoji(value) {
    if (typeof value !== 'string') return '';
    const emoji = value.trim();
    if (CUSTOM_REACTION_TOKEN.test(emoji)) return emoji;
    if (!emoji || emoji.length > MAX_EMOJI_LENGTH) return '';
    if ([...emoji].length > MAX_EMOJI_CODE_POINTS) return '';
    if (/[\u0000-\u001f\u007f-\u009f<>&"']/.test(emoji)) return '';
    return emoji;
}

// Unicode entry uses the same existing server grammar and size limits.
export function normalizeReactionUnicode(value) {
    if (typeof value !== 'string' || value.length > MAX_EMOJI_LENGTH) return '';
    const emoji = value.trim();
    if (!emoji || [...emoji].length > MAX_EMOJI_CODE_POINTS || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(emoji)) return '';
    return /^(?:\p{Emoji}|\p{Emoji_Modifier}|\u200d|\ufe0f|\u20e3|[\u{e0020}-\u{e007f}])+$/u.test(emoji) ? emoji : '';
}

export function normalizeReactions(value) {
    if (!Array.isArray(value) || !value.length) return [];
    const byEmoji = new Map();
    for (const entry of value) {
        if (!entry || typeof entry !== 'object') continue;
        const emoji = normalizeEmoji(entry.emoji);
        if (!emoji) continue;
        let users = byEmoji.get(emoji);
        if (!users && byEmoji.size >= MAX_REACTIONS) continue;
        for (const rawId of Array.isArray(entry.users) ? entry.users : []) {
            const id = Number(rawId);
            if (!Number.isInteger(id) || id < 0) continue;
            if (!users) {
                users = new Set();
                byEmoji.set(emoji, users);
            }
            users.add(id);
        }
    }
    return Array.from(byEmoji, ([emoji, users]) => ({ emoji, users: [...users] }));
}

export function hasReaction(reactions, emoji, userId) {
    const id = Number(userId);
    return normalizeReactions(reactions)
        .some((entry) => entry.emoji === emoji && entry.users.includes(id));
}

export function toggleReactionLocally(reactions, emoji, userId) {
    const safeEmoji = normalizeEmoji(emoji);
    const id = Number(userId);
    const current = normalizeReactions(reactions);
    if (!safeEmoji || !Number.isInteger(id) || id < 0) return current;
    const index = current.findIndex((entry) => entry.emoji === safeEmoji);
    if (index >= 0 && current[index].users.includes(id)) {
        return current
            .map((entry, i) => (i === index
                ? { emoji: entry.emoji, users: entry.users.filter((user) => user !== id) }
                : entry))
            .filter((entry) => entry.users.length > 0);
    }
    if (index >= 0) {
        return current.map((entry, i) => (i === index
            ? { emoji: entry.emoji, users: [...entry.users, id] }
            : entry));
    }
    if (current.length >= MAX_REACTIONS) return current;
    return [...current, { emoji: safeEmoji, users: [id] }];
}

export function reactionSignature(normalized) {
    return normalized
        .map((entry) => `${entry.emoji}:${entry.users.join(',')}`)
        .join('|');
}
