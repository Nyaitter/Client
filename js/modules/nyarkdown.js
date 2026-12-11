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
import { getCachedHubEmojiSets, getHubEmojiImage, requestHubEmojiSets, addHubEmojiResolvedListener } from './hubEmoji.js';
import { escapeHTML, svgEmojiAttr } from '../utils/helpers.js';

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

const HUB_EMOJI_SET_PATTERN = /^_([A-Za-z0-9_-]{1,40}):/;

// セットごとの候補一覧は、トークンが出てくるたびに作り直さず控える。
const hubEmojiCandidatesBySet = new WeakMap();

function hubEmojiCandidates(set) {
    let candidates = hubEmojiCandidatesBySet.get(set);
    if (!candidates) {
        candidates = (set.emojis || [])
            .map((emoji) => String(emoji.id || ''))
            .filter(Boolean)
            .sort((a, b) => b.length - a.length);
        hubEmojiCandidatesBySet.set(set, candidates);
    }
    return candidates;
}

// text の index 位置にある Hub 絵文字トークンを、レジストリに実在する
// セットと絵文字の組み合わせで照合する。一致すれば token と長さを返す。
function matchHubEmojiToken(text, index) {
    const head = HUB_EMOJI_SET_PATTERN.exec(text.slice(index, index + 42));
    if (!head) return null;
    const set = getCachedHubEmojiSets().find((entry) => entry.id === head[1]);
    if (!set) return null;
    const rest = text.slice(index + head[0].length);
    const candidates = hubEmojiCandidates(set);
    for (const emojiId of candidates) {
        if (!rest.startsWith(emojiId)) continue;
        if (rest[emojiId.length] !== '_') continue;
        // 閉じの _ の直後が ID の続きの文字なら、より長い ID の途中とみなして一致させない。
        const after = rest[emojiId.length + 1];
        if (after !== undefined && /[A-Za-z0-9-]/.test(after)) continue;
        return { token: `${head[1]}:${emojiId}`, length: head[0].length + emojiId.length + 1 };
    }
    return null;
}

function hubEmojiMarkup(token, { editorSyntax = false } = {}) {
    const image = getHubEmojiImage(token);
    if (!image) return null;
    const img = `<img src="${escapeHTML(image.url)}" alt="_${escapeHTML(token)}_" data-emoji-id="${escapeHTML(token)}"${svgEmojiAttr(image.format)} style="height: 1.2em; vertical-align: -0.2em; margin: 0 0.05em;" class="nyaitter-emoji">`;
    if (!editorSyntax) return img;
    return `<span class="markdown-editor-emoji" data-emoji-id="${token}" contenteditable="false">${img}</span>`;
}

function replaceHubEmojiInTextNode(node, { editorSyntax = false } = {}) {
    const text = node.nodeValue || '';
    if (!text.includes('_')) return;
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    let replaced = false;
    let searchFrom = 0;
    while (searchFrom < text.length) {
        const open = text.indexOf('_', searchFrom);
        if (open === -1) break;
        const match = matchHubEmojiToken(text, open);
        const markup = match ? hubEmojiMarkup(match.token, { editorSyntax }) : null;
        if (!match || !markup) {
            // 未取得のセットらしい形なら、ID 指定で取りに行く。
            const head = HUB_EMOJI_SET_PATTERN.exec(text.slice(open, open + 42));
            if (head) requestHubEmojiSets([head[1]]);
            searchFrom = open + 1;
            continue;
        }
        if (open > cursor) fragment.append(document.createTextNode(text.slice(cursor, open)));
        const holder = document.createElement('template');
        holder.innerHTML = markup;
        fragment.append(holder.content);
        cursor = open + match.length;
        searchFrom = cursor;
        replaced = true;
    }
    if (!replaced) return;
    if (cursor < text.length) fragment.append(document.createTextNode(text.slice(cursor)));
    node.replaceWith(fragment);
}

const HUB_EMOJI_HEAD_PATTERN = /_[A-Za-z0-9_-]{1,40}:/;
const HUB_EMOJI_ENTITY_PATTERN = /&(?:#\d+|#x[0-9a-fA-F]+|lowbar|UnderBar|colon);/;

function replaceHubEmojiTokens(html, { editorSyntax = false } = {}) {
    // Hub絵文字の形が無い本文は、解析せずそのまま返す。
    if (!html || (!HUB_EMOJI_HEAD_PATTERN.test(html) && !HUB_EMOJI_ENTITY_PATTERN.test(html))) return html;
    const template = document.createElement('template');
    template.innerHTML = html;
    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    for (const node of textNodes) {
        if (node.parentElement?.closest('code, pre, a, textarea, script, style')) continue;
        replaceHubEmojiInTextNode(node, { editorSyntax });
    }
    return template.innerHTML;
}

// 取得が終わったセットのトークンを、表示済みの本文へ反映する。
function refreshHubEmojiTokensInDocument() {
    if (!document.body) return;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    for (const node of textNodes) {
        if (node.parentElement?.closest('code, pre, a, textarea, script, style, [contenteditable]')) continue;
        replaceHubEmojiInTextNode(node);
    }
    ensureSvgEmoji('nyaitter-emoji');
}

addHubEmojiResolvedListener(() => {
    refreshHubEmojiTokensInDocument();
});

// SVG 絵文字の取り込みは、絵文字を含む本文が出てきた時点で始める。
// 開始時に画面全体を走査するので、既に表示済みの分も対象になる。
let svgEmojiStarted = false;
function ensureSvgEmoji(html) {
    if (svgEmojiStarted || !html || !html.includes('emoji')) return;
    if (!html.includes('nyaitter-emoji') && !html.includes('data-svg-emoji')) return;
    svgEmojiStarted = true;
    void import('./svgEmoji.js').catch(() => { svgEmojiStarted = false; });
}

export function getEmoji(str) {
    const html = replaceHubEmojiTokens(renderer.getEmoji(str));
    ensureSvgEmoji(html);
    return html;
}

// 記法として解釈されない本文は、段落としてそのまま出せる。
// 対になる記号や行頭の記法、リンクやタグになる形は除く。
const PLAIN_TEXT_PATTERN = /^[^\x00-\x09\x0b-\x1f\x7f@]+$/;
const PLAIN_TEXT_SIMPLE_PATTERN = /^[^\x00-\x09\x0b-\x1f\x7f*_~`[\]{}<>|\\#@^&]+$/;
const PLAIN_TEXT_SIMPLE_BLOCK_PATTERN = /(^|\n)(?:[-+] |\d{1,3}[.)] )|\n[ \t]*\n|(^|\n)---[ ]*($|\n)|==[^=]+==|\+\+[^+]+\+\+|https?:\/\//i;
const PLAIN_TEXT_MARKUP_PATTERN = new RegExp([
    '\\n[ \\t]*\\n',
    '(^|\\n)(?:[-+*] |\\d{1,3}[.)] |#{1,6}[ \\t]|> )',
    '(^|\\n)(?:---+|\\*\\*\\*+|___+)[ ]*($|\\n)',
    '(^|\\n)\\s*\\|?[\\s:|-]*---[\\s:|-]*($|\\n)',
    '#[^\\s#]',
    '_[A-Za-z0-9_-]{1,40}:',
    '&(?:#|[a-zA-Z][a-zA-Z0-9]+|[a-zA-Z][a-zA-Z0-9]*;)',
    '\\\\[!-/:-@\\[-`{-~]',
    '\\*[^*]+\\*',
    '~[^~]+~',
    '\\^[^^]+\\^',
    '`[^`]+`',
    '==[^=]+==',
    '\\+\\+[^+]+\\+\\+',
    '\\|\\|[^|]+\\|\\|',
    'https?:\\/\\/',
].join('|'), 'i');

function renderPlainText(text) {
    if (!text || text.trim() === '' || text.startsWith('\n') || text.endsWith('\n')) return null;
    if (PLAIN_TEXT_SIMPLE_PATTERN.test(text)) {
        if (PLAIN_TEXT_SIMPLE_BLOCK_PATTERN.test(text)) return null;
        return `<p>${text.replaceAll('"', '&quot;').replaceAll('\n', '<br>')}</p>`;
    }
    if (!PLAIN_TEXT_PATTERN.test(text) || PLAIN_TEXT_MARKUP_PATTERN.test(text)) return null;
    if (text.includes('[') && text.includes(']')) return null;
    const escaped = text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll('\n', '<br>');
    return `<p>${escaped}</p>`;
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
    if (options.allowMarkdown && !options.editorSyntax && typeof text === 'string') {
        const plain = renderPlainText(text);
        if (plain !== null) return plain;
    }
    const html = renderer.renderNyarkDown(text, { ...options, userCache });
    const replaced = replaceHubEmojiTokens(html, { editorSyntax: Boolean(options.editorSyntax) });
    ensureSvgEmoji(replaced);
    return replaced;
}

export function validateNyarkDown(source) {
    return renderer.validateNyarkDown(source);
}
