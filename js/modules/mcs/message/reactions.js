// Server-backed message reactions. Messages carry
// [{ emoji, users: [userId] }] from the DM conversation API.

export const REACTION_EMOJIS = Object.freeze(['👍', '❤️', '😂', '🎉', '👀', '🙏']);

const MAX_EMOJI_LENGTH = 16;
const MAX_EMOJI_CODE_POINTS = 8;
const MAX_REACTIONS = 20;

export function normalizeEmoji(value) {
    if (typeof value !== 'string') return '';
    const emoji = value.trim();
    if (!emoji || emoji.length > MAX_EMOJI_LENGTH) return '';
    if ([...emoji].length > MAX_EMOJI_CODE_POINTS) return '';
    if (/[\u0000-\u001f\u007f-\u009f<>&"']/.test(emoji)) return '';
    return emoji;
}

export function normalizeReactions(value) {
    if (!Array.isArray(value)) return [];
    const byEmoji = new Map();
    for (const entry of value) {
        if (!entry || typeof entry !== 'object') continue;
        const emoji = normalizeEmoji(entry.emoji);
        if (!emoji) continue;
        const users = [];
        for (const rawId of Array.isArray(entry.users) ? entry.users : []) {
            const id = Number(rawId);
            if (!Number.isInteger(id) || id < 0 || users.includes(id)) continue;
            users.push(id);
        }
        if (users.length === 0) continue;
        const existing = byEmoji.get(emoji);
        if (existing) {
            for (const id of users) if (!existing.includes(id)) existing.push(id);
            continue;
        }
        if (byEmoji.size >= MAX_REACTIONS) continue;
        byEmoji.set(emoji, users);
    }
    return [...byEmoji.entries()].map(([emoji, users]) => ({ emoji, users }));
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

export function reactionSignature(reactions) {
    return normalizeReactions(reactions)
        .map((entry) => `${entry.emoji}:${entry.users.join(',')}`)
        .join('|');
}
