import { isUserId } from '../utils/userIds.js';
// メンションの書き直し。サーバー側の normalizeMentions と同じ扱い。
// 解決は呼び出し側が渡す関数に任せ、ここでは本文の走査と置き換えだけを行う。
const NUMERIC_HASHTAG_REGEX = /#(-?\d+)(?=$|[<>\/@#\s])/g;
const MENTION_HANDLE_PATTERN = /@([A-Za-z0-9._~!$()*,-]{1,32})/y;
const NUMERIC_HASHTAG_PATTERN = new RegExp(NUMERIC_HASHTAG_REGEX.source, 'y');
const URL_PATTERN = /https?:\/\/[^\s<>"']+/y;
const INLINE_CODE_PATTERN = /`[^`\r\n]{1,500}`/y;

function isMentionBoundaryBefore(source, index) {
    if (index <= 0) return true;
    return !/[A-Za-z0-9_/=@#&\\]/.test(source[index - 1]);
}

// コードブロック、インラインコード、URL の中身はそのままにし、
// それ以外の場所にあるメンションの位置を集める。
export function scanMentionOccurrences(source) {
    const occurrences = [];
    if (!source.includes('@') && !source.includes('#')) return occurrences;
    const candidate = /[@#]+|[\\`]|https?:\/\//g;
    const lines = source.split('\n');
    let offset = 0;
    let inFence = false;
    for (const line of lines) {
        const lineStart = offset;
        offset += line.length + 1;
        if (/^```[^`\r\n]*$/.test(line)) {
            inFence = !inFence;
            continue;
        }
        if (inFence) continue;
        let index = 0;
        while (index < line.length) {
            candidate.lastIndex = index;
            const tokenStart = candidate.exec(line);
            if (!tokenStart) break;
            index = tokenStart.index;
            const char = line[index];
            if ((char === '@' || char === '#') && tokenStart[0].length > 1) {
                index = candidate.lastIndex;
                continue;
            }
            const globalIndex = lineStart + index;
            if (char === '\\' && ['@', '#', '`'].includes(line[index + 1])) {
                index += 2;
                continue;
            }
            if (char === '`') {
                INLINE_CODE_PATTERN.lastIndex = index;
                const code = INLINE_CODE_PATTERN.exec(line);
                if (code) {
                    index += code[0].length;
                    continue;
                }
                index += 1;
                continue;
            }
            if (line.startsWith('http://', index) || line.startsWith('https://', index)) {
                URL_PATTERN.lastIndex = index;
                const url = URL_PATTERN.exec(line);
                if (url) {
                    index += url[0].length;
                    continue;
                }
            }
            if (char === '@') {
                if (!isMentionBoundaryBefore(source, globalIndex)) {
                    index += 1;
                    continue;
                }
                MENTION_HANDLE_PATTERN.lastIndex = index;
                const match = MENTION_HANDLE_PATTERN.exec(line);
                if (!match) {
                    index += 1;
                    continue;
                }
                const token = match[1];
                if (/^-?\d+$/.test(token)) {
                    index += match[0].length;
                    continue;
                }
                let end = index + match[0].length;
                let number = null;
                if (line[end] === '#') {
                    const digits = /^#(-?\d+)/.exec(line.slice(end));
                    if (digits) {
                        number = Number(digits[1]);
                        end += digits[0].length;
                    }
                }
                occurrences.push(number === null
                    ? { kind: 'handle', handle: token, start: globalIndex, end: lineStart + end }
                    : { kind: 'combined', handle: token, number, start: globalIndex, end: lineStart + end });
                index = end;
                continue;
            }
            if (char === '#') {
                if (!isMentionBoundaryBefore(source, globalIndex)) {
                    index += 1;
                    continue;
                }
                NUMERIC_HASHTAG_PATTERN.lastIndex = index;
                const match = NUMERIC_HASHTAG_PATTERN.exec(line);
                if (!match) {
                    index += 1;
                    continue;
                }
                occurrences.push({ kind: 'numeric', number: Number(match[1]), start: globalIndex, end: lineStart + index + match[0].length });
                index += match[0].length;
                continue;
            }
            index += 1;
        }
    }
    return occurrences;
}

// ハンドルのみのメンションと番号のみのメンションを、番号付きのメンションへ書き直す。
// 解決できない宛先はそのまま残す。コードと URL の中身は触らない。
// resolveHandleId はハンドルからユーザー番号を返し、見つからなければ undefined を返す。
// resolveExistingId は番号のユーザーが存在するかどうかを返す。
export function normalizeMentionsWithResolvers(content, resolveHandleId, resolveExistingId) {
    const source = String(content ?? '');
    if (!source) return source;
    const occurrences = scanMentionOccurrences(source);
    if (occurrences.length === 0) return source;
    const parts = [];
    let end = source.length;
    for (let index = occurrences.length - 1; index >= 0; index -= 1) {
        const occurrence = occurrences[index];
        let replacement = null;
        if (occurrence.kind === 'handle') {
            const id = resolveHandleId(occurrence.handle.toLowerCase());
            if (isUserId(id)) replacement = `@${id}`;
        } else if (occurrence.kind === 'numeric') {
            if (isUserId(occurrence.number) && resolveExistingId(occurrence.number)) replacement = `@${occurrence.number}`;
        } else if (occurrence.kind === 'combined') {
            const id = resolveHandleId(occurrence.handle.toLowerCase());
            if (isUserId(id)) {
                // 番号が別の実在ユーザーを指す場合は曖昧なためそのまま残す。
                if (occurrence.number === id || !resolveExistingId(occurrence.number)) replacement = `@${id}`;
            } else if (isUserId(occurrence.number) && resolveExistingId(occurrence.number)) {
                replacement = `@${occurrence.number}`;
            }
        }
        if (replacement !== null) {
            parts.push(source.slice(occurrence.end, end), replacement);
        end = occurrence.start;
        }
    }
    if (!parts.length) return source;
    parts.push(source.slice(0, end));
    return parts.reverse().join('');
}
