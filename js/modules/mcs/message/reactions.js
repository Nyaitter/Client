// Server-backed message reactions. Messages carry
// [{ emoji, users: [userId] }] from the DM conversation API.

const MAX_EMOJI_LENGTH = 16;
const MAX_EMOJI_CODE_POINTS = 8;
const CUSTOM_REACTION_TOKEN = /^_(?:[A-Za-z0-9_-]{1,80}|[A-Za-z0-9_-]{1,40}:[A-Za-z0-9_-]{1,40})_$/;
const MAX_REACTIONS = 20;
const DEFAULT_CUSTOM_REACTIONS = Object.freeze(['_good_', '_like_', '_smile_', '_tmt_']);

export function normalizeEmoji(value) {
    if (typeof value !== 'string') return '';
    const emoji = value.trim();
    if (CUSTOM_REACTION_TOKEN.test(emoji)) return emoji;
    if (!emoji || emoji.length > MAX_EMOJI_LENGTH) return '';
    if ([...emoji].length > MAX_EMOJI_CODE_POINTS) return '';
    if (/[\u0000-\u001f\u007f-\u009f<>&"']/.test(emoji)) return '';
    return emoji;
}

export function isCustomReaction(value) {
    return typeof value === 'string' && CUSTOM_REACTION_TOKEN.test(value);
}

function relatedFeatures(message) {
    // Never score ciphertext, attachment metadata or text from another room.
    const content = message?.e2e ? message._plaintext : (message?.content ?? message?.message);
    if (typeof content !== 'string') return new Set();
    const text = content.slice(0, 400).normalize('NFKC').toLowerCase();
    const features = new Set();
    for (const word of text.match(/[\p{L}\p{N}]+/gu) || []) {
        const chars = [...word];
        if (chars.length > 1) features.add(word);
        for (let i = 0; i + 1 < chars.length; i++) features.add(chars[i] + chars[i + 1]);
    }
    return features;
}

export function rankReactionSuggestions(target, messages, limit = 6) {
    const index = messages.indexOf(target);
    const local = index < 0 ? [] : messages.slice(Math.max(0, index - 20), index + 21);
    const candidates = new Set([...local, ...messages.slice(-80)]);
    const terms = relatedFeatures(target);
    const scores = new Map();
    for (const message of candidates) {
        if (!message || message.deleted || message.deleted_at || message._optimistic || message.type === 'system') continue;
        const reactions = normalizeReactions(message.reactions).filter(entry => isCustomReaction(entry.emoji));
        if (!reactions.length) continue;
        const tokens = relatedFeatures(message);
        let shared = 0;
        for (const term of tokens) if (terms.has(term)) shared++;
        const relevance = message === target ? 1 : shared && terms.size && tokens.size ? 2 * shared / (terms.size + tokens.size) : 0;
        const recent = Number.isFinite(Date.parse(message.created_at)) ? Date.parse(message.created_at) : 0;
        for (const { emoji, users } of reactions) {
            const score = scores.get(emoji) || { emoji, related: 0, use: 0, recent: 0 };
            score.related += relevance * users.length;
            score.use += users.length;
            score.recent = Math.max(score.recent, recent);
            scores.set(emoji, score);
        }
    }
    const ranked = [...scores.values()].sort((a, b) =>
        b.related - a.related || b.use - a.use || b.recent - a.recent || a.emoji.localeCompare(b.emoji)
    ).map(entry => entry.emoji);
    return [...new Set([...ranked, ...DEFAULT_CUSTOM_REACTIONS])].slice(0, Math.max(0, Math.min(6, limit)));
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
