// Shared resolution of the exact identifiers shown in the custom emoji picker.
import { clientBase } from '../utils/clientBase.js';
import customEmojiCatalog from '../customEmojiCatalog.js';
import { getHubEmojiImage } from './hubEmoji.js';

const emojiBase = new URL('emoji/', clientBase);
export function nyaitterEmojiUrl(id) {
    return `${emojiBase.href}${encodeURIComponent(id)}.${customEmojiCatalog[id] || 'svg'}`;
}

export function resolveEmojiImage(value) {
    if (typeof value !== 'string') return null;
    const builtIn = /^_([A-Za-z0-9_-]{1,80})_$/.exec(value);
    if (builtIn && Object.hasOwn(customEmojiCatalog, builtIn[1])) {
        return { url: nyaitterEmojiUrl(builtIn[1]), name: builtIn[1], format: customEmojiCatalog[builtIn[1]] || 'svg' };
    }
    const hub = /^_([A-Za-z0-9_-]{1,40}):([A-Za-z0-9_-]{1,40})_$/.exec(value);
    return hub ? getHubEmojiImage(`${hub[1]}:${hub[2]}`) : null;
}
