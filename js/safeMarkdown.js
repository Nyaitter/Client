import { t } from './modules/i18n.js';
import { ICONS } from './icons.js';
import { detectCodeLanguage, normalizeCodeLanguage } from './modules/codeLanguage.js';
function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function decodeHtmlEntities(value) {
    const source = String(value ?? '');
    if (!source.includes('&')) return source;
    const decoder = document.createElement('textarea');
    decoder.innerHTML = source;
    return decoder.value;
}

/**
 * Markdownリンク用のURLはHTTPSだけを許可する。
 * プロトコル相対URL・data:・javascript:・file:・認証情報付きURLも拒否する。
 */
export function getSafeMarkdownUrl(value) {
    const raw = decodeHtmlEntities(value);
    // 制御文字とそのパーセントエンコードは、ブラウザ・中継層ごとの解釈差を避けるため拒否する。
    if (
        /[\u0000-\u001F\u007F]/.test(raw) ||
        /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(raw)
    )
        return '';
    try {
        const url = new URL(raw);
        if (url.protocol !== 'https:' || url.username || url.password) return '';
        return url.href;
    } catch (_) {
        return '';
    }
}

// […]…[/…] 形式の装飾タグの正式名。省略形はこの正式名への前方一致で解決する。
export const BRACKET_TAG_NAMES = ['color', 'size', 'rotate', 'x', 'y', 'ruby', 'tip'];

// タグ名の省略形を正式名へ解決する。前方一致する正式名が1つだけのときに限る。
export function resolveBracketTagName(abbreviation) {
    const prefix = String(abbreviation || '').toLowerCase();
    if (!prefix) return null;
    const matches = BRACKET_TAG_NAMES.filter((name) => name.startsWith(prefix));
    return matches.length === 1 ? matches[0] : null;
}

// 閉じタグが対象の装飾を閉じるか。[/] は全装飾を閉じる専用コードで、
// 前方一致の対象ではないため、どの装飾に対しても閉じタグとして扱う。
export function isBracketCloseTagFor(closeName, tagName) {
    if (!closeName) return true;
    return resolveBracketTagName(closeName) === tagName;
}

// 対の形を持たない単独コードの正式名。単独コードでは末尾の / は任意。
// 対の形も持つコードは、単独で使うときに / が必須になる。
export const STANDALONE_TAG_NAMES = ['attach'];

// 単独コード名の省略形を正式名へ解決する。前方一致する正式名が1つだけのときに限る。
export function resolveStandaloneTagName(abbreviation) {
    const prefix = String(abbreviation || '').toLowerCase();
    if (!prefix) return null;
    const matches = STANDALONE_TAG_NAMES.filter((name) => name.startsWith(prefix));
    return matches.length === 1 ? matches[0] : null;
}

// アタッチメントIDはポスト内で定義される短い識別子で、システムが定義する。
// ユーザーが決めるものではない。attach 要素の挿入はクイック挿入が基本で、
// ID は挿入時にシステムが採番する。
export const ATTACH_ID_MAX_LENGTH = 32;
const ATTACH_ELEMENT_SOURCE = `\\[([a-z]{1,6})=([^\\]\\s]{1,${ATTACH_ID_MAX_LENGTH}}?)(?:\\s*\\/)?\\]`;
const ATTACH_ELEMENT_PATTERN = new RegExp(`^${ATTACH_ELEMENT_SOURCE}`);
const ATTACH_ELEMENT_REGEX = new RegExp(ATTACH_ELEMENT_SOURCE, 'g');

export function createAttachElementRegex() {
    return new RegExp(ATTACH_ELEMENT_SOURCE, 'g');
}

// 本文が参照しているアタッチメントのIDを、出現順に重複なく返す。
export function findAttachReferences(content) {
    const source = String(content || '')
        .replace(/```[\s\S]*?(?:```|$)/g, '')
        .replace(/`[^`\r\n]{1,500}`/g, '');
    const ids = [];
    const seen = new Set();
    for (const match of source.matchAll(ATTACH_ELEMENT_REGEX)) {
        if (resolveStandaloneTagName(match[1]) !== 'attach') continue;
        let slashes = 0;
        for (let i = match.index - 1; i >= 0 && source[i] === '\\'; i -= 1) slashes += 1;
        if (slashes % 2 === 1) continue;
        if (!seen.has(match[2])) {
            seen.add(match[2]);
            ids.push(match[2]);
        }
    }
    return ids;
}

const INLINE_CONTENT_LIMITS = {
    '**': 500,
    __: 500,
    '*': 500,
    '~~': 500,
    '==': 500,
    '++': 500,
    '||': 1000,
    '^': 200,
    '~': 200,
};

function renderInlineMarkdown(
    source,
    { renderText, renderLinkLabel, sanitizeUrl, renderSyntax = () => '', renderAttachment = null },
) {
    const length = source.length;

    const renderPaired = (marker, inner) => {
        switch (marker) {
            case '**':
            case '__':
                return `${renderSyntax(marker)}<strong>${inner}</strong>${renderSyntax(marker)}`;
            case '*':
                return `${renderSyntax(marker)}<em>${inner}</em>${renderSyntax(marker)}`;
            case '~~':
                return `${renderSyntax(marker)}<del>${inner}</del>${renderSyntax(marker)}`;
            case '==':
                return `${renderSyntax(marker)}<mark class="markdown-mark">${inner}</mark>${renderSyntax(marker)}`;
            case '++':
                return `${renderSyntax(marker)}<ins>${inner}</ins>${renderSyntax(marker)}`;
            case '||':
                return `${renderSyntax(marker)}<span class="markdown-spoiler" role="button" tabindex="0" aria-expanded="false" aria-label="${t('safemarkdown.spoiler_label')}"><span class="markdown-spoiler-content" aria-hidden="true">${inner}</span></span>${renderSyntax(marker)}`;
            case '^':
                return `${renderSyntax(marker)}<sup>${inner}</sup>${renderSyntax(marker)}`;
            case '~':
                return `${renderSyntax(marker)}<sub>${inner}</sub>${renderSyntax(marker)}`;
            default:
                return inner;
        }
    };

    // stopMarker までを読み、対応する閉じ記号があれば closed で返す。
    // 対にならなかった開始記号は文字として残し、中身は呼び出し側で読み直す。
    const parseSequence = (start, stopMarker, limit) => {
        let output = '';
        let textStart = start;
        let index = start;
        const flushText = (end) => {
            if (end > textStart) output += renderText(source.slice(textStart, end));
        };
        while (index < length) {
            if (stopMarker && source.startsWith(stopMarker, index)) {
                flushText(index);
                return { output, next: index + stopMarker.length, closed: true };
            }
            if (index > limit) break;
            if (stopMarker && source[index] === '\n') break;
            const char = source[index];
            const pair = source.slice(index, index + 2);
            if (char === '`') {
                const closeIndex = source.indexOf('`', index + 1);
                const content = closeIndex === -1 ? '' : source.slice(index + 1, closeIndex);
                if (closeIndex === -1 || content.length < 1 || content.length > 500 || content.includes('\n')) {
                    index += 1;
                    continue;
                }
                flushText(index);
                output += `${renderSyntax('`')}<code>${escapeHtml(content)}</code>${renderSyntax('`')}`;
                index = closeIndex + 1;
                textStart = index;
                continue;
            }
            if (pair === '[[') {
                const closeIndex = source.indexOf(']]', index + 2);
                const content = closeIndex === -1 ? '' : source.slice(index + 2, closeIndex);
                if (closeIndex === -1 || content.length < 1 || content.length > 100 || content.includes(']') || content.includes('\n')) {
                    index += 2;
                    continue;
                }
                flushText(index);
                output += `${renderSyntax('[[')}<kbd class="markdown-kbd">${escapeHtml(content)}</kbd>${renderSyntax(']]')}`;
                index = closeIndex + 2;
                textStart = index;
                continue;
            }
            if (char === '[') {
                const rest = source.slice(index);
                const linkMatch = /^\[([^\]\r\n]{1,200})\]\((https?:\/\/[^\s<>"']{1,2048})\)/.exec(rest);
                if (linkMatch) {
                    flushText(index);
                    const safeUrl = sanitizeUrl(linkMatch[2]);
                    output += safeUrl
                        ? `${renderSyntax('[')}<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${renderLinkLabel(linkMatch[1])}</a>${renderSyntax('](')}${renderSyntax(linkMatch[2])}${renderSyntax(')')}`
                        : renderText(linkMatch[0]);
                    index += linkMatch[0].length;
                    textStart = index;
                    continue;
                }
                const attachMatch = ATTACH_ELEMENT_PATTERN.exec(rest);
                if (attachMatch && resolveStandaloneTagName(attachMatch[1]) === 'attach') {
                    flushText(index);
                    const rendered = renderAttachment
                        ? renderAttachment(attachMatch[2], attachMatch[0])
                        : null;
                    output += rendered ?? renderSyntax(attachMatch[0]);
                    index += attachMatch[0].length;
                    textStart = index;
                    continue;
                }
                const rubyMatch = /^\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/i.exec(rest);
                if (
                    rubyMatch
                    && resolveBracketTagName(rubyMatch[1]) === 'ruby'
                    && isBracketCloseTagFor(rubyMatch[4], 'ruby')
                ) {
                    flushText(index);
                    const rubyText = escapeHtml(rubyMatch[2]);
                    const baseText = renderText(rubyMatch[3]);
                    output += `${renderSyntax(`[${rubyMatch[1]}=${rubyMatch[2]}]`)}<ruby class="markdown-ruby">${baseText}<rp contenteditable="false">(</rp><rt class="markdown-rt" contenteditable="false">${rubyText}</rt><rp contenteditable="false">)</rp></ruby>${renderSyntax(`[/${rubyMatch[4]}]`)}`;
                    index += rubyMatch[0].length;
                    textStart = index;
                    continue;
                }
                const tipOpen = /^\[([a-z]{1,6})=([^\]\r\n]{1,100})\]/.exec(rest);
                if (tipOpen && resolveBracketTagName(tipOpen[1]) === 'tip') {
                    const innerStart = index + tipOpen[0].length;
                    const closePattern = /\[\/([a-z]{0,6})\]/g;
                    closePattern.lastIndex = innerStart;
                    let tipClose = null;
                    let candidate;
                    while ((candidate = closePattern.exec(source)) !== null) {
                        if (candidate.index - innerStart > 1000) break;
                        if (isBracketCloseTagFor(candidate[1], 'tip')) {
                            tipClose = candidate;
                            break;
                        }
                    }
                    const innerSource = tipClose ? source.slice(innerStart, tipClose.index) : '';
                    let hasNestedTip = false;
                    if (innerSource) {
                        for (const openMatch of innerSource.matchAll(/\[([a-z]{1,6})=[^\]\r\n]{1,100}\]/g)) {
                            if (resolveBracketTagName(openMatch[1]) === 'tip') {
                                hasNestedTip = true;
                                break;
                            }
                        }
                    }
                    if (
                        tipClose
                        && innerSource.length >= 1
                        && !innerSource.includes('\n')
                        && !hasNestedTip
                    ) {
                        // 前のテキストを先に描く。装飾の状態は描画順に依存する。
                        flushText(index);
                        textStart = index;
                        const inner = parseSequence(innerStart, null, tipClose.index - 1);
                        if (inner.next === tipClose.index) {
                            output += `${renderSyntax(`[${tipOpen[1]}=${tipOpen[2]}]`)}<span class="markdown-tip" tabindex="0">${inner.output}<span class="markdown-tip-bubble" contenteditable="false">${escapeHtml(tipOpen[2])}</span></span>${renderSyntax(`[/${tipClose[1]}]`)}`;
                            index = tipClose.index + tipClose[0].length;
                            textStart = index;
                            continue;
                        }
                    }
                }
                index += 1;
                continue;
            }
            const marker = ['**', '__', '~~', '==', '++', '||', '*', '^', '~'].find(
                (candidate) => source.startsWith(candidate, index),
            );
            if (!marker) {
                index += 1;
                continue;
            }
            // マーカーより前のテキストを先に描く。装飾の状態はテキストの
            // 描画順に依存するため、中身を先に描くと前後の装飾がずれる。
            flushText(index);
            textStart = index;
            const inner = parseSequence(
                index + marker.length,
                marker,
                Math.min(limit, index + marker.length + INLINE_CONTENT_LIMITS[marker]),
            );
            if (!inner.closed || inner.next - marker.length <= index + marker.length) {
                index += marker.length;
                continue;
            }
            output += renderPaired(marker, inner.output);
            index = inner.next;
            textStart = index;
        }
        flushText(index);
        return { output, next: index, closed: false };
    };

    return parseSequence(0, null, length).output;
}

function parseTableAlignments(delimiterLine) {
    const cells = delimiterLine.trim().replace(/^\||\|$/g, '').split('|');
    return cells.map((cell) => {
        const trimmed = cell.trim();
        const left = trimmed.startsWith(':');
        const right = trimmed.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        if (left) return 'left';
        return '';
    });
}

function isTableDelimiter(line) {
    if (!line.includes('|')) return false;
    const cells = line.trim().replace(/^\||\|$/g, '').split('|');
    if (cells.length === 0) return false;
    return cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function splitTableCells(line) {
    return line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
}

// 段落をアタッチメント要素の位置で分割する。コード内とエスケープされた要素は対象にしない。
function splitParagraphAtAttachments(text) {
    const parts = [];
    let index = 0;
    let textStart = 0;
    while (index < text.length) {
        const char = text[index];
        if (char === '`') {
            const close = text.indexOf('`', index + 1);
            index = close === -1 ? index + 1 : close + 1;
            continue;
        }
        if (char === '\\') {
            index += 2;
            continue;
        }
        if (char === '[') {
            const match = ATTACH_ELEMENT_PATTERN.exec(text.slice(index));
            if (match && resolveStandaloneTagName(match[1]) === 'attach') {
                if (index > textStart) parts.push({ type: 'text', value: text.slice(textStart, index) });
                parts.push({ type: 'attach', value: match[0] });
                index += match[0].length;
                textStart = index;
                continue;
            }
        }
        index += 1;
    }
    if (parts.length === 0) return null;
    if (textStart < text.length) parts.push({ type: 'text', value: text.slice(textStart) });
    return parts;
}

/**
 * 生HTMLを一切許可しない、投稿・DM用の限定Markdown。
 * 許可記法:
 * - インライン: ***太字斜体*** / **太字** / __太字__ / *斜体* / ~~取り消し線~~ / ==ハイライト== / ++下線++ / `コード` / ||ネタバレ|| / ^上付き^ / ~下付き~ / [[キー]]
 * - リンク: [ラベル](https://example.com)
 * - ブロック: # 〜 ###### 見出し、> 引用、- 箇条書き、1. 番号付きリスト、--- 水平線、| 表 | テーブル、```コードブロック```
 *
 * HTML、外部埋め込み、任意スクリプト属性はすべて無害化する。
 */
export function renderLimitedMarkdown(
    input,
    {
        renderText = escapeHtml,
        renderLinkLabel = escapeHtml,
        sanitizeUrl = getSafeMarkdownUrl,
        renderSyntax = () => '',
        allowHeadings = true,
        allowBlockquotes = true,
        codeBlockChrome = true,
        editorSyntax = false,
        renderAttachment = null,
    } = {},
) {
    const original = typeof input === 'string' ? input : '';
    let prefix = '\uE000';
    while (original.includes(prefix)) prefix += '\uE000';
    const escaped = [];
    const source = original.replace(/^```[^`\r\n]*\r?\n[\s\S]*?^```\s*$|`[^`\r\n]{1,500}`|\\(\*\*|__|~~|\|\||==|\+\+)|\\([\\`*_[\]{}()#+\-.!~^=|>\/])/gm, (match, pair, character) => {
        if (pair === undefined && character === undefined) return match;
        const token = `${prefix}${escaped.length}\uE001`;
        escaped.push(pair ?? character);
        return token;
    });
    const inlineOptions = {
        renderText,
        renderLinkLabel,
        sanitizeUrl,
        renderSyntax,
        renderAttachment,
    };
    const renderInline = (value) => renderInlineMarkdown(value, inlineOptions);
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const output = [];
    const paragraphLines = [];

    const flushParagraph = () => {
        if (paragraphLines.length === 0) return;
        const text = paragraphLines.join('\n');
        paragraphLines.length = 0;
        // アタッチメントは本文と同じ行に置かず、段落から独立した行として出す。
        const parts = renderAttachment && !editorSyntax ? splitParagraphAtAttachments(text) : null;
        if (!parts) {
            output.push(`<p>${renderInline(text)}</p>`);
            return;
        }
        for (const part of parts) {
            if (part.type === 'attach') {
                output.push(renderInline(part.value));
                continue;
            }
            const trimmed = part.value.replace(/^\n+|\n+$/g, '');
            if (trimmed.trim() === '') continue;
            output.push(`<p>${renderInline(trimmed)}</p>`);
        }
    };

    for (let index = 0; index < lines.length;) {
        const line = lines[index];

        // 1. コードブロック
        if (/^```[^`\r\n]*$/.test(line)) {
            let endIndex = index + 1;
            while (endIndex < lines.length && !/^```\s*$/.test(lines[endIndex])) {
                endIndex += 1;
            }
            if (endIndex < lines.length) {
                flushParagraph();
                const codeText = lines.slice(index + 1, endIndex).join('\n');
                const code = escapeHtml(codeText);
                const openingFence = renderSyntax(line.trimEnd());
                const closingFence = renderSyntax('```');
                if (!codeBlockChrome) {
                    output.push(
                        `<pre><code>${openingFence ? `${openingFence}\n` : ''}${code}${closingFence ? `\n${closingFence}` : ''}</code></pre>`,
                    );
                    index = endIndex + 1;
                    continue;
                }
                const fenceInfo = line.slice(3).trim();
                const language = fenceInfo
                    ? normalizeCodeLanguage(fenceInfo)
                    : detectCodeLanguage(codeText);
                output.push(
                    `<div class="markdown-code-block"><div class="markdown-code-header" contenteditable="false"><span class="markdown-code-language">${escapeHtml(language.name)}</span><button type="button" class="markdown-code-copy" aria-label="${escapeHtml(t('common.copy'))}" title="${escapeHtml(t('common.copy'))}">${ICONS.copy}</button></div><pre><code>${code}</code></pre></div>`,
                );
                index = endIndex + 1;
                continue;
            }
        }

        // 2. 水平線 (---, ***, ___)
        if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
            flushParagraph();
            const syntax = renderSyntax(line);
            output.push(syntax ? `<p class="markdown-editor-rule">${syntax}</p>` : '<hr class="markdown-hr">');
            index += 1;
            continue;
        }

        // 3. テーブル
        if (line.includes('|') && index + 1 < lines.length && isTableDelimiter(lines[index + 1])) {
            flushParagraph();
            const headerCells = splitTableCells(line);
            const alignments = parseTableAlignments(lines[index + 1]);
            index += 2;

            const bodyRows = [];
            while (index < lines.length && lines[index].includes('|') && lines[index].trim() !== '') {
                bodyRows.push(splitTableCells(lines[index]));
                index += 1;
            }

            const thead = `<thead><tr>${headerCells.map((cell, i) => {
                const align = alignments[i] ? ` style="text-align:${alignments[i]}"` : '';
                return `<th${align}>${renderInline(cell)}</th>`;
            }).join('')}</tr></thead>`;

            const tbody = `<tbody>${bodyRows.map((row) => {
                const cells = editorSyntax ? row : headerCells.map((_, i) => row[i] || '');
                return `<tr>${cells.map((cell, i) => {
                    const align = alignments[i] ? ` style="text-align:${alignments[i]}"` : '';
                    return `<td${align}>${renderInline(cell)}</td>`;
                }).join('')}</tr>`;
            }).join('')}</tbody>`;

            output.push(`<div class="markdown-table-wrapper"><table class="markdown-table">${thead}${tbody}</table></div>`);
            continue;
        }

        // 4. 見出し (# 〜 ######)
        const headingMatch = /^(#{1,6})\s+([^\s].*)$/.exec(line);
        if (!allowHeadings && headingMatch) {
            flushParagraph();
            output.push(
                `<p>${renderSyntax(headingMatch[1])} ${renderInline(headingMatch[2])}</p>`,
            );
            index += 1;
            continue;
        }
        if (allowHeadings && headingMatch) {
            flushParagraph();
            const level = headingMatch[1].length;
            const marker = renderSyntax(headingMatch[1]);
            output.push(
                `<h${level}>${marker ? `${marker} ` : ''}${renderInline(headingMatch[2])}</h${level}>`,
            );
            index += 1;
            continue;
        }

        // 5. 引用
        const quoteMatch = /^> (.*)$/.exec(line);
        if (!allowBlockquotes && quoteMatch) {
            flushParagraph();
            output.push(
                `<p>${renderSyntax('>')} ${renderInline(quoteMatch[1])}</p>`,
            );
            index += 1;
            continue;
        }
        if (allowBlockquotes && quoteMatch) {
            flushParagraph();
            const quoteLines = [];
            while (index < lines.length && /^> /.test(lines[index])) {
                quoteLines.push(lines[index].replace(/^> /, ''));
                index += 1;
            }
            const marker = renderSyntax('>');
            output.push(
                `<blockquote>${marker
                    ? quoteLines.map((quoteLine) => `${marker} ${renderInline(quoteLine)}`).join('<br>')
                    : renderInline(quoteLines.join('\n'))}</blockquote>`,
            );
            continue;
        }

        // 6. 箇条書きリスト (タスクリスト - [ ] / - [x] 対応)
        const unorderedMatch = /^[-*+]\s+(.+)$/.exec(line);
        if (unorderedMatch) {
            flushParagraph();
            const items = [];
            while (index < lines.length) {
                const itemMatch = /^[-*+]\s+(.+)$/.exec(lines[index]);
                if (!itemMatch) break;
                const marker = lines[index].match(/^[-*+]\s+/)?.[0] || '';
                const itemText = itemMatch[1];
                const taskMatch = /^\[([ xX])\]\s*(.*)$/.exec(itemText);
                if (taskMatch) {
                    const isChecked = taskMatch[1].toLowerCase() === 'x';
                    items.push(
                        `<li class="markdown-task-item"><input type="checkbox" class="markdown-task-checkbox" ${isChecked ? 'checked' : ''} disabled aria-disabled="true"> ${renderInline(taskMatch[2])}</li>`,
                    );
                } else {
                    items.push(
                        `<li>${renderSyntax(marker)}${renderInline(itemText)}</li>`,
                    );
                }
                index += 1;
            }
            output.push(`<ul>${items.join('')}</ul>`);
            continue;
        }

        // 7. 番号付きリスト
        const orderedMatch = /^\d{1,3}[.)]\s+(.+)$/.exec(line);
        if (orderedMatch) {
            flushParagraph();
            const items = [];
            while (index < lines.length) {
                const itemMatch = /^\d{1,3}[.)]\s+(.+)$/.exec(lines[index]);
                if (!itemMatch) break;
                const marker =
                    lines[index].match(/^\d{1,3}[.)]\s+/)?.[0] || '';
                items.push(
                    `<li>${renderSyntax(marker)}${renderInline(itemMatch[1])}</li>`,
                );
                index += 1;
            }
            output.push(`<ol>${items.join('')}</ol>`);
            continue;
        }

        // 8. 空行 (エディタでは空白だけの行も入力内容として保持する)
        if (line.trim() === '' && (!editorSyntax || line === '')) {
            flushParagraph();
            output.push('<p class="markdown-empty-line"><br></p>');
            index += 1;
            continue;
        }

        paragraphLines.push(line);
        index += 1;
    }

    flushParagraph();
    let result = output.join('');
    escaped.forEach((character, index) => {
        result = result.replaceAll(`${prefix}${index}\uE001`, `${renderSyntax('\\')}${escapeHtml(character)}`);
    });
    return result;
}

// Tip は本文の Box の外のレイヤーに出す。本文の幅や高さで切らず、全文を表示する。
// バブル要素は文面の保持だけに使い、表示はこのレイヤーが担う。
let tipLayerElement = null;
let tipLayerAnchor = null;
let tipLayerSticky = false;
let tipLayerListenersReady = false;

function tipPageZoom() {
    const root = document.documentElement;
    const width = root?.offsetWidth || 0;
    return width > 0 ? root.getBoundingClientRect().width / width : 1;
}

function hideTipLayer() {
    tipLayerAnchor = null;
    tipLayerSticky = false;
    if (tipLayerElement) tipLayerElement.classList.remove('is-visible');
}

// sticky はタップで出した表示。ホバーの出入りでは消さない。
function showTipLayer(anchor, sticky = false) {
    const bubble = anchor.querySelector('.markdown-tip-bubble, .nyarkdown-tip-bubble');
    const text = bubble?.textContent || '';
    if (!text) return;
    ensureTipLayer();
    if (!tipLayerElement) return;
    tipLayerAnchor = anchor;
    tipLayerSticky = sticky;
    tipLayerElement.textContent = text;
    tipLayerElement.classList.add('is-visible');
    const zoom = tipPageZoom();
    const rect = anchor.getBoundingClientRect();
    // レイヤーの寸法はレイアウト上の値で返るため、画面上の実寸へ直してから
    // アンカーの矩形（画面上の座標）と突き合わせる。
    const layerWidth = tipLayerElement.offsetWidth * zoom;
    const layerHeight = tipLayerElement.offsetHeight * zoom;
    let left = rect.left + rect.width / 2 - layerWidth / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - layerWidth - 8));
    let top = rect.top - layerHeight - 6;
    if (top < 8) top = rect.bottom + 6;
    tipLayerElement.style.left = `${left / zoom}px`;
    tipLayerElement.style.top = `${top / zoom}px`;
}

function findTipAnchor(target) {
    return target instanceof Element ? target.closest('.markdown-tip, .nyarkdown-tip') : null;
}

function ensureTipLayer() {
    if (typeof document === 'undefined') return;
    if (!tipLayerElement) {
        tipLayerElement = document.createElement('div');
        tipLayerElement.className = 'markdown-tip-layer';
        document.body.appendChild(tipLayerElement);
    }
    if (tipLayerListenersReady) return;
    tipLayerListenersReady = true;
    document.addEventListener('mouseover', (event) => {
        const anchor = findTipAnchor(event.target);
        if (anchor) {
            if (anchor !== tipLayerAnchor) showTipLayer(anchor);
        } else if (!tipLayerSticky && tipLayerAnchor && !tipLayerAnchor.contains(event.relatedTarget)) {
            hideTipLayer();
        }
    });
    document.addEventListener('mouseout', (event) => {
        if (tipLayerSticky) return;
        if (tipLayerAnchor && tipLayerAnchor.contains(event.target) && !tipLayerAnchor.contains(event.relatedTarget)) {
            hideTipLayer();
        }
    });
    document.addEventListener('focusin', (event) => {
        const anchor = findTipAnchor(event.target);
        if (anchor) showTipLayer(anchor);
    });
    document.addEventListener('focusout', (event) => {
        if (tipLayerAnchor && !tipLayerAnchor.contains(event.relatedTarget)) hideTipLayer();
    });
    // タップで Tip を出し、そのタップはポスト側の処理へ伝えない。
    document.addEventListener('click', (event) => {
        const anchor = findTipAnchor(event.target);
        if (!anchor) return;
        if (anchor.closest('.markdown-content-editor')) return;
        if (event.target.closest('a, button')) return;
        event.stopPropagation();
        showTipLayer(anchor, true);
    }, true);
    document.addEventListener('pointerdown', (event) => {
        if (tipLayerAnchor && !findTipAnchor(event.target)) hideTipLayer();
    }, true);
    window.addEventListener('scroll', hideTipLayer, { capture: true, passive: true });
    window.addEventListener('resize', hideTipLayer);
    window.addEventListener('hashchange', hideTipLayer);
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => ensureTipLayer(), { once: true });
    } else {
        ensureTipLayer();
    }
}
