import { getUrlAttachments, splitUrlAttachmentMode } from '../utils/urlAttachment.js';
import { clientBase } from '../utils/clientBase.js';
import { getAllUsersCache, getCurrentUser } from '../state.js';
import { ICONS } from '../icons.js';
import { getCachedUser, getCachedUserByHandleId } from './cache.js';
import { t } from './i18n.js';
import { getCachedHubEmojiSets, getHubEmojiImage, requestHubEmojiSets, addHubEmojiResolvedListener } from './hubEmoji.js';
import { escapeHTML, svgEmojiAttr } from '../utils/helpers.js';
import { normalizeCodeLanguage } from './codeLanguage.js';

// ルート直下絶対パス (/emoji/...) ではなく、このモジュール (js/modules/) からの
// 相対で解決する。プロキシ配下のパス接頭辞を保つ。
const EMOJI_BASE_URL = new URL('emoji/', clientBase);

import customEmojiCatalog from '../customEmojiCatalog.js';

export const customEmojiIds = Object.keys(customEmojiCatalog);
export const customEmojiSet = new Set(customEmojiIds);
export const customEmojiFormats = new Map(Object.entries(customEmojiCatalog));

let customEmojiRequest;
export function loadCustomEmojiList() {
    if (!customEmojiRequest) {
        customEmojiRequest = fetch(new URL('list.json', EMOJI_BASE_URL), { credentials: 'same-origin' })
            .then(response => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return response.json();
            })
            .catch(error => {
                customEmojiRequest = null;
                console.warn('[emoji] Custom emoji list could not be loaded:', error);
                return [];
            });
    }
    return customEmojiRequest;
}

// 本文を表示する画面で描画前に読み込む。
let nyarkdownLib = null;
let renderer = null;
let nyarkdownPromise = null;

export function ensureNyarkDownReady() {
    if (!nyarkdownPromise) {
        nyarkdownPromise = Promise.all([
            import('../../vendor/nyarkdown/dist/index.js'),
            import('../../vendor/twemoji/twemoji.min.js'),
        ]).then(
            ([lib, emoji]) => {
                globalThis.twemoji = emoji.default;
                nyarkdownLib = lib;
                renderer = lib.createNyarkDownRenderer({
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
                return lib;
            },
            (error) => {
                nyarkdownPromise = null;
                throw error;
            },
        );
    }
    return nyarkdownPromise;
}

export function resolveBracketTagName(name) {
    return nyarkdownLib ? nyarkdownLib.resolveBracketTagName(name) : null;
}

export function resolveStandaloneTagName(name) {
    return nyarkdownLib ? nyarkdownLib.resolveStandaloneTagName(name) : null;
}

export function findAttachReferences(text) {
    return nyarkdownLib ? nyarkdownLib.findAttachReferences(text) : [];
}

export function createAttachElementRegex() {
    return nyarkdownLib ? nyarkdownLib.createAttachElementRegex() : /$^/g;
}

export function countEffectiveCharacters(text) {
    return nyarkdownLib
        ? nyarkdownLib.countEffectiveCharacters(text)
        : [...String(text ?? '')].length;
}

export function expandAbbreviatedTags(text) {
    return nyarkdownLib
        ? nyarkdownLib.expandAbbreviatedTags(text)
        : String(text ?? '');
}

export function attachNyarkDownAnimation(...args) {
    if (nyarkdownLib) return nyarkdownLib.attachNyarkDownAnimation(...args);
    return {
        start() {},
        pause() {},
        resume() {},
        stop() {},
        destroy() {},
        setReducedMotion() {},
    };
}

export function observeNyarkDownVisibility(...args) {
    return nyarkdownLib ? nyarkdownLib.observeNyarkDownVisibility(...args) : () => {};
}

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
    return `<span class="markdown-editor-emoji" data-emoji-id="${escapeHTML(token)}" contenteditable="false">${img}</span>`;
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
            if (head) {
                requestHubEmojiSets([head[1]]);
                if (!getCachedHubEmojiSets().some((set) => set.id === head[1])) {
                    markHubEmojiPending(node);
                }
            }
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
    // 直下のテキストは親要素が無いため、印を付けた要素で包んで残す。
    for (const node of Array.from(template.content.childNodes)) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        if (!HUB_EMOJI_HEAD_PATTERN.test(node.nodeValue || '')) continue;
        if (hasUnresolvedHubEmojiTokenText(node.nodeValue)) {
            const holder = document.createElement('span');
            holder.setAttribute(HUB_EMOJI_PENDING_ATTRIBUTE, '1');
            node.replaceWith(holder);
            holder.append(node);
        }
    }
    return template.innerHTML;
}

const HUB_EMOJI_PENDING_ATTRIBUTE = 'data-hub-emoji-pending';
const HUB_EMOJI_HEAD_GLOBAL_PATTERN = /_[A-Za-z0-9_-]{1,40}:/g;

function hasUnresolvedHubEmojiTokenText(text) {
    if (!text || !text.includes('_')) return false;
    HUB_EMOJI_HEAD_GLOBAL_PATTERN.lastIndex = 0;
    let found;
    while ((found = HUB_EMOJI_HEAD_GLOBAL_PATTERN.exec(text)) !== null) {
        const setId = found[0].slice(1, -1);
        if (!getCachedHubEmojiSets().some((set) => set.id === setId)) return true;
    }
    return false;
}

function hasUnresolvedHubEmojiToken(element) {
    return hasUnresolvedHubEmojiTokenText(element.textContent || '');
}

function markHubEmojiPending(node) {
    const parent = node.parentElement;
    if (!parent) return;
    if (parent.closest('code, pre, a, textarea, script, style, [contenteditable]')) return;
    parent.setAttribute(HUB_EMOJI_PENDING_ATTRIBUTE, '1');
}

// 取得が終わったセットのトークンを、表示済みの本文へ反映する。
// 未解決トークンの残る要素だけを走査する。
function refreshHubEmojiTokensInDocument() {
    if (!document.body) return;
    const pending = document.querySelectorAll(`[${HUB_EMOJI_PENDING_ATTRIBUTE}]`);
    for (const element of pending) {
        if (!element.isConnected) continue;
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const textNodes = [];
        while (walker.nextNode()) textNodes.push(walker.currentNode);
        for (const node of textNodes) {
            if (node.parentElement?.closest('code, pre, a, textarea, script, style, [contenteditable]')) continue;
            replaceHubEmojiInTextNode(node);
        }
        if (!hasUnresolvedHubEmojiToken(element)) {
            element.removeAttribute(HUB_EMOJI_PENDING_ATTRIBUTE);
        }
    }
    ensureSvgEmoji('nyaitter-emoji');
}

let hubEmojiRefreshTimer = null;
addHubEmojiResolvedListener(() => {
    if (hubEmojiRefreshTimer !== null) return;
    hubEmojiRefreshTimer = setTimeout(() => {
        hubEmojiRefreshTimer = null;
        refreshHubEmojiTokensInDocument();
    }, 0);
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
    const html = replaceHubEmojiTokens(renderer ? renderer.getEmoji(str) : str);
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
    if ((text[0] === ' ' || text[0] === '\t') && /^[ \t]+\n/.test(text)) return null;
    const lastChar = text[text.length - 1];
    if ((lastChar === ' ' || lastChar === '\t') && /\n[ \t]+$/.test(text)) return null;
    if (PLAIN_TEXT_SIMPLE_PATTERN.test(text)) {
        if (PLAIN_TEXT_SIMPLE_BLOCK_PATTERN.test(text)) return null;
        return text.replaceAll('"', '&quot;').replaceAll('\n', '<br>');
    }
    if (!PLAIN_TEXT_PATTERN.test(text) || PLAIN_TEXT_MARKUP_PATTERN.test(text)) return null;
    if (text.includes('"') && (text.includes('@') || (text.includes('[') && text.includes(']')))) return null;
    if (/(^|\n)[ \t]+($|\n)/.test(text)
        && (text.includes('@') || (text.includes('[') && text.includes(']')))) return null;
    if (hasCustomEmojiToken(text)) return null;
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
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return null;
    }
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
        return null;
    }
    return `<a href="${escapePlainText(parsed.href)}" target="_blank" rel="noopener noreferrer">${labelHtml}</a>`;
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
                    || (index > 0 && text.lastIndexOf('[', index - 1) > text.lastIndexOf(']', index - 1)))) return null;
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

function renderBlockInline(text, userCache, allowDecorations = false, blockStyle = null) {
    if (text === '') return '';
    if (hasCustomEmojiToken(text)) return null;
    const plain = renderPlainInline(text, userCache);
    if (plain !== null) return plain;
    if (allowDecorations) {
        const decorated = renderDecoratedInline(text, userCache, true, blockStyle);
        if (decorated !== null) return decorated;
    }
    return renderSimpleInlineInner(text, userCache);
}

// align と indent は要素自体の配置になる。最初に現れた値が残る。
function blockStyleAttr(blockStyle) {
    if (!blockStyle || (blockStyle.align == null && blockStyle.indent == null)) return '';
    const declarations = [];
    if (blockStyle.align != null) declarations.push(`text-align:${blockStyle.align}`);
    if (blockStyle.indent != null) declarations.push(`text-indent:${blockStyle.indent}em`);
    return ` style="${declarations.join(';')}"`;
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

// 装飾タグと平文・メンション・ハッシュタグ・URL・ルビ・tip と
// 単純なインライン記法だけからなる本文は、装飾の状態を追いながら
// 区間ごとに組み立てる。判定に合わない形は通常の解釈へ回す。
const DECO_COLOR_NAMES = new Set([
    'black', 'silver', 'gray', 'grey', 'white', 'maroon', 'red', 'purple',
    'fuchsia', 'green', 'lime', 'olive', 'yellow', 'navy', 'blue', 'teal',
    'aqua', 'orange', 'pink', 'brown', 'magenta', 'cyan',
]);
const DECO_FONT_FAMILIES = {
    serif: 'font-family:&quot;Hiragino Mincho ProN&quot;,&quot;Yu Mincho&quot;,&quot;MS PMincho&quot;,serif',
    sans: 'font-family:&quot;Hiragino Kaku Gothic ProN&quot;,&quot;Yu Gothic&quot;,&quot;MS PGothic&quot;,sans-serif',
    mono: 'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
};
const DECO_FLAG_NAMES = new Set(['u', 'wave', 'double', 'dot', 'vertical']);
const DECO_ORIGINS = new Set([
    'center', 'left', 'right', 'top', 'bottom',
    'left-top', 'left-bottom', 'right-top', 'right-bottom',
]);
const DECO_FLIPS = new Set(['x', 'y', 'xy', 'none']);
const DECO_SHAPES = new Set(['none', 'circle', 'round']);
const DECO_TAG_PATTERN = /\[(\/?)([A-Za-z]+)?(?:=([^\]]*))?\]/y;
const DECO_TAG_SCAN_PATTERN = /\[\/?([A-Za-z]+)(?:=[^\]]*)?\]/g;
// 移動量の単位は、区間に全角文字を含むかどうかで変わる。
const DECO_WIDE_PATTERN = /[\u1100-\u115f\u2329\u232a\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4c6\ua960-\ua97c\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe52\ufe54-\ufe66\ufe68-\ufe6b\uff00-\uff60\uffe0-\uffe6\u{16fe0}-\u{16fe4}\u{17000}-\u{1884f}\u{18b00}-\u{18cd5}\u{1b000}-\u{1b152}\u{1b164}-\u{1b167}\u{1b170}-\u{1b2fb}\u{1f004}\u{1f0cf}\u{1f18e}\u{1f191}-\u{1f19a}\u{1f200}-\u{1f202}\u{1f210}-\u{1f23b}\u{1f240}-\u{1f248}\u{1f250}-\u{1f251}\u{1f260}-\u{1f265}\u{1f300}-\u{1f320}\u{1f32d}-\u{1f335}\u{1f337}-\u{1f37c}\u{1f37e}-\u{1f393}\u{1f3a0}-\u{1f3ca}\u{1f3cf}-\u{1f3d3}\u{1f3e0}-\u{1f3f0}\u{1f3f4}\u{1f3f8}-\u{1f43e}\u{1f440}\u{1f442}-\u{1f4fc}\u{1f4ff}-\u{1f53d}\u{1f54b}-\u{1f54e}\u{1f550}-\u{1f567}\u{1f57a}\u{1f595}-\u{1f596}\u{1f5a4}\u{1f5fb}-\u{1f64f}\u{1f680}-\u{1f6c5}\u{1f6cc}\u{1f6d0}-\u{1f6d2}\u{1f6d5}-\u{1f6d7}\u{1f6dc}-\u{1f6df}\u{1f6eb}-\u{1f6ec}\u{1f6f4}-\u{1f6fc}\u{1f7e0}-\u{1f7eb}\u{1f7f0}\u{1f900}-\u{1faff}\u{20000}-\u{2a6df}\u{2a700}-\u{2b73f}\u{2b740}-\u{2b81f}\u{2b820}-\u{2ceaf}\u{2ceb0}-\u{2ebe0}\u{2ebf0}-\u{2f73f}\u{2f800}-\u{2fa1f}\u{30000}-\u{3134f}\u{31350}-\u{323af}]/u;

function decoColor(value) {
    const color = value.trim().toLowerCase();
    return DECO_COLOR_NAMES.has(color) || /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(color)
        ? color
        : null;
}

function decoNumber(value) {
    const text = value.trim();
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
    const rounded = Math.round(Number(text) * 1000) / 1000;
    return Object.is(rounded, -0) ? 0 : rounded;
}

function decoClamped(value, min, max) {
    return Math.round(Math.min(max, Math.max(min, value)) * 1000) / 1000;
}

function applyDecoTag(state, name, value) {
    if (DECO_FLAG_NAMES.has(name)) {
        if (value !== undefined) return false;
        state[name] = true;
        return true;
    }
    if (value === undefined) return false;
    if (name === 'color' || name === 'bg' || name === 'shadow' || name === 'glow'
        || name === 'frame' || name === 'highlight') {
        const color = decoColor(value);
        if (color === null) return false;
        state[name] = color;
        return true;
    }
    if (name === 'grad') {
        const parts = value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (parts.length !== 2) return false;
        const from = decoColor(parts[0]);
        const to = decoColor(parts[1]);
        if (from === null || to === null) return false;
        state.grad = [from, to];
        return true;
    }
    if (name === 'origin' || name === 'flip' || name === 'shape') {
        const text = value.trim().toLowerCase();
        const allowed = name === 'origin' ? DECO_ORIGINS : name === 'flip' ? DECO_FLIPS : DECO_SHAPES;
        if (!allowed.has(text)) return false;
        state[name] = text;
        return true;
    }
    if (name === 'font') {
        const family = DECO_FONT_FAMILIES[value.trim().toLowerCase()];
        if (!family) return false;
        state.font = family;
        return true;
    }
    if (name === 'outline') {
        const parts = value.trim().split(/\s+/);
        if (parts.length !== 2) return false;
        const width = decoNumber(parts[0]);
        const color = decoColor(parts[1]);
        if (width === null || color === null) return false;
        state.outline = `${decoClamped(width, 0, 10)}px ${color}`;
        return true;
    }
    if (name === 'z') {
        const text = value.trim();
        if (!/^-?\d+$/.test(text)) return false;
        state.z = Math.min(100, Math.max(-100, Number(text)));
        return true;
    }
    const number = decoNumber(value);
    if (number === null) return false;
    if (name === 'size') {
        const size = decoClamped(number, 0, 10);
        state.size = size === 1 ? null : size;
    } else if (name === 'weight') {
        const weight = Math.min(1000, Math.max(40, Math.round(number * 400)));
        state.weight = Math.round(number * 1000) / 1000 === 1 ? null : weight;
    } else if (name === 'leading') {
        state.leading = decoClamped(number, 0, 4);
    } else if (name === 'spacing') {
        const spacing = decoClamped(number, -0.5, 2);
        state.spacing = spacing === 0 ? null : spacing;
    } else if (name === 'opacity') {
        const opacity = decoClamped(number, 0, 1);
        state.opacity = opacity === 1 ? null : opacity;
    } else if (name === 'blur') {
        if (number < 0) return false;
        const blur = decoClamped(number, 0, 30);
        state.blur = blur === 0 ? null : blur;
    } else if (name === 'rotate' || name === 'skew') {
        state[name] = number === 0 ? null : number;
    } else if (name === 'x' || name === 'y') {
        const offset = decoClamped(number, -30, 30);
        state[name] = offset === 0 ? null : offset;
    } else if (name === 'scale') {
        if (number <= 0) return false;
        const scale = Math.min(number, 5);
        state.scale = scale === 1 ? null : scale;
    } else if (name === 'width') {
        const width = decoClamped(number, -5, 5);
        state.width = width === 1 ? null : width;
    } else if (name === 'blink') {
        if (number <= 0) return false;
        state.blink = Math.max(number, 0.5);
    } else {
        return false;
    }
    return true;
}

function decoStyle(state, wide = false) {
    const declarations = [];
    if (state.color) declarations.push(`color:${state.color}`);
    if (state.size != null) declarations.push(`font-size:${state.size}em`);
    if (state.weight != null) declarations.push(`font-weight:${state.weight}`);
    if (state.font) declarations.push(state.font);
    if (state.leading != null) declarations.push(`line-height:${state.leading}`);
    if (state.spacing != null) declarations.push(`letter-spacing:${state.spacing}em`);
    if (state.opacity != null) declarations.push(`opacity:${state.opacity}`);
    if (state.bg) declarations.push(`background-color:${state.bg}`);
    if (state.highlight) declarations.push(`background-color:${state.highlight}`);
    if (state.grad) {
        declarations.push(
            `background-image:linear-gradient(90deg,${state.grad[0]},${state.grad[1]})`,
            '-webkit-background-clip:text', 'background-clip:text', 'color:transparent',
        );
    }
    if (state.blur != null) declarations.push(`filter:blur(${state.blur}px)`);
    const shadows = [];
    if (state.shadow) shadows.push(`0.08em 0.08em 0.15em ${state.shadow}`);
    if (state.glow) shadows.push(`0 0 0.35em ${state.glow}`, `0 0 0.7em ${state.glow}`);
    if (shadows.length) declarations.push(`text-shadow:${shadows.join(',')}`);
    if (state.outline) declarations.push(`-webkit-text-stroke:${state.outline}`);
    if (state.dot) declarations.push('text-emphasis:filled dot');
    if (state.u || state.wave || state.double) {
        declarations.push('text-decoration-line:underline');
        if (state.wave) declarations.push('text-decoration-style:wavy');
        else if (state.double) declarations.push('text-decoration-style:double');
    }
    if (state.frame) {
        declarations.push(`border:2px solid ${state.frame}`, 'border-radius:4.8px', 'padding:0.05em 0.3em');
    }
    if (state.shape === 'circle') declarations.push('clip-path:circle(50%)');
    else if (state.shape === 'round') declarations.push('border-radius:4.8px');
    if (state.z != null) declarations.push('position:relative', `z-index:${state.z}`);
    if (state.blink != null) declarations.push(`animation:nyarkdown-blink ${state.blink}s linear infinite`);
    if (state.vertical) declarations.push('display:inline-block', 'writing-mode:vertical-rl');
    const transforms = [];
    if (state.x != null || state.y != null || state.rotate != null) {
        transforms.push(
            `translate(${state.x ?? 0}${wide ? 'em' : 'ch'},${-(state.y ?? 0)}em) rotate(${state.rotate ?? 0}deg)`,
        );
    }
    if (state.skew != null) transforms.push(`skewX(${state.skew}deg)`);
    const scaleX = (state.scale ?? 1) * (state.width ?? 1)
        * (state.flip === 'x' || state.flip === 'xy' ? -1 : 1);
    const scaleY = (state.scale ?? 1) * (state.flip === 'y' || state.flip === 'xy' ? -1 : 1);
    if (scaleX !== 1 || scaleY !== 1) transforms.push(`scale(${scaleX},${scaleY})`);
    if (transforms.length) {
        if (!state.vertical) declarations.push('display:inline-block');
        declarations.push(`transform:${transforms.join(' ')}`);
        declarations.push(`transform-origin:${(state.origin || 'center').replace('-', ' ')}`);
    }
    return declarations.join(';');
}

// 数式・図・脚注・対象の置き換え印。装飾や非表示の対象にはならない。
const SPECIAL_PLACEHOLDER_PATTERN = /\uE002([MDFO])(\d+)\uE003/g;

function renderDecoPlainRun(run, userCache, hide = false, reveal = null) {
    if (run === '') return '';
    if (run.includes('\uE002')) {
        const parts = [];
        let lastIndex = 0;
        const pattern = new RegExp(SPECIAL_PLACEHOLDER_PATTERN.source, 'g');
        let placeholder;
        while ((placeholder = pattern.exec(run)) !== null) {
            const before = renderDecoPlainRun(run.slice(lastIndex, placeholder.index), userCache, hide, reveal);
            if (before === null) return null;
            parts.push(before);
            if (!(hide && placeholder[1] === 'O')) parts.push(placeholder[0]);
            lastIndex = placeholder.index + placeholder[0].length;
        }
        const after = renderDecoPlainRun(run.slice(lastIndex), userCache, hide, reveal);
        if (after === null) return null;
        parts.push(after);
        return parts.join('');
    }
    if (/[\x00-\x09\x0b-\x1f\x7f*~`^\\]/.test(run)
        || run.includes('==') || run.includes('++') || run.includes('||')
        || /&(?:#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/.test(run)
        || hasCustomEmojiToken(run) || HUB_EMOJI_HEAD_PATTERN.test(run)) return null;
    if (!/@|#[^\s#]|https?:\/\//i.test(run)) {
        if (hide) return '';
        if (reveal !== null && reveal < 1) {
            const units = [...run];
            const visible = Math.max(0, Math.round(reveal * units.length));
            return units.map((unit, index) => (index < visible
                ? `<span class="nd-unit">${escapePlainText(unit)}</span>`
                : `<span class="nd-unit" style="visibility:hidden">${escapePlainText(unit)}</span>`)).join('');
        }
        return escapePlainText(run);
    }
    if (reveal !== null && reveal < 1) return null;
    if (run.includes('<') && run.includes('://')) return null;
    const plain = renderPlainInline(run, userCache);
    if (plain !== null) return hide ? '' : plain;
    const simple = renderSimpleInlineInner(run, userCache);
    return simple === null || !hide ? simple : '';
}

const DECO_INLINE_CANDIDATE_PATTERN = /\*|~|`|\^|==|\+\+|\|\|/g;

// 装飾の区間は、平文の部分と太字などの部分に分けて組み立てる。
// 装飾は各部分の文字へ付き、コードには付かない。
function renderDecoSegment(segment, userCache, wrap, plainOnly = false, hide = false, reveal = null) {
    if (segment === '') return '';
    if (plainOnly || (!/[*~`^]/.test(segment)
        && !segment.includes('==') && !segment.includes('++') && !segment.includes('||'))) {
        const html = renderDecoPlainRun(segment, userCache, hide, reveal);
        return html === null ? null : wrap(html, segment);
    }
    const parts = [];
    let runStart = 0;
    DECO_INLINE_CANDIDATE_PATTERN.lastIndex = 0;
    let candidate;
    while ((candidate = DECO_INLINE_CANDIDATE_PATTERN.exec(segment)) !== null) {
        const index = candidate.index;
        const char = segment[index];
        let kind = null;
        let match = null;
        for (const [candidateKind, pattern] of INLINE_TOKEN_PATTERNS[char]) {
            pattern.lastIndex = index;
            match = pattern.exec(segment);
            if (match) {
                kind = candidateKind;
                break;
            }
        }
        if (!match) return null;
        const before = segment[index - 1];
        const after = segment[index + match[0].length];
        if (before === char || after === char) return null;
        const run = segment.slice(runStart, index);
        const runHtml = renderDecoPlainRun(run, userCache, hide, reveal);
        if (runHtml === null) return null;
        if (runHtml !== '') parts.push(wrap(runHtml, run));
        if (kind === 'code') {
            if (/&(?:#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/.test(match[0])
                || hasCustomEmojiToken(match[0])) return null;
            parts.push(`<code>${escapePlainText(match[0].slice(1, -1))}</code>`);
        } else {
            const innerHtml = renderDecoPlainRun(match[1], userCache, hide, reveal);
            if (innerHtml === null) return null;
            const wrapped = wrap(innerHtml, match[1]);
            if (kind === 'strong') parts.push(`<strong>${wrapped}</strong>`);
            else if (kind === 'em') parts.push(`<em>${wrapped}</em>`);
            else if (kind === 'del') parts.push(`<del>${wrapped}</del>`);
            else if (kind === 'sub') parts.push(`<sub>${wrapped}</sub>`);
            else if (kind === 'mark') parts.push(`<mark class="markdown-mark">${wrapped}</mark>`);
            else if (kind === 'ins') parts.push(`<ins>${wrapped}</ins>`);
            else if (kind === 'sup') parts.push(`<sup>${wrapped}</sup>`);
            else {
                const label = escapePlainText(t('nyarkdown.spoiler_label'));
                parts.push(`<span class="markdown-spoiler" role="button" tabindex="0" aria-expanded="false" aria-label="${label}"><span class="markdown-spoiler-content" aria-hidden="true">${wrapped}</span></span>`);
            }
        }
        runStart = index + match[0].length;
        DECO_INLINE_CANDIDATE_PATTERN.lastIndex = runStart;
    }
    const run = segment.slice(runStart);
    const runHtml = renderDecoPlainRun(run, userCache, hide, reveal);
    if (runHtml === null) return null;
    if (runHtml !== '') parts.push(wrap(runHtml, run));
    return parts.join('');
}

const DECO_KNOWN_NAMES = new Set([
    'color', 'size', 'rotate', 'x', 'y', 'ruby', 'tip', 'opacity', 'scale',
    'blur', 'spacing', 'bg', 'origin', 'z', 'flip', 'shape', 'shadow',
    'blink', 'weight', 'width', 'outline', 'leading', 'font', 'dot',
    'grad', 'wave', 'double', 'glow', 'skew', 'vertical', 'frame',
    'highlight', 'underline', 'u', 'align', 'indent', 'hide', 'reveal',
]);
const DECO_CLOSABLE_NAMES = [
    'color', 'size', 'weight', 'font', 'leading', 'spacing', 'opacity',
    'bg', 'blur', 'shadow', 'glow', 'outline', 'frame', 'z',
    'rotate', 'x', 'y', 'scale', 'skew', 'flip', 'origin', 'grad',
    'highlight', 'shape', 'blink', 'width',
];

function renderDecoratedInline(text, userCache, requireClosed = false, blockStyle = null) {
    if (!text.includes('[') || /[\r\t\uE000\uE001]/.test(text)
        || text.startsWith('\n') || text.endsWith('\n') || /\n[ \t]*\n/.test(text)
        || hasCustomEmojiToken(text) || HUB_EMOJI_HEAD_PATTERN.test(text)) return null;
    // 装飾タグが無い本文は最後まで組み立てても採用されない。リンクだけの
    // 本文などで区間の組み立てを繰り返さないよう、先に確かめる。
    let sawDecoTag = false;
    DECO_TAG_SCAN_PATTERN.lastIndex = 0;
    let tagMatch;
    while ((tagMatch = DECO_TAG_SCAN_PATTERN.exec(text)) !== null) {
        if (DECO_KNOWN_NAMES.has(tagMatch[1].toLowerCase())
            || resolveBracketTagName(tagMatch[1])) {
            sawDecoTag = true;
            break;
        }
    }
    if (!sawDecoTag) return null;
    const lines = text.split('\n');
    for (let index = 0; index < lines.length; index++) {
        if (lines[index].trim() === '' || isBlockStart(lines, index)) return null;
    }
    const state = {};
    const parts = [];
    let styleByWide = {};
    let opens = 0;
    let rubyTipCount = 0;
    let sawDeco = false;
    let sawBlockTag = false;
    let hide = false;
    let reveal = null;
    let align = null;
    let indent = null;
    const wrap = (html, source) => {
        if (html === '') return html;
        const wide = (state.x != null || state.y != null || state.rotate != null)
            && DECO_WIDE_PATTERN.test(source);
        let style = styleByWide[wide];
        if (style === undefined) {
            style = decoStyle(state, wide);
            styleByWide[wide] = style;
        }
        if (!style) return html;
        if (!html.includes('\uE002')) {
            return `<span class="nyarkdown-decoration" style="${style}">${html}</span>`;
        }
        const parts = [];
        let lastIndex = 0;
        const pattern = new RegExp(SPECIAL_PLACEHOLDER_PATTERN.source, 'g');
        let placeholder;
        while ((placeholder = pattern.exec(html)) !== null) {
            if (placeholder[1] === 'O') continue;
            const before = html.slice(lastIndex, placeholder.index);
            if (before !== '') {
                parts.push(`<span class="nyarkdown-decoration" style="${style}">${before}</span>`);
            }
            parts.push(placeholder[0]);
            lastIndex = placeholder.index + placeholder[0].length;
        }
        const after = html.slice(lastIndex);
        if (after !== '') {
            parts.push(`<span class="nyarkdown-decoration" style="${style}">${after}</span>`);
        }
        return parts.join('');
    };
    const emitSegment = (segment) => {
        const html = renderDecoSegment(segment, userCache, wrap, false, hide, reveal);
        if (html === null) return false;
        if (html !== '') parts.push(html);
        return true;
    };
    let cursor = 0;
    while (cursor < text.length) {
        const index = text.indexOf('[', cursor);
        if (index === -1) break;
        if (!emitSegment(text.slice(cursor, index))) return null;
        // リンクの形は装飾タグより先に解釈される。
        const linkPattern = INLINE_TOKEN_PATTERNS['['][0][1];
        linkPattern.lastIndex = index;
        const linkMatch = text.includes('](', index) ? linkPattern.exec(text) : null;
        if (linkMatch) {
            const afterLink = text[index + linkMatch[0].length];
            if (afterLink === '(' || /[A-Za-z0-9]/.test(afterLink || '')
                || text.includes('](', index + linkMatch[0].length)) return null;
            const linkHtml = inlineTokenHtml('link', linkMatch, userCache);
            if (linkHtml === null) return null;
            parts.push(linkHtml);
            cursor = index + linkMatch[0].length;
            continue;
        }
        DECO_TAG_PATTERN.lastIndex = index;
        const match = DECO_TAG_PATTERN.exec(text);
        if (!match) return null;
        const [, slash, rawName, value] = match;
        const lowerName = rawName ? rawName.toLowerCase() : null;
        let name = lowerName === null ? null
            : DECO_KNOWN_NAMES.has(lowerName) ? lowerName
            : resolveBracketTagName(rawName);
        if (rawName && name === null) return null;
        if (name === 'underline') name = 'u';
        const after = index + match[0].length;
        if (slash) {
            if (value !== undefined) return null;
            if (name === null) {
                for (const key of Object.keys(state)) delete state[key];
                hide = false;
                reveal = null;
            } else if (name === 'hide') {
                hide = false;
            } else if (name === 'reveal') {
                reveal = null;
            } else if (name === 'align' || name === 'indent') {
                // 配置は要素に付いたまま残る。
            } else if (DECO_FLAG_NAMES.has(name) || DECO_CLOSABLE_NAMES.includes(name)) {
                delete state[name];
            } else {
                return null;
            }
            styleByWide = {};
            cursor = after;
            continue;
        }
        if (name === 'ruby' || name === 'tip') {
            if (value === undefined || value.trim() === '' || value.includes('\n')) return null;
            const closeIndex = text.indexOf('[', after);
            if (closeIndex === -1) return null;
            const inner = text.slice(after, closeIndex);
            if (inner === '' || inner.includes('\n')) return null;
            const closePattern = new RegExp(`\\[\\/(?:${name})?\\]`, 'iy');
            closePattern.lastIndex = closeIndex;
            const close = closePattern.exec(text);
            if (!close) return null;
            if (name === 'ruby' && /@|#[^\s#]|https?:\/\//i.test(inner)) return null;
            const innerHtml = renderDecoSegment(inner, userCache, wrap, name === 'ruby', hide, reveal);
            if (innerHtml === null) return null;
            const label = escapePlainText(value);
            parts.push(name === 'ruby'
                ? `<ruby class="markdown-ruby">${innerHtml}<rp contenteditable="false">(</rp><rt class="markdown-rt" contenteditable="false">${label}</rt><rp contenteditable="false">)</rp></ruby>`
                : `<span class="markdown-tip" tabindex="0">${innerHtml}<span class="markdown-tip-bubble" contenteditable="false">${label}</span></span>`);
            rubyTipCount++;
            if (rubyTipCount > 24) return null;
            sawDeco = true;
            cursor = closeIndex + close[0].length;
            continue;
        }
        if (name === 'align' || name === 'indent' || name === 'hide' || name === 'reveal') {
            if (name === 'align') {
                const parsed = value === undefined ? '' : value.trim().toLowerCase();
                if (parsed !== 'left' && parsed !== 'center' && parsed !== 'right') return null;
                if (align === null) align = parsed;
            } else if (name === 'indent') {
                const number = value === undefined ? null : decoNumber(value);
                if (number === null) return null;
                if (indent === null) indent = decoClamped(number, -5, 20);
            } else if (name === 'hide') {
                if (value !== undefined) return null;
                hide = true;
            } else {
                const number = value === undefined ? null : decoNumber(value);
                if (number === null) return null;
                reveal = number;
            }
            opens++;
            if (opens > 24) return null;
            sawDeco = true;
            sawBlockTag = true;
            cursor = after;
            continue;
        }
        if (name === null || !applyDecoTag(state, name, value)) return null;
        opens++;
        if (opens > 24) return null;
        sawDeco = true;
        styleByWide = {};
        cursor = after;
    }
    if (!emitSegment(text.slice(cursor))) return null;
    if (!sawDeco || (parts.length === 0 && !sawBlockTag)) return null;
    // ブロック要素の中では、閉じていない装飾が次の要素へ続くため除く。
    if (requireClosed && (hide || reveal !== null || Object.values(state).some(
        (value) => value != null && value !== false && value !== 'none',
    ))) return null;
    if (blockStyle) {
        if (blockStyle.align == null && align !== null) blockStyle.align = align;
        if (blockStyle.indent == null && indent !== null) blockStyle.indent = indent;
    }
    return parts.join('');
}

function renderBlockText(text, userCache, allowDecorations = false) {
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
            const blockStyle = {};
            const inner = renderBlockInline(heading[2], userCache, allowDecorations, blockStyle);
            if (inner === null) return null;
            parts.push(`<h${heading[1].length}${blockStyleAttr(blockStyle)}>${inner}</h${heading[1].length}>`);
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
                const blockStyle = {};
                const inner = renderBlockInline(item[1], userCache, allowDecorations, blockStyle);
                if (inner === null) return null;
                items.push(`<li${blockStyleAttr(blockStyle)}>${inner}</li>`);
                index++;
            }
            const tag = ul ? 'ul' : 'ol';
            parts.push(`<${tag}>${items.join('')}</${tag}>`);
            structural = true;
            continue;
        }
        if (line.startsWith('> ')) {
            const quoted = [];
            const blockStyle = {};
            while (index < lines.length && lines[index].startsWith('> ')) {
                const content = lines[index].slice(2);
                if (content.startsWith('[!')) return null;
                const lineStyle = {};
                const inner = renderBlockInline(content, userCache, allowDecorations, lineStyle);
                if (inner === null) return null;
                if (blockStyle.align == null && lineStyle.align != null) blockStyle.align = lineStyle.align;
                if (blockStyle.indent == null && lineStyle.indent != null) blockStyle.indent = lineStyle.indent;
                quoted.push(inner);
                index++;
            }
            parts.push(`<blockquote${blockStyleAttr(blockStyle)}>${quoted.join('<br>')}</blockquote>`);
            structural = true;
            continue;
        }
        if (isTableStart(lines, index)) {
            const headerCells = splitTableRow(line);
            const aligns = tableSeparatorAligns(lines[index + 1]);
            const style = (column) => aligns[column] ? ` style="text-align:${aligns[column]}"` : '';
            const header = [];
            for (let column = 0; column < headerCells.length; column++) {
                const inner = renderBlockInline(headerCells[column], userCache, allowDecorations);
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
                    const inner = renderBlockInline(cells[column] ?? '', userCache, allowDecorations);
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
        if (/^```[^`\r\n]*$/.test(line)) {
            const fence = renderFenceBlock(lines, index);
            if (fence === null) return null;
            parts.push(fence.html);
            structural = true;
            index = fence.nextIndex;
            continue;
        }
        const paragraph = [line];
        index++;
        while (index < lines.length && lines[index].trim() !== '' && !isBlockStart(lines, index)
            && !/^```[^`\r\n]*$/.test(lines[index])) {
            paragraph.push(lines[index]);
            index++;
        }
        const blockStyle = {};
        const inner = renderBlockInline(paragraph.join('\n'), userCache, allowDecorations, blockStyle);
        if (inner === null) return null;
        parts.push(`<p${blockStyleAttr(blockStyle)}>${inner}</p>`);
    }
    return structural ? parts.join('') : null;
}

// コードブロックはフェンスの範囲をそのまま組み立てる。
// 言語指定が無いものは中身から推定する。推定の規則は必要な本文が
// 出てきた時点で読み込み、それまでは通常の解釈で表示する。
// 閉じフェンスが無いものは従来の解釈へ回す。
let detectCodeLanguage = null;
let detectCodeLanguageLoading = false;

function codeLanguageName(info, code) {
    const token = info.trim().split(/\s+/)[0] || '';
    const normalized = token.replace(/^\.+/, '').toLowerCase();
    if (!normalized) {
        if (!detectCodeLanguage) {
            if (!detectCodeLanguageLoading) {
                detectCodeLanguageLoading = true;
                import('./codeLanguageDetect.js').then((module) => {
                    detectCodeLanguage = module.detectCodeLanguage;
                }).catch(() => {
                    detectCodeLanguageLoading = false;
                });
            }
            return null;
        }
        return detectCodeLanguage(code).name;
    }
    return normalizeCodeLanguage(info).name;
}

function renderFenceBlock(lines, index) {
    const open = /^```([^`\r\n]*)$/.exec(lines[index]);
    let close = index + 1;
    while (close < lines.length && !/^```\s*$/.test(lines[close])) close++;
    if (close >= lines.length) return null;
    const code = lines.slice(index + 1, close).join('\n');
    if (hasCustomEmojiToken(code)) return null;
    const name = codeLanguageName(open[1], code);
    if (name === null) return null;
    if (/&(?:#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/.test(code)) return null;
    const label = escapeHTML(t('common.copy'));
    const html = '<div class="markdown-code-block"><div class="markdown-code-header" contenteditable="false">'
        + `<span class="markdown-code-language">${escapeHTML(name)}</span>`
        + `<button type="button" class="markdown-code-copy" aria-label="${label}" title="${label}">${ICONS.copy}</button></div>`
        + `<pre><code>${code.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')}</code></pre></div>`;
    return { html, nextIndex: close + 1 };
}

function renderFencedText(text, userCache, allowDecorations = false) {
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
        if (/^```[^`\r\n]*$/.test(line)) {
            const fence = renderFenceBlock(lines, index);
            if (fence === null) return null;
            parts.push(fence.html);
            fenced = true;
            index = fence.nextIndex;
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
        const blockStyle = {};
        const inner = renderBlockInline(paragraph.join('\n'), userCache, allowDecorations, blockStyle);
        if (inner === null) return null;
        parts.push(`<p${blockStyleAttr(blockStyle)}>${inner}</p>`);
    }
    return fenced ? parts.join('') : null;
}

const SPECIAL_MARKER_PATTERN = /\[(?:math|m|draw)\]|\[\^[A-Za-z0-9_-]{1,32}\]|\[(?:object|obj|animate|anim)=/;

// 数式・図・脚注・対象・アニメーションの組み立ては、必要な本文が
// 出てきた時点で読み込む。それまでは通常の解釈で表示する。
let specialRenderer = null;
let specialLoading = false;

function loadSpecialRenderer() {
    if (specialLoading) return;
    specialLoading = true;
    import('./nyarkdownSpecial.js').then((module) => {
        specialRenderer = module.createSpecialRenderer({
            escapeHTML,
            resolveBracketTagName,
            decoColor,
            decoNumber,
            decoClamped,
            DECO_FLAG_NAMES,
            DECO_ORIGINS,
            DECO_FLIPS,
            DECO_SHAPES,
            DECO_FONT_FAMILIES,
            DECO_WIDE_PATTERN,
            hasCustomEmojiToken,
            HUB_EMOJI_HEAD_PATTERN,
            SPECIAL_PLACEHOLDER_PATTERN,
            SPECIAL_MARKER_PATTERN,
            renderPlainText,
            renderPlainInline,
            renderDecoratedInline,
            renderSimpleInline,
            renderSimpleInlineInner,
            renderBlockText,
            renderBlockInline,
            blockStyleAttr,
            isBlockStart,
        });
    }).catch(() => {
        specialLoading = false;
    });
}

// アタッチメント要素は段落を区切るブロックとして出る。本文の残りが
// 段落だけなら、要素の前後を分けて組み立てられる。リストや見出しの
// 中の要素は行の内側に出るため、通常の解釈へ回す。
const ATTACH_TOKEN_PATTERN = /\[attach=([^\s\]]+)\]/g;
const EMPTY_LINE_HTML = '<p class="markdown-empty-line"><br></p>';

function renderAttachSegment(segment, userCache, allowDecorations) {
    const plain = renderPlainText(segment, userCache);
    if (plain !== null) return plain;
    if (allowDecorations) {
        const blockStyle = {};
        const decorated = renderDecoratedInline(segment, userCache, false, blockStyle);
        if (decorated !== null) return `<p${blockStyleAttr(blockStyle)}>${decorated}</p>`;
    }
    const simple = renderSimpleInline(segment, userCache);
    if (simple !== null) return simple;
    return renderBlockText(segment, userCache, allowDecorations);
}

function renderAttachText(text, userCache, allowDecorations, renderAttachment) {
    if (text.includes('\\') || text.includes('\r')
        || text.includes('\uE000') || text.includes('\uE001')
        || text.includes('```')
        || text.includes('[align=') || text.includes('[indent=')) return null;
    const ids = [];
    const segments = [];
    let lastIndex = 0;
    for (const match of text.matchAll(ATTACH_TOKEN_PATTERN)) {
        ids.push(match[1]);
        segments.push(text.slice(lastIndex, match.index));
        lastIndex = match.index + match[0].length;
    }
    if (ids.length === 0) return null;
    segments.push(text.slice(lastIndex));
    if (text.includes('`')) {
        // コードの中の要素は文字として出る。コードの外にある分だけ扱う。
        const withoutCode = text.replace(/`[^`\n]+`/g, '');
        if (withoutCode.includes('`')
            || (withoutCode.match(ATTACH_TOKEN_PATTERN) || []).length !== ids.length) return null;
    }
    const lines = text.split('\n');
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        if (isBlockStart(lines, index) || /^(?: {4}|\t)/.test(line)
            || /^=+[ \t]*$/.test(line)) return null;
    }
    const rendered = [];
    for (let index = 0; index < segments.length; index++) {
        const segment = segments[index];
        const opens = segment.split('[').length - 1;
        if (opens !== segment.split(']').length - 1) return null;
        const closings = segment.split('[/').length - 1;
        if (closings > (segment.match(/\[[A-Za-z][^\]]*\]/g) || []).length) return null;
        // 閉じていない装飾は要素の先まで効くため、区間内で閉じた分だけ扱う。
        let decoOpens = 0;
        let decoCloses = 0;
        for (const tag of segment.matchAll(/\[(\/?)([A-Za-z]+)(?:=[^\]]*)?\]/g)) {
            if (!resolveBracketTagName(tag[2])) continue;
            if (tag[1]) decoCloses++;
            else decoOpens++;
        }
        if (decoOpens !== decoCloses) return null;
        if ((segment.split('||').length - 1) % 2 !== 0) return null;
        if (!/[^ \t\n]/.test(segment)) {
            const newlines = segment.split('\n').length - 1;
            const edge = index === 0 || index === segments.length - 1;
            rendered.push(EMPTY_LINE_HTML.repeat(edge ? newlines : Math.max(0, newlines - 1)));
            continue;
        }
        if (segment.trim() === '') return null;
        // 空白だけの行は空行とは違う出方をするため、通常の解釈へ回す。
        if (segment.split('\n').some((line) => line !== '' && line.trim() === '')) return null;
        // 要素に接する改行は段落の区切りとして消費される。
        let core = segment;
        if (index > 0 && core.startsWith('\n')) core = core.slice(1);
        if (index < segments.length - 1 && core.endsWith('\n')) core = core.slice(0, -1);
        const coreLines = core.split('\n');
        if (isBlockStart(coreLines, 0) || /^(?: {4}|\t)/.test(coreLines[0])) return null;
        const html = renderAttachSegment(core, userCache, allowDecorations);
        if (html === null) return null;
        rendered.push(html);
    }
    const parts = [rendered[0]];
    for (let index = 0; index < ids.length; index++) {
        parts.push(renderAttachment(ids[index]) ?? '');
        parts.push(rendered[index + 1]);
    }
    return parts.join('');
}

const EDITOR_EMOJI_PATTERN = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/u;
const EDITOR_EMOJI_SHORTCODE_PATTERN = /:[a-zA-Z0-9_+]+:/;

/**
 * NyarkDown本文を安全なHTMLへ変換します。
 *
 * @param {string} text 変換対象の本文
 * @param {Map} userCache メンション解決に利用するユーザーキャッシュ
 * @param {object} options 表示場所ごとの機能設定
 * @returns {string} サニタイズ済みHTML
 */
export function renderNyarkDown(text, userCache = new Map(), options = {}) {
    if (typeof text === 'string' && text.includes('[attach=@url')) {
        text = splitUrlAttachmentMode(text).content;
        const cards = new Map();
        let cursor = text.length;
        let transformed = '';
        for (const card of getUrlAttachments(text).reverse()) {
            let index = cards.size;
            while (cards.has(`@card${index}`) || text.includes(`[attach=@card${index}]`)) index++;
            const id = `@card${index}`;
            cards.set(id, card);
            transformed = `[attach=${id}]` + text.slice(card.end, cursor) + transformed;
            cursor = card.start;
        }
        if (cards.size) {
            text = text.slice(0, cursor) + transformed;
            const { renderAttachment } = options;
            options = {
                ...options,
                renderAttachment: (id, source) => {
                    const card = cards.get(id);
                    if (card) return renderAttachment?.(id, card.source, card) ?? (options.editorSyntax ? escapeHTML(card.source) : '');
                    return renderAttachment?.(id, source);
                },
            };
        }
    }

    if (options.allowMarkdown && options.editorSyntax && typeof text === 'string'
        && !EDITOR_EMOJI_PATTERN.test(text)
        && !text.includes('||') && !text.includes('[/')
        && !(text.includes(':') && EDITOR_EMOJI_SHORTCODE_PATTERN.test(text))) {
        // 記法を含まない本文は、編集画面でも段落としてそのまま出せる。
        const plain = renderPlainText(text, userCache);
        if (plain !== null) return plain;
    }
    if (options.allowMarkdown && !options.editorSyntax && typeof text === 'string') {
        const allowDecorations = Boolean(options.allowContentDecorations);
        if (text.includes('[') && SPECIAL_MARKER_PATTERN.test(text)) {
            if (!specialRenderer) loadSpecialRenderer();
            const special = specialRenderer && specialRenderer(
                text,
                userCache,
                allowDecorations,
                Boolean(options.allowAnimations),
                typeof options.renderAttachment === 'function',
            );
            if (special) {
                const replaced = replaceHubEmojiTokens(special);
                ensureSvgEmoji(replaced);
                return replaced;
            }
        }
        if (text.includes('[attach=') && typeof options.renderAttachment === 'function') {
            const attached = renderAttachText(text, userCache, allowDecorations, options.renderAttachment);
            if (attached !== null) return attached;
        }
        const plain = renderPlainText(text, userCache);
        if (plain !== null) return plain;
        const fenced = renderFencedText(text, userCache, allowDecorations);
        if (fenced !== null) {
            const replaced = replaceHubEmojiTokens(fenced);
            ensureSvgEmoji(replaced);
            return replaced;
        }
        if (allowDecorations) {
            const blockStyle = {};
            const decorated = renderDecoratedInline(text, userCache, false, blockStyle);
            if (decorated !== null) return `<p${blockStyleAttr(blockStyle)}>${decorated}</p>`;
        }
        const simple = renderSimpleInline(text, userCache);
        if (simple !== null) return simple;
        const block = renderBlockText(text, userCache, allowDecorations);
        if (block !== null) return block;
    }
    if (!renderer) {
        void ensureNyarkDownReady().catch(() => {});
        return `<p>${escapePlainText(String(text ?? ''))}</p>`;
    }
    const html = renderer.renderNyarkDown(text, { ...options, userCache });
    const replaced = replaceHubEmojiTokens(html, { editorSyntax: Boolean(options.editorSyntax) });
    ensureSvgEmoji(replaced);
    return replaced;
}

