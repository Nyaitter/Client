import { createNyarkDownRenderer, resolveBracketTagName, resolveStandaloneTagName } from '../../nap_modules/nyaitter/nyarkdown/dist/index.js';

export { resolveBracketTagName, resolveStandaloneTagName };

export {
    findAttachReferences,
    createAttachElementRegex,
    attachNyarkDownAnimation,
    observeNyarkDownVisibility,
    countEffectiveCharacters,
} from '../../nap_modules/nyaitter/nyarkdown/dist/index.js';
import { getAllUsersCache, getCurrentUser } from '../state.js';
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
const PLAIN_TEXT_PATTERN = /^[^\x00-\x09\x0b-\x1f\x7f]+$/;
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

const PLAIN_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\n': '<br>' };

function escapePlainText(text) {
    if (!/[&<>"\n]/.test(text)) return text;
    return text.replace(/[&<>"\n]/g, (char) => PLAIN_ESCAPES[char]);
}

// メンションとして解決できる @ の形を調べる。解決できればその長さと
// 利用者を返し、判定を避けるべき形では blocked を返す。
function mentionAt(text, index, userCache) {
    if (userCache && userCache.size > 0 && userCache !== getAllUsersCache()) {
        return { blocked: true };
    }
    const rest = text.slice(index + 1, index + 80);
    const digits = /^\d+/.exec(rest);
    if (digits) {
        if (digits[0].length > 10) return { blocked: true };
        const user = getCachedUser(Number(digits[0]), userCache);
        if (user) return { length: 1 + digits[0].length, user };
        return null;
    }
    const handle = /^[A-Za-z0-9._!$(),-]+/.exec(rest);
    if (!handle) return null;
    const run = handle[0];
    if (run.length <= 32) {
        const user = getCachedUserByHandleId(run, userCache);
        return user ? { length: 1 + run.length, user } : null;
    }
    const user = getCachedUserByHandleId(run.slice(0, 32), userCache);
    if (user) return { length: 33, user };
    for (let length = 1; length < 32; length++) {
        if (getCachedUserByHandleId(run.slice(0, length), userCache)) return { blocked: true };
    }
    return null;
}

function plainMentionsOk(text, userCache) {
    let index = text.indexOf('@');
    while (index !== -1) {
        if (mentionAt(text, index, userCache)) return false;
        index = text.indexOf('@', index + 1);
    }
    return true;
}

// 装飾タグやリンク、添付、脚注になる括弧は除く。
function plainBracketsOk(text) {
    if (/\[\[.*\]\]/s.test(text) || /\[.*\]\(/s.test(text)) return false;
    for (const match of text.matchAll(/\[([^\]]*)\]/g)) {
        const inner = match[1];
        if (inner.includes('=') || inner.startsWith('/') || inner.startsWith('^')) return false;
        if (resolveBracketTagName(inner) || resolveStandaloneTagName(inner)) return false;
    }
    return true;
}

function hasCustomEmojiToken(text) {
    for (let index = text.indexOf('_'); index !== -1; index = text.indexOf('_', index + 1)) {
        const run = /^[A-Za-z0-9_-]+/.exec(text.slice(index + 1, index + 82));
        if (!run) continue;
        for (let length = 1; length < run[0].length; length++) {
            if (run[0][length] === '_' && customEmojiSet.has(run[0].slice(0, length))) return true;
        }
    }
    return false;
}

function renderPlainInline(text, userCache) {
    if (!text || text.trim() === '' || text.startsWith('\n') || text.endsWith('\n')) return null;
    if (PLAIN_TEXT_SIMPLE_PATTERN.test(text)) {
        if (PLAIN_TEXT_SIMPLE_BLOCK_PATTERN.test(text)) return null;
        return text.replaceAll('"', '&quot;').replaceAll('\n', '<br>');
    }
    if (!PLAIN_TEXT_PATTERN.test(text) || PLAIN_TEXT_MARKUP_PATTERN.test(text)) return null;
    if (text.includes('"') && (text.includes('@') || (text.includes('[') && text.includes(']')))) return null;
    if (/(^|\n)[ \t]+($|\n)/.test(text)
        && (text.includes('@') || (text.includes('[') && text.includes(']')))) return null;
    if ((text.includes('@') || (text.includes('[') && text.includes(']')))
        && hasCustomEmojiToken(text)) return null;
    if (!plainBracketsOk(text)) return null;
    if (text.includes('@') && !plainMentionsOk(text, userCache)) return null;
    return escapePlainText(text);
}

function renderPlainText(text, userCache) {
    const inner = renderPlainInline(text, userCache);
    return inner === null ? null : `<p>${inner}</p>`;
}

// 単純な形のインライン記法だけを含む本文は、記法の部分を置き換えて
// 残りが平文として出せる場合に限り、そのまま組み立てる。
const INLINE_TOKEN_PATTERNS = {
    '*': [
        ['strong', /\*\*([^*\n]+)\*\*/y],
        ['em', /\*([^*\n]+)\*/y],
    ],
    '~': [
        ['del', /~~([^~\n]+)~~/y],
        ['sub', /~([^~\n]+)~/y],
    ],
    '=': [['mark', /==([^=\n]+)==/y]],
    '+': [['ins', /\+\+([^+\n]+)\+\+/y]],
    '|': [['spoiler', /\|\|([^|\n]+)\|\|/y]],
    '^': [['sup', /\^([^^\n]+)\^/y]],
    '`': [['code', /`[^`\n]+`/y]],
    '[': [['link', /\[([^\[\]\n]+)\]\((https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/y]],
    '#': [['hashtag', /#([A-Za-z0-9_-]+)(?=[ \n]|$)/y]],
    h: [['bareUrl', /https?:\/\/(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?::\d+)?(?:\/[A-Za-z0-9\-._!$&'()+;:%@\/]*)?(?:\?[A-Za-z0-9\-._!$&'()+;=%@]*)?(?:#[A-Za-z0-9\-._!$&'()+;:%@]*)?/y]],
};

const INLINE_CONTENT_PATTERN = /^[^\x00-\x09\x0b-\x1f\x7f*@#[\]`~^|\\<>&{}]+$/;
const INLINE_URL_PATTERN = /^[A-Za-z0-9\-._~:\/?#!$&'()*+,;=%]+$/;

function inlineContentOk(content) {
    return INLINE_CONTENT_PATTERN.test(content)
        && !content.includes('://')
        && !content.includes('==')
        && !content.includes('++')
        && !(content.includes('_') && HUB_EMOJI_HEAD_PATTERN.test(content));
}

function inlineLinkHtml(url, labelHtml) {
    let href;
    try {
        href = new URL(url).href;
    } catch {
        return null;
    }
    return `<a href="${escapePlainText(href)}" target="_blank" rel="noopener noreferrer">${labelHtml}</a>`;
}

function inlineTokenHtml(kind, match, userCache) {
    const content = match[1];
    if (kind === 'code') {
        return `<code>${escapePlainText(match[0].slice(1, -1))}</code>`;
    }
    if (kind === 'link') {
        if (!inlineContentOk(content) || !INLINE_URL_PATTERN.test(match[2])
            || match[2].includes('@')) return null;
        return inlineLinkHtml(match[2], escapePlainText(content));
    }
    if (kind === 'bareUrl') {
        const url = match[0];
        const host = url.split('/')[2] || '';
        if (!host.includes('.') || url.includes('==') || url.includes('++')
            || /&[A-Za-z][A-Za-z0-9]*;/.test(url)
            || /[.,!?)\]}'";:]$/.test(url)) return null;
        return inlineLinkHtml(url, escapePlainText(url));
    }
    if (kind === 'hashtag') {
        if (/^\d+$/.test(content) && getCachedUser(Number(content), userCache)) return null;
        return `<a href="#search/${encodeURIComponent(content)}">#${content}</a>`;
    }
    if (!inlineContentOk(content)) return null;
    const escaped = escapePlainText(content);
    if (kind === 'strong') return `<strong>${escaped}</strong>`;
    if (kind === 'em') return `<em>${escaped}</em>`;
    if (kind === 'del') return `<del>${escaped}</del>`;
    if (kind === 'sub') return `<sub>${escaped}</sub>`;
    if (kind === 'mark') return `<mark class="markdown-mark">${escaped}</mark>`;
    if (kind === 'ins') return `<ins>${escaped}</ins>`;
    if (kind === 'sup') return `<sup>${escaped}</sup>`;
    const label = escapePlainText(t('nyarkdown.spoiler_label'));
    return `<span class="markdown-spoiler" role="button" tabindex="0" aria-expanded="false" aria-label="${label}"><span class="markdown-spoiler-content" aria-hidden="true">${escaped}</span></span>`;
}

const INLINE_CANDIDATE_PATTERN = /@|\*|~|==|\+\+|\|\||\^|`|\[|#|https?:\/\//g;

function renderSimpleInlineInner(text, userCache) {
    if (text.includes('\uE000') || text.includes('\uE001')) return null;
    if (text.includes('"') || hasCustomEmojiToken(text)) return null;
    if (/(^|\n)[ \t]+($|\n)/.test(text)) return null;
    if (/(^|\n)(?:[-+*] |\d{1,3}[.)] |#{1,6}[ \t]|> )|\n[ \t]*\n/.test(text)) return null;
    const tokens = [];
    const parts = [];
    let segmentStart = 0;
    INLINE_CANDIDATE_PATTERN.lastIndex = 0;
    let candidate;
    while ((candidate = INLINE_CANDIDATE_PATTERN.exec(text)) !== null) {
        const index = candidate.index;
        const char = text[index];
        let length = 0;
        let html = null;
        if (char === '@') {
            const mention = mentionAt(text, index, userCache);
            if (mention?.blocked) return null;
            if (!mention?.user) continue;
            if (text[index - 1] === '\\') return null;
            const name = mention.user.name;
            const id = Number(mention.user.id);
            if (typeof name !== 'string' || !name || !Number.isInteger(id)
                || /[\x00-\x1f\x7f]/.test(name) || HUB_EMOJI_HEAD_PATTERN.test(name)) return null;
            const label = name
                .replaceAll('&', '&amp;')
                .replaceAll('<', '&lt;')
                .replaceAll('>', '&gt;');
            html = `<a href="#profile/${id}">@${label}</a>`;
            length = mention.length;
        } else {
            let kind = null;
            let match = null;
            for (const [candidateKind, pattern] of INLINE_TOKEN_PATTERNS[char]) {
                pattern.lastIndex = index;
                match = pattern.exec(text);
                if (match) {
                    kind = candidateKind;
                    break;
                }
            }
            if (!match) {
                // 対にならない記号が残る形は、解釈が変わりうるため除く。
                if (char === '*' || char === '`' || char === '~' || char === '^'
                    || char === '=' || char === '+' || char === '|') return null;
                continue;
            }
            const before = text[index - 1];
            const after = text[index + match[0].length];
            if (before === '\\') return null;
            if (kind === 'link'
                && (after === '(' || /[A-Za-z0-9]/.test(after || '')
                    || text.includes('](', index + match[0].length)
                    || text.lastIndexOf('[', index - 1) > text.lastIndexOf(']', index - 1))) return null;
            const delimiter = match[0][0];
            if (before === delimiter || after === delimiter) return null;
            if (kind === 'bareUrl' && after !== undefined
                && after.charCodeAt(0) < 128 && !/\s/.test(after)) return null;
            html = inlineTokenHtml(kind, match, userCache);
            if (html === null) return null;
            length = match[0].length;
        }
        parts.push(text.slice(segmentStart, index), `\uE000${tokens.length}\uE001`);
        tokens.push(html);
        segmentStart = index + length;
        INLINE_CANDIDATE_PATTERN.lastIndex = segmentStart;
    }
    if (tokens.length === 0) return null;
    parts.push(text.slice(segmentStart));
    const plain = renderPlainInline(parts.join(''), userCache);
    if (plain === null) return null;
    return plain.replace(/\uE000(\d+)\uE001/g, (whole, tokenIndex) => tokens[Number(tokenIndex)]);
}

function renderSimpleInline(text, userCache) {
    const inner = renderSimpleInlineInner(text, userCache);
    return inner === null ? null : `<p>${inner}</p>`;
}

// 見出し・リスト・引用・表・区切り・段落の区切りだけからなる本文は、
// 行単位で分けて各部分を平文・単純インラインと同じ判定で組み立てる。
// 判定に合わない部分があれば本文全体を通常の解釈へ回す。
const BLOCK_HEADING_PATTERN = /^(#{1,6})[ \t]+(.*)$/;
const BLOCK_UL_PATTERN = /^[-+*][ \t]+(.*)$/;
const BLOCK_OL_PATTERN = /^\d{1,3}[.)][ \t]+(.*)$/;
const BLOCK_HR_PATTERN = /^([-*_])\1{2,}[ \t]*$/;
const BLOCK_TABLE_SEPARATOR_CELL = /^:?-{2,}:?$/;

function renderBlockInline(text, userCache) {
    if (text === '') return '';
    if (hasCustomEmojiToken(text)) return null;
    const plain = renderPlainInline(text, userCache);
    if (plain !== null) return plain;
    return renderSimpleInlineInner(text, userCache);
}

function splitTableRow(line) {
    let row = line;
    if (row.startsWith('|')) row = row.slice(1);
    if (row.endsWith('|')) row = row.slice(0, -1);
    return row.split('|').map((cell) => cell.trim());
}

function tableSeparatorAligns(line) {
    if (!line.includes('|') || line !== line.trim() || line.includes('\\')) return null;
    const cells = splitTableRow(line);
    const aligns = [];
    for (const cell of cells) {
        if (!BLOCK_TABLE_SEPARATOR_CELL.test(cell)) return null;
        aligns.push(cell.startsWith(':') && cell.endsWith(':') ? 'center'
            : cell.endsWith(':') ? 'right'
            : cell.startsWith(':') ? 'left' : null);
    }
    return aligns;
}

function isTableStart(lines, index) {
    const line = lines[index];
    return line.includes('|') && line === line.trim() && !line.includes('\\')
        && index + 1 < lines.length && tableSeparatorAligns(lines[index + 1]) !== null;
}

function isBlockStart(lines, index) {
    const line = lines[index];
    return BLOCK_HEADING_PATTERN.test(line) || BLOCK_HR_PATTERN.test(line)
        || BLOCK_UL_PATTERN.test(line) || BLOCK_OL_PATTERN.test(line)
        || line.startsWith('> ') || isTableStart(lines, index);
}

function renderBlockText(text, userCache) {
    if (text.includes('\r') || text.includes('\uE000') || text.includes('\uE001')) return null;
    const lines = text.split('\n');
    const parts = [];
    let structural = false;
    let index = 0;
    while (index < lines.length) {
        const line = lines[index];
        if (line.trim() === '') {
            parts.push('<p class="markdown-empty-line"><br></p>');
            structural = true;
            index++;
            continue;
        }
        const heading = BLOCK_HEADING_PATTERN.exec(line);
        if (heading && heading[2].trim() !== '') {
            const inner = renderBlockInline(heading[2], userCache);
            if (inner === null) return null;
            parts.push(`<h${heading[1].length}>${inner}</h${heading[1].length}>`);
            structural = true;
            index++;
            continue;
        }
        if (BLOCK_HR_PATTERN.test(line)) {
            parts.push('<hr class="markdown-hr">');
            structural = true;
            index++;
            continue;
        }
        const ul = BLOCK_UL_PATTERN.exec(line);
        const ol = ul ? null : BLOCK_OL_PATTERN.exec(line);
        if ((ul || ol) && (ul || ol)[1] !== '') {
            const pattern = ul ? BLOCK_UL_PATTERN : BLOCK_OL_PATTERN;
            const items = [];
            while (index < lines.length) {
                const item = pattern.exec(lines[index]);
                if (!item || item[1] === '') break;
                if (/^\[[ xX]\](?:[ \t]|$)/.test(item[1])) return null;
                const inner = renderBlockInline(item[1], userCache);
                if (inner === null) return null;
                items.push(`<li>${inner}</li>`);
                index++;
            }
            const tag = ul ? 'ul' : 'ol';
            parts.push(`<${tag}>${items.join('')}</${tag}>`);
            structural = true;
            continue;
        }
        if (line.startsWith('> ')) {
            const quoted = [];
            while (index < lines.length && lines[index].startsWith('> ')) {
                const content = lines[index].slice(2);
                if (content.startsWith('[!')) return null;
                const inner = renderBlockInline(content, userCache);
                if (inner === null) return null;
                quoted.push(inner);
                index++;
            }
            parts.push(`<blockquote>${quoted.join('<br>')}</blockquote>`);
            structural = true;
            continue;
        }
        if (isTableStart(lines, index)) {
            const headerCells = splitTableRow(line);
            const aligns = tableSeparatorAligns(lines[index + 1]);
            const style = (column) => aligns[column] ? ` style="text-align:${aligns[column]}"` : '';
            const header = [];
            for (let column = 0; column < headerCells.length; column++) {
                const inner = renderBlockInline(headerCells[column], userCache);
                if (inner === null) return null;
                header.push(`<th${style(column)}>${inner}</th>`);
            }
            index += 2;
            const rows = [];
            while (index < lines.length && lines[index].includes('|')) {
                const rowLine = lines[index];
                if (rowLine !== rowLine.trim() || rowLine.includes('\\')) return null;
                const cells = splitTableRow(rowLine);
                const row = [];
                for (let column = 0; column < headerCells.length; column++) {
                    const inner = renderBlockInline(cells[column] ?? '', userCache);
                    if (inner === null) return null;
                    row.push(`<td${style(column)}>${inner}</td>`);
                }
                rows.push(`<tr>${row.join('')}</tr>`);
                index++;
            }
            parts.push(`<div class="markdown-table-wrapper"><table class="markdown-table"><thead><tr>${header.join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`);
            structural = true;
            continue;
        }
        const paragraph = [line];
        index++;
        while (index < lines.length && lines[index].trim() !== '' && !isBlockStart(lines, index)) {
            paragraph.push(lines[index]);
            index++;
        }
        const inner = renderBlockInline(paragraph.join('\n'), userCache);
        if (inner === null) return null;
        parts.push(`<p>${inner}</p>`);
    }
    return structural ? parts.join('') : null;
}

// 言語指定のあるコードブロックと平文の段落だけからなる本文は、
// フェンスの範囲をそのまま組み立てる。言語指定が無いものは言語の
// 推定が要るため除く。空行を含むフェンスや、見出し・リスト等の
// 構造を含む本文も従来の解釈へ回す。
const CODE_LANGUAGE_NAMES = {
    javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python',
    rust: 'Rust', go: 'Go', java: 'Java', c: 'C', cpp: 'C++', csharp: 'C#',
    ruby: 'Ruby', php: 'PHP', html: 'HTML', css: 'CSS', json: 'JSON',
    yaml: 'YAML', sql: 'SQL', shell: 'Shell', markdown: 'Markdown', text: 'Text',
};
const CODE_LANGUAGE_ALIASES = {
    js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
    node: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python',
    python3: 'python', rb: 'ruby', rs: 'rust', golang: 'go', sh: 'shell',
    bash: 'shell', zsh: 'shell', console: 'shell', shellscript: 'shell',
    yml: 'yaml', h: 'c', hpp: 'cpp', cc: 'cpp', cxx: 'cpp', 'c++': 'cpp',
    cplusplus: 'cpp', cs: 'csharp', 'c#': 'csharp', html5: 'html',
    json5: 'json', jsonc: 'json', mysql: 'sql', postgres: 'sql',
    postgresql: 'sql', sqlserver: 'sql', text: 'text', txt: 'text', plain: 'text',
};

function codeLanguageName(info) {
    const token = info.trim().split(/\s+/)[0] || '';
    const normalized = token.replace(/^\.+/, '').toLowerCase();
    if (!normalized || normalized === 'md' || normalized === 'markdown') return null;
    const id = CODE_LANGUAGE_ALIASES[normalized]
        || (CODE_LANGUAGE_NAMES[normalized] ? normalized : null);
    if (id) return CODE_LANGUAGE_NAMES[id];
    return /^[a-z0-9+#-]{1,24}$/.test(normalized) ? token.slice(0, 24) : 'Text';
}

function renderFencedText(text, userCache) {
    if (!text.includes('```') || text.includes('\r')
        || text.includes('\uE000') || text.includes('\uE001')
        || hasCustomEmojiToken(text)) return null;
    const lines = text.split('\n');
    const parts = [];
    let fenced = false;
    let index = 0;
    while (index < lines.length) {
        const line = lines[index];
        if (line.trim() === '') {
            parts.push('<p class="markdown-empty-line"><br></p>');
            index++;
            continue;
        }
        const open = /^```([^`\r\n]*)$/.exec(line);
        if (open) {
            const name = codeLanguageName(open[1]);
            if (name === null) return null;
            let close = index + 1;
            while (close < lines.length && !/^```\s*$/.test(lines[close])) {
                if (lines[close].trim() === '' || isBlockStart(lines, close)) return null;
                close++;
            }
            if (close >= lines.length) return null;
            const code = lines.slice(index + 1, close).join('\n');
            if (/&(?:#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/.test(code)) return null;
            const label = escapeHTML(t('common.copy'));
            parts.push(
                '<div class="markdown-code-block"><div class="markdown-code-header" contenteditable="false">'
                + `<span class="markdown-code-language">${escapeHTML(name)}</span>`
                + `<button type="button" class="markdown-code-copy" aria-label="${label}" title="${label}">${ICONS.copy}</button></div>`
                + `<pre><code>${code.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')}</code></pre></div>`,
            );
            fenced = true;
            index = close + 1;
            continue;
        }
        if (isBlockStart(lines, index)) return null;
        const paragraph = [line];
        index++;
        while (index < lines.length && lines[index].trim() !== ''
            && !/^```[^`\r\n]*$/.test(lines[index]) && !isBlockStart(lines, index)) {
            paragraph.push(lines[index]);
            index++;
        }
        const inner = renderBlockInline(paragraph.join('\n'), userCache);
        if (inner === null) return null;
        parts.push(`<p>${inner}</p>`);
    }
    return fenced ? parts.join('') : null;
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
        const plain = renderPlainText(text, userCache);
        if (plain !== null) return plain;
        const fenced = renderFencedText(text, userCache);
        if (fenced !== null) {
            const replaced = replaceHubEmojiTokens(fenced);
            ensureSvgEmoji(replaced);
            return replaced;
        }
        const simple = renderSimpleInline(text, userCache);
        if (simple !== null) return simple;
        const block = renderBlockText(text, userCache);
        if (block !== null) return block;
    }
    const html = renderer.renderNyarkDown(text, { ...options, userCache });
    const replaced = replaceHubEmojiTokens(html, { editorSyntax: Boolean(options.editorSyntax) });
    ensureSvgEmoji(replaced);
    return replaced;
}

export function validateNyarkDown(source) {
    return renderer.validateNyarkDown(source);
}
