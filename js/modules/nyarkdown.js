import { createNyarkDownRenderer } from '../../nap_modules/nyaitter/nyarkdown/dist/index.js';

export {
    findAttachReferences,
    resolveBracketTagName,
    resolveStandaloneTagName,
    createAttachElementRegex,
    attachNyarkDownAnimation,
    observeNyarkDownVisibility,
    countEffectiveCharacters,
} from '../../nap_modules/nyaitter/nyarkdown/dist/index.js';
import { getCurrentUser } from '../state.js';
import { ICONS } from '../icons.js';
import { getCachedUser, getCachedUserByHandleId } from './cache.js';
import { t } from './i18n.js';
import { getHubEmojiImage, hasHubEmojiCandidate, loadHubEmojiSets } from './hub.js';

// ルート直下絶対パス (/emoji/...) ではなく、このモジュール (js/modules/) からの
// 相対で解決する。プロキシ配下のパス接頭辞を保つ。
const EMOJI_BASE_URL = new URL('../../emoji/', import.meta.url);

export let customEmojiIds = [];
export let customEmojiSet = new Set();
export let customEmojiFormats = new Map();

// NEmoji のID一覧。ビルトインのうち、ここに無いものは NXEmoji として扱う
export const nEmojiIds = [
    'neko',
    'smile',
    'he-',
    'huh',
    'angry',
    'good',
    'bad',
    'right',
    'left',
    'sinu',
    'what',
    'paper',
    'x',
    'write',
    'semicolon',
    'star',
    'reply',
    'nyaitterteam-bug',
    'nyaitterteam',
    'repost',
    'like',
    'explosion',
    'veryx2-long-cat',
    'exclamation',
    'tmt',
    'vrc',
    'emoji',
    'question',
    'nemui',
    'kirakira',
    'danger',
    'dame',
    'nyax',
    'nyaitter',
    'crew',
    'nekochat',
    'sitai',
    'ecb',
    'srb',
    'onigiri',
    'sushi',
];
export const nEmojiIdSet = new Set(nEmojiIds);

export const customEmojiPromise = (async () => {
    try {
        const res = await fetch(new URL('list.json', EMOJI_BASE_URL), { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const list = await res.json();
        const emojiList = Array.isArray(list) ? list : [];
        customEmojiIds = [
            ...new Set(
                emojiList
                    .map((emoji) => String(emoji?.id || ''))
                    .filter((id) => /^[A-Za-z0-9_-]{1,80}$/.test(id)),
            ),
        ].sort((a, b) => b.length - a.length || a.localeCompare(b));
        customEmojiSet = new Set(customEmojiIds);
        customEmojiFormats = new Map();
        for (const emoji of emojiList) {
            const id = String(emoji?.id || '');
            const ext = String(emoji?.ext || '').toLowerCase();
            if (customEmojiSet.has(id) && /^[a-z0-9]{1,10}$/.test(ext)) {
                customEmojiFormats.set(id, ext);
            }
        }
        return emojiList;
    } catch (error) {
        console.warn('[emoji] Custom emoji list could not be loaded:', error);
        customEmojiIds = [];
        customEmojiSet = new Set();
        customEmojiFormats = new Map();
        return [];
    }
})();

const renderer = createNyarkDownRenderer({
    resolveUserById: (id, userCache) => getCachedUser(id, userCache),
    resolveUserByHandleId: (handleId, userCache) => getCachedUserByHandleId(handleId, userCache),
    getEmojiSetting: () => getCurrentUser()?.settings?.emoji || 'twemoji',
    getCustomEmojiSet: () => customEmojiSet,
    getCustomEmojiFormats: () => customEmojiFormats,
    customEmojiBaseUrl: EMOJI_BASE_URL.href,
    spoilerLabel: () => t('nyarkdown.spoiler_label'),
    alertLabels: () => ({
        note: t('nyarkdown.alert_note'),
        tip: t('nyarkdown.alert_tip'),
        important: t('nyarkdown.alert_important'),
        warning: t('nyarkdown.alert_warning'),
        caution: t('nyarkdown.alert_caution'),
    }),
    copyLabel: () => t('common.copy'),
    copyIcon: ICONS.copy,
});

void loadHubEmojiSets();

const HUB_EMOJI_TOKEN_PATTERN = /_([A-Za-z0-9_-]{1,40}):([A-Za-z0-9_-]{1,40})_/g;

function hubEmojiMarkup(token, { editorSyntax = false } = {}) {
    const image = getHubEmojiImage(token);
    if (!image) return null;
    const img = `<img src="${image.url}" alt="_${token}_" data-emoji-id="${token}" style="height: 1.2em; vertical-align: -0.2em; margin: 0 0.05em;" class="nyaitter-emoji">`;
    if (!editorSyntax) return img;
    return `<span class="markdown-editor-emoji" data-emoji-id="${token}" contenteditable="false">${img}</span>`;
}

function replaceHubEmojiTokens(html, { editorSyntax = false } = {}) {
    if (!hasHubEmojiCandidate(html)) return html;
    const template = document.createElement('template');
    template.innerHTML = html;
    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    for (const node of textNodes) {
        if (node.parentElement?.closest('code, pre, a, textarea, script, style')) continue;
        const text = node.nodeValue || '';
        if (!text.includes('_')) continue;
        HUB_EMOJI_TOKEN_PATTERN.lastIndex = 0;
        if (!HUB_EMOJI_TOKEN_PATTERN.test(text)) continue;
        const fragment = document.createDocumentFragment();
        let cursor = 0;
        HUB_EMOJI_TOKEN_PATTERN.lastIndex = 0;
        let match;
        while ((match = HUB_EMOJI_TOKEN_PATTERN.exec(text)) !== null) {
            const token = `${match[1]}:${match[2]}`;
            const markup = hubEmojiMarkup(token, { editorSyntax });
            if (!markup) {
                HUB_EMOJI_TOKEN_PATTERN.lastIndex = match.index + 1;
                continue;
            }
            if (match.index > cursor) fragment.append(document.createTextNode(text.slice(cursor, match.index)));
            const holder = document.createElement('template');
            holder.innerHTML = markup;
            fragment.append(holder.content);
            cursor = match.index + match[0].length;
        }
        if (cursor === 0) continue;
        if (cursor < text.length) fragment.append(document.createTextNode(text.slice(cursor)));
        node.replaceWith(fragment);
    }
    return template.innerHTML;
}

export function getEmoji(str) {
    return replaceHubEmojiTokens(renderer.getEmoji(str));
}

/**
 * NyarkDown本文を安全なHTMLへ変換します。
 *
 * @param {string} text 変換対象の本文
 * @param {Map} userCache メンション解決に利用するユーザーキャッシュ
 * @param {object} options 表示場所ごとの機能設定
 * @returns {string} サニタイズ済みHTML
 */
export function renderNyarkDown(text, userCache = new Map(), options = {}) {
    const html = renderer.renderNyarkDown(text, { ...options, userCache });
    return replaceHubEmojiTokens(html, { editorSyntax: Boolean(options.editorSyntax) });
}

export function validateNyarkDown(source) {
    return renderer.validateNyarkDown(source);
}
