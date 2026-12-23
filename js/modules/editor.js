import { t } from './i18n.js';
import { getCurrentUser } from '../state.js';
import { customEmojiPromise, renderNyarkDown } from './nyarkdown.js';
import { getCachedUser, getCachedUserByHandleId } from './cache.js';
import { scheduleNextFrame, showToast } from '../utils/helpers.js';
import { applyServerInputLimits } from '../utils/inputLimits.js';
import { ICONS } from '../icons.js';
import { createAttachElementRegex, resolveBracketTagName, resolveStandaloneTagName } from './nyarkdown.js';
import '../iconsExtra.js';

// コードの言語推定は、コードらしい貼り付けが出てきた時点で読み込む。
let codeLanguageDetectModule = null;
let codeLanguageDetectPromise = null;
function loadCodeLanguageDetect() {
    if (!codeLanguageDetectPromise) {
        codeLanguageDetectPromise = import('./codeLanguageDetect.js').then(
            (module) => {
                codeLanguageDetectModule = module;
                return module;
            },
            (error) => {
                codeLanguageDetectPromise = null;
                throw error;
            },
        );
    }
    return codeLanguageDetectPromise;
}

// 言語推定が要る貼り付けだけを先に絞る。1行の通常文は推定なしで通常の貼り付けになる。
function couldBePastedCode(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return false;
    if (/^```/.test(trimmed) || /^#!/.test(trimmed) || /^<\?php/.test(trimmed)) return true;
    if (!trimmed.includes('\n')) {
        if (!/^[{[]/.test(trimmed)) return false;
        try {
            JSON.parse(trimmed);
            return true;
        } catch (_) {
            return false;
        }
    }
    return true;
}

let nyaitterImeReadyPromise = null;
let nyaitterIme = null;
const NYAITTER_IME_STORAGE_KEY = 'nyaitter-ime-enabled';
const NYAITTER_IME_SCRIPT_URL = new URL(
    'nap_modules/nyaitter/nyaitterime/dist/nyaitter-ime.min.js',
    new URL('../../', import.meta.url).href,
).href;
const NYAITTER_IME_DICTIONARY_URL = new URL(
    'nap_modules/nyaitter/nyaitterime/data/nyaitter-ime-core.bin.gz',
    new URL('../../', import.meta.url).href,
).href;

function readNyaitterImePreference() {
    try { return localStorage.getItem(NYAITTER_IME_STORAGE_KEY) === 'true'; }
    catch (_) { return false; }
}

function saveNyaitterImePreference(enabled) {
    try { localStorage.setItem(NYAITTER_IME_STORAGE_KEY, String(enabled)); }
    catch (_) { /* Editing also works when storage is unavailable. */ }
}

function getNyaitterImeScriptUrls() {
    return [NYAITTER_IME_SCRIPT_URL];
}

function loadNyaitterImeScript(urls) {
    return new Promise((resolve, reject) => {
        const attempt = (index) => {
            if (index >= urls.length) {
                reject(new Error(t('editor.ime_load_failed')));
                return;
            }
            const script = document.createElement('script');
            script.src = urls[index];
            script.onload = () => {
                const ime = globalThis.NyaitterIME;
                if (!ime?.ready) {
                    attempt(index + 1);
                    return;
                }
                ime.ready.then(() => resolve(ime), reject);
            };
            script.onerror = () => attempt(index + 1);
            document.head.append(script);
        };
        attempt(0);
    });
}

const NYAITTER_IME_REF = 'nyaitter/nyaitterime';
let nyaitterImePackagePromise = null;

function ensureNyaitterImePackage() {
    if (nyaitterImePackagePromise) return nyaitterImePackagePromise;
    nyaitterImePackagePromise = (async () => {
        const root = new URL('../../', import.meta.url).href;
        const manifest = await fetch(new URL('version-manifest.json', root).href)
            .then((res) => (res.ok ? res.json() : null))
            .catch(() => null);
        const versionId = manifest?.externals?.[NYAITTER_IME_REF];
        if (!versionId) return;
        const mod = await import(new URL('nap_modules/nyaitter/nap/client/nap-page.js', root).href);
        const page = mod.createNapPage({ source: NYAITTER_IME_REF });
        const stored = await page.storedVersions().catch(() => []);
        if (!stored.includes(versionId)) {
            const result = await page.fetchVersion(versionId);
            await page.store(result);
        }
        await page.activate(versionId);
    })().catch((error) => {
        nyaitterImePackagePromise = null;
        throw error;
    });
    return nyaitterImePackagePromise;
}

function ensureNyaitterImeReady() {
    if (nyaitterIme) return Promise.resolve(nyaitterIme);
    if (nyaitterImeReadyPromise) return nyaitterImeReadyPromise;
    nyaitterImeReadyPromise = (async () => {
        await ensureNyaitterImePackage();
        globalThis.NYAITTER_IME_DICTIONARY_URL = NYAITTER_IME_DICTIONARY_URL;
        const ime = await loadNyaitterImeScript(getNyaitterImeScriptUrls());
        nyaitterIme = ime;
        return ime;
    })().catch((error) => {
        nyaitterImeReadyPromise = null;
        throw error;
    });
    return nyaitterImeReadyPromise;
}

export function normalizeMarkdownEditorValue(value) {
    return String(value ?? '').replace(/\r\n?/g, '\n');
}

function isContentEditableEditor(editor) {
    return editor instanceof HTMLElement && editor.isContentEditable;
}

const DIRECT_EDITOR_BLOCK_TAGS = new Set([
    'P',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'BLOCKQUOTE',
    'PRE',
    'UL',
    'OL',
    'DIV',
]);

function shouldJoinDirectEditorChildrenWithNewline(node, children) {
    if (node instanceof Element && (node.tagName === 'UL' || node.tagName === 'OL')) {
        return true;
    }
    return (
        (node instanceof DocumentFragment || node instanceof HTMLElement) &&
        children.some(
            (child) =>
                child instanceof Element &&
                DIRECT_EDITOR_BLOCK_TAGS.has(child.tagName),
        )
    );
}

function isRenderedEmptyLinePlaceholder(node) {
    if (!(node instanceof Element)) {
        return false;
    }
    const isEmptyLineElement =
        node.classList.contains('markdown-empty-line') ||
        DIRECT_EDITOR_BLOCK_TAGS.has(node.tagName);
    if (!isEmptyLineElement) return false;
    return Array.from(node.childNodes).every((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
            return !(child.nodeValue || '').length;
        }
        return child instanceof HTMLBRElement;
    });
}

function serializeRubyBase(node) {
    return Array.from(node.childNodes)
        .filter(
            (child) =>
                !(child instanceof Element) ||
                !['RT', 'RP'].includes(child.tagName),
        )
        .map(serializeDirectEditorNode)
        .join('');
}

function getRenderedUnicodeEmojiSource(node) {
    if (!(node instanceof HTMLImageElement)) return null;
    if (!node.classList.contains('emoji')) return null;
    const source = node.getAttribute('alt');
    return source || null;
}

function getRenderedMentionSource(node) {
    if (!(node instanceof Element) || node.tagName !== 'A') return null;
    const match = /^#profile\/(\d+)$/.exec(node.getAttribute('href') || '');
    if (!match) return null;
    return node.classList.contains('hashtag-mention') ? `#${match[1]}` : `@${match[1]}`;
}

function getRenderedTableParts(table) {
    const headerCells = table.tHead?.rows[0] ? Array.from(table.tHead.rows[0].cells) : [];
    const bodyRows = table.tBodies[0]
        ? Array.from(table.tBodies[0].rows).map((row) => Array.from(row.cells))
        : [];
    return { headerCells, bodyRows };
}

function getTableCellSource(cell) {
    return Array.from(cell.childNodes)
        .map(serializeDirectEditorNode)
        .join('')
        .replace(/\n/g, ' ')
        .replaceAll('|', '');
}

// 表ブロックの状態はセルの文字列と列の寄せ方向だけから決まる。
// ソースはこの状態から決定的に生成し、編集途中の DOM の形には依存しない。
function getTableBlockState(block) {
    const table = block.tagName === 'TABLE' ? block : block.querySelector('table');
    if (!table) return null;
    const { headerCells, bodyRows } = getRenderedTableParts(table);
    if (headerCells.length === 0) return null;
    const aligns = headerCells.map((cell) => {
        const align = cell.style?.textAlign || '';
        return align === 'left' || align === 'right' || align === 'center' ? align : '';
    });
    const rows = [
        headerCells.map(getTableCellSource),
        ...bodyRows.map((row) => row.map(getTableCellSource)),
    ];
    return { aligns, rows };
}

function buildTableSource(state) {
    const delimiterCell = (align) => (align === 'left'
        ? ':---'
        : align === 'right'
            ? '---:'
            : align === 'center'
                ? ':---:'
                : '---');
    const formatRow = (cells) => `| ${cells.join(' | ')} |`;
    const delimiter = `| ${state.aligns.map(delimiterCell).join(' | ')} |`;
    return [
        formatRow(state.rows[0]),
        delimiter,
        ...state.rows.slice(1).map(formatRow),
    ].join('\n');
}

function serializeRenderedTable(block) {
    const state = getTableBlockState(block);
    return state ? buildTableSource(state) : '';
}

function getTableCellLayout(state) {
    const lines = buildTableSource(state).split('\n');
    const lineStarts = [];
    let offset = 0;
    lines.forEach((line) => {
        lineStarts.push(offset);
        offset += line.length + 1;
    });
    const cells = [];
    state.rows.forEach((rowCells, row) => {
        const lineIndex = row === 0 ? 0 : row + 1;
        let start = lineStarts[lineIndex] + 2;
        rowCells.forEach((text, col) => {
            cells.push({ row, col, start, end: start + text.length });
            start += text.length + 3;
        });
    });
    return cells;
}

function locateTableCell(state, localOffset) {
    const cells = getTableCellLayout(state);
    for (const cell of cells) {
        if (localOffset >= cell.start && localOffset <= cell.end) {
            return { row: cell.row, col: cell.col, cellOffset: localOffset - cell.start };
        }
    }
    // 区切り文字や区切り行の位置は、最も近いセルの端へ寄せる。
    let best = null;
    for (const cell of cells) {
        for (const stop of [cell.start, cell.end]) {
            const distance = Math.abs(localOffset - stop);
            if (!best || distance < best.distance || (distance === best.distance && stop > best.stop)) {
                best = { distance, stop, row: cell.row, col: cell.col, cellOffset: stop - cell.start };
            }
        }
    }
    return best
        ? { row: best.row, col: best.col, cellOffset: best.cellOffset }
        : { row: 0, col: 0, cellOffset: 0 };
}

function getTableCellBoundary(wrapper, localOffset) {
    const state = getTableBlockState(wrapper);
    if (!state) return null;
    const table = wrapper.tagName === 'TABLE' ? wrapper : wrapper.querySelector('table');
    if (!table) return null;
    const { headerCells, bodyRows } = getRenderedTableParts(table);
    const located = locateTableCell(state, localOffset);
    const cell = located.row === 0
        ? headerCells[located.col]
        : bodyRows[located.row - 1]?.[located.col];
    if (!cell) return null;
    return getMarkdownEditorBoundary(cell, located.cellOffset);
}

function locateTableCellContext(wrapper, table, cell) {
    const { headerCells, bodyRows } = getRenderedTableParts(table);
    let row = -1;
    let col = headerCells.indexOf(cell);
    if (col >= 0) row = 0;
    if (row < 0) {
        bodyRows.forEach((cells, index) => {
            const found = cells.indexOf(cell);
            if (found >= 0) {
                row = index + 1;
                col = found;
            }
        });
    }
    if (row < 0) return null;
    return { wrapper, table, cell, row, col };
}

function getEditorTableContext(editor) {
    const selection = window.getSelection?.();
    if (!selection || selection.rangeCount === 0) return null;
    const anchor = selection.anchorNode;
    if (!anchor || !editor.contains(anchor)) return null;
    const element = anchor instanceof Element ? anchor : anchor.parentElement;
    const cell = element?.closest('td, th');
    if (!cell) return null;
    const wrapper = cell.closest('.markdown-table-wrapper');
    if (!wrapper || !editor.contains(wrapper)) return null;
    const table = wrapper.tagName === 'TABLE' ? wrapper : wrapper.querySelector('table');
    if (!table) return null;
    return locateTableCellContext(wrapper, table, cell);
}

// 表の包みの中にあってセルの外にあるキャレット位置。ここへ入力すると、
// セルの外へ文字が入り、保存時に消えてしまう。
function getStrandedTableCaret(editor) {
    const selection = window.getSelection?.();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
    const anchor = selection.anchorNode;
    if (!anchor || !editor.contains(anchor)) return null;
    const element = anchor instanceof Element ? anchor : anchor.parentElement;
    if (!element || element.closest('td, th')) return null;
    const wrapper = element.closest('.markdown-table-wrapper');
    if (!wrapper || !editor.contains(wrapper)) return null;
    const table = wrapper.tagName === 'TABLE' ? wrapper : wrapper.querySelector('table');
    if (!table) return null;
    return { wrapper, table, container: anchor, offset: selection.anchorOffset };
}

// 行き場のないキャレットを、入力が消えない位置へ移す。
// 包み自体の前後は表のソース先頭・末尾と同じ位置なので、エディタ直下の
// 境界へ置き換える。表の内側の構造の上にある場合は、最も近いセルの端へ寄せる。
function snapStrandedTableCaret(editor) {
    const stranded = getStrandedTableCaret(editor);
    if (!stranded) return false;
    if (stranded.container === stranded.wrapper) {
        const parent = stranded.wrapper.parentElement;
        if (!parent) return false;
        const index = Array.from(parent.childNodes).indexOf(stranded.wrapper);
        if (index < 0) return false;
        const range = document.createRange();
        range.setStart(parent, index + (stranded.offset > 0 ? 1 : 0));
        range.collapse(true);
        const selection = window.getSelection?.();
        selection?.removeAllRanges();
        selection?.addRange(range);
        return true;
    }
    const cells = getTableCellsInOrder(stranded.table).flat();
    if (cells.length === 0) return false;
    let pointX = null;
    let pointY = null;
    try {
        const point = document.createRange();
        point.setStart(stranded.container, stranded.offset);
        point.collapse(true);
        const rect = point.getBoundingClientRect();
        pointX = rect.left || rect.right;
        pointY = rect.top + rect.height / 2;
    } catch (_) { /* 位置が取れなければ先頭のセルへ */ }
    let best = null;
    cells.forEach((cell) => {
        const rect = cell.getBoundingClientRect();
        const stops = [
            { cell, offset: 0, x: rect.left, y: rect.top + rect.height / 2 },
            {
                cell,
                offset: getMarkdownEditorSourceSegments(cell).totalLength,
                x: rect.right,
                y: rect.top + rect.height / 2,
            },
        ];
        for (const stop of stops) {
            const distance = pointX === null
                ? 0
                : Math.hypot(stop.x - pointX, stop.y - pointY);
            if (!best || distance < best.distance) best = { ...stop, distance };
        }
    });
    if (!best) return false;
    setTableCellCaret(best.cell, best.offset);
    return true;
}

function snapStrandedTableCaretInActiveEditor() {
    if (tableGesture?.engaged) return;
    const selection = window.getSelection?.();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return;
    const anchor = selection.anchorNode;
    if (!anchor) return;
    const element = anchor instanceof Element ? anchor : anchor.parentElement;
    const editor = element?.closest('[data-direct-content-editor="true"]');
    if (!(editor instanceof HTMLElement) || !editor.isContentEditable) return;
    if (editor._markdownEditorCompositionActive || editor._nyaitterImeComposition?.active) return;
    snapStrandedTableCaret(editor);
}

function setTableCellCaret(cell, offset = 0) {
    const boundary = getMarkdownEditorBoundary(cell, offset);
    if (!boundary?.container) return;
    const range = document.createRange();
    range.setStart(boundary.container, boundary.offset);
    range.collapse(true);
    const selection = window.getSelection?.();
    selection?.removeAllRanges();
    selection?.addRange(range);
}

function getTableCellCaretOffset(cell) {
    const selection = window.getSelection?.();
    if (!selection || selection.rangeCount === 0) return 0;
    const range = selection.getRangeAt(0);
    if (!cell.contains(range.startContainer)) return 0;
    return findSourceOffsetInSegments(
        getMarkdownEditorSourceSegments(cell).segments,
        range.startContainer,
        range.startOffset,
    ) ?? 0;
}

function insertTextIntoTableCell(editor, text) {
    const selection = window.getSelection?.();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.startContainer)) return;
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

function getTableCellsInOrder(table) {
    const { headerCells, bodyRows } = getRenderedTableParts(table);
    return [headerCells, ...bodyRows];
}

function appendTableRowAfter(table, rowIndex) {
    const { headerCells } = getRenderedTableParts(table);
    const tbody = table.tBodies[0];
    if (!tbody) return null;
    const tr = document.createElement('tr');
    headerCells.forEach(() => tr.appendChild(document.createElement('td')));
    if (rowIndex === 0) {
        tbody.insertBefore(tr, tbody.rows[0] || null);
    } else {
        const current = tbody.rows[rowIndex - 1];
        if (!current) return null;
        current.after(tr);
    }
    return tr;
}

function exitTableCaret(editor, wrapper, side) {
    const { segments, totalLength } = getMarkdownEditorSourceSegments(editor);
    const segment = segments.find((entry) => entry.table && entry.node === wrapper);
    if (!segment) return;
    // 表の外へ出たら、その側に書ける行が要る。行がなければ改行を入れて作る。
    if (side === 'start') {
        if (segment.start === 0) {
            replaceMarkdownEditorRange(editor, '\n', 0, 0, 'start');
        } else {
            setContentEditableSelection(editor, segment.start - 1);
        }
    } else if (segment.end >= totalLength) {
        replaceMarkdownEditorRange(editor, '\n', segment.end, segment.end, 'end');
    } else {
        setContentEditableSelection(editor, segment.end + 1);
    }
    editor.focus();
}

function moveTableCellCaret(editor, ctx, direction) {
    const rows = getTableCellsInOrder(ctx.table);
    const flat = [];
    rows.forEach((cells) => cells.forEach((cell) => flat.push(cell)));
    const index = flat.indexOf(ctx.cell);
    if (index === -1) return;
    const next = flat[index + direction];
    if (next) {
        setTableCellCaret(next, direction > 0 ? 0 : getMarkdownEditorSourceSegments(next).totalLength);
        return;
    }
    if (direction > 0) {
        const tr = appendTableRowAfter(ctx.table, rows.length - 1);
        if (tr) {
            setTableCellCaret(tr.cells[0], 0);
            editor.dispatchEvent(new Event('input', { bubbles: true }));
            autoResizeMarkdownEditor(editor);
        }
        return;
    }
    exitTableCaret(editor, ctx.wrapper, 'start');
}

function moveTableCellCaretVertical(editor, ctx, direction) {
    const rows = getTableCellsInOrder(ctx.table);
    const targetRow = rows[ctx.row + direction];
    const target = targetRow?.[ctx.col] || targetRow?.[targetRow.length - 1];
    if (target) {
        const offset = Math.min(
            getTableCellCaretOffset(ctx.cell),
            getMarkdownEditorSourceSegments(target).totalLength,
        );
        setTableCellCaret(target, offset);
        return;
    }
    exitTableCaret(editor, ctx.wrapper, direction > 0 ? 'end' : 'start');
}

// 矢印キーでの横移動は Tab と違い、端のセルでは行を増やさず表の外へ出る。
function moveTableCellCaretHorizontal(editor, ctx, direction) {
    const rows = getTableCellsInOrder(ctx.table);
    const flat = [];
    rows.forEach((cells) => cells.forEach((cell) => flat.push(cell)));
    const index = flat.indexOf(ctx.cell);
    if (index === -1) return;
    const next = flat[index + direction];
    if (next) {
        setTableCellCaret(next, direction > 0 ? 0 : getMarkdownEditorSourceSegments(next).totalLength);
        return;
    }
    exitTableCaret(editor, ctx.wrapper, direction > 0 ? 'end' : 'start');
}

function serializeDirectEditorNode(node) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) {
        if (isImeReceiveTextNode(node)) {
            return getImeReceiveNodeSourceText(node);
        }
        return node.nodeValue || '';
    }
    if (!(node instanceof Element || node instanceof DocumentFragment)) return '';
    if (node instanceof Element) {
        const unicodeEmoji = getRenderedUnicodeEmojiSource(node);
        if (unicodeEmoji !== null) return unicodeEmoji;
        const mentionSource = getRenderedMentionSource(node);
        if (mentionSource !== null) return mentionSource;
        if (node.classList.contains('markdown-editor-emoji')) {
            const id = node.dataset.emojiId || node.querySelector('img.nyaitter-emoji')?.dataset.emojiId || '';
            return `_${id}_`;
        }
        if (node.matches('ruby.markdown-ruby, ruby.nyarkdown-ruby, ruby.nyaitter-ime-ruby')) {
            return serializeRubyBase(node);
        }
        if (node.classList.contains('markdown-attach-block')) {
            return node.dataset.attachSource || '';
        }
        if (node.classList.contains('nd-draw-block')) {
            return node.dataset.drawSource || '';
        }
        if (node.classList.contains('nd-math-block')) {
            return node.dataset.mathSource || '';
        }
        if (node.classList.contains('markdown-tip-bubble') || node.classList.contains('nyarkdown-tip-bubble')) {
            return '';
        }
        if (node.classList.contains('markdown-table-wrapper')) {
            const table = node.querySelector('table');
            if (table) return serializeRenderedTable(table);
        }
        if (node.tagName === 'TABLE') {
            return serializeRenderedTable(node);
        }
        if (node.tagName === 'BR') {
            const parent = node.parentElement;
            // Browsers keep a trailing <br> as a caret placeholder after typing
            // into an empty contenteditable block. It is not a source newline.
            if (
                parent &&
                DIRECT_EDITOR_BLOCK_TAGS.has(parent.tagName) &&
                node === parent.lastChild &&
                parent.childNodes.length > 1
            ) {
                return '';
            }
            return '\n';
        }
        if (isRenderedEmptyLinePlaceholder(node)) return '';
        if (node.tagName === 'LI') {
            return Array.from(node.childNodes).map(serializeDirectEditorNode).join('');
        }
    }
    const children = Array.from(node.childNodes);
    const serialized = children.map(serializeDirectEditorNode);
    if (shouldJoinDirectEditorChildrenWithNewline(node, children)) {
        return serialized.join('\n');
    }
    return serialized.join('');
}

function serializeDirectEditorRange(editor, range) {
    const fragment = range.cloneContents();
    return normalizeMarkdownEditorValue(serializeDirectEditorNode(fragment));
}

function findSourceOffsetInSegments(segments, container, offset) {
    const directSegment = segments.find((segment) => segment.node === container);
    if (directSegment) {
        const domOffset = container.__imeReceiveSentinel
            ? mapImeReceiveDomOffset(container, Number(offset) || 0)
            : Number(offset) || 0;
        return directSegment.start + Math.max(
            0,
            Math.min(domOffset, directSegment.length || 0),
        );
    }
    for (const segment of segments) {
        if (segment.boundaryAfter?.container === container && segment.boundaryAfter.offset === offset) {
            return segment.end;
        }
        if (segment.boundaryBefore?.container === container && segment.boundaryBefore.offset === offset) {
            return segment.start;
        }
    }
    return null;
}

function getTableSelectionOffset(tableSegment, container, offset) {
    const wrapper = tableSegment.node;
    const element = container instanceof Element ? container : container?.parentElement;
    const cell = element?.closest('td, th');
    const state = getTableBlockState(wrapper);
    if (!cell || !state || !wrapper.contains(cell)) {
        // セルの外にある位置はブロックの前後どちらか近い方へ寄せる。
        const table = wrapper.tagName === 'TABLE' ? wrapper : wrapper.querySelector('table');
        const firstCell = table ? getRenderedTableParts(table).headerCells[0] : null;
        if (firstCell) {
            try {
                const point = document.createRange();
                point.setStart(container, offset);
                point.collapse(true);
                const cellStart = document.createRange();
                cellStart.setStart(firstCell, 0);
                cellStart.collapse(true);
                if (point.compareBoundaryPoints(Range.START_TO_START, cellStart) <= 0) {
                    return tableSegment.start;
                }
            } catch (_) { /* fall through to the block end */ }
        }
        return tableSegment.end;
    }
    const table = wrapper.tagName === 'TABLE' ? wrapper : wrapper.querySelector('table');
    const { headerCells, bodyRows } = getRenderedTableParts(table);
    let row = -1;
    let col = headerCells.indexOf(cell);
    if (col >= 0) row = 0;
    if (row < 0) {
        bodyRows.forEach((cells, index) => {
            const found = cells.indexOf(cell);
            if (found >= 0) {
                row = index + 1;
                col = found;
            }
        });
    }
    if (row < 0) return tableSegment.start;
    const cellLayout = getTableCellLayout(state).find(
        (entry) => entry.row === row && entry.col === col,
    );
    if (!cellLayout) return tableSegment.start;
    const local = findSourceOffsetInSegments(
        getMarkdownEditorSourceSegments(cell).segments,
        container,
        offset,
    );
    return tableSegment.start + cellLayout.start + (local ?? 0);
}

function getDirectEditorSourceOffset(editor, container, offset) {
    const { segments } = getMarkdownEditorSourceSegments(editor);
    const element = container instanceof Element ? container : container?.parentElement;
    const emptyLine = element?.closest('.markdown-empty-line');
    if (emptyLine && editor.contains(emptyLine) && isRenderedEmptyLinePlaceholder(emptyLine)) {
        const precedingNewline = segments.find(segment => segment.boundaryAfter?.container === emptyLine);
        if (precedingNewline) return precedingNewline.end;
        return 0;
    }
    const tableSegment = segments.find((segment) => segment.table
        && segment.node instanceof Element
        && (segment.node === container || segment.node.contains(element)));
    if (tableSegment) {
        return getTableSelectionOffset(tableSegment, container, offset);
    }
    return findSourceOffsetInSegments(segments, container, offset);
}

export function getMarkdownEditorValue(editor) {
    if (editor instanceof HTMLTextAreaElement) {
        return normalizeMarkdownEditorValue(editor.value);
    }
    if (editor instanceof HTMLElement) {
        if (editor.dataset.directContentEditor === 'true' && editor._markdownPreviewEnabled) {
            return normalizeMarkdownEditorValue(editor._markdownEditorSource || '');
        }
        const value = normalizeMarkdownEditorValue(serializeDirectEditorNode(editor));
        // Chromium keeps a <br> or <div><br></div> in an emptied contenteditable.
        // Treat those browser-only placeholders as an actually empty editor.
        return /^\n*$/.test(value) ? '' : value;
    }
    return '';
}

function getContentEditableSelection(editor) {
    const selection = window.getSelection?.();
    if (!selection || selection.rangeCount === 0 || !editor.contains(selection.anchorNode)) {
        const length = getMarkdownEditorValue(editor).length;
        return { start: length, end: length, direction: 'none' };
    }
    const range = selection.getRangeAt(0);
    const directStart = getDirectEditorSourceOffset(
        editor,
        range.startContainer,
        range.startOffset,
    );
    const directEnd = getDirectEditorSourceOffset(
        editor,
        range.endContainer,
        range.endOffset,
    );
    if (directStart !== null && directEnd !== null) {
        return {
            start: directStart,
            end: directEnd,
            direction: 'none',
        };
    }
    const startRange = document.createRange();
    startRange.selectNodeContents(editor);
    startRange.setEnd(range.startContainer, range.startOffset);
    const endRange = document.createRange();
    endRange.selectNodeContents(editor);
    endRange.setEnd(range.endContainer, range.endOffset);
    return {
        start: serializeDirectEditorRange(editor, startRange).length,
        end: serializeDirectEditorRange(editor, endRange).length,
        direction: 'none',
    };
}

function setContentEditableSelection(editor, start, end = start) {
    const startBoundary = getMarkdownEditorBoundary(editor, start);
    const endBoundary = getMarkdownEditorBoundary(editor, end);
    if (!startBoundary?.container || !endBoundary?.container) return;
    const range = document.createRange();
    range.setStart(startBoundary.container, startBoundary.offset);
    range.setEnd(endBoundary.container, endBoundary.offset);
    const selection = window.getSelection?.();
    selection?.removeAllRanges();
    selection?.addRange(range);
}

function getAdjacentMentionSegment(editor, inputType, selection) {
    if (!selection || selection.start !== selection.end) return null;
    if (inputType !== 'deleteContentBackward' && inputType !== 'deleteContentForward') return null;
    const { segments } = getMarkdownEditorSourceSegments(editor);
    return segments.find((segment) => getRenderedMentionSource(segment.node) !== null
        && (inputType === 'deleteContentBackward'
            ? segment.end === selection.start
            : segment.start === selection.start)) || null;
}

function getDirectEditorDeleteCaret(editor, inputType, selection) {
    if (!selection) return null;
    if (selection.start !== selection.end) return selection.start;
    if (inputType !== 'deleteContentBackward') return selection.start;

    const { segments } = getMarkdownEditorSourceSegments(editor);
    const previousSegment = segments.find(
        (segment) =>
            segment.end === selection.start &&
            segment.node instanceof Element &&
            segment.node.classList.contains('markdown-editor-emoji'),
    );
    if (previousSegment) return previousSegment.start;
    return Math.max(0, selection.start - 1);
}

const EDITOR_MENTION_TOKEN_REGEX = /@(\d+|[A-Za-z0-9._~!$()*,-]{1,32})/g;

function scheduleEditorMentionResolution(editor, value) {
    if (editor._mentionResolveInFlight) return;
    const attempted = editor._mentionResolveAttempted || (editor._mentionResolveAttempted = new Set());
    let hasUnresolved = false;
    for (const match of value.matchAll(EDITOR_MENTION_TOKEN_REGEX)) {
        const token = match[1];
        const resolved = /^\d+$/.test(token) ? getCachedUser(Number(token)) : getCachedUserByHandleId(token);
        if (!resolved && !attempted.has(token)) {
            attempted.add(token);
            hasUnresolved = true;
        }
    }
    if (!hasUnresolved) return;
    editor._mentionResolveInFlight = true;
    import('./posts.js')
        .then(({ ensureMentionedUsersCached }) => ensureMentionedUsersCached([value]))
        .then(() => {
            editor._mentionResolveInFlight = false;
            if (!editor.isConnected || editor._nyaitterImeComposition?.active) return;
            if (getMarkdownEditorValue(editor) === value) {
                renderDirectContentEditor(editor);
            } else {
                scheduleEditorMentionResolution(editor, getMarkdownEditorValue(editor));
            }
        })
        .catch(() => {
            editor._mentionResolveInFlight = false;
        });
}

const markdownEditorAttachmentProviders = new WeakMap();
const markdownEditorAttachDropHandlers = new WeakMap();

export const MARKDOWN_ATTACH_DND_TYPE = 'application/x-nyaitter-attach';

// 投稿フォーム側が、エディタ内のアタッチメント要素をどう描くかを登録する。
export function setMarkdownEditorAttachmentProvider(editor, provider) {
    if (!(editor instanceof HTMLElement)) return;
    if (provider) markdownEditorAttachmentProviders.set(editor, provider);
    else markdownEditorAttachmentProviders.delete(editor);
}

export function setMarkdownEditorAttachDropHandler(editor, handler) {
    if (!(editor instanceof HTMLElement)) return;
    if (handler) markdownEditorAttachDropHandlers.set(editor, handler);
    else markdownEditorAttachDropHandlers.delete(editor);
}

let attachDropIndicator = null;

// 画面の表示倍率。座標の換算に使う。
export function getPageZoom() {
    const root = document.documentElement;
    const width = root?.offsetWidth || 0;
    return width > 0 ? root.getBoundingClientRect().width / width : 1;
}

function hideAttachDropIndicator() {
    if (attachDropIndicator) attachDropIndicator.style.display = 'none';
}

// ドラッグ中の落下位置を、キャレットの矩形に合わせた線で示す。
// キャレットのある行だけの矩形を返す。範囲の矩形が取れないときは、
// 隣の文字の矩形からその行の高さと位置を求める。
function attachCaretLineRect(range) {
    const rects = range.getClientRects?.();
    if (rects && rects.length > 0 && rects[0].height > 0) return rects[0];
    const node = range.startContainer;
    const offset = range.startOffset;
    const probe = document.createRange();
    if (node.nodeType === Node.TEXT_NODE && node.length > 0) {
        const after = offset < node.length;
        probe.setStart(node, after ? offset : offset - 1);
        probe.setEnd(node, after ? offset + 1 : offset);
        const charRect = probe.getBoundingClientRect();
        if (charRect.height > 0) {
            return { left: after ? charRect.left : charRect.right, top: charRect.top, height: charRect.height };
        }
        return null;
    }
    const element = node instanceof Element ? node : node.parentElement;
    if (!element) return null;
    const child = node.childNodes?.[Math.min(offset, node.childNodes.length - 1)]
        || element.closest('p, div, li, h1, h2, h3, h4, h5, h6, blockquote')
        || element;
    const childRect = child?.getBoundingClientRect?.();
    if (!childRect || childRect.height === 0) return null;
    const style = window.getComputedStyle(element);
    const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.4 || childRect.height;
    return {
        left: childRect.left,
        top: childRect.top,
        height: Math.min(childRect.height, lineHeight),
    };
}

function showAttachDropIndicator(range) {
    let rect = attachCaretLineRect(range);
    if (!rect) {
        const bounds = range.getBoundingClientRect?.();
        if (!bounds || bounds.height === 0) {
            hideAttachDropIndicator();
            return;
        }
        rect = bounds;
    }
    if (!attachDropIndicator) {
        attachDropIndicator = document.createElement('div');
        attachDropIndicator.className = 'markdown-attach-drop-indicator';
        document.body.appendChild(attachDropIndicator);
    }
    const zoom = getPageZoom();
    attachDropIndicator.style.left = `${(rect.left - 1) / zoom}px`;
    attachDropIndicator.style.top = `${rect.top / zoom}px`;
    attachDropIndicator.style.height = `${Math.max(rect.height, 16) / zoom}px`;
    attachDropIndicator.style.display = 'block';
}

document.addEventListener('dragend', hideAttachDropIndicator);
document.addEventListener('drop', hideAttachDropIndicator);

// テキストエリアは座標からキャレット位置を取れないため、同じ見た目の透明な写しで受ける。
const textareaAttachDropEditors = new WeakSet();

const textareaAttachDropApis = new WeakMap();

const activeTextareaAttachMirrors = new Set();
let textareaAttachMirrorSweepBound = false;

function sweepTextareaAttachMirrors() {
    for (const state of [...activeTextareaAttachMirrors]) {
        state.mirror?.remove();
        state.mirror = null;
        activeTextareaAttachMirrors.delete(state);
    }
    hideAttachDropIndicator();
}

function ensureTextareaAttachMirrorSweep() {
    if (textareaAttachMirrorSweepBound) return;
    textareaAttachMirrorSweepBound = true;
    document.addEventListener('dragend', sweepTextareaAttachMirrors);
    window.addEventListener('hashchange', sweepTextareaAttachMirrors);
}

function setupTextareaAttachDrop(editor) {
    if (textareaAttachDropEditors.has(editor)) return;
    textareaAttachDropEditors.add(editor);
    const mirrorState = { mirror: null };
    const cleanup = () => {
        mirrorState.mirror?.remove();
        mirrorState.mirror = null;
        activeTextareaAttachMirrors.delete(mirrorState);
        hideAttachDropIndicator();
    };
    const offsetFromPoint = (event) => {
        if (!mirrorState.mirror) return null;
        const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
        if (!range || !mirrorState.mirror.contains(range.startContainer)) return null;
        showAttachDropIndicator(range);
        if (range.startContainer.nodeType === Node.TEXT_NODE) return range.startOffset;
        return range.startOffset === 0 ? 0 : editor.value.length;
    };
    const ensureMirror = () => {
        if (mirrorState.mirror) return mirrorState.mirror;
        const rect = editor.getBoundingClientRect();
        const zoom = getPageZoom();
        const style = window.getComputedStyle(editor);
        const mirror = document.createElement('div');
        mirrorState.mirror = mirror;
        mirror.className = 'markdown-attach-drop-mirror';
        Object.assign(mirror.style, {
            left: `${rect.left / zoom}px`,
            top: `${rect.top / zoom}px`,
            width: `${rect.width / zoom}px`,
            height: `${rect.height / zoom}px`,
            fontFamily: style.fontFamily,
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            lineHeight: style.lineHeight,
            letterSpacing: style.letterSpacing,
            padding: style.padding,
            borderWidth: style.borderWidth,
            whiteSpace: 'pre-wrap',
            overflowWrap: style.overflowWrap,
            wordBreak: style.wordBreak,
        });
        const inner = document.createElement('div');
        inner.style.transform = `translate(${-editor.scrollLeft}px, ${-editor.scrollTop}px)`;
        inner.textContent = editor.value.endsWith('\n') ? `${editor.value} ` : editor.value;
        mirror.appendChild(inner);
        document.body.appendChild(mirror);
        activeTextareaAttachMirrors.add(mirrorState);
        mirror.addEventListener('dragover', (dragoverEvent) => {
            dragoverEvent.preventDefault();
            dragoverEvent.dataTransfer.dropEffect = 'copy';
            offsetFromPoint(dragoverEvent);
        });
        mirror.addEventListener('dragleave', (leaveEvent) => {
            if (!mirror.contains(leaveEvent.relatedTarget)) cleanup();
        });
        mirror.addEventListener('drop', (dropEvent) => {
            const handler = markdownEditorAttachDropHandlers.get(editor);
            if (!handler) {
                cleanup();
                return;
            }
            dropEvent.preventDefault();
            const offset = offsetFromPoint(dropEvent);
            cleanup();
            if (offset !== null) {
                editor.focus();
                editor.setSelectionRange(offset, offset);
            }
            handler(dropEvent);
        });
        return mirror;
    };
    editor.addEventListener('dragenter', (event) => {
        if (!markdownEditorAttachDropHandlers.has(editor)) return;
        if (!event.dataTransfer?.types?.includes(MARKDOWN_ATTACH_DND_TYPE)) return;
        event.preventDefault();
        ensureMirror();
    });
    textareaAttachDropApis.set(editor, { ensureMirror, offsetFromPoint, cleanup });
    ensureTextareaAttachMirrorSweep();
}

// ポインタ操作によるドラッグでも、HTML5 ドラッグと同じ落下位置合わせを使うための受け口。
export function previewMarkdownAttachDrop(editor, clientX, clientY) {
    if (!(editor instanceof HTMLElement)) return false;
    if (editor instanceof HTMLTextAreaElement) {
        const api = textareaAttachDropApis.get(editor);
        if (!api) return false;
        api.ensureMirror();
        return api.offsetFromPoint({ clientX, clientY }) !== null;
    }
    const range = document.caretRangeFromPoint?.(clientX, clientY);
    if (!range || !editor.contains(range.startContainer)) {
        hideAttachDropIndicator();
        return false;
    }
    showAttachDropIndicator(range);
    return true;
}

export function commitMarkdownAttachDrop(editor, clientX, clientY) {
    if (!(editor instanceof HTMLElement)) return false;
    const handler = markdownEditorAttachDropHandlers.get(editor);
    if (!handler) {
        cancelMarkdownAttachDrop(editor);
        return false;
    }
    if (editor instanceof HTMLTextAreaElement) {
        const api = textareaAttachDropApis.get(editor);
        if (!api) return false;
        api.ensureMirror();
        const offset = api.offsetFromPoint({ clientX, clientY });
        api.cleanup();
        if (offset === null) return false;
        editor.focus();
        editor.setSelectionRange(offset, offset);
        handler({ clientX, clientY });
        return true;
    }
    const range = document.caretRangeFromPoint?.(clientX, clientY);
    hideAttachDropIndicator();
    if (!range || !editor.contains(range.startContainer)) return false;
    editor.focus();
    const selection = window.getSelection?.();
    selection?.removeAllRanges();
    selection?.addRange(range);
    handler({ clientX, clientY });
    return true;
}

export function cancelMarkdownAttachDrop(editor) {
    if (editor instanceof HTMLTextAreaElement) {
        textareaAttachDropApis.get(editor)?.cleanup();
    }
    hideAttachDropIndicator();
}

// 挿入済みアタッチメントの長押しドラッグ。本文内の移動はここで完結させ、
// エディタの外で離した場合は nyaitter-attach-dragout で外側へ知らせる。
const ATTACH_BLOCK_LONG_PRESS_MS = 380;
let attachBlockDragState = null;
const attachBlockDragCleanups = new Set();

function cancelAttachBlockDrag() {
    const state = attachBlockDragState;
    if (!state) return;
    attachBlockDragState = null;
    clearTimeout(state.timer);
    state.block?.classList?.remove('is-drag-source');
    hideAttachDropIndicator();
    document.removeEventListener('pointermove', handleAttachBlockDragMove, true);
    document.removeEventListener('pointerup', handleAttachBlockDragUp, true);
    document.removeEventListener('pointercancel', cancelAttachBlockDrag, true);
    attachBlockDragCleanups.delete(cancelAttachBlockDrag);
}

function moveAttachBlockSource(editor, id, range) {
    const value = getMarkdownEditorValue(editor);
    const pattern = createAttachElementRegex();
    let match = null;
    for (const candidate of value.matchAll(pattern)) {
        if (resolveStandaloneTagName(candidate[1]) === 'attach' && candidate[2] === id) {
            match = candidate;
            break;
        }
    }
    if (!match) return false;
    const targetOffset = getDirectEditorSourceOffset(editor, range.startContainer, range.startOffset);
    if (targetOffset === null || targetOffset === undefined) return false;
    const sourceText = match[0];
    let removeStart = match.index;
    let removeEnd = match.index + sourceText.length;
    // 要素が単独の行にある場合は、行ごと取り除いて空行を残さない。
    const lineStart = value.lastIndexOf('\n', removeStart - 1) + 1;
    const newlineAfter = value.indexOf('\n', removeEnd);
    const lineEnd = newlineAfter === -1 ? value.length : newlineAfter;
    if (!value.slice(lineStart, removeStart).trim() && !value.slice(removeEnd, lineEnd).trim()) {
        if (newlineAfter !== -1) {
            removeStart = lineStart;
            removeEnd = newlineAfter + 1;
        } else if (lineStart > 0) {
            removeStart = lineStart - 1;
            removeEnd = lineEnd;
        } else {
            removeStart = lineStart;
            removeEnd = lineEnd;
        }
    }
    let adjusted = targetOffset;
    if (targetOffset >= removeEnd) adjusted -= removeEnd - removeStart;
    else if (targetOffset > removeStart) adjusted = removeStart;
    const removed = value.slice(0, removeStart) + value.slice(removeEnd);
    const insertion = buildOwnLineInsertion(removed, sourceText, adjusted, adjusted);
    const next = removed.slice(0, adjusted) + insertion.text + removed.slice(adjusted);
    if (next === value) return false;
    setMarkdownEditorValue(editor, next);
    setContentEditableSelection(editor, insertion.caret, insertion.caret);
    return true;
}

function handleAttachBlockDragMove(event) {
    const state = attachBlockDragState;
    if (!state) return;
    if (!state.activated) {
        const moved = Math.hypot(event.clientX - state.startX, event.clientY - state.startY);
        if (moved > 10) cancelAttachBlockDrag();
        return;
    }
    event.preventDefault();
    state.clientX = event.clientX;
    state.clientY = event.clientY;
    const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    if (range && state.editor.contains(range.startContainer)) {
        state.range = range;
        state.inside = true;
        showAttachDropIndicator(range);
    } else {
        state.range = null;
        state.inside = false;
        hideAttachDropIndicator();
    }
}

function handleAttachBlockDragUp(event) {
    const state = attachBlockDragState;
    if (!state) return;
    const wasActivated = state.activated;
    const { editor, id } = state;
    const range = state.inside ? state.range : null;
    const clientX = event.clientX;
    const clientY = event.clientY;
    cancelAttachBlockDrag();
    if (!wasActivated) return;
    if (range) {
        moveAttachBlockSource(editor, id, range);
    } else {
        editor.dispatchEvent(new CustomEvent('nyaitter-attach-dragout', {
            bubbles: true,
            detail: { id, clientX, clientY },
        }));
    }
}

function startAttachBlockDragWatch(editor, block, event) {
    cancelAttachBlockDrag();
    const state = {
        editor,
        block,
        id: block.dataset.attachId || '',
        startX: event.clientX,
        startY: event.clientY,
        clientX: event.clientX,
        clientY: event.clientY,
        activated: false,
        inside: false,
        range: null,
        timer: null,
    };
    if (!state.id) return;
    state.timer = setTimeout(() => {
        if (attachBlockDragState !== state) return;
        state.activated = true;
        block.classList.add('is-drag-source');
        editor.dispatchEvent(new CustomEvent('nyaitter-attach-dragstart', {
            bubbles: true,
            detail: { id: state.id, block },
        }));
    }, ATTACH_BLOCK_LONG_PRESS_MS);
    attachBlockDragState = state;
    attachBlockDragCleanups.add(cancelAttachBlockDrag);
    document.addEventListener('pointermove', handleAttachBlockDragMove, true);
    document.addEventListener('pointerup', handleAttachBlockDragUp, true);
    document.addEventListener('pointercancel', cancelAttachBlockDrag, true);
}

window.addEventListener('hashchange', () => {
    for (const cleanup of [...attachBlockDragCleanups]) cleanup();
});

// 挿入する要素が前後のテキストと同じ行にならないよう、必要な側へ改行を足して挿入する。
function buildOwnLineInsertion(current, text, start, end) {
    const before = start > 0 && current[start - 1] !== '\n' ? '\n' : '';
    const after = end < current.length && current[end] !== '\n' ? '\n' : '';
    return {
        text: `${before}${text}${after}`,
        caret: start + before.length + text.length + after.length,
    };
}

export function insertMarkdownEditorBlockText(editor, value) {
    if (!(editor instanceof HTMLElement) || !value) return;
    const text = String(value);
    editor.focus();
    if (isContentEditableEditor(editor)) {
        const { start, end } = getContentEditableSelection(editor);
        const insertion = buildOwnLineInsertion(getMarkdownEditorValue(editor), text, start, end);
        replaceMarkdownEditorRange(editor, insertion.text, start, end, 'end');
        setContentEditableSelection(editor, insertion.caret, insertion.caret);
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;
    const start = editor.selectionStart ?? editor.value.length;
    const end = editor.selectionEnd ?? start;
    const insertion = buildOwnLineInsertion(editor.value, text, start, end);
    editor.setRangeText(insertion.text, start, end, 'end');
    editor.setSelectionRange(insertion.caret, insertion.caret);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

function getMarkdownEditorRenderAttachment(editor, forEditor) {
    const provider = markdownEditorAttachmentProviders.get(editor);
    if (!provider) return null;
    return (id, source) => provider(id, source, forEditor);
}

function renderDirectContentEditor(editor, selection = null) {
    if (!(editor instanceof HTMLElement) || editor._markdownPreviewEnabled || editor._markdownEditPreviewEnabled) return;
    const value = getMarkdownEditorValue(editor);
    const snapshot = selection || getContentEditableSelection(editor);
    editor.innerHTML = value
        ? renderNyarkDown(value, new Map(), {
              allowMarkdown: true,
              editorSyntax: true,
              allowContentDecorations: true,
              codeBlockChrome: false,
              renderAttachment: getMarkdownEditorRenderAttachment(editor, true),
          })
        : '';
    if (!value) {
        editor.replaceChildren();
    }
    editor.classList.toggle('is-logically-empty', !value);
    editor.querySelectorAll('ruby rt, ruby rp, .markdown-tip-bubble, .nyarkdown-tip-bubble').forEach((rubyAnnotation) => {
        rubyAnnotation.contentEditable = 'false';
        rubyAnnotation.setAttribute('aria-hidden', 'true');
    });
    if (value) scheduleEditorMentionResolution(editor, value);
    setContentEditableSelection(editor, snapshot.start, snapshot.end);
    decorateNyaitterImeComposition(editor);
    if (editor._nyaitterImeComposition?.active) {
        setContentEditableSelection(editor, snapshot.start, snapshot.end);
    }
}

const IME_RECEIVE_PLACEHOLDER = '\uE0FF';
const IME_RECEIVE_SENTINEL = '\u200B';
const IME_RECEIVE_HOST_ATTRIBUTE = 'data-nd-ime-receive';

function createImeReceiveTextNode() {
    const node = document.createTextNode(IME_RECEIVE_SENTINEL);
    node.__imeReceiveSentinel = true;
    return node;
}

// 受け先ノードのソース文字列。番兵は位置にかかわらず最初の1文字だけを取り除く。
function getImeReceiveNodeSourceText(node) {
    const value = node?.nodeValue || '';
    const index = value.indexOf(IME_RECEIVE_SENTINEL);
    if (index < 0) return value;
    return value.slice(0, index) + value.slice(index + 1);
}

function mapImeReceiveDomOffset(node, offset) {
    const index = (node?.nodeValue || '').indexOf(IME_RECEIVE_SENTINEL);
    if (index < 0) return offset;
    return offset > index ? offset - 1 : offset;
}

function isImeReceiveTextNode(node) {
    if (node.__imeReceiveSentinel) return true;
    // 範囲の複製では expando が失われるため、受け先の親に付けた印でも判定する。
    const parent = node.parentElement;
    if (!parent?.hasAttribute(IME_RECEIVE_HOST_ATTRIBUTE)) return false;
    return parent.firstChild === node;
}

function isImeReceiveNodeEmpty(node) {
    const text = node?.textContent || '';
    return text.replace(IME_RECEIVE_SENTINEL, '') === '';
}

function findImeDecorationChainForSourceOffset(editor, sourceOffset) {
    const value = getMarkdownEditorValue(editor);
    const probeSource = value.slice(0, sourceOffset) + IME_RECEIVE_PLACEHOLDER + value.slice(sourceOffset);
    const holder = document.createElement('div');
    holder.innerHTML = renderNyarkDown(probeSource, new Map(), {
        allowMarkdown: true,
        editorSyntax: true,
        allowContentDecorations: true,
        codeBlockChrome: false,
        renderAttachment: getMarkdownEditorRenderAttachment(editor, true),
    });
    const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
        if (node.textContent.includes(IME_RECEIVE_PLACEHOLDER)) {
            const chain = [];
            let element = node.parentElement;
            while (element && element !== holder) {
                if (element.classList?.contains('nyarkdown-decoration')) chain.unshift(element);
                element = element.parentElement;
            }
            return chain;
        }
        node = walker.nextNode();
    }
    return [];
}

function prepareImeCompositionReceiveNode(editor) {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return;
    const anchor = selection.anchorNode;
    if (!anchor || anchor.nodeType !== Node.TEXT_NODE) return;
    if (selection.anchorOffset !== anchor.textContent.length) return;
    const syntaxSpan = anchor.parentElement;
    if (!syntaxSpan?.classList?.contains('markdown-syntax')) return;
    const next = syntaxSpan.nextElementSibling;
    if (!next) return;
    let receiveNode = null;
    let createdRoot = null;
    if (next.classList?.contains('nyarkdown-decoration')) {
        let target = next;
        while (target.firstChild?.nodeType === Node.ELEMENT_NODE
            && target.firstChild.classList?.contains('nyarkdown-decoration')) {
            target = target.firstChild;
        }
        receiveNode = createImeReceiveTextNode();
        target.insertBefore(receiveNode, target.firstChild);
    } else if (next.classList?.contains('markdown-syntax')) {
        const sourceSelection = getContentEditableSelection(editor);
        const chain = findImeDecorationChainForSourceOffset(editor, sourceSelection.start);
        if (!chain.length) return;
        let innermost = null;
        let outermost = null;
        for (let index = chain.length - 1; index >= 0; index -= 1) {
            const clone = chain[index].cloneNode(false);
            if (innermost) clone.append(innermost);
            innermost = clone;
            outermost = clone;
        }
        receiveNode = createImeReceiveTextNode();
        innermost.append(receiveNode);
        syntaxSpan.after(outermost);
        createdRoot = outermost;
    } else {
        return;
    }
    const host = receiveNode.parentElement;
    if (host) host.setAttribute(IME_RECEIVE_HOST_ATTRIBUTE, '');
    editor._directEditorImeReceiveNode = { node: receiveNode, createdRoot, host };
    const range = document.createRange();
    range.setStart(receiveNode, 1);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
}

function cleanupImeCompositionReceiveNode(editor) {
    const stored = editor._directEditorImeReceiveNode;
    if (!stored) return;
    delete editor._directEditorImeReceiveNode;
    if (stored.host?.isConnected) stored.host.removeAttribute(IME_RECEIVE_HOST_ATTRIBUTE);
    if (stored.node.isConnected && isImeReceiveNodeEmpty(stored.node)) {
        stored.node.remove();
    }
    if (stored.createdRoot?.isConnected && isImeReceiveNodeEmpty(stored.createdRoot)) {
        stored.createdRoot.remove();
    }
}

// 空の受け先に接した削除は、番兵ではなく隣のソース文字を対象にする。
function getImeReceiveSentinelDeleteRange(editor, inputType) {
    const stored = editor._directEditorImeReceiveNode;
    if (!stored?.node?.isConnected || !isImeReceiveNodeEmpty(stored.node)) return null;
    const selection = window.getSelection?.();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
    if (!editor.contains(selection.anchorNode)) return null;
    const node = stored.node;
    const point = document.createRange();
    point.setStart(node, inputType === 'deleteContentBackward' ? (node.nodeValue?.length || 0) : 0);
    point.collapse(true);
    let adjacent = false;
    try {
        adjacent = point.compareBoundaryPoints(Range.START_TO_START, selection.getRangeAt(0)) === 0;
    } catch (_) {
        return null;
    }
    if (!adjacent) return null;
    const { segments } = getMarkdownEditorSourceSegments(editor);
    const segment = segments.find((entry) => entry.node === node);
    if (!segment) return null;
    if (inputType === 'deleteContentBackward') {
        if (segment.start <= 0) return null;
        return { start: segment.start - 1, end: segment.start };
    }
    if (segment.start >= getMarkdownEditorValue(editor).length) return null;
    return { start: segment.start, end: segment.start + 1 };
}

function normalizeAttachBlockCaret(editor) {
    if (editor._markdownEditorCompositionActive || editor._markdownPreviewEnabled || editor._markdownEditPreviewEnabled) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return;
    const anchor = selection.anchorNode;
    if (!anchor || anchor.nodeType !== Node.ELEMENT_NODE || !editor.contains(anchor)) return;
    const index = selection.anchorOffset;
    const children = anchor.childNodes;
    let block = null;
    let side = null;
    if (children[index]?.classList?.contains('markdown-attach-block')) {
        block = children[index];
        side = 'before';
    } else if (index > 0 && children[index - 1]?.classList?.contains('markdown-attach-block')) {
        block = children[index - 1];
        side = 'after';
    }
    if (!block) return;
    const prev = block.previousSibling;
    const next = block.nextSibling;
    if (prev && prev.tagName !== 'BR') return;
    if (next && next.tagName !== 'BR') return;
    // 隣の行もアタッチメントブロックなら、その間の位置は対象にしない。
    if (side === 'before' && prev?.previousSibling?.classList?.contains('markdown-attach-block')) return;
    if (side === 'after' && next?.nextSibling?.classList?.contains('markdown-attach-block')) return;
    const { segments } = getMarkdownEditorSourceSegments(editor);
    const segment = segments.find((entry) => entry.node === block);
    if (!segment) return;
    if (side === 'before') {
        if (segment.start === 0) return;
        setContentEditableSelection(editor, segment.start - 1, segment.start - 1);
        return;
    }
    const value = getMarkdownEditorValue(editor);
    if (value[segment.end] !== '\n') return;
    setContentEditableSelection(editor, segment.end + 1, segment.end + 1);
}

function handleAttachBlockArrowKey(editor, event) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    if (editor._markdownEditorCompositionActive) return;
    const selection = getContentEditableSelection(editor);
    if (selection.start !== selection.end) return;
    const value = getMarkdownEditorValue(editor);
    const { segments } = getMarkdownEditorSourceSegments(editor);
    const blocks = segments.filter((entry) => entry.node instanceof Element
        && entry.node.classList?.contains('markdown-attach-block'));
    if (blocks.length === 0) return;
    const pos = selection.start;
    // ブロックの前後の停止位置。直後の改行は後ろの停止位置に含める。
    const leftStop = (segment) => (segment.start > 0 ? segment.start - 1 : 0);
    const rightStop = (segment) => (value[segment.end] === '\n' ? segment.end + 1 : segment.end);
    const moveTo = (target) => {
        if (target === pos) return;
        event.preventDefault();
        setContentEditableSelection(editor, target, target);
    };
    if (event.key === 'ArrowRight') {
        const fromBefore = blocks.find((segment) => pos === leftStop(segment) || pos === segment.start);
        if (fromBefore) {
            moveTo(rightStop(fromBefore));
            return;
        }
        const atEnd = blocks.find((segment) => pos === segment.end && value[segment.end] === '\n');
        if (atEnd) moveTo(atEnd.end + 1);
        return;
    }
    const fromAfter = blocks.find((segment) => pos === rightStop(segment) || pos === segment.end);
    if (fromAfter) {
        moveTo(leftStop(fromAfter));
        return;
    }
    const atStart = blocks.find((segment) => pos === segment.start && segment.start > 0);
    if (atStart) moveTo(atStart.start - 1);
}

function normalizeImeReceiveNodeForCaret(editor) {
    if (editor._markdownEditorCompositionActive || editor._markdownPreviewEnabled || editor._markdownEditPreviewEnabled) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return;
    if (!editor.contains(selection.anchorNode)) return;
    const stored = editor._directEditorImeReceiveNode;
    if (stored?.node.isConnected && selection.anchorNode === stored.node) return;
    cleanupImeCompositionReceiveNode(editor);
    if (getEditorTableContext(editor)) return;
    prepareImeCompositionReceiveNode(editor);
}

function decorateNyaitterImeComposition(editor) {
    const composition = editor._nyaitterImeComposition;
    if (!composition?.active || composition.start >= composition.end) return;
    const { segments } = getMarkdownEditorSourceSegments(editor);
    const textSegments = segments.filter(segment => segment.node?.nodeType === Node.TEXT_NODE &&
        segment.end > composition.start && segment.start < composition.end);
    // Wrap inline text only. Extracting a range across paragraph boundaries
    // moves empty-line blocks into ruby and loses their source newline.
    for (let index = textSegments.length - 1; index >= 0; index -= 1) {
    const segment = textSegments[index];
    try {
        const range = document.createRange();
        range.setStart(segment.node, Math.max(0, composition.start - segment.start));
        range.setEnd(segment.node, Math.min(segment.length, composition.end - segment.start));
        if (!range.toString()) return;
        const ruby = document.createElement('ruby');
        ruby.className = 'nyaitter-ime-ruby';
        ruby.append(range.extractContents());
        const rt = document.createElement('rt');
        rt.textContent = index === textSegments.length - 1 ? composition.source : '';
        rt.contentEditable = 'false';
        rt.setAttribute('aria-hidden', 'true');
        ruby.append(rt);
        range.insertNode(ruby);
    } catch (_) {
        continue;
    }
    }
}

function updateNyaitterImeButton(button, enabled) {
    button.classList.toggle('active', enabled);
    button.setAttribute('aria-pressed', String(enabled));
    button.title = enabled ? t('editor.ime_on') : t('editor.ime_off');
    button.setAttribute('aria-label', button.title);
}

function commitNyaitterImeComposition(editor) {
    const composition = editor?._nyaitterImeComposition;
    if (!composition?.active) return;
    delete editor._nyaitterImeComposition;
    renderDirectContentEditor(editor, {
        start: composition.end,
        end: composition.end,
    });
    autoResizeMarkdownEditor(editor);
}

function removeNyaitterImeSelection(editor, start, end) {
    delete editor._nyaitterImeComposition;
    replaceMarkdownEditorRange(editor, '', start, end, 'end');
    autoResizeMarkdownEditor(editor);
}

function applyNyaitterImeComposition(editor, composition, ime) {
    if (editor._nyaitterImeComposition !== composition || !composition.active) return;
    if (ime && !composition.session) composition.session = ime.createSession({
        ignoredTexts: ['*', '#', '_', '~', '`', '[', ']', '(', ')', '{', '}', '>', '|', '\\'],
        customDictionary: [
            { reading: 'にゃいったー', surface: 'Nyaitter' },
            { reading: 'あってん', surface: 'Atten' },
            { reading: 'すくらっちゃー', surface: 'Scratcher' },
            { reading: 'ぶいあーるちゃっと', surface: 'VRChat' },
            { reading: 'ゔいあーるちゃっと', surface: 'VRChat' },
            { reading: 'ちゃっぴー', surface: 'ChatGPT' },
        ],
    });
    const converted = composition.source ? (ime ? composition.session.convert(composition.source) : composition.source) : '';
    const previousEnd = composition.end;
    composition.converted = converted;
    composition.end = composition.start + converted.length;
    replaceMarkdownEditorRange(
        editor,
        converted,
        composition.start,
        previousEnd,
        'select',
    );
    autoResizeMarkdownEditor(editor);
}

function handleNyaitterImeBeforeInput(editor, event) {
    const activeComposition = editor._nyaitterImeComposition;
    if (activeComposition?.active && event.inputType === 'deleteContentBackward') {
        event.preventDefault();
        activeComposition.source = Array.from(activeComposition.source).slice(0, -1).join('');
        if (!activeComposition.source) {
            activeComposition.active = false;
            activeComposition.session?.reset();
            removeNyaitterImeSelection(editor, activeComposition.start, activeComposition.end);
            return;
        }
        applyNyaitterImeComposition(editor, activeComposition, nyaitterIme);
        return;
    }
    if (activeComposition?.active && event.inputType?.startsWith('delete')) {
        event.preventDefault();
        const selection = getContentEditableSelection(editor);
        const start = selection.start === activeComposition.start && selection.end === activeComposition.end
            ? activeComposition.start
            : selection.start;
        const end = selection.start === activeComposition.start && selection.end === activeComposition.end
            ? activeComposition.end
            : selection.end;
        removeNyaitterImeSelection(editor, start, end);
        return;
    }
    if (!editor._nyaitterImeEnabled || event.inputType !== 'insertText' || !event.data || event.isComposing) return;

    event.preventDefault();
    const selection = getContentEditableSelection(editor);
    let composition = editor._nyaitterImeComposition;
    if (
        !composition?.active ||
        selection.start !== composition.start ||
        selection.end !== composition.end
    ) {
        composition = {
            active: true,
            start: selection.start,
            end: selection.end,
            source: '',
            converted: '',
        };
    }
    composition.source += event.data;
    editor._nyaitterImeComposition = composition;

    if (nyaitterIme) {
        applyNyaitterImeComposition(editor, composition, nyaitterIme);
        return;
    }

    const previousEnd = composition.end;
    composition.converted = composition.source;
    composition.end = composition.start + composition.source.length;
    replaceMarkdownEditorRange(
        editor,
        composition.source,
        composition.start,
        previousEnd,
        'select',
    );
    void ensureNyaitterImeReady()
        .then((ime) => applyNyaitterImeComposition(editor, composition, ime))
        .catch(() => {
            editor._nyaitterImeEnabled = false;
            delete editor._nyaitterImeComposition;
            const button = editor
                .closest('.markdown-textarea-editor')
                ?.parentElement?.querySelector('.nyaitter-ime-button');
            if (button) {
                updateNyaitterImeButton(button, false);
                button.title = t('editor.ime_load_failed');
                button.setAttribute('aria-label', button.title);
            }
            renderDirectContentEditor(editor);
        });
}

function convertTextareaToDirectEditor(textarea) {
    const editor = document.createElement('div');
    const placeholder =
        textarea.dataset.markdownPlaceholder ??
        textarea.getAttribute('placeholder') ??
        '';
    editor.id = textarea.id;
    editor.className = textarea.className;
    Array.from(textarea.attributes).forEach((attribute) => {
        if (['id', 'class', 'rows', 'placeholder'].includes(attribute.name)) return;
        editor.setAttribute(attribute.name, attribute.value);
    });
    editor.contentEditable = 'true';
    editor.setAttribute('role', 'textbox');
    editor.setAttribute('aria-multiline', 'true');
    editor.spellcheck = textarea.spellcheck;
    editor.dataset.markdownPlaceholder = placeholder;
    editor.dataset.placeholder = placeholder;
    editor.dataset.directContentEditor = 'true';
    editor.textContent = normalizeMarkdownEditorValue(textarea.value);
    const host = textarea.closest('.markdown-textarea-editor');
    textarea.replaceWith(editor);
    host?.querySelector('.markdown-editor-paint')?.remove();
    return editor;
}

export function replaceMarkdownEditorRange(editor, replacement, start, end, selectionMode = 'end') {
    delete editor._directEditorBeforeInput;
    const value = getMarkdownEditorValue(editor);
    const next = `${value.slice(0, start)}${replacement}${value.slice(end)}`;
    editor.textContent = next;
    const replacementEnd = start + replacement.length;
    const selectionStart = selectionMode === 'select' ? start : replacementEnd;
    setContentEditableSelection(editor, selectionStart, replacementEnd);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

export function getMarkdownEditorPreview(editor) {
    return editor?.parentElement?.querySelector?.('.markdown-editor-preview') || null;
}

export function getMarkdownEditorPaint(editor) {
    return editor?.parentElement?.querySelector?.('.markdown-editor-paint') || null;
}

export function getMarkdownEditorSourceLength(node) {
    if (!node) return 0;
    if (node.nodeType === Node.TEXT_NODE) {
        return node.__imeReceiveSentinel
            ? getImeReceiveNodeSourceText(node).length
            : node.nodeValue.length;
    }
    if (node instanceof Element) {
        const unicodeEmoji = getRenderedUnicodeEmojiSource(node);
        if (unicodeEmoji !== null) return unicodeEmoji.length;
        const mentionSource = getRenderedMentionSource(node);
        if (mentionSource !== null) return mentionSource.length;
        if (node.classList.contains('markdown-syntax')) return node.textContent.length;
        if (node.classList.contains('markdown-attach-block')) return (node.dataset.attachSource || '').length;
        if (node.classList.contains('nd-draw-block')) return (node.dataset.drawSource || '').length;
        if (node.classList.contains('nd-math-block')) return (node.dataset.mathSource || '').length;
        if (node.classList.contains('markdown-tip-bubble') || node.classList.contains('nyarkdown-tip-bubble')) return 0;
        if (node.classList.contains('markdown-editor-emoji')) {
            const id = node.dataset.emojiId || node.querySelector('img.nyaitter-emoji')?.dataset.emojiId || '';
            return id.length + 2;
        }
        if (node.matches('ruby.markdown-ruby, ruby.nyarkdown-ruby, ruby.nyaitter-ime-ruby')) {
            return Array.from(node.childNodes)
                .filter(
                    (child) =>
                        !(child instanceof Element) ||
                        !['RT', 'RP'].includes(child.tagName),
                )
                .reduce(
                    (total, child) => total + getMarkdownEditorSourceLength(child),
                    0,
                );
        }
        if (node.tagName === 'BR') return 1;
        let total = 0;
        node.childNodes.forEach((child) => {
            total += getMarkdownEditorSourceLength(child);
        });
        return total;
    }
    return 0;
}

export function getMarkdownEditorSourceSegments(root) {
    const segments = [];
    let currentPosition = 0;

    const getNodeStartBoundary = (node) => {
        if (node?.nodeType === Node.TEXT_NODE) {
            return { container: node, offset: 0 };
        }
        if (node instanceof Element) {
            return { container: node, offset: 0 };
        }
        return null;
    };

    const getNodeEndBoundary = (node) => {
        if (node?.nodeType === Node.TEXT_NODE) {
            return { container: node, offset: node.nodeValue?.length || 0 };
        }
        if (node instanceof Element) {
            if (isRenderedEmptyLinePlaceholder(node)) {
                return { container: node, offset: 0 };
            }
            return { container: node, offset: node.childNodes.length };
        }
        return null;
    };

    const appendVirtualNewline = (container, childIndex, previousChild, nextChild) => {
        segments.push({
            node: null,
            start: currentPosition,
            end: currentPosition + 1,
            length: 1,
            boundaryBefore:
                getNodeEndBoundary(previousChild) ||
                { container, offset: childIndex },
            boundaryAfter:
                getNodeStartBoundary(nextChild) ||
                { container, offset: childIndex + 1 },
        });
        currentPosition += 1;
    };

    const traverse = (node) => {
        if (!node) return;
        if (node.nodeType === Node.TEXT_NODE) {
            const isReceiveNode = Boolean(node.__imeReceiveSentinel);
            const length = isReceiveNode
                ? getImeReceiveNodeSourceText(node).length
                : node.nodeValue.length;
            if (length > 0 || isReceiveNode) {
                segments.push({
                    node,
                    start: currentPosition,
                    end: currentPosition + length,
                    length,
                });
                currentPosition += length;
            }
            return;
        }

        if (node instanceof Element) {
            if (isRenderedEmptyLinePlaceholder(node)) return;
            if (node.classList.contains('markdown-tip-bubble') || node.classList.contains('nyarkdown-tip-bubble')) return;
            const unicodeEmoji = getRenderedUnicodeEmojiSource(node);
            if (unicodeEmoji !== null) {
                const emojiParent = node.parentNode;
                const emojiIndex = emojiParent
                    ? Array.from(emojiParent.childNodes).indexOf(node)
                    : -1;
                if (emojiParent && emojiIndex >= 0) {
                    segments.push({
                        node,
                        start: currentPosition,
                        end: currentPosition + unicodeEmoji.length,
                        length: unicodeEmoji.length,
                        boundaryBefore: { container: emojiParent, offset: emojiIndex },
                        boundaryAfter: { container: emojiParent, offset: emojiIndex + 1 },
                    });
                }
                currentPosition += unicodeEmoji.length;
                return;
            }
            if (node.classList.contains('markdown-editor-emoji')) {
                const idText = node.dataset.emojiId || node.querySelector('img.nyaitter-emoji')?.dataset.emojiId || '';
                const tokenLength = idText.length + 2;
                const tokenParent = node.parentNode;
                const tokenIndex = tokenParent
                    ? Array.from(tokenParent.childNodes).indexOf(node)
                    : -1;
                if (tokenParent && tokenIndex >= 0) {
                    segments.push({
                        node,
                        start: currentPosition,
                        end: currentPosition + tokenLength,
                        length: tokenLength,
                        boundaryBefore: { container: tokenParent, offset: tokenIndex },
                        boundaryAfter: { container: tokenParent, offset: tokenIndex + 1 },
                    });
                }
                currentPosition += tokenLength;
                return;
            }
            const mentionSource = getRenderedMentionSource(node);
            if (mentionSource !== null) {
                const mentionParent = node.parentNode;
                const mentionIndex = mentionParent
                    ? Array.from(mentionParent.childNodes).indexOf(node)
                    : -1;
                if (mentionParent && mentionIndex >= 0) {
                    segments.push({
                        node,
                        start: currentPosition,
                        end: currentPosition + mentionSource.length,
                        length: mentionSource.length,
                        boundaryBefore: { container: mentionParent, offset: mentionIndex },
                        boundaryAfter: { container: mentionParent, offset: mentionIndex + 1 },
                    });
                }
                currentPosition += mentionSource.length;
                return;
            }

            if (node.matches('ruby.markdown-ruby, ruby.nyarkdown-ruby, ruby.nyaitter-ime-ruby')) {
                Array.from(node.childNodes)
                    .filter(
                        (child) =>
                            !(child instanceof Element) ||
                            !['RT', 'RP'].includes(child.tagName),
                    )
                    .forEach(traverse);
                return;
            }

            if (node.tagName === 'BR') {
                const parent = node.parentNode;
                const index = parent ? Array.from(parent.childNodes).indexOf(node) : -1;
                segments.push({
                    node,
                    start: currentPosition,
                    end: currentPosition + 1,
                    length: 1,
                    ...(index >= 0 ? {
                        boundaryBefore: { container: parent, offset: index },
                        boundaryAfter: { container: parent, offset: index + 1 },
                    } : {}),
                });
                currentPosition += 1;
                return;
            }

            if (node.classList.contains('markdown-attach-block')) {
                const sourceText = node.dataset.attachSource || '';
                const parent = node.parentNode;
                const index = parent ? Array.from(parent.childNodes).indexOf(node) : -1;
                if (parent && index >= 0 && sourceText) {
                    segments.push({
                        node,
                        start: currentPosition,
                        end: currentPosition + sourceText.length,
                        length: sourceText.length,
                        boundaryBefore: { container: parent, offset: index },
                        boundaryAfter: { container: parent, offset: index + 1 },
                    });
                }
                currentPosition += sourceText.length;
                return;
            }

            if (node.classList.contains('nd-draw-block')) {
                const sourceText = node.dataset.drawSource || '';
                const parent = node.parentNode;
                const index = parent ? Array.from(parent.childNodes).indexOf(node) : -1;
                if (parent && index >= 0 && sourceText) {
                    segments.push({
                        node,
                        start: currentPosition,
                        end: currentPosition + sourceText.length,
                        length: sourceText.length,
                        boundaryBefore: { container: parent, offset: index },
                        boundaryAfter: { container: parent, offset: index + 1 },
                    });
                }
                currentPosition += sourceText.length;
                return;
            }

            if (node.classList.contains('nd-math-block')) {
                const sourceText = node.dataset.mathSource || '';
                const parent = node.parentNode;
                const index = parent ? Array.from(parent.childNodes).indexOf(node) : -1;
                if (parent && index >= 0 && sourceText) {
                    segments.push({
                        node,
                        start: currentPosition,
                        end: currentPosition + sourceText.length,
                        length: sourceText.length,
                        boundaryBefore: { container: parent, offset: index },
                        boundaryAfter: { container: parent, offset: index + 1 },
                    });
                }
                currentPosition += sourceText.length;
                return;
            }

            if (node.tagName === 'TABLE' || node.classList.contains('markdown-table-wrapper')) {
                const state = getTableBlockState(node);
                if (state) {
                    // 表は1つのブロックとして扱い、内部へは入り込まない。
                    const length = buildTableSource(state).length;
                    const parent = node.parentNode;
                    const index = parent ? Array.from(parent.childNodes).indexOf(node) : -1;
                    segments.push({
                        node,
                        table: true,
                        start: currentPosition,
                        end: currentPosition + length,
                        length,
                        ...(index >= 0 ? {
                            boundaryBefore: { container: parent, offset: index },
                            boundaryAfter: { container: parent, offset: index + 1 },
                        } : {}),
                    });
                    currentPosition += length;
                    return;
                }
            }
        }

        if (!(node instanceof Element || node instanceof DocumentFragment)) return;
        const children = Array.from(node.childNodes);
        const joinWithNewline = shouldJoinDirectEditorChildrenWithNewline(node, children);
        children.forEach((child, index) => {
            traverse(child);
            if (joinWithNewline && index < children.length - 1) {
                appendVirtualNewline(
                    node,
                    index + 1,
                    child,
                    children[index + 1],
                );
            }
        });
    };

    traverse(root);
    return { segments, totalLength: currentPosition };
}

export function getMarkdownEditorSegmentBoundary(segment, offset) {
    if (!segment) return null;
    const clampedOffset = Math.max(
        0,
        Math.min(offset, segment.length || 0),
    );

    if (segment.boundaryBefore && segment.boundaryAfter) {
        return clampedOffset === 0
            ? segment.boundaryBefore
            : segment.boundaryAfter;
    }

    if (segment.node?.nodeType === Node.TEXT_NODE) {
        return {
            container: segment.node,
            offset: clampedOffset,
        };
    }

    if (segment.node instanceof Element) {
        const parent = segment.node.parentNode;
        if (!parent) return null;
        const index = Array.from(parent.childNodes).indexOf(segment.node);
        if (index === -1) return null;
        return {
            container: parent,
            offset: clampedOffset === 0 ? index : index + 1,
        };
    }

    return null;
}

export function getMarkdownEditorBoundary(root, targetOffset) {
    if (!root) return null;
    const { segments, totalLength } = getMarkdownEditorSourceSegments(root);
    const clamped = Math.max(0, Math.min(targetOffset, totalLength));

    if (segments.length === 0) {
        return { container: root, offset: 0 };
    }

    for (const segment of segments) {
        if (clamped >= segment.start && clamped <= segment.end) {
            if (segment.table && clamped > segment.start && clamped < segment.end) {
                const boundary = getTableCellBoundary(segment.node, clamped - segment.start);
                if (boundary) return boundary;
            }
            return getMarkdownEditorSegmentBoundary(
                segment,
                clamped - segment.start,
            );
        }
    }

    const last = segments[segments.length - 1];
    return getMarkdownEditorSegmentBoundary(last, last.length);
}

export function getMarkdownEditorCaretRect(preview, offset) {
    if (!preview) return null;
    const boundary = getMarkdownEditorBoundary(preview, offset);
    if (!boundary?.container) return null;

    try {
        const range = document.createRange();
        range.setStart(boundary.container, boundary.offset);
        range.collapse(true);
        const rects = range.getClientRects();
        if (rects.length > 0) return rects[0];
        const bounds = range.getBoundingClientRect();
        if (bounds && (bounds.width > 0 || bounds.height > 0)) return bounds;
    } catch (_) {}

    return null;
}

export function getMarkdownEditorSelectionRects(preview, start, end) {
    if (!preview || start >= end) return [];
    const startBoundary = getMarkdownEditorBoundary(preview, start);
    const endBoundary = getMarkdownEditorBoundary(preview, end);
    if (!startBoundary?.container || !endBoundary?.container) return [];

    try {
        const range = document.createRange();
        range.setStart(startBoundary.container, startBoundary.offset);
        range.setEnd(endBoundary.container, endBoundary.offset);
        return Array.from(range.getClientRects());
    } catch (_) {
        return [];
    }
}

export function getMarkdownEditorSelectionSnapshot(editor) {
    if (isContentEditableEditor(editor)) {
        return getContentEditableSelection(editor);
    }
    return {
        start: editor?.selectionStart ?? 0,
        end: editor?.selectionEnd ?? 0,
        direction: editor?.selectionDirection ?? 'none',
    };
}

export function getMarkdownEditorCompositionRange(editor) {
    const active = editor?._markdownEditorComposition?.active;
    if (!active) return null;
    const start = editor._markdownEditorComposition.start;
    const data = editor._markdownEditorComposition.data || '';
    return {
        start,
        end: start + data.length,
    };
}

export function getMarkdownEditorSelectedCompositionClause(editor, composition) {
    if (!composition) return null;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    if (start === end) return null;
    if (start < composition.start || end > composition.end) return null;
    return { start, end };
}

export function appendMarkdownEditorRect(layer, className, rect, paintRect) {
    const element = document.createElement('span');
    element.className = className;
    element.style.left = `${rect.left - paintRect.left}px`;
    element.style.top = `${rect.top - paintRect.top}px`;
    element.style.width = `${Math.max(rect.width, 1)}px`;
    element.style.height = `${rect.height}px`;
    layer.append(element);
}

export function syncMarkdownEditorCompositionDecoration(editor, preview, paint) {
    const layer = paint.querySelector('.markdown-editor-composition');
    if (!layer) return;
    layer.replaceChildren();
    const composition = getMarkdownEditorCompositionRange(editor);
    if (!composition) return;
    const paintRect = paint.getBoundingClientRect();
    getMarkdownEditorSelectionRects(
        preview,
        composition.start,
        composition.end,
    ).forEach((rect) => {
        appendMarkdownEditorRect(
            layer,
            'markdown-editor-composition-underline',
            rect,
            paintRect,
        );
    });

    const selectedClause = getMarkdownEditorSelectedCompositionClause(
        editor,
        composition,
    );
    if (!selectedClause) return;
    getMarkdownEditorSelectionRects(
        preview,
        selectedClause.start,
        selectedClause.end,
    ).forEach((rect) => {
        appendMarkdownEditorRect(
            layer,
            'markdown-editor-selection-rect',
            rect,
            paintRect,
        );
    });
}

export function syncMarkdownEditorEmojiLabels(editor, preview, selection) {
    // Completed custom emoji are atomic editor tokens and stay icon-only.
}

export function syncMarkdownEditorDecoration(editor) {
    const preview = getMarkdownEditorPreview(editor);
    const paint = getMarkdownEditorPaint(editor);
    if (!preview || !paint) return;
    const selectionLayer = paint.querySelector('.markdown-editor-selection');
    const caret = paint.querySelector('.markdown-editor-caret');
    if (!selectionLayer || !caret) return;

    const selection = getMarkdownEditorSelectionSnapshot(editor);
    const expectedMode =
        selection.start === selection.end ? 'formatted' : 'raw';
    if (preview.dataset.markdownEditorMode !== expectedMode) {
        updateMarkdownEditorPreview(editor, selection);
        return;
    }
    syncMarkdownEditorEmojiLabels(editor, preview, selection);
    paint.style.transform = `translate(${-editor.scrollLeft}px, ${-editor.scrollTop}px)`;
    selectionLayer.replaceChildren();
    syncMarkdownEditorCompositionDecoration(editor, preview, paint);
    caret.hidden = true;

    if (document.activeElement !== editor) return;

    const { start, end } = selection;
    const paintRect = paint.getBoundingClientRect();
    if (start !== end) {
        getMarkdownEditorSelectionRects(preview, start, end).forEach((rect) => {
            appendMarkdownEditorRect(
                selectionLayer,
                'markdown-editor-selection-rect',
                rect,
                paintRect,
            );
        });
        return;
    }

    const rect = getMarkdownEditorCaretRect(preview, start);
    if (!rect || rect.height === 0) return;
    caret.hidden = false;
    caret.style.left = `${rect.left - paintRect.left}px`;
    caret.style.top = `${rect.top - paintRect.top}px`;
    caret.style.height = `${rect.height}px`;
}

export function autoResizeMarkdownEditor(editor) {
    if (!(editor instanceof HTMLElement)) return;
    const host = editor.closest('.markdown-textarea-editor');
    if (isContentEditableEditor(editor)) {
        editor.style.height = 'auto';
        if (host) {
            host.style.height = 'auto';
            host.style.minHeight = window.getComputedStyle(editor).minHeight || '60px';
        }
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;
    const preview = getMarkdownEditorPreview(editor);
    const paint = getMarkdownEditorPaint(editor);

    editor.style.height = 'auto';
    const computed = window.getComputedStyle(editor);
    const minHeight = parseFloat(computed.minHeight) || 60;

    let targetHeight = Math.max(editor.scrollHeight, minHeight);

    if (editor._markdownPreviewEnabled && preview) {
        const previewHeight = preview.scrollHeight || preview.offsetHeight || 0;
        targetHeight = Math.max(targetHeight, previewHeight, minHeight);
    }

    editor.style.height = `${targetHeight}px`;
    if (host) {
        host.style.height = `${targetHeight}px`;
        host.style.minHeight = `${minHeight}px`;
    }
    if (preview) {
        preview.style.minHeight = `${targetHeight}px`;
    }
    if (paint) {
        paint.style.height = `${targetHeight}px`;
    }
}

export function syncMarkdownEditorPreviewHeight(editor, preview) {
    autoResizeMarkdownEditor(editor);
}

export function setMarkdownEditorPreview(preview, html, mode) {
    if (!preview) return;
    preview.dataset.markdownEditorMode = mode;
    preview.innerHTML = html;
}

export function toggleMarkdownEditorPreview(editor) {
    if (!(editor instanceof HTMLElement)) return;
    const host = editor.closest('.markdown-textarea-editor');
    if (!host) return;
    const previewEnabled = !editor._markdownPreviewEnabled;
    if (previewEnabled) commitNyaitterImeComposition(editor);
    const directEditorSource =
        previewEnabled && editor.dataset.directContentEditor === 'true'
            ? getMarkdownEditorValue(editor)
            : null;

    editor._markdownPreviewEnabled = previewEnabled;
    const toolbarContainer = host.closest('.post-form, .form-content, .dm-message-form');
    const emojiButton = toolbarContainer?.querySelector('.emoji-pic-button');
    const imeButton = toolbarContainer?.querySelector('.nyaitter-ime-button');
    const decorationButton = toolbarContainer?.querySelector('.markdown-decoration-button');
    if (previewEnabled) {
        hideMarkdownSyntaxPanel();
        delete editor._markdownEditorComposition;
        editor._nyaitterImeWasEnabled = Boolean(editor._nyaitterImeEnabled);
        editor._nyaitterImeEnabled = false;
        if (imeButton) {
            imeButton.disabled = true;
            updateNyaitterImeButton(imeButton, false);
        }
        if (emojiButton) {
            editor._markdownPreviewEmojiWasDisabled = emojiButton.disabled;
            emojiButton.disabled = true;
        }
        if (decorationButton) {
            editor._markdownPreviewDecorationWasDisabled = decorationButton.disabled;
            decorationButton.disabled = true;
        }
    } else {
        editor._nyaitterImeEnabled = Boolean(editor._nyaitterImeWasEnabled);
        delete editor._nyaitterImeWasEnabled;
        if (imeButton) {
            imeButton.disabled = false;
            updateNyaitterImeButton(imeButton, editor._nyaitterImeEnabled);
        }
        if (emojiButton) {
            emojiButton.disabled = Boolean(editor._markdownPreviewEmojiWasDisabled);
            delete editor._markdownPreviewEmojiWasDisabled;
        }
        if (decorationButton) {
            decorationButton.disabled = Boolean(editor._markdownPreviewDecorationWasDisabled);
            delete editor._markdownPreviewDecorationWasDisabled;
        }
    }
    if (isContentEditableEditor(editor) || editor.dataset.directContentEditor === 'true') {
        if (previewEnabled) {
            editor._markdownEditorSource = normalizeMarkdownEditorValue(
                directEditorSource ?? getMarkdownEditorValue(editor),
            );
            editor.contentEditable = 'false';
            editor.classList.remove('is-logically-empty');
            editor.innerHTML = editor._markdownEditorSource
                ? renderNyarkDown(editor._markdownEditorSource, new Map(), {
                      allowMarkdown: true,
                      editorSyntax: false,
                      allowContentDecorations: true,
                      allowAnimations: true,
                      renderAttachment: getMarkdownEditorRenderAttachment(editor, false),
                  })
                : '';
        } else {
            editor.textContent = normalizeMarkdownEditorValue(editor._markdownEditorSource || '');
            editor.contentEditable = 'true';
            delete editor._markdownEditorSource;
            renderDirectContentEditor(editor);
        }
    } else {
        editor.disabled = previewEnabled;
    }
    host.classList.toggle('is-markdown-previewing', previewEnabled);
    const button = toolbarContainer?.querySelector('.markdown-preview-button');
    if (button) {
        button.classList.toggle('active', previewEnabled);
        button.title = previewEnabled ? t('editor.back_to_edit') : t('editor.show_preview');
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', String(previewEnabled));
    }
    if (!editor.dataset.directContentEditor) {
        updateMarkdownEditorPreview(editor, undefined, { published: previewEnabled });
    }
    if (!previewEnabled) {
        editor.focus();
        scheduleNextFrame(() => {
            syncMarkdownEditorDecoration(editor);
            autoResizeMarkdownEditor(editor);
        });
    }
}

const activeEditPreviewEditors = new Set();
let editPreviewResizeHooked = false;

function syncEditPreviewBackdropGeometry(editor, backdrop) {
    const parent = backdrop.parentElement;
    if (!parent) return;
    const zoom = getPageZoom();
    const style = window.getComputedStyle(editor);
    backdrop.style.fontFamily = style.fontFamily;
    backdrop.style.fontSize = style.fontSize;
    backdrop.style.fontWeight = style.fontWeight;
    backdrop.style.lineHeight = style.lineHeight;
    backdrop.style.letterSpacing = style.letterSpacing;
    backdrop.style.padding = style.padding;
    const editorRect = editor.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    backdrop.style.left = `${(editorRect.left - parentRect.left) / zoom}px`;
    backdrop.style.top = `${(editorRect.top - parentRect.top) / zoom}px`;
    const editorWidth = editorRect.width / zoom;
    const editorHeight = editorRect.height / zoom;
    // 表示領域は、ソースとプレビューの大きい方に合わせる。
    backdrop.style.width = `${editorWidth}px`;
    backdrop.style.height = 'auto';
    const measureBackdrop = () => {
        let width = backdrop.scrollWidth;
        let height = backdrop.scrollHeight;
        const baseRect = backdrop.getBoundingClientRect();
        backdrop.querySelectorAll('*').forEach((el) => {
            const rect = el.getBoundingClientRect();
            if (rect.width || rect.height) {
                width = Math.max(width, (rect.right - baseRect.left) / zoom);
                height = Math.max(height, (rect.bottom - baseRect.top) / zoom);
            }
        });
        return { width, height };
    };
    let content = measureBackdrop();
    if (content.width > editorWidth) {
        backdrop.style.width = `${content.width}px`;
        content = measureBackdrop();
    }
    const width = Math.max(editorWidth, content.width);
    const height = Math.max(editorHeight, content.height);
    backdrop.style.width = `${width}px`;
    backdrop.style.height = `${height}px`;
    editor.style.minHeight = height > editorHeight ? `${height}px` : '';
}

function updateMarkdownEditPreviewBackdrop(editor) {
    const backdrop = editor._markdownEditPreviewBackdrop;
    if (!backdrop) return;
    const value = getMarkdownEditorValue(editor);
    backdrop.innerHTML = value
        ? renderNyarkDown(value, new Map(), {
              allowMarkdown: true,
              editorSyntax: false,
              allowContentDecorations: true,
              allowAnimations: true,
              renderAttachment: getMarkdownEditorRenderAttachment(editor, false),
          })
        : '';
    syncEditPreviewBackdropGeometry(editor, backdrop);
}

// エディットプレビューは、前面にソースそのままを置いて編集し、背後にプレビューを透かす。
export function toggleMarkdownEditorEditPreview(editor) {
    if (!(editor instanceof HTMLElement)) return;
    const host = editor.closest('.markdown-textarea-editor');
    if (!host) return;
    const toolbarContainer = host.closest('.post-form, .form-content, .dm-message-form');
    const button = toolbarContainer?.querySelector('.markdown-preview-button');
    if (editor._markdownEditPreviewEnabled) {
        editor._markdownEditPreviewEnabled = false;
        activeEditPreviewEditors.delete(editor);
        host.classList.remove('is-markdown-edit-previewing');
        editor.classList.remove('markdown-edit-preview-source');
        editor.style.minHeight = '';
        editor.parentElement?.classList.remove('markdown-edit-preview-parent');
        editor._markdownEditPreviewBackdrop?.remove();
        delete editor._markdownEditPreviewBackdrop;
        if (button) {
            button.classList.remove('active');
            button.title = t('editor.show_preview');
            button.setAttribute('aria-label', button.title);
            button.setAttribute('aria-pressed', 'false');
        }
        if (isContentEditableEditor(editor) || editor.dataset.directContentEditor === 'true') {
            renderDirectContentEditor(editor);
        } else {
            updateMarkdownEditorPreview(editor);
        }
        editor.focus();
        return;
    }
    if (editor._markdownPreviewEnabled) toggleMarkdownEditorPreview(editor);
    commitNyaitterImeComposition(editor);
    hideMarkdownSyntaxPanel();
    const value = getMarkdownEditorValue(editor);
    editor._markdownEditPreviewEnabled = true;
    activeEditPreviewEditors.add(editor);
    if (!editPreviewResizeHooked) {
        editPreviewResizeHooked = true;
        window.addEventListener('resize', () => {
            activeEditPreviewEditors.forEach((entry) => updateMarkdownEditPreviewBackdrop(entry));
        });
    }
    host.classList.add('is-markdown-edit-previewing');
    if (isContentEditableEditor(editor) || editor.dataset.directContentEditor === 'true') {
        editor.textContent = value;
    } else {
        getMarkdownEditorPreview(editor)?.classList.add('hidden');
    }
    const backdrop = document.createElement('div');
    backdrop.className = 'markdown-edit-preview-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    editor.parentElement?.classList.add('markdown-edit-preview-parent');
    editor.before(backdrop);
    editor._markdownEditPreviewBackdrop = backdrop;
    editor.classList.add('markdown-edit-preview-source');
    updateMarkdownEditPreviewBackdrop(editor);
    if (button) {
        button.classList.add('active');
        button.title = t('editor.back_to_edit');
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', 'true');
    }
    editor.focus();
}

export function setupMarkdownEditorPreviewButton(container, editor) {
    if (!container || !(editor instanceof HTMLElement)) return;
    let previewButton = container.querySelector('.markdown-preview-button');
    if (!previewButton) {
        previewButton = document.createElement('button');
        previewButton.type = 'button';
        previewButton.className = 'markdown-preview-button float-left';
        previewButton.innerHTML = ICONS.preview;
        previewButton.title = t('editor.show_preview');
        previewButton.setAttribute('aria-label', t('editor.show_preview'));
        previewButton.setAttribute('aria-pressed', 'false');
        const emojiButton = container.querySelector('.emoji-pic-button');
        if (emojiButton) {
            emojiButton.insertAdjacentElement('afterend', previewButton);
        } else {
            const actions = container.querySelector('.post-form-actions, .dm-form-actions');
            if (actions) actions.prepend(previewButton);
        }
        let previewLongPressTimer = null;
        let previewLongPressFired = false;
        let previewPressConsumed = false;
        previewButton.addEventListener('click', () => {
            if (previewLongPressFired) {
                previewLongPressFired = false;
                return;
            }
            const picker = container.querySelector('#emoji-picker');
            if (picker) picker.classList.add('hidden');
            if (editor._markdownEditPreviewEnabled) {
                toggleMarkdownEditorEditPreview(editor);
                return;
            }
            toggleMarkdownEditorPreview(editor);
        });
        previewButton.addEventListener('contextmenu', (event) => {
            event.preventDefault();
            if (previewPressConsumed) return;
            toggleMarkdownEditorEditPreview(editor);
        });
        previewButton.addEventListener('pointerdown', (event) => {
            if (event.button !== 0) return;
            // 前のプレスのフラグは新しいプレスの開始で落とす（click が来なかったプレスで残らないように）。
            previewLongPressFired = false;
            previewPressConsumed = false;
            if (previewLongPressTimer !== null) clearTimeout(previewLongPressTimer);
            previewLongPressTimer = setTimeout(() => {
                previewLongPressTimer = null;
                previewLongPressFired = true;
                previewPressConsumed = true;
                toggleMarkdownEditorEditPreview(editor);
            }, 380);
        });
        const cancelPreviewLongPress = () => {
            if (previewLongPressTimer !== null) {
                clearTimeout(previewLongPressTimer);
                previewLongPressTimer = null;
            }
        };
        const releasePreviewPress = () => {
            cancelPreviewLongPress();
            previewPressConsumed = false;
        };
        previewButton.addEventListener('pointerup', releasePreviewPress);
        previewButton.addEventListener('pointerleave', () => {
            cancelPreviewLongPress();
            previewPressConsumed = false;
        });
        previewButton.addEventListener('pointercancel', releasePreviewPress);
        editor.addEventListener('input', () => {
            if (editor._markdownEditPreviewEnabled) updateMarkdownEditPreviewBackdrop(editor);
        });
    }

    let decorationButton = container.querySelector('.markdown-decoration-button');
    if (!decorationButton) {
        decorationButton = document.createElement('button');
        decorationButton.type = 'button';
        decorationButton.className = 'markdown-decoration-button float-left';
        decorationButton.innerHTML = ICONS.edit;
        decorationButton.title = t('editor.decorations');
        decorationButton.setAttribute('aria-label', t('editor.decorations'));
        decorationButton.addEventListener('pointerdown', (event) => event.preventDefault());
        decorationButton.addEventListener('click', (event) => {
            toggleMarkdownSyntaxPanel(editor, decorationButton, event);
        });
        const existingImeButton = container.querySelector('.nyaitter-ime-button');
        if (existingImeButton) {
            existingImeButton.insertAdjacentElement('afterend', decorationButton);
        } else {
            previewButton.insertAdjacentElement('afterend', decorationButton);
        }
    }

    const host = editor.closest('.markdown-textarea-editor');
    const imeEnabledForEditor = host?.classList.contains('is-nyaitter-editor');
    let imeButton = container.querySelector('.nyaitter-ime-button');
    if (!imeEnabledForEditor) {
        imeButton?.remove();
        editor._nyaitterImeEnabled = false;
        commitNyaitterImeComposition(editor);
        return;
    }
    if (imeButton) {
        if (decorationButton.previousElementSibling !== imeButton) {
            imeButton.insertAdjacentElement('afterend', decorationButton);
        }
        return;
    }

    imeButton = document.createElement('button');
    imeButton.type = 'button';
    imeButton.className = 'nyaitter-ime-button float-left';
    imeButton.innerHTML = ICONS.ime;
    editor._nyaitterImeEnabled = readNyaitterImePreference();
    updateNyaitterImeButton(imeButton, editor._nyaitterImeEnabled);
    const loadImeAssets = async () => {
        imeButton.setAttribute('aria-busy', 'true');
        imeButton.innerHTML = '<span class="nyaitter-ime-spinner" aria-hidden="true"></span>';
        try {
            const ime = await ensureNyaitterImeReady();
            if (editor._nyaitterImeComposition?.active) {
                applyNyaitterImeComposition(editor, editor._nyaitterImeComposition, ime);
            }
        } catch (_) {
            editor._nyaitterImeEnabled = false;
            updateNyaitterImeButton(imeButton, false);
            imeButton.title = t('editor.ime_load_failed');
            imeButton.setAttribute('aria-label', imeButton.title);
        } finally {
            imeButton.removeAttribute('aria-busy');
            imeButton.innerHTML = ICONS.ime;
        }
    };
    imeButton.addEventListener('pointerdown', (event) => event.preventDefault());
    imeButton.addEventListener('click', async () => {
        const enabled = !editor._nyaitterImeEnabled;
        editor._nyaitterImeEnabled = enabled;
        saveNyaitterImePreference(enabled);
        updateNyaitterImeButton(imeButton, enabled);
        if (!enabled) {
            commitNyaitterImeComposition(editor);
            editor.focus();
            return;
        }
        await loadImeAssets();
        editor.focus();
    });
    previewButton.insertAdjacentElement('afterend', imeButton);
    imeButton.insertAdjacentElement('afterend', decorationButton);
    // The IME engine (~830KB plus its dictionary) is intentionally not
    // preloaded when an editor is built: it loads on demand when the user
    // toggles the IME button or starts a conversion (the composition path
    // replays the in-progress composition once the engine is ready).
}

export function updateMarkdownEditorPreview(
    editor,
    selectionSnapshot = null,
    { published = false } = {},
) {
    const preview = getMarkdownEditorPreview(editor);
    if (!preview) return;
    if (editor._markdownEditPreviewEnabled) {
        preview.classList.add('hidden');
        return;
    }
    const selection = selectionSnapshot || getMarkdownEditorSelectionSnapshot(editor);
    const rawValue = getMarkdownEditorValue(editor);
    const rawTextMode = !published && selection.start !== selection.end;
    const mode = published ? 'published' : rawTextMode ? 'raw' : 'formatted';

    if (rawTextMode) {
        preview.textContent = rawValue;
    } else {
        preview.innerHTML = rawValue
            ? renderNyarkDown(rawValue, new Map(), {
                  allowMarkdown: true,
                  editorSyntax: !published,
                  allowContentDecorations: true,
                  allowAnimations: published,
                  renderAttachment: getMarkdownEditorRenderAttachment(editor, !published),
              })
            : '';
    }
    preview.classList.remove('hidden');
    preview.dataset.markdownEditorMode = mode;

    const placeholder = getMarkdownEditorPaint(editor)?.querySelector(
        '.markdown-editor-placeholder',
    );
    if (placeholder) {
        placeholder.textContent = editor.dataset.markdownPlaceholder || '';
        placeholder.hidden = published || Boolean(rawValue);
    }

    autoResizeMarkdownEditor(editor);

    if (published) {
        scheduleNextFrame(() => autoResizeMarkdownEditor(editor));
    } else {
        scheduleNextFrame(() => {
            syncMarkdownEditorDecoration(editor);
            autoResizeMarkdownEditor(editor);
        });
    }
}

export function getContentEditorPreference() {
    return getCurrentUser()?.settings?.content_editor !== 'textarea';
}

export function applyContentEditorPreference(editor) {
    if (!(editor instanceof HTMLElement)) return false;
    const container = editor.closest('.markdown-textarea-editor');
    const enabled = getContentEditorPreference();
    if (!container) return enabled;
    if (editor.dataset.markdownPlaceholder === undefined) {
        editor.dataset.markdownPlaceholder = editor.dataset.placeholder || editor.placeholder || '';
    }
    container.classList.toggle('is-plain-textarea', !enabled);
    container.classList.toggle('is-nyaitter-editor', enabled);
    if (editor instanceof HTMLTextAreaElement) {
        editor.placeholder = enabled ? '' : editor.dataset.markdownPlaceholder || '';
    } else {
        editor.dataset.placeholder = editor.dataset.markdownPlaceholder || '';
    }
    return enabled;
}

export function refreshMarkdownContentEditors(root = document) {
    const selector = '[data-markdown-content-editor]';
    const editors = [];
    if (root instanceof HTMLElement && root.matches(selector)) {
        editors.push(root);
    }
    if (root?.querySelectorAll) {
        editors.push(...root.querySelectorAll(selector));
    }
    editors.forEach((editor) => {
        applyContentEditorPreference(editor);
        if (editor.dataset.markdownContentEditor === 'true') {
            updateMarkdownEditorPreview(editor);
        }
    });
}

// Single global selectionchange listener to avoid leaking listeners
let globalSelectionChangeBound = false;
function ensureGlobalSelectionChangeListener() {
    if (globalSelectionChangeBound) return;
    globalSelectionChangeBound = true;
    document.addEventListener('selectionchange', () => {
        const active = document.activeElement;
        if (active instanceof HTMLTextAreaElement && active.dataset.markdownContentEditor === 'true') {
            syncMarkdownEditorDecoration(active);
        }
    });
    document.addEventListener('scroll', hideMarkdownSyntaxPanelOnScroll, true);
    document.addEventListener('selectionchange', () => {
        snapStrandedTableCaretInActiveEditor();
        handleMarkdownTableControlsSelectionChange();
    });
    document.addEventListener('selectionchange', () => {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active.dataset.directContentEditor === 'true') {
            normalizeAttachBlockCaret(active);
            normalizeImeReceiveNodeForCaret(active);
        }
    });
    document.addEventListener('scroll', () => hideMarkdownTableControls(), true);
    window.addEventListener('resize', () => hideMarkdownTableControls());
    window.addEventListener('resize', hideMarkdownSyntaxPanelOnResize);
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            hideMarkdownSyntaxPanel();
            hideMarkdownTableControls();
            cancelTableGesture();
        }
    });
    document.addEventListener('focusin', (event) => {
        if (
            markdownTableControls
            && !markdownTableControls.hidden
            && markdownTableControlsContext
            && event.target !== markdownTableControlsContext.editor
            && !markdownTableControls.contains(event.target)
        ) {
            hideMarkdownTableControls();
        }
    });
    document.addEventListener('mousedown', (event) => {
        markdownSyntaxPanelKeyboardScroll = false;
        if (
            markdownSyntaxPanel
            && !markdownSyntaxPanel.hidden
            && !markdownSyntaxPanel.contains(event.target)
            && !event.target.closest?.('.markdown-decoration-button')
        ) {
            hideMarkdownSyntaxPanel();
        }
        if (
            markdownTableControls
            && !markdownTableControls.hidden
            && !markdownTableControls.contains(event.target)
        ) {
            hideMarkdownTableControls();
        }
    });
}

export function attachMarkdownContentEditor(editor) {
    if (!(editor instanceof HTMLElement)) return editor;
    applyServerInputLimits(editor);
    const useNyaitterEditor = applyContentEditorPreference(editor);
    if (editor instanceof HTMLTextAreaElement && useNyaitterEditor) {
        editor = convertTextareaToDirectEditor(editor);
    }
    if (isContentEditableEditor(editor)) {
        editor.dataset.directContentEditor = 'true';
        editor.dataset.markdownContentEditor = 'true';
        editor.spellcheck = true;
        ensureGlobalSelectionChangeListener();
        if (!Object.prototype.hasOwnProperty.call(editor, 'disabled')) {
            let disabled = false;
            Object.defineProperty(editor, 'disabled', {
                configurable: true,
                get: () => disabled,
                set: (value) => {
                    disabled = Boolean(value);
                    editor.contentEditable = disabled ? 'false' : 'true';
                    editor.setAttribute('aria-disabled', String(disabled));
                },
            });
        }
        if (editor.dataset.directEditorBound !== 'true') {
            editor.dataset.directEditorBound = 'true';
            editor.addEventListener('beforeinput', (event) => {
                editor._directEditorInputRevision = (editor._directEditorInputRevision || 0) + 1;
                if (!/Composition/.test(event.inputType || '')) {
                    delete editor._directEditorPendingCompositionSelection;
                }
                const selection = getContentEditableSelection(editor);
                editor._directEditorBeforeInput = {
                    inputType: event.inputType || '',
                    selection,
                    deleteCaret: event.inputType?.startsWith('delete')
                        ? getDirectEditorDeleteCaret(editor, event.inputType, selection)
                        : null,
                };
                handleNyaitterImeBeforeInput(editor, event);
                if (
                    !event.defaultPrevented
                    && !event.isComposing
                    && (event.inputType === 'deleteContentBackward' || event.inputType === 'deleteContentForward')
                ) {
                    const sentinelRange = getImeReceiveSentinelDeleteRange(editor, event.inputType);
                    if (sentinelRange) {
                        event.preventDefault();
                        cleanupImeCompositionReceiveNode(editor);
                        replaceMarkdownEditorRange(editor, '', sentinelRange.start, sentinelRange.end);
                    }
                }
                if (!event.defaultPrevented) {
                    const mentionSegment = getAdjacentMentionSegment(editor, event.inputType, selection);
                    if (mentionSegment) {
                        event.preventDefault();
                        replaceMarkdownEditorRange(editor, '', mentionSegment.start, mentionSegment.end);
                    }
                }
                if (
                    !event.defaultPrevented
                    && !event.isComposing
                    && event.inputType === 'insertText'
                    && typeof event.data === 'string'
                ) {
                    const stranded = getStrandedTableCaret(editor);
                    if (stranded && stranded.container === stranded.wrapper) {
                        // 表の包みの前後にあるキャレットは、ソース経由の挿入に寄せる。
                        event.preventDefault();
                        insertMarkdownEditorText(editor, event.data);
                    } else if (stranded) {
                        // 表の内側の構造の上にあるキャレットは、最も近いセルへ寄せて入れる。
                        event.preventDefault();
                        if (snapStrandedTableCaret(editor)) {
                            const clean = event.data.replace(/[|\r\n]/g, '');
                            if (clean) insertTextIntoTableCell(editor, clean);
                        }
                    }
                }
                if (
                    !event.defaultPrevented
                    && event.inputType === 'insertText'
                    && typeof event.data === 'string'
                    && /[|\n\r]/.test(event.data)
                    && getEditorTableContext(editor)
                ) {
                    // セルの中では区切り文字と改行を受け付けない。
                    event.preventDefault();
                    const clean = event.data.replace(/[|\r\n]/g, '');
                    if (clean) insertTextIntoTableCell(editor, clean);
                }
                const domSelection = window.getSelection?.();
                if (
                    !event.defaultPrevented
                    && !event.isComposing
                    && event.inputType === 'insertText'
                    && typeof event.data === 'string'
                    && domSelection
                    && domSelection.anchorNode === editor
                ) {
                    // ブロックの直前・直後にあるキャレットでは、ブラウザがブロックの
                    // 中へ文字を入れてしまうことがあるため、ソース経由の挿入に寄せる。
                    event.preventDefault();
                    insertMarkdownEditorText(editor, event.data);
                }
            });
            editor.addEventListener('keydown', (event) => {
                if (event.defaultPrevented) return;
                if (
                    editor._nyaitterImeComposition?.active &&
                    ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
                ) {
                    commitNyaitterImeComposition(editor);
                    return;
                }
                const tableCtx = event.isComposing ? null : getEditorTableContext(editor);
                if (tableCtx && !editor._nyaitterImeComposition?.active) {
                    if (event.key === 'Tab') {
                        event.preventDefault();
                        moveTableCellCaret(editor, tableCtx, event.shiftKey ? -1 : 1);
                        return;
                    }
                    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
                        event.preventDefault();
                        moveTableCellCaretVertical(editor, tableCtx, 1);
                        return;
                    }
                    if (
                        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
                        && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
                    ) {
                        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                            event.preventDefault();
                            moveTableCellCaretVertical(editor, tableCtx, event.key === 'ArrowDown' ? 1 : -1);
                            return;
                        }
                        // 左右はセルの文字列の端にいるときだけセルを移る。
                        const selection = window.getSelection?.();
                        if (selection?.isCollapsed) {
                            const offset = getTableCellCaretOffset(tableCtx.cell);
                            const cellLength = getMarkdownEditorSourceSegments(tableCtx.cell).totalLength;
                            if (event.key === 'ArrowLeft' && offset === 0) {
                                event.preventDefault();
                                moveTableCellCaretHorizontal(editor, tableCtx, -1);
                                return;
                            }
                            if (event.key === 'ArrowRight' && offset >= cellLength) {
                                event.preventDefault();
                                moveTableCellCaretHorizontal(editor, tableCtx, 1);
                                return;
                            }
                        }
                    }
                }
                if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
                    event.preventDefault();
                    if (editor._nyaitterImeComposition?.active) {
                        commitNyaitterImeComposition(editor);
                        return;
                    }
                    insertMarkdownEditorText(editor, '\n');
                }
            });
            editor.addEventListener('paste', (event) => {
                if (event.defaultPrevented) return;
                commitNyaitterImeComposition(editor);
                const clipboardData = event.clipboardData;
                const items = Array.from(clipboardData?.items || []);
                const hasFiles = items.some((item) => item.kind === 'file')
                    || (clipboardData?.files?.length || 0) > 0;
                if (hasFiles) {
                    event.preventDefault();
                    const text = clipboardData?.getData('text/plain');
                    if (typeof text === 'string' && text) {
                        insertMarkdownEditorText(editor, text);
                    }
                    return;
                }
                const tableCtx = getEditorTableContext(editor);
                if (tableCtx) {
                    const text = clipboardData?.getData('text/plain');
                    if (typeof text === 'string' && text) {
                        event.preventDefault();
                        const clean = text.replace(/\r\n?|\n/g, ' ').replaceAll('|', '');
                        if (clean) insertTextIntoTableCell(editor, clean);
                    }
                    return;
                }
                const text = clipboardData?.getData('text/plain');
                if (typeof text === 'string' && text) {
                    event.preventDefault();
                    if (!couldBePastedCode(text)) {
                        insertMarkdownEditorText(editor, text);
                    } else if (codeLanguageDetectModule) {
                        if (codeLanguageDetectModule.isLikelyCode(text)) {
                            insertPastedCodeBlock(editor, text);
                        } else {
                            insertMarkdownEditorText(editor, text);
                        }
                    } else {
                        void loadCodeLanguageDetect().then(
                            (module) => {
                                if (module.isLikelyCode(text)) insertPastedCodeBlock(editor, text);
                                else insertMarkdownEditorText(editor, text);
                            },
                            () => insertMarkdownEditorText(editor, text),
                        );
                    }
                }
            });
            editor.addEventListener('keydown', (event) => {
                if (!event.defaultPrevented) handleAttachBlockArrowKey(editor, event);
            });
            editor.addEventListener('compositionstart', () => {
                delete editor._directEditorPendingCompositionSelection;
                editor._directEditorInputRevision = (editor._directEditorInputRevision || 0) + 1;
                commitNyaitterImeComposition(editor);
                const selection = getContentEditableSelection(editor);
                editor._directEditorSystemComposition = {
                    start: selection.start,
                    end: selection.end,
                    sourceLength: getMarkdownEditorValue(editor).length,
                    inTable: Boolean(getEditorTableContext(editor)),
                };
                editor._markdownEditorCompositionActive = true;
                editor.classList.add('is-system-ime-composing');
                editor.classList.remove('is-logically-empty');
                if (!editor._directEditorSystemComposition.inTable
                    && selection.start === selection.end) {
                    prepareImeCompositionReceiveNode(editor);
                }
            });
            editor.addEventListener('compositionend', () => {
                editor._markdownEditorCompositionActive = false;
                editor.classList.remove('is-system-ime-composing');
                cleanupImeCompositionReceiveNode(editor);

                const composition = editor._directEditorSystemComposition;
                if (composition?.inTable) {
                    // 表の中の変換は、確定した内容をそのまま使い再描画しない。
                    delete editor._directEditorSystemComposition;
                    delete editor._directEditorBeforeInput;
                    autoResizeMarkdownEditor(editor);
                    return;
                }
                const currentLength = getMarkdownEditorValue(editor).length;
                const replacedLength = composition
                    ? Math.max(0, composition.end - composition.start)
                    : 0;
                const insertedLength = composition
                    ? Math.max(
                          0,
                          currentLength - (composition.sourceLength - replacedLength),
                      )
                    : 0;
                const caret = composition
                    ? Math.min(currentLength, composition.start + insertedLength)
                    : currentLength;
                const selection = {
                    start: caret,
                    end: caret,
                    direction: 'none',
                };

                delete editor._directEditorSystemComposition;
                delete editor._directEditorBeforeInput;
                editor._directEditorPendingCompositionSelection = selection;
                renderDirectContentEditor(editor, selection);
                const revision = editor._directEditorInputRevision;
                scheduleNextFrame(() => {
                    if (
                        document.activeElement === editor &&
                        !editor._markdownEditorCompositionActive &&
                        editor._directEditorInputRevision === revision
                    ) {
                        setContentEditableSelection(
                            editor,
                            selection.start,
                            selection.end,
                        );
                    }
                    if (editor._directEditorPendingCompositionSelection === selection) {
                        delete editor._directEditorPendingCompositionSelection;
                    }
                });
                autoResizeMarkdownEditor(editor);
            });
            editor.addEventListener('input', () => {
                const tableCtx = getEditorTableContext(editor);
                if (!editor._markdownEditorCompositionActive) {
                    const pending = editor._directEditorBeforeInput;
                    let selection =
                        editor._directEditorPendingCompositionSelection || null;
                    if (!selection && pending?.inputType?.startsWith('delete')) {
                        const previous = pending.selection;
                        const caret =
                            Number.isInteger(pending.deleteCaret)
                                ? pending.deleteCaret
                                : previous.start;
                        selection = { start: caret, end: caret, direction: 'none' };
                    }
                    delete editor._directEditorPendingCompositionSelection;
                    delete editor._directEditorBeforeInput;
                    // 表の中の入力はブラウザの編集をそのまま生かし、再描画しない。
                    // 描画前の表ソースを入力している間も、形が切り替わらないよう同じ扱いにする。
                    // ただし見出し行の中か、本文のないブロックの末尾であれば、行の続きが
                    // セルへ吸い込まれることがないので描画してよい。
                    let inTable = Boolean(tableCtx);
                    if (!inTable && pending) {
                        const caret = selection || getContentEditableSelection(editor);
                        const value = getMarkdownEditorValue(editor);
                        const block = findMarkdownTableBlock(value, caret.start, caret.end);
                        inTable = Boolean(block)
                            && !canRenderTableBlockAtCaret(value, block, caret);
                    }
                    if (!inTable) {
                        renderDirectContentEditor(editor, selection);
                    }
                }
                autoResizeMarkdownEditor(editor);
            });
            editor.addEventListener('click', (event) => {
                if (!editor.isContentEditable) return;
                if (event.target instanceof Element && event.target.closest('a')) {
                    event.preventDefault();
                    event.stopPropagation();
                }
            });
            editor.addEventListener('auxclick', (event) => {
                if (!editor.isContentEditable) return;
                if (event.target instanceof Element && event.target.closest('a')) {
                    event.preventDefault();
                    event.stopPropagation();
                }
            });
            editor.addEventListener('focus', () => autoResizeMarkdownEditor(editor));
            editor.addEventListener('blur', () => commitNyaitterImeComposition(editor));
            editor.addEventListener('pointerdown', (event) => handleTablePointerDown(editor, event));
            editor.addEventListener('contextmenu', (event) => handleTableContextMenu(editor, event));
            editor.addEventListener('touchstart', (event) => {
                // 表の端の範囲では、ドラッグを画面のスクロールに奪われないようにする。
                if (event.touches.length !== 1) return;
                const touch = event.touches[0];
                if (findTableEdgeZone(editor, touch.clientX, touch.clientY)) {
                    event.preventDefault();
                }
            }, { passive: false });
            editor.addEventListener('pointerdown', (event) => {
                if (!editor.isContentEditable) return;
                if (event.button !== undefined && event.button !== 0) return;
                const block = event.target instanceof Element
                    ? event.target.closest('.markdown-attach-block')
                    : null;
                if (!block || !editor.contains(block)) return;
                // 1回のタップで設定を直接開く。
                editor.dispatchEvent(new CustomEvent('nyaitter-attach-action', {
                    bubbles: true,
                    detail: { id: block.dataset.attachId || '', block },
                }));
                startAttachBlockDragWatch(editor, block, event);
            });
            editor.addEventListener('contextmenu', (event) => {
                if (!editor.isContentEditable) return;
                const block = event.target instanceof Element
                    ? event.target.closest('.markdown-attach-block')
                    : null;
                // 長押しを移動開始に使うため、ブラウザ側のメニューは出さない。
                if (block && editor.contains(block)) event.preventDefault();
            });
            editor.addEventListener('dragover', (event) => {
                if (!markdownEditorAttachDropHandlers.has(editor)) return;
                if (!event.dataTransfer?.types?.includes(MARKDOWN_ATTACH_DND_TYPE)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
                const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
                if (range && editor.contains(range.startContainer)) {
                    const selection = window.getSelection?.();
                    selection?.removeAllRanges();
                    selection?.addRange(range);
                    showAttachDropIndicator(range);
                }
            });
            editor.addEventListener('dragleave', (event) => {
                if (!editor.contains(event.relatedTarget)) hideAttachDropIndicator();
            });
            editor.addEventListener('drop', (event) => {
                const handler = markdownEditorAttachDropHandlers.get(editor);
                hideAttachDropIndicator();
                if (!handler) return;
                if (!event.dataTransfer?.types?.includes(MARKDOWN_ATTACH_DND_TYPE)) return;
                event.preventDefault();
                // フォーカスで選択位置が失われないよう、落下位置を取り直してから挿入する。
                editor.focus();
                const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
                if (range && editor.contains(range.startContainer)) {
                    const selection = window.getSelection?.();
                    selection?.removeAllRanges();
                    selection?.addRange(range);
                }
                handler(event);
            });
        }
        renderDirectContentEditor(editor, { start: getMarkdownEditorValue(editor).length, end: getMarkdownEditorValue(editor).length });
        autoResizeMarkdownEditor(editor);
        void customEmojiPromise.then(() => renderDirectContentEditor(editor));
        return editor;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return editor;
    if (!useNyaitterEditor) {
        setupTextareaAttachDrop(editor);
        editor.addEventListener('input', () => autoResizeMarkdownEditor(editor));
        editor.addEventListener('focus', () => autoResizeMarkdownEditor(editor));
        editor.addEventListener('paste', (event) => handleMarkdownEditorPaste(editor, event));
        ensureGlobalSelectionChangeListener();
        autoResizeMarkdownEditor(editor);
        scheduleNextFrame(() => autoResizeMarkdownEditor(editor));
        return editor;
    }
    if (editor.dataset.markdownContentEditor === 'true') {
        updateMarkdownEditorPreview(editor);
        scheduleNextFrame(() => autoResizeMarkdownEditor(editor));
        return editor;
    }
    editor.dataset.markdownContentEditor = 'true';
    setupTextareaAttachDrop(editor);
    editor.spellcheck = true;
    ensureGlobalSelectionChangeListener();

    const sync = () => {
        syncMarkdownEditorDecoration(editor);
        autoResizeMarkdownEditor(editor);
    };
    const updateComposition = (event) => {
        const previous = editor._markdownEditorComposition;
        editor._markdownEditorComposition = {
            active: true,
            start: previous?.start ?? editor.selectionStart,
            data: String(event.data || ''),
        };
        updateMarkdownEditorPreview(editor);
    };

    editor.addEventListener('compositionstart', updateComposition);
    editor.addEventListener('compositionupdate', updateComposition);
    editor.addEventListener('compositionend', () => {
        delete editor._markdownEditorComposition;
        updateMarkdownEditorPreview(editor);
    });
    editor.addEventListener('input', () => updateMarkdownEditorPreview(editor));
    editor.addEventListener('paste', (event) => handleMarkdownEditorPaste(editor, event));
    editor.addEventListener('select', sync);
    editor.addEventListener('keyup', sync);
    editor.addEventListener('focus', sync);
    editor.addEventListener('blur', sync);
    editor.addEventListener('scroll', sync);
    getMarkdownEditorPreview(editor)?.addEventListener('load', sync, true);

    if (typeof ResizeObserver !== 'undefined') {
        const host = editor.closest('.markdown-textarea-editor');
        if (host && !host._markdownResizeObserver) {
            const observer = new ResizeObserver(() => {
                if (editor.offsetParent !== null) {
                    autoResizeMarkdownEditor(editor);
                }
            });
            observer.observe(host);
            host._markdownResizeObserver = observer;
        }
    }

    void customEmojiPromise.then(() => updateMarkdownEditorPreview(editor));
    updateMarkdownEditorPreview(editor);
    scheduleNextFrame(() => {
        autoResizeMarkdownEditor(editor);
        syncMarkdownEditorDecoration(editor);
    });
    return editor;
}

export function setMarkdownEditorValue(editor, value, { focus = false } = {}) {
    if (!(editor instanceof HTMLElement)) return;
    const normalized = normalizeMarkdownEditorValue(value);
    if (editor instanceof HTMLTextAreaElement) {
        editor.value = normalized;
    } else {
        // 変換中に内容を差し替えると変換終了の通知が来ないことがあり、変換中の
        // 状態が残って空にしてもプレースホルダーが戻らなくなるため、先に畳む。
        if (editor._markdownEditorCompositionActive || editor.classList.contains('is-system-ime-composing')) {
            editor._markdownEditorCompositionActive = false;
            delete editor._directEditorSystemComposition;
            delete editor._directEditorBeforeInput;
            delete editor._directEditorPendingCompositionSelection;
            editor.classList.remove('is-system-ime-composing');
            cleanupImeCompositionReceiveNode(editor);
        }
        editor.textContent = normalized;
    }
    if (focus) editor.focus();
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

export function insertMarkdownEditorText(editor, value) {
    if (!(editor instanceof HTMLElement) || !value) return;
    editor.focus();
    const text = String(value);
    if (isContentEditableEditor(editor)) {
        const { start, end } = getContentEditableSelection(editor);
        replaceMarkdownEditorRange(editor, text, start, end, 'end');
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    editor.setRangeText(text, start, end, 'end');
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

function handleMarkdownEditorPaste(editor, event) {
    if (event.defaultPrevented) return;
    const clipboardData = event.clipboardData;
    const hasFiles = Array.from(clipboardData?.items || []).some((item) => item.kind === 'file')
        || (clipboardData?.files?.length || 0) > 0;
    if (hasFiles) return;
    const text = clipboardData?.getData('text/plain');
    if (typeof text === 'string' && text && couldBePastedCode(text)) {
        if (codeLanguageDetectModule && !codeLanguageDetectModule.isLikelyCode(text)) return;
        event.preventDefault();
        if (codeLanguageDetectModule) {
            insertPastedCodeBlock(editor, text);
        } else {
            void loadCodeLanguageDetect().then(
                (module) => {
                    if (module.isLikelyCode(text)) insertPastedCodeBlock(editor, text);
                    else insertMarkdownEditorText(editor, text);
                },
                () => insertMarkdownEditorText(editor, text),
            );
        }
    }
}

export function insertPastedCodeBlock(editor, text) {
    if (!(editor instanceof HTMLElement) || !text) return;
    editor.focus();
    const pasted = String(text).replace(/\r\n?/g, '\n');
    if (/^```/.test(pasted.trimStart())) {
        insertMarkdownEditorText(editor, pasted);
        return;
    }
    if (!codeLanguageDetectModule) {
        void loadCodeLanguageDetect().then(
            () => insertPastedCodeBlock(editor, text),
            () => insertMarkdownEditorText(editor, pasted),
        );
        return;
    }
    const language = codeLanguageDetectModule.detectCodeLanguage(pasted);
    const code = pasted.replace(/^\n+/, '').replace(/\n+$/, '');
    const fence = language.id === 'text' ? '' : language.id;
    const block = `\`\`\`${fence}\n${code}\n\`\`\``;
    const value = getMarkdownEditorValue(editor);
    const snapshot = getMarkdownEditorSelectionSnapshot(editor);
    const before = value.slice(0, snapshot.start);
    const after = value.slice(snapshot.end);
    const prefix = before && !before.endsWith('\n') ? '\n' : '';
    const suffix = after && !after.startsWith('\n') ? '\n' : '';
    const insertion = `${prefix}${block}${suffix}`;
    if (isContentEditableEditor(editor)) {
        replaceMarkdownEditorRange(editor, insertion, snapshot.start, snapshot.end, 'end');
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;
    editor.setRangeText(insertion, snapshot.start, snapshot.end, 'end');
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

function applyMarkdownEditorReplacement(editor, start, end, replacement, caretStart, caretEnd) {
    if (isContentEditableEditor(editor)) {
        replaceMarkdownEditorRange(editor, replacement, start, end, 'select');
        setContentEditableSelection(editor, caretStart, caretEnd);
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;
    editor.setRangeText(replacement, start, end, 'select');
    editor.setSelectionRange(caretStart, caretEnd);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}

export function wrapMarkdownEditorSelection(editor, before, after, { between = '', caretAfterBefore = false } = {}) {
    if (!(editor instanceof HTMLElement)) return;
    editor.focus();
    const value = getMarkdownEditorValue(editor);
    const { start, end } = getMarkdownEditorSelectionSnapshot(editor);
    const selection = value.slice(start, end);
    if (
        start !== end
        && !between
        && selection.startsWith(before)
        && selection.endsWith(after)
        && selection.length >= before.length + after.length
    ) {
        const replacement = selection.slice(before.length, selection.length - after.length);
        applyMarkdownEditorReplacement(editor, start, end, replacement, start, start + replacement.length);
        return;
    }
    if (
        start !== end
        && !between
        && start >= before.length
        && value.slice(start - before.length, start) === before
        && value.slice(end, end + after.length) === after
        && !extendsMarkerRun(value, start - before.length, before, -1)
        && !extendsMarkerRun(value, end + after.length, after, 1)
    ) {
        const innerStart = start - before.length;
        applyMarkdownEditorReplacement(editor, innerStart, end + after.length, selection, innerStart, innerStart + selection.length);
        return;
    }
    const replacement = `${before}${between}${selection}${after}`;
    let caretStart;
    let caretEnd;
    if (caretAfterBefore) {
        caretStart = start + before.length;
        caretEnd = caretStart;
    } else {
        caretStart = start + before.length + between.length;
        caretEnd = caretStart + selection.length;
    }
    applyMarkdownEditorReplacement(editor, start, end, replacement, caretStart, caretEnd);
}

function extendsMarkerRun(value, index, marker, direction) {
    const ch = direction < 0 ? marker[marker.length - 1] : marker[0];
    if (![...marker].every((c) => c === ch)) return false;
    const neighbor = direction < 0 ? value[index - 1] : value[index];
    return neighbor === ch;
}

export function prefixMarkdownEditorLines(editor, prefix) {
    if (!(editor instanceof HTMLElement)) return;
    editor.focus();
    const value = getMarkdownEditorValue(editor);
    const { start, end } = getMarkdownEditorSelectionSnapshot(editor);
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const foundEnd = value.indexOf('\n', end);
    const lineEnd = foundEnd === -1 ? value.length : foundEnd;
    const lines = value.slice(lineStart, lineEnd).split('\n');
    const allPrefixed = lines.length > 0 && lines.every((line) => line.startsWith(prefix));
    const nextLines = allPrefixed
        ? lines.map((line) => line.slice(prefix.length))
        : lines.map((line) => `${prefix}${line}`);
    const replacement = nextLines.join('\n');
    applyMarkdownEditorReplacement(editor, lineStart, lineEnd, replacement, lineStart, lineStart + replacement.length);
}

export function insertMarkdownEditorTemplate(editor, template) {
    if (!(editor instanceof HTMLElement)) return;
    editor.focus();
    const value = getMarkdownEditorValue(editor);
    const { start, end } = getMarkdownEditorSelectionSnapshot(editor);
    const selection = value.slice(start, end);
    const caretIndex = template.indexOf('{caret}');
    const selIndex = template.indexOf('{sel}');
    const text = template.replace('{caret}', '').replace('{sel}', selection);
    // 選択テキストを含まないテンプレートは、選択を消さず末尾へ挿入する。
    const insertStart = selIndex === -1 && end > start ? end : start;
    const selOffset = selIndex === -1 ? -1
        : selIndex - (caretIndex !== -1 && caretIndex < selIndex ? '{caret}'.length : 0);
    const caretOffset = caretIndex === -1 ? -1
        : caretIndex - (selIndex !== -1 && selIndex < caretIndex ? '{sel}'.length - selection.length : 0);
    let caretStart;
    let caretEnd;
    if (selOffset !== -1 && selection.length > 0 && (caretOffset === -1 || caretIndex + '{caret}'.length === selIndex)) {
        caretStart = insertStart + selOffset;
        caretEnd = caretStart + selection.length;
    } else if (caretOffset !== -1) {
        caretStart = insertStart + caretOffset;
        caretEnd = caretStart;
    } else if (selOffset !== -1) {
        caretStart = insertStart + selOffset;
        caretEnd = caretStart + selection.length;
    } else {
        caretStart = insertStart + text.length;
        caretEnd = caretStart;
    }
    applyMarkdownEditorReplacement(editor, insertStart, end, text, caretStart, caretEnd);
}

function splitTableRowCells(line) {
    let text = line.trim();
    if (text.startsWith('|')) text = text.slice(1);
    if (text.endsWith('|')) text = text.slice(0, -1);
    return text.split('|').map((cell) => cell.trim());
}

function isTableDelimiterLine(line) {
    const cells = splitTableRowCells(line);
    return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

// 値の中でキャレット位置を含む表ブロックの範囲を返す。
function findMarkdownTableBlock(value, start, end) {
    const lines = value.split('\n');
    const starts = [];
    let offset = 0;
    for (const line of lines) {
        starts.push(offset);
        offset += line.length + 1;
    }
    for (let i = 0; i + 1 < lines.length; i += 1) {
        if (!lines[i].includes('|') || !isTableDelimiterLine(lines[i + 1])) continue;
        let last = i + 1;
        while (
            last + 1 < lines.length
            && lines[last + 1].includes('|')
            && lines[last + 1].trim() !== ''
        ) {
            last += 1;
        }
        if (start <= starts[last] + lines[last].length && end >= starts[i]) {
            return { start: starts[i], end: starts[last] + lines[last].length };
        }
        i = last;
    }
    return null;
}

// ブロックの文字列が、状態から生成したソースと完全一致するか。
// 一致する間は再描画してもキャレット位置がずれない。
function isCanonicalTableBlock(value, block) {
    const text = value.slice(block.start, block.end);
    const lines = text.split('\n');
    if (lines.length < 2) return false;
    const delimiterCells = splitTableRowCells(lines[1]);
    // 区切り行のセル数が見出しと違う入力途中の形は、描画すると長さが変わるため対象外。
    if (delimiterCells.length !== splitTableRowCells(lines[0]).length) return false;
    const aligns = delimiterCells.map((cell) => {
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        if (left) return 'left';
        return '';
    });
    const rows = lines
        .filter((_, index) => index !== 1)
        .map((line) => splitTableRowCells(line));
    return buildTableSource({ aligns, rows }) === text;
}

// 入力中のキャレット位置で表ブロックを描画してよいか。
// 生成ソースと一致する形で、キャレットが見出し行の中にあるか、
// 本文行がまだないブロックの末尾にある場合だけを許可する。
// 区切り行や本文行の途中では、行の続きがセルの中へ吸い込まれるため描画しない。
function canRenderTableBlockAtCaret(value, block, caret) {
    if (caret.start !== caret.end) return false;
    if (!isCanonicalTableBlock(value, block)) return false;
    const lines = value.slice(block.start, block.end).split('\n');
    const headerEnd = block.start + lines[0].length;
    if (caret.start <= headerEnd) return true;
    return lines.length === 2 && caret.start === block.end;
}

function convertMarkdownEditorSelectionToTable(editor, template) {
    if (isContentEditableEditor(editor)) {
        const tableCtx = getEditorTableContext(editor);
        if (tableCtx) {
            // 表の中から表を選んだら、通常の行に戻す。
            const state = getTableBlockState(tableCtx.wrapper);
            const { segments } = getMarkdownEditorSourceSegments(editor);
            const segment = segments.find(
                (entry) => entry.table && entry.node === tableCtx.wrapper,
            );
            if (state && segment) {
                const plain = state.rows.map((cells) => cells.join(' ')).join('\n');
                applyMarkdownEditorReplacement(
                    editor,
                    segment.start,
                    segment.end,
                    plain,
                    segment.start,
                    segment.start + plain.length,
                );
            }
            return;
        }
    }
    editor.focus();
    const value = getMarkdownEditorValue(editor);
    const { start, end } = getMarkdownEditorSelectionSnapshot(editor);
    const selectionText = value.slice(start, end).replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    if (start === end || selectionText === '') {
        insertMarkdownEditorTemplate(editor, template);
        return;
    }
    const convertEnd = start + selectionText.length;
    const lines = selectionText.split('\n');
    if (lines.length >= 2 && lines[0].trim().startsWith('|') && isTableDelimiterLine(lines[1])) {
        const plain = lines
            .filter((_, index) => index !== 1)
            .map((line) => splitTableRowCells(line).join(' '))
            .join('\n');
        applyMarkdownEditorReplacement(editor, start, convertEnd, plain, start, start + plain.length);
        return;
    }
    const rows = lines.map((line) => line.trim().split(/\s+/).filter((cell) => cell !== ''));
    const columnCount = Math.max(...rows.map((row) => row.length), 1);
    const formatRow = (cells) => `| ${Array.from({ length: columnCount }, (_, i) => cells[i] || '').join(' | ')} |`;
    const delimiter = `| ${Array.from({ length: columnCount }, () => '---').join(' | ')} |`;
    const table = [formatRow(rows[0] || []), delimiter, ...rows.slice(1).map(formatRow)].join('\n');
    applyMarkdownEditorReplacement(editor, start, convertEnd, table, start, start + table.length);
}

const MARKDOWN_SYNTAX_TABS = [
    { id: 'text', icon: 'edit' },
    { id: 'effects', icon: 'stars' },
    { id: 'placement', icon: 'poll' },
    { id: 'block', icon: 'post' },
    { id: 'animation', icon: 'activity' },
    { id: 'auto', icon: 'sparkles' },
];

const AUTO_DECORATION_DIRECTIONS = [
    { id: 'readability', prompt: '本文を読みやすく装飾してください。改行と強調を使って、内容の区切りが目で追いやすいようにしてください。' },
    { id: 'attention', prompt: '本文が目を引くように装飾してください。目立つ色や大きさ、動きのある装飾を使って、最初に目が向くようにしてください。' },
    { id: 'emphasis', prompt: '本文の大事な部分を強調してください。重要な言葉や数字にだけ装飾を使い、それ以外は控えめにしてください。' },
    { id: 'soft', prompt: '本文を柔らかい雰囲気に装飾してください。穏やかな色と控えめな装飾で、優しい印象にしてください。' },
    { id: 'visibility', prompt: '本文の視認性を高めてください。文字を大きめにし、はっきりした色と太さで、離れたところからでも読めるようにしてください。' },
];

const MARKDOWN_SYNTAX_ITEMS = [
    { id: 'bold', tab: 'text', example: '**太字**', kind: 'wrap', before: '**', after: '**' },
    { id: 'italic', tab: 'text', example: '*斜体*', kind: 'wrap', before: '*', after: '*' },
    { id: 'strikethrough', tab: 'text', example: '~~取り消し線~~', kind: 'wrap', before: '~~', after: '~~' },
    { id: 'highlight', tab: 'text', example: '==ハイライト==', kind: 'wrap', before: '==', after: '==' },
    { id: 'underline', tab: 'text', example: '++下線++', kind: 'wrap', before: '++', after: '++' },
    { id: 'code', tab: 'text', example: '`コード`', kind: 'wrap', before: '`', after: '`' },
    { id: 'spoiler', tab: 'text', example: '||ネタバレ||', kind: 'wrap', before: '||', after: '||' },
    { id: 'superscript', tab: 'text', example: '^上付き^', kind: 'wrap', before: '^', after: '^' },
    { id: 'subscript', tab: 'text', example: '~下付き~', kind: 'wrap', before: '~', after: '~' },
    { id: 'color', tab: 'text', example: '[color=red]赤い文字[/color]', kind: 'wrap', before: '[color=red]', after: '[/color]' },
    { id: 'size', tab: 'text', example: '[size=1.5]大きい文字[/size]', kind: 'wrap', before: '[size=1.5]', after: '[/size]' },
    { id: 'weight', tab: 'text', example: '[weight=1.5]太い文字[/weight]', kind: 'wrap', before: '[weight=1.5]', after: '[/weight]' },
    { id: 'width', tab: 'text', example: '[width=1.5]広い文字[/width]', kind: 'wrap', before: '[width=1.5]', after: '[/width]' },
    { id: 'spacing', tab: 'text', example: '[spacing=0.2]字間の広い文字[/spacing]', kind: 'wrap', before: '[spacing=0.2]', after: '[/spacing]' },
    { id: 'leading', tab: 'text', example: '[leading=1.8]行間の広い文字[/leading]', kind: 'wrap', before: '[leading=1.8]', after: '[/leading]' },
    { id: 'font', tab: 'text', example: '[font=serif]明朝の文字[/font]', kind: 'wrap', before: '[font=serif]', after: '[/font]' },
    { id: 'ruby', tab: 'text', example: '[ruby=読み]漢字[/ruby]', kind: 'wrap', before: '[ruby=', between: ']', after: '[/ruby]', caretAfterBefore: true, previewBefore: '[ruby=よみ]' },
    { id: 'dot', tab: 'text', example: '[dot]傍点[/dot]', kind: 'wrap', before: '[dot]', after: '[/dot]' },
    { id: 'tip', tab: 'text', example: '[tip=説明]単語[/tip]', kind: 'wrap', before: '[tip=', between: ']', after: '[/tip]', caretAfterBefore: true, previewBefore: '[tip=説明]' },
    { id: 'link', tab: 'text', example: '[表示する文字](https://example.com)', kind: 'template', template: '[{sel}]({caret})' },
    { id: 'emoji', tab: 'text', example: '_neko_', kind: 'wrap', before: '_', after: '_' },
    { id: 'mention', tab: 'text', example: '@ユーザー', kind: 'template', template: '@{sel}' },
    { id: 'hashtag', tab: 'text', example: '#ハッシュタグ', kind: 'template', template: '#{sel}' },
    { id: 'outline', tab: 'effects', example: '[outline=2 red]輪郭[/outline]', kind: 'wrap', before: '[outline=2 red]', after: '[/outline]' },
    { id: 'glow', tab: 'effects', example: '[glow=orange]発光[/glow]', kind: 'wrap', before: '[glow=orange]', after: '[/glow]' },
    { id: 'shadow', tab: 'effects', example: '[shadow=gray]影[/shadow]', kind: 'wrap', before: '[shadow=gray]', after: '[/shadow]' },
    { id: 'blur', tab: 'effects', example: '[blur=2]ぼかし[/blur]', kind: 'wrap', before: '[blur=2]', after: '[/blur]' },
    { id: 'opacity', tab: 'effects', example: '[opacity=0.5]半透明[/opacity]', kind: 'wrap', before: '[opacity=0.5]', after: '[/opacity]' },
    { id: 'bg', tab: 'effects', example: '[bg=yellow]背景色[/bg]', kind: 'wrap', before: '[bg=yellow]', after: '[/bg]' },
    { id: 'grad', tab: 'effects', example: '[grad=red blue]虹色[/grad]', kind: 'wrap', before: '[grad=red blue]', after: '[/grad]' },
    { id: 'wave', tab: 'effects', example: '[wave]波線[/wave]', kind: 'wrap', before: '[wave]', after: '[/wave]' },
    { id: 'double', tab: 'effects', example: '[double]二重線[/double]', kind: 'wrap', before: '[double]', after: '[/double]' },
    { id: 'flip', tab: 'effects', example: '[flip=x]左右反転[/flip]', kind: 'wrap', before: '[flip=x]', after: '[/flip]' },
    { id: 'scale', tab: 'effects', example: '[scale=1.5]拡大[/scale]', kind: 'wrap', before: '[scale=1.5]', after: '[/scale]' },
    { id: 'skew', tab: 'effects', example: '[skew=20]傾斜[/skew]', kind: 'wrap', before: '[skew=20]', after: '[/skew]' },
    { id: 'moveX', tab: 'placement', example: '[x=1]右にずれた文字[/x]', kind: 'wrap', before: '[x=1]', after: '[/x]' },
    { id: 'moveY', tab: 'placement', example: '[y=1]上にずれた文字[/y]', kind: 'wrap', before: '[y=1]', after: '[/y]' },
    { id: 'rotate', tab: 'placement', example: '[rotate=10]傾いた文字[/rotate]', kind: 'wrap', before: '[rotate=10]', after: '[/rotate]' },
    { id: 'align', tab: 'placement', example: '[align=center]中央揃え[/align]', kind: 'wrap', before: '[align=center]', after: '[/align]' },
    { id: 'vertical', tab: 'placement', example: '[vertical]縦書き[/vertical]', kind: 'wrap', before: '[vertical]', after: '[/vertical]' },
    { id: 'frame', tab: 'placement', example: '[frame=red]枠[/frame]', kind: 'wrap', before: '[frame=red]', after: '[/frame]' },
    { id: 'indent', tab: 'placement', example: '[indent=1]字下げ[/indent]', kind: 'wrap', before: '[indent=1]', after: '[/indent]' },
    { id: 'zIndex', tab: 'placement', example: '[z=1]手前[/z]', kind: 'wrap', before: '[z=1]', after: '[/z]' },
    { id: 'kbd', tab: 'placement', example: '[[キー]]', kind: 'wrap', before: '[[', after: ']]' },
    { id: 'heading', tab: 'block', example: '# 見出し', kind: 'template', template: '# {sel}' },
    { id: 'list', tab: 'block', example: '- 箇条書き', kind: 'line', prefix: '- ' },
    { id: 'orderedList', tab: 'block', example: '1. 番号付きリスト', kind: 'line', prefix: '1. ' },
    { id: 'quote', tab: 'block', example: '> 引用', kind: 'line', prefix: '> ' },
    { id: 'table', tab: 'block', example: '| A | B |', kind: 'template', template: '| {caret} |  |\n| --- | --- |\n|  |  |' },
    { id: 'codeblock', tab: 'block', example: '```\nコード\n```', kind: 'template', template: '```\n{caret}{sel}\n```' },
    { id: 'rule', tab: 'block', example: '---', kind: 'template', template: '\n---\n' },
    { id: 'footnote', tab: 'block', example: '本文[^1]\n[^1]: 脚注', kind: 'footnote' },
    { id: 'alert', tab: 'block', example: '> [!NOTE]\n> アラート', kind: 'template', template: '\n> [!NOTE]\n> {sel}\n' },
    { id: 'math', tab: 'block', example: '[math]x^2 + y^2[/math]', kind: 'wrap', before: '[math]', after: '[/math]' },
    { id: 'draw', tab: 'block', example: '[draw]\nrect 10 10 100 60\n[/draw]', kind: 'wrap', before: '[draw]\n', after: '\n[/draw]' },
    { id: 'objectDef', tab: 'animation', example: '[object=obj1]対象[/object]', kind: 'wrap', before: '[object=obj1]', after: '[/object]' },
    { id: 'objectRef', tab: 'animation', example: '[object=obj1 /]', kind: 'template', template: '[object=obj1 /]{caret}' },
    { id: 'animate', tab: 'animation', example: '[animate=obj1][x=1][/animate]', kind: 'template', template: '[animate=obj1 duration=500]{caret}[/animate]' },
    { id: 'hide', tab: 'animation', example: '[hide]非表示[/hide]', kind: 'wrap', before: '[hide]', after: '[/hide]' },
    { id: 'reveal', tab: 'animation', example: '[reveal=0.5]途中まで[/reveal]', kind: 'wrap', before: '[reveal=0.5]', after: '[/reveal]' },
    { id: 'blink', tab: 'animation', example: '[blink=1]点滅[/blink]', kind: 'wrap', before: '[blink=1]', after: '[/blink]' },
    { id: 'origin', tab: 'animation', example: '[origin=center]基点[/origin]', kind: 'wrap', before: '[origin=center]', after: '[/origin]' },
];

export function applyMarkdownSyntax(editor, syntaxId) {
    const item = MARKDOWN_SYNTAX_ITEMS.find((entry) => entry.id === syntaxId);
    if (!item || !(editor instanceof HTMLElement)) return;
    if (item.kind === 'wrap') {
        wrapMarkdownEditorSelection(editor, item.before, item.after, {
            between: item.between || '',
            caretAfterBefore: Boolean(item.caretAfterBefore),
        });
        return;
    }
    if (item.kind === 'line') {
        prefixMarkdownEditorLines(editor, item.prefix);
        return;
    }
    if (item.id === 'table') {
        convertMarkdownEditorSelectionToTable(editor, item.template);
        return;
    }
    if (item.kind === 'footnote') {
        insertMarkdownEditorFootnote(editor);
        return;
    }
    insertMarkdownEditorTemplate(editor, item.template);
}

// 脚注は参照をキャレット位置へ入れ、定義行を末尾へ足して定義側へキャレットを移す。
function insertMarkdownEditorFootnote(editor) {
    if (!(editor instanceof HTMLElement)) return;
    editor.focus();
    const value = getMarkdownEditorValue(editor);
    const { start, end } = getMarkdownEditorSelectionSnapshot(editor);
    const used = new Set([...value.matchAll(/\[\^([A-Za-z0-9_-]{1,32})\]/g)].map((entry) => entry[1]));
    let label = 1;
    while (used.has(String(label))) label += 1;
    const reference = `[^${label}]`;
    const definitionPrefix = `${value.length === 0 || value.endsWith('\n') ? '' : '\n'}\n[^${label}]: `;
    const nextValue = value.slice(0, end) + reference + value.slice(end) + definitionPrefix;
    const caret = nextValue.length;
    applyMarkdownEditorReplacement(editor, 0, value.length, nextValue, caret, caret);
}

let markdownSyntaxPanel = null;
let markdownSyntaxPanelEditor = null;
let markdownSyntaxPanelSelection = null;
let markdownSyntaxPanelAnchor = null;
let markdownSyntaxPanelPoint = null;
let markdownSyntaxPanelViewportWidth = null;
let markdownSyntaxPanelKeyboardScroll = false;
let markdownSyntaxPanelTab = 'text';

function getMarkdownSyntaxItemLabel(item) {
    return t(`editor.syntax_desc_${item.id}`);
}

function setMarkdownSyntaxPanelTab(panel, tabId) {
    markdownSyntaxPanelTab = tabId;
    panel.querySelectorAll('.markdown-syntax-tab').forEach((tab) => {
        const active = tab.dataset.tab === tabId;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
    });
    panel.querySelectorAll('.markdown-syntax-list').forEach((list) => {
        list.hidden = list.dataset.tab !== tabId;
    });
}

// プレビューは表示だけを差し替える。ソースと下書きには触れない。
let markdownSyntaxPreview = null;
let markdownSyntaxPreviewLongPressTimer = null;
let markdownSyntaxPreviewSuppressClick = false;

function computeMarkdownSyntaxPreview(source, start, end, item) {
    if (item.kind === 'wrap') {
        const selection = source.slice(start, end);
        const before = item.previewBefore || item.before;
        const between = item.previewBefore ? '' : (item.between || '');
        if (
            start !== end
            && !between
            && !item.previewBefore
            && selection.startsWith(item.before)
            && selection.endsWith(item.after)
            && selection.length >= item.before.length + item.after.length
        ) {
            const inner = selection.slice(item.before.length, selection.length - item.after.length);
            return { source: source.slice(0, start) + inner + source.slice(end), selStart: start, selEnd: start + inner.length };
        }
        if (
            start !== end
            && !between
            && !item.previewBefore
            && start >= item.before.length
            && source.slice(start - item.before.length, start) === item.before
            && source.slice(end, end + item.after.length) === item.after
            && !extendsMarkerRun(source, start - item.before.length, item.before, -1)
            && !extendsMarkerRun(source, end + item.after.length, item.after, 1)
        ) {
            const innerStart = start - item.before.length;
            return {
                source: source.slice(0, innerStart) + selection + source.slice(end + item.after.length),
                selStart: innerStart,
                selEnd: innerStart + selection.length,
            };
        }
        const nextSource = source.slice(0, start) + before + between + selection + item.after + source.slice(end);
        const selStart = start + before.length + between.length;
        return { source: nextSource, selStart, selEnd: selStart + selection.length };
    }
    if (item.kind === 'line') {
        const lineStart = source.lastIndexOf('\n', start - 1) + 1;
        const foundEnd = source.indexOf('\n', end);
        const lineEnd = foundEnd === -1 ? source.length : foundEnd;
        const lines = source.slice(lineStart, lineEnd).split('\n');
        const allPrefixed = lines.length > 0 && lines.every((line) => line.startsWith(item.prefix));
        const replacement = allPrefixed
            ? lines.map((line) => line.slice(item.prefix.length)).join('\n')
            : lines.map((line) => `${item.prefix}${line}`).join('\n');
        return {
            source: source.slice(0, lineStart) + replacement + source.slice(lineEnd),
            selStart: lineStart,
            selEnd: lineStart + replacement.length,
        };
    }
    return null;
}

function renderMarkdownSyntaxPreview(editor, source, selStart, selEnd) {
    editor.innerHTML = source
        ? renderNyarkDown(source, new Map(), {
              allowMarkdown: true,
              editorSyntax: true,
              allowContentDecorations: true,
              codeBlockChrome: false,
              renderAttachment: getMarkdownEditorRenderAttachment(editor, true),
          })
        : '';
    if (!source) editor.replaceChildren();
    editor.classList.toggle('is-logically-empty', !source);
    editor.querySelectorAll('ruby rt, ruby rp, .markdown-tip-bubble, .nyarkdown-tip-bubble').forEach((rubyAnnotation) => {
        rubyAnnotation.contentEditable = 'false';
        rubyAnnotation.setAttribute('aria-hidden', 'true');
    });
    setContentEditableSelection(editor, selStart, selEnd);
}

function endMarkdownSyntaxPreview() {
    if (markdownSyntaxPreviewLongPressTimer !== null) {
        clearTimeout(markdownSyntaxPreviewLongPressTimer);
        markdownSyntaxPreviewLongPressTimer = null;
    }
    const preview = markdownSyntaxPreview;
    if (!preview) return;
    markdownSyntaxPreview = null;
    preview.editor.removeEventListener('beforeinput', endMarkdownSyntaxPreview, true);
    preview.editor.removeEventListener('keydown', endMarkdownSyntaxPreview, true);
    const { editor, source, selection } = preview;
    if (!editor.isConnected) return;
    editor.textContent = source;
    renderDirectContentEditor(editor, selection);
}

function startMarkdownSyntaxPreview(item) {
    const editor = markdownSyntaxPanelEditor;
    const selection = markdownSyntaxPanelSelection;
    if (!editor || !selection) return false;
    if (!isContentEditableEditor(editor)) return false;
    if (editor._markdownPreviewEnabled) return false;
    if (editor._nyaitterImeComposition?.active) return false;
    if (item.kind !== 'wrap' && item.kind !== 'line') return false;
    if (markdownSyntaxPreview?.itemId === item.id) return true;
    endMarkdownSyntaxPreview();
    const source = getMarkdownEditorValue(editor);
    const computed = computeMarkdownSyntaxPreview(source, selection.start, selection.end, item);
    if (!computed || computed.source === source) return false;
    markdownSyntaxPreview = { editor, source, selection, itemId: item.id };
    editor.addEventListener('beforeinput', endMarkdownSyntaxPreview, true);
    editor.addEventListener('keydown', endMarkdownSyntaxPreview, true);
    renderMarkdownSyntaxPreview(editor, computed.source, computed.selStart, computed.selEnd);
    return true;
}

function buildAutoDecorationsList() {
    return MARKDOWN_SYNTAX_ITEMS.map((item) => ({ name: item.id, format: item.example }));
}

// 返ってきた本文から、解決できない括弧コードを取り除く。コードの中は触らない。
function stripUnknownBracketCodes(text) {
    const stripSegment = (segment) => segment
        .split(/(`[^`\n]{1,500}`)/g)
        .map((part, index) => {
            if (index % 2 === 1) return part;
            return part.replace(/\[(?:\/([a-z]{1,9})|([a-z]{1,9})(?:=[^\]\r\n]{1,64})?(?:\s*\/)?)\](?!\()/gi, (match, closeName, openName) => {
                const name = closeName || openName;
                if (!name) return match;
                return resolveBracketTagName(name) || resolveStandaloneTagName(name) ? match : '';
            });
        })
        .join('');
    return String(text || '')
        .split(/(```[\s\S]*?(?:```|$))/g)
        .map((part, index) => (index % 2 === 1 ? part : stripSegment(part)))
        .join('');
}

const autoDecorateUndoBound = new WeakSet();

function registerAutoDecorateUndo(editor, before, after) {
    editor._autoDecorateUndo = { before, after };
    if (autoDecorateUndoBound.has(editor)) return;
    autoDecorateUndoBound.add(editor);
    editor.addEventListener('keydown', (event) => {
        const snapshot = editor._autoDecorateUndo;
        if (!snapshot || !(event.ctrlKey || event.metaKey)) return;
        const key = String(event.key || '').toLowerCase();
        const current = getMarkdownEditorValue(editor);
        if (key === 'z' && !event.shiftKey && current === snapshot.after) {
            event.preventDefault();
            applyMarkdownEditorReplacement(editor, 0, current.length, snapshot.before, snapshot.before.length, snapshot.before.length);
        } else if (((key === 'z' && event.shiftKey) || key === 'y') && current === snapshot.before) {
            event.preventDefault();
            applyMarkdownEditorReplacement(editor, 0, current.length, snapshot.after, snapshot.after.length, snapshot.after.length);
        }
    });
    editor.addEventListener('input', () => {
        const snapshot = editor._autoDecorateUndo;
        if (!snapshot) return;
        const current = getMarkdownEditorValue(editor);
        if (current !== snapshot.before && current !== snapshot.after) delete editor._autoDecorateUndo;
    });
}

let autoDecorating = false;

async function applyAutoDecoration(editor, directionId) {
    if (autoDecorating) return;
    const direction = AUTO_DECORATION_DIRECTIONS.find((entry) => entry.id === directionId);
    if (!direction) return;
    if (editor._markdownPreviewEnabled) toggleMarkdownEditorPreview(editor);
    if (editor._markdownEditPreviewEnabled) toggleMarkdownEditorEditPreview(editor);
    const source = getMarkdownEditorValue(editor);
    if (!source.trim()) {
        hideMarkdownSyntaxPanel();
        return;
    }
    const panel = markdownSyntaxPanel;
    const status = panel?.querySelector('.markdown-auto-status');
    autoDecorating = true;
    panel?.classList.add('is-auto-applying');
    if (status) status.hidden = false;
    try {
        const client = globalThis.NyaitterClientInstance;
        if (!client?.decorations) throw new Error('unavailable');
        const result = await client.decorations.decorate({
            text: source,
            direction: direction.prompt,
            decorations: buildAutoDecorationsList(),
        });
        const decorated = stripUnknownBracketCodes(String(result?.text || ''));
        if (!decorated.trim()) throw new Error('empty');
        if (decorated === source) throw new Error('unchanged');
        hideMarkdownSyntaxPanel();
        applyMarkdownEditorReplacement(editor, 0, source.length, decorated, decorated.length, decorated.length);
        registerAutoDecorateUndo(editor, source, decorated);
        editor.focus();
    } catch (_) {
        showToast(t('editor.auto_failed'));
    } finally {
        autoDecorating = false;
        panel?.classList.remove('is-auto-applying');
        if (status) status.hidden = true;
    }
}

function ensureMarkdownSyntaxPanel() {
    if (markdownSyntaxPanel) return markdownSyntaxPanel;
    const panel = document.createElement('div');
    panel.className = 'markdown-syntax-panel';
    panel.hidden = true;
    const tabs = document.createElement('div');
    tabs.className = 'markdown-syntax-tabs';
    tabs.setAttribute('role', 'tablist');
    for (const tab of MARKDOWN_SYNTAX_TABS) {
        const tabButton = document.createElement('button');
        tabButton.type = 'button';
        tabButton.className = 'markdown-syntax-tab';
        tabButton.dataset.tab = tab.id;
        tabButton.setAttribute('role', 'tab');
        tabButton.setAttribute('aria-label', t(`editor.syntax_tab_${tab.id}`));
        tabButton.innerHTML = ICONS[tab.icon] || '';
        tabs.appendChild(tabButton);
    }
    panel.appendChild(tabs);
    for (const tab of MARKDOWN_SYNTAX_TABS) {
        const list = document.createElement('div');
        list.className = 'markdown-syntax-list';
        list.dataset.tab = tab.id;
        for (const item of MARKDOWN_SYNTAX_ITEMS.filter((entry) => entry.tab === tab.id)) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'markdown-syntax-item';
            button.dataset.syntax = item.id;
            const example = document.createElement('code');
            example.className = 'markdown-syntax-example';
            example.textContent = item.example;
            const description = document.createElement('span');
            description.className = 'markdown-syntax-description';
            description.textContent = getMarkdownSyntaxItemLabel(item);
            button.appendChild(example);
            button.appendChild(description);
            list.appendChild(button);
        }
        panel.appendChild(list);
    }
    const autoList = panel.querySelector('.markdown-syntax-list[data-tab="auto"]');
    if (autoList) {
        for (const direction of AUTO_DECORATION_DIRECTIONS) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'markdown-auto-item';
            button.dataset.autoDirection = direction.id;
            const name = document.createElement('span');
            name.className = 'markdown-auto-name';
            name.textContent = t(`editor.auto_${direction.id}`);
            const description = document.createElement('span');
            description.className = 'markdown-auto-description';
            description.textContent = t(`editor.auto_desc_${direction.id}`);
            button.appendChild(name);
            button.appendChild(description);
            autoList.appendChild(button);
        }
        const status = document.createElement('div');
        status.className = 'markdown-auto-status';
        status.hidden = true;
        status.textContent = t('editor.auto_applying');
        autoList.appendChild(status);
    }
    setMarkdownSyntaxPanelTab(panel, markdownSyntaxPanelTab);
    panel.addEventListener('mousedown', (event) => event.preventDefault());
    panel.addEventListener('click', (event) => {
        const tabButton = event.target.closest('.markdown-syntax-tab');
        if (tabButton) {
            endMarkdownSyntaxPreview();
            setMarkdownSyntaxPanelTab(panel, tabButton.dataset.tab);
            return;
        }
        const autoButton = event.target.closest('[data-auto-direction]');
        if (autoButton) {
            if (markdownSyntaxPanelEditor) void applyAutoDecoration(markdownSyntaxPanelEditor, autoButton.dataset.autoDirection);
            return;
        }
        const button = event.target.closest('button');
        if (!button || !markdownSyntaxPanelEditor) return;
        if (markdownSyntaxPreviewSuppressClick) {
            markdownSyntaxPreviewSuppressClick = false;
            return;
        }
        const editor = markdownSyntaxPanelEditor;
        const selection = markdownSyntaxPanelSelection;
        const syntaxId = button.dataset.syntax;
        endMarkdownSyntaxPreview();
        hideMarkdownSyntaxPanel();
        restoreMarkdownEditorSelection(editor, selection);
        applyMarkdownSyntax(editor, syntaxId);
    });
    panel.addEventListener('pointerover', (event) => {
        if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
        const button = event.target.closest('.markdown-syntax-item');
        if (!button) return;
        const item = MARKDOWN_SYNTAX_ITEMS.find((entry) => entry.id === button.dataset.syntax);
        if (item) startMarkdownSyntaxPreview(item);
    });
    panel.addEventListener('pointerout', (event) => {
        if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
        if (!event.target.closest('.markdown-syntax-item')) return;
        if (event.relatedTarget && event.target.closest('.markdown-syntax-item') === event.relatedTarget.closest('.markdown-syntax-item')) return;
        endMarkdownSyntaxPreview();
    });
    panel.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'touch') return;
        // タッチでパネルへフォーカスを移すと、エディタの選択が消えキーボードも閉じてしまう。
        event.preventDefault();
        const button = event.target.closest('.markdown-syntax-item');
        if (!button) return;
        const item = MARKDOWN_SYNTAX_ITEMS.find((entry) => entry.id === button.dataset.syntax);
        if (!item) return;
        if (markdownSyntaxPreviewLongPressTimer !== null) clearTimeout(markdownSyntaxPreviewLongPressTimer);
        markdownSyntaxPreviewLongPressTimer = setTimeout(() => {
            markdownSyntaxPreviewLongPressTimer = null;
            if (startMarkdownSyntaxPreview(item)) markdownSyntaxPreviewSuppressClick = true;
        }, 380);
    });
    const endTouchPreview = (event) => {
        if (event.pointerType !== 'touch') return;
        if (markdownSyntaxPreviewLongPressTimer !== null) {
            clearTimeout(markdownSyntaxPreviewLongPressTimer);
            markdownSyntaxPreviewLongPressTimer = null;
        }
        if (markdownSyntaxPreview) endMarkdownSyntaxPreview();
    };
    panel.addEventListener('pointerup', endTouchPreview);
    panel.addEventListener('pointercancel', endTouchPreview);
    panel.addEventListener('contextmenu', (event) => event.preventDefault());
    document.body.appendChild(panel);
    markdownSyntaxPanel = panel;
    return panel;
}

function restoreMarkdownEditorSelection(editor, selection) {
    if (!(editor instanceof HTMLElement) || !selection) return;
    editor.focus();
    if (isContentEditableEditor(editor)) {
        setContentEditableSelection(editor, selection.start, selection.end);
    } else if (editor instanceof HTMLTextAreaElement) {
        editor.setSelectionRange(selection.start, selection.end);
    }
}

// パネルを出す基準の矩形。ボタンを押したポインタの位置、取れなければボタン。
function getMarkdownSyntaxPanelTargetRect() {
    const point = markdownSyntaxPanelPoint;
    if (point) {
        return { left: point.x, top: point.y, right: point.x, bottom: point.y, width: 0, height: 0 };
    }
    return markdownSyntaxPanelAnchor?.getBoundingClientRect() || null;
}

function positionMarkdownSyntaxPanel() {
    if (!markdownSyntaxPanel || !markdownSyntaxPanelAnchor) return;
    const targetRect = getMarkdownSyntaxPanelTargetRect();
    if (!targetRect) return;
    const zoom = getPageZoom();
    const panelWidth = Math.min(320, window.innerWidth - 16);
    markdownSyntaxPanel.style.width = `${panelWidth}px`;
    // パネルの寸法はレイアウト上の値で返るため、画面上の実寸へ直してから
    // ポインタの座標（画面上の値）と突き合わせる。
    const panelDisplayWidth = panelWidth * zoom;
    const panelDisplayHeight = markdownSyntaxPanel.offsetHeight * zoom;
    const left = Math.max(8, Math.min(targetRect.left, window.innerWidth - panelDisplayWidth - 8));
    let top = targetRect.bottom + 8;
    if (top + panelDisplayHeight > window.innerHeight - 8) {
        top = Math.max(8, targetRect.top - panelDisplayHeight - 8);
    }
    markdownSyntaxPanel.style.left = `${left / zoom}px`;
    markdownSyntaxPanel.style.top = `${top / zoom}px`;
}

function hideMarkdownSyntaxPanel() {
    endMarkdownSyntaxPreview();
    if (markdownSyntaxPanel) markdownSyntaxPanel.hidden = true;
    markdownSyntaxPanelEditor = null;
    markdownSyntaxPanelSelection = null;
    markdownSyntaxPanelAnchor = null;
    markdownSyntaxPanelPoint = null;
    markdownSyntaxPanelViewportWidth = null;
    markdownSyntaxPanelKeyboardScroll = false;
}

function toggleMarkdownSyntaxPanel(editor, anchor, event = null) {
    const panel = ensureMarkdownSyntaxPanel();
    if (!panel.hidden && markdownSyntaxPanelEditor === editor) {
        hideMarkdownSyntaxPanel();
        return;
    }
    markdownSyntaxPanelEditor = editor;
    markdownSyntaxPanelSelection = getMarkdownEditorSelectionSnapshot(editor);
    markdownSyntaxPanelAnchor = anchor;
    // キーボードで開いた場合は座標が (0, 0) になるため、そのときはボタン基準に倒す。
    markdownSyntaxPanelPoint = event && (event.clientX !== 0 || event.clientY !== 0)
        ? { x: event.clientX, y: event.clientY }
        : null;
    markdownSyntaxPanelViewportWidth = window.innerWidth;
    markdownSyntaxPanelKeyboardScroll = false;
    panel.hidden = false;
    positionMarkdownSyntaxPanel();
}

function hideMarkdownSyntaxPanelOnResize() {
    if (!markdownSyntaxPanel || markdownSyntaxPanel.hidden) return;
    // ソフトウェアキーボードの表示・非表示では幅が変わらず高さだけが変わる。
    // そのリサイズでは閉じず、アンカーへ追従させる。
    const keyboardResize = markdownSyntaxPanelEditor
        && document.activeElement === markdownSyntaxPanelEditor
        && window.innerWidth === markdownSyntaxPanelViewportWidth;
    if (keyboardResize) {
        markdownSyntaxPanelKeyboardScroll = true;
        positionMarkdownSyntaxPanel();
        return;
    }
    hideMarkdownSyntaxPanel();
}

function hideMarkdownSyntaxPanelOnScroll(event) {
    if (markdownSyntaxPanel && !markdownSyntaxPanel.hidden) {
        if (markdownSyntaxPanel.contains(event.target)) return;
        if (markdownSyntaxPanelKeyboardScroll) {
            markdownSyntaxPanelKeyboardScroll = false;
            positionMarkdownSyntaxPanel();
            return;
        }
        hideMarkdownSyntaxPanel();
    }
}

let markdownTableControls = null;
let markdownTableControlsContext = null;
let markdownTableControlsPoint = null;

function ensureMarkdownTableControls() {
    if (markdownTableControls) return markdownTableControls;
    const bar = document.createElement('div');
    bar.className = 'markdown-table-controls';
    bar.hidden = true;
    const actions = [
        ['addRow', 'editor.table_add_row'],
        ['addColumn', 'editor.table_add_column'],
        ['removeRow', 'editor.table_remove_row'],
        ['removeColumn', 'editor.table_remove_column'],
    ];
    for (const [action, key] of actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'markdown-table-controls-button';
        button.dataset.tableAction = action;
        button.textContent = t(key);
        bar.appendChild(button);
    }
    bar.addEventListener('mousedown', (event) => event.preventDefault());
    bar.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-table-action]');
        if (!button || button.disabled || !markdownTableControlsContext) return;
        applyMarkdownTableAction(markdownTableControlsContext, button.dataset.tableAction);
    });
    document.body.appendChild(bar);
    markdownTableControls = bar;
    return bar;
}

// 操作バーは右クリックか長押しのときだけ、押した場所の近くへ出す。
function showMarkdownTableControls(editor, ctx, x, y) {
    const bar = ensureMarkdownTableControls();
    markdownTableControlsContext = { editor, ...ctx };
    markdownTableControlsPoint = { x, y };
    const { headerCells } = getRenderedTableParts(ctx.table);
    bar.querySelector('[data-table-action="removeRow"]').disabled = ctx.row === 0;
    bar.querySelector('[data-table-action="removeColumn"]').disabled = headerCells.length <= 1;
    bar.hidden = false;
    positionMarkdownTableControls();
}

function hideMarkdownTableControls() {
    if (markdownTableControls) markdownTableControls.hidden = true;
    markdownTableControlsContext = null;
    markdownTableControlsPoint = null;
}

function handleMarkdownTableControlsSelectionChange() {
    if (!markdownTableControls || markdownTableControls.hidden || !markdownTableControlsContext) return;
    const ctx = getEditorTableContext(markdownTableControlsContext.editor);
    if (!ctx || ctx.wrapper !== markdownTableControlsContext.wrapper) {
        hideMarkdownTableControls();
    }
}

function positionMarkdownTableControls() {
    if (!markdownTableControls || markdownTableControls.hidden) return;
    const context = markdownTableControlsContext;
    if (!context?.wrapper?.isConnected) {
        hideMarkdownTableControls();
        return;
    }
    const barWidth = markdownTableControls.offsetWidth || 0;
    const barHeight = markdownTableControls.offsetHeight || 36;
    let left;
    let top;
    if (markdownTableControlsPoint) {
        left = markdownTableControlsPoint.x - 12;
        top = markdownTableControlsPoint.y - barHeight - 10;
        if (top < 8) top = markdownTableControlsPoint.y + 18;
    } else {
        const rect = context.wrapper.getBoundingClientRect();
        top = rect.top - barHeight - 6;
        if (top < 8) top = rect.bottom + 6;
        left = rect.left;
    }
    left = Math.max(8, Math.min(left, window.innerWidth - barWidth - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - barHeight - 8));
    markdownTableControls.style.left = `${left}px`;
    markdownTableControls.style.top = `${top}px`;
}

function applyMarkdownTableAction(context, action) {
    const { editor, table, row, col } = context;
    const { headerCells, bodyRows } = getRenderedTableParts(table);
    let caretCell = null;
    if (action === 'addRow') {
        const tr = appendTableRowAfter(table, row);
        if (tr) caretCell = tr.cells[0];
    } else if (action === 'addColumn') {
        headerCells[col].after(document.createElement('th'));
        bodyRows.forEach((cells) => {
            const td = document.createElement('td');
            if (cells[col]) cells[col].after(td);
            else if (cells.length > 0) cells[cells.length - 1].after(td);
        });
    } else if (action === 'removeRow') {
        if (row === 0) return;
        const tr = table.tBodies[0]?.rows[row - 1];
        if (!tr) return;
        tr.remove();
        const rowsNow = getTableCellsInOrder(table);
        const targetRow = rowsNow[Math.min(row, rowsNow.length - 1)];
        caretCell = targetRow?.[Math.min(col, targetRow.length - 1)] || null;
    } else if (action === 'removeColumn') {
        if (headerCells.length <= 1) return;
        headerCells[col].remove();
        bodyRows.forEach((cells) => cells[col]?.remove());
        const targetRow = getTableCellsInOrder(table)[row];
        caretCell = targetRow?.[Math.min(col, targetRow.length - 1)] || null;
    } else {
        return;
    }
    if (caretCell) setTableCellCaret(caretCell, 0);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    autoResizeMarkdownEditor(editor);
    hideMarkdownTableControls();
}

let tableGesture = null;

function findTableEdgeZone(editor, x, y) {
    for (const wrapper of editor.querySelectorAll('.markdown-table-wrapper')) {
        const rect = wrapper.getBoundingClientRect();
        if (x < rect.left - 2 || x > rect.right + 6 || y < rect.top - 2 || y > rect.bottom + 6) continue;
        const nearBottom = y >= rect.bottom - 7;
        const nearRight = x >= rect.right - 7;
        if (nearBottom && nearRight) return { wrapper, axis: 'corner' };
        if (nearBottom) return { wrapper, axis: 'rows' };
        if (nearRight) return { wrapper, axis: 'cols' };
        return null;
    }
    return null;
}

function findTableCellAtPoint(table, x, y) {
    const cells = getTableCellsInOrder(table).flat();
    return cells.find((cell) => {
        const rect = cell.getBoundingClientRect();
        return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    }) || cells[0] || null;
}

function handleTableContextMenu(editor, event) {
    if (!editor.isContentEditable || editor._markdownPreviewEnabled) return;
    const element = event.target instanceof Element ? event.target : event.target?.parentElement;
    const wrapper = element?.closest('.markdown-table-wrapper');
    if (!wrapper || !editor.contains(wrapper)) return;
    const table = wrapper.tagName === 'TABLE' ? wrapper : wrapper.querySelector('table');
    if (!table) return;
    event.preventDefault();
    const cell = element.closest('td, th') || findTableCellAtPoint(table, event.clientX, event.clientY);
    if (!cell) return;
    const ctx = locateTableCellContext(wrapper, table, cell);
    if (!ctx) return;
    cancelTableGesture();
    editor.focus();
    setTableCellCaret(cell, 0);
    showMarkdownTableControls(editor, ctx, event.clientX, event.clientY);
}

function handleTablePointerDown(editor, event) {
    if (tableGesture) return;
    if (event.button !== undefined && event.button !== 0) return;
    if (!editor.isContentEditable || editor._markdownPreviewEnabled) return;
    const element = event.target instanceof Element ? event.target : event.target?.parentElement;
    const wrapper = element?.closest('.markdown-table-wrapper');
    if (!wrapper || !editor.contains(wrapper)) return;
    const table = wrapper.tagName === 'TABLE' ? wrapper : wrapper.querySelector('table');
    if (!table) return;
    const cell = element.closest('td, th');
    const zone = findTableEdgeZone(editor, event.clientX, event.clientY);
    tableGesture = {
        editor,
        wrapper,
        table,
        cell: cell || null,
        ctx: cell ? locateTableCellContext(wrapper, table, cell) : null,
        startX: event.clientX,
        startY: event.clientY,
        zoneAxis: zone && zone.wrapper === wrapper ? zone.axis : null,
        engaged: null,
        longPressed: false,
        pointerId: event.pointerId,
        timer: null,
        delta: 0,
    };
    tableGesture.timer = window.setTimeout(() => {
        if (!tableGesture || tableGesture.engaged) return;
        tableGesture.longPressed = true;
        const g = tableGesture;
        const ctx = g.ctx || (() => {
            const first = getTableCellsInOrder(g.table)[0]?.[0];
            return first ? locateTableCellContext(g.wrapper, g.table, first) : null;
        })();
        if (!ctx) return;
        setTableCellCaret(ctx.cell, 0);
        showMarkdownTableControls(g.editor, ctx, g.startX, g.startY);
    }, 500);
    window.addEventListener('pointermove', handleTablePointerMove, true);
    window.addEventListener('pointerup', handleTablePointerUp, true);
    window.addEventListener('pointercancel', handleTablePointerUp, true);
}

function handleTablePointerMove(event) {
    const g = tableGesture;
    if (!g) return;
    if (event.pointerId !== undefined && g.pointerId !== undefined && event.pointerId !== g.pointerId) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (!g.engaged) {
        if (g.longPressed) return;
        const adx = Math.abs(dx);
        const ady = Math.abs(dy);
        if (Math.max(adx, ady) <= 6) return;
        window.clearTimeout(g.timer);
        if (g.zoneAxis === 'rows' || (g.zoneAxis === 'corner' && ady >= adx)) {
            engageTableEdgeDrag(g, 'rows');
        } else if (g.zoneAxis === 'cols' || (g.zoneAxis === 'corner' && adx > ady)) {
            engageTableEdgeDrag(g, 'cols');
        } else if (g.cell?.tagName === 'TH' && adx > ady) {
            engageTableColumnDrag(g);
        } else {
            // セルの中での通常のドラッグはブラウザの範囲選択に任せる。
            endTableGesture();
            return;
        }
        if (g.cell) setTableCellCaret(g.cell, 0);
    }
    event.preventDefault();
    if (g.engaged === 'rows' || g.engaged === 'cols') updateTableEdgeDrag(g, event);
    else if (g.engaged === 'column') updateTableColumnDrag(g, event);
}

function handleTablePointerUp(event) {
    const g = tableGesture;
    if (!g) return;
    if (event.pointerId !== undefined && g.pointerId !== undefined && event.pointerId !== g.pointerId) return;
    const commit = event.type !== 'pointercancel' && g.engaged;
    const engaged = g.engaged;
    if (commit && (engaged === 'rows' || engaged === 'cols')) commitTableEdgeDrag(g);
    else if (commit && engaged === 'column') commitTableColumnDrag(g);
    endTableGesture();
}

function cancelTableGesture() {
    endTableGesture();
}

function endTableGesture() {
    if (!tableGesture) return;
    const g = tableGesture;
    tableGesture = null;
    window.clearTimeout(g.timer);
    window.removeEventListener('pointermove', handleTablePointerMove, true);
    window.removeEventListener('pointerup', handleTablePointerUp, true);
    window.removeEventListener('pointercancel', handleTablePointerUp, true);
    if (g.feedback) {
        g.feedback.line.remove();
        g.feedback.shade.remove();
        g.feedback.chip.remove();
    }
    if (g.insertLine) g.insertLine.remove();
    if (g.columnCells) g.columnCells.forEach((cell) => cell.classList.remove('is-drag-source'));
    document.body.classList.remove('is-table-dragging', 'table-drag-rows', 'table-drag-cols');
}

function engageTableEdgeDrag(g, axis) {
    g.engaged = axis;
    const { headerCells, bodyRows } = getRenderedTableParts(g.table);
    g.tableRect = g.table.getBoundingClientRect();
    g.colCount = headerCells.length;
    g.bodyRowCount = bodyRows.length;
    g.unit = axis === 'rows'
        ? g.tableRect.height / Math.max(1, 1 + bodyRows.length)
        : g.tableRect.width / Math.max(1, headerCells.length);
    g.delta = 0;
    document.body.classList.add('is-table-dragging', axis === 'rows' ? 'table-drag-rows' : 'table-drag-cols');
}

function ensureTableDragFeedback(g) {
    if (g.feedback) return g.feedback;
    const line = document.createElement('div');
    line.className = 'markdown-table-drag-line';
    const shade = document.createElement('div');
    shade.className = 'markdown-table-drag-shade';
    const chip = document.createElement('div');
    chip.className = 'markdown-table-drag-chip';
    document.body.append(line, shade, chip);
    g.feedback = { line, shade, chip };
    return g.feedback;
}

function updateTableEdgeDrag(g, event) {
    const { line, shade, chip } = ensureTableDragFeedback(g);
    const rect = g.tableRect;
    // rect とポインタの座標は表示px、style へ書く座標はレイアウトpxなので zoom で割る。
    const zoom = getPageZoom();
    if (g.engaged === 'rows') {
        const delta = Math.max(-g.bodyRowCount, Math.round((event.clientY - g.startY) / g.unit));
        g.delta = delta;
        const edge = rect.bottom + delta * g.unit;
        line.style.cssText = `display:block;left:${rect.left / zoom}px;top:${(edge - 1) / zoom}px;width:${rect.width / zoom}px;height:${2 / zoom}px;`;
        const from = Math.min(rect.bottom, edge);
        const to = Math.max(rect.bottom, edge);
        shade.style.cssText = to - from > 1
            ? `display:block;left:${rect.left / zoom}px;top:${from / zoom}px;width:${rect.width / zoom}px;height:${(to - from) / zoom}px;`
            : 'display:none;';
        chip.style.cssText = `display:block;left:${Math.min(event.clientX + 14, window.innerWidth - 64) / zoom}px;top:${(edge + 8) / zoom}px;`;
        chip.textContent = `${delta > 0 ? '+' : ''}${delta} 行`;
    } else {
        const delta = Math.max(1 - g.colCount, Math.round((event.clientX - g.startX) / g.unit));
        g.delta = delta;
        const edge = rect.right + delta * g.unit;
        line.style.cssText = `display:block;left:${(edge - 1) / zoom}px;top:${rect.top / zoom}px;width:${2 / zoom}px;height:${rect.height / zoom}px;`;
        const from = Math.min(rect.right, edge);
        const to = Math.max(rect.right, edge);
        shade.style.cssText = to - from > 1
            ? `display:block;left:${from / zoom}px;top:${rect.top / zoom}px;width:${(to - from) / zoom}px;height:${rect.height / zoom}px;`
            : 'display:none;';
        chip.style.cssText = `display:block;left:${(edge + 8) / zoom}px;top:${Math.min(event.clientY + 14, window.innerHeight - 40) / zoom}px;`;
        chip.textContent = `${delta > 0 ? '+' : ''}${delta} 列`;
    }
}

function appendTableColumn(table) {
    const { headerCells, bodyRows } = getRenderedTableParts(table);
    const headRow = headerCells[0]?.parentElement;
    if (headRow) headRow.appendChild(document.createElement('th'));
    bodyRows.forEach((cells) => {
        const tr = cells[0]?.parentElement;
        if (tr) tr.appendChild(document.createElement('td'));
    });
}

function removeLastTableColumn(table) {
    const { headerCells, bodyRows } = getRenderedTableParts(table);
    if (headerCells.length <= 1) return;
    headerCells[headerCells.length - 1].remove();
    bodyRows.forEach((cells) => cells[cells.length - 1]?.remove());
}

function commitTableEdgeDrag(g) {
    const delta = g.delta || 0;
    if (!delta) return;
    if (g.engaged === 'rows') {
        if (delta > 0) {
            let firstNew = null;
            for (let i = 0; i < delta; i += 1) {
                const tr = appendTableRowAfter(g.table, getTableCellsInOrder(g.table).length - 1);
                if (!firstNew) firstNew = tr;
            }
            if (firstNew?.cells[0]) setTableCellCaret(firstNew.cells[0], 0);
        } else {
            const tbody = g.table.tBodies[0];
            for (let i = 0; i < -delta && tbody && tbody.rows.length > 0; i += 1) {
                tbody.rows[tbody.rows.length - 1].remove();
            }
            const rowsNow = getTableCellsInOrder(g.table);
            const lastRow = rowsNow[rowsNow.length - 1];
            const lastCell = lastRow?.[lastRow.length - 1];
            if (lastCell) setTableCellCaret(lastCell, getMarkdownEditorSourceSegments(lastCell).totalLength);
        }
    } else if (g.engaged === 'cols') {
        if (delta > 0) {
            for (let i = 0; i < delta; i += 1) appendTableColumn(g.table);
            const { headerCells } = getRenderedTableParts(g.table);
            const target = headerCells[g.colCount];
            if (target) setTableCellCaret(target, 0);
        } else {
            for (let i = 0; i < -delta; i += 1) removeLastTableColumn(g.table);
            const rowsNow = getTableCellsInOrder(g.table);
            const lastRow = rowsNow[rowsNow.length - 1];
            const lastCell = lastRow?.[lastRow.length - 1];
            if (lastCell) setTableCellCaret(lastCell, getMarkdownEditorSourceSegments(lastCell).totalLength);
        }
    }
    g.editor.dispatchEvent(new Event('input', { bubbles: true }));
    autoResizeMarkdownEditor(g.editor);
}

function engageTableColumnDrag(g) {
    g.engaged = 'column';
    g.sourceCol = g.ctx?.col ?? 0;
    g.targetIndex = g.sourceCol;
    const rows = getTableCellsInOrder(g.table);
    g.columnCells = rows.map((cells) => cells[g.sourceCol]).filter(Boolean);
    g.columnCells.forEach((cell) => cell.classList.add('is-drag-source'));
    g.columnRects = rows[0].map((cell) => cell.getBoundingClientRect());
    g.tableRect = g.table.getBoundingClientRect();
    const line = document.createElement('div');
    line.className = 'markdown-table-insert-line';
    line.style.display = 'none';
    document.body.appendChild(line);
    g.insertLine = line;
    document.body.classList.add('is-table-dragging', 'table-drag-cols');
}

function updateTableColumnDrag(g, event) {
    const rects = g.columnRects;
    if (!rects?.length) return;
    let boundary = rects.length;
    for (let i = 0; i < rects.length; i += 1) {
        if (event.clientX < rects[i].left + rects[i].width / 2) {
            boundary = i;
            break;
        }
    }
    g.targetIndex = boundary > g.sourceCol ? boundary - 1 : boundary;
    const lineX = boundary === 0
        ? rects[0].left
        : boundary >= rects.length
            ? rects[rects.length - 1].right
            : rects[boundary].left;
    const zoom = getPageZoom();
    g.insertLine.style.cssText = `display:block;left:${(lineX - 1) / zoom}px;top:${g.tableRect.top / zoom}px;width:${3 / zoom}px;height:${g.tableRect.height / zoom}px;`;
}

function commitTableColumnDrag(g) {
    if (g.targetIndex === g.sourceCol) return;
    const rows = getTableCellsInOrder(g.table);
    rows.forEach((cells) => {
        const cell = cells[g.sourceCol];
        if (!cell) return;
        const ref = g.targetIndex > g.sourceCol
            ? (cells[g.targetIndex + 1] || null)
            : cells[g.targetIndex];
        if (ref !== cell) cell.parentElement?.insertBefore(cell, ref);
    });
    const headerNow = getTableCellsInOrder(g.table)[0];
    const target = headerNow?.[g.targetIndex];
    if (target) setTableCellCaret(target, 0);
    g.editor.dispatchEvent(new Event('input', { bubbles: true }));
    autoResizeMarkdownEditor(g.editor);
}

export function toggleMarkdownSpoiler(editor) {
    if (!(editor instanceof HTMLElement)) return;
    editor.focus();
    const value = getMarkdownEditorValue(editor);
    const snapshot = getMarkdownEditorSelectionSnapshot(editor);
    const start = snapshot.start;
    const end = snapshot.end;
    const hasSelection = start !== end;
    const selection = value.slice(start, end);

    if (isContentEditableEditor(editor)) {
        if (hasSelection) {
            if (selection.startsWith('||') && selection.endsWith('||') && selection.length >= 4) {
                replaceMarkdownEditorRange(editor, selection.slice(2, -2), start, end, 'select');
            } else {
                replaceMarkdownEditorRange(editor, `||${selection}||`, start, end, 'select');
            }
        } else {
            const before = value.slice(0, start);
            const after = value.slice(start);
            if (before.endsWith('||') && after.startsWith('||')) {
                replaceMarkdownEditorRange(editor, '', start - 2, start + 2, 'end');
            } else {
                replaceMarkdownEditorRange(editor, '||||', start, start, 'end');
                setContentEditableSelection(editor, start + 2);
            }
        }
        return;
    }
    if (!(editor instanceof HTMLTextAreaElement)) return;

    if (hasSelection) {
        if (selection.startsWith('||') && selection.endsWith('||') && selection.length >= 4) {
            const inner = selection.slice(2, -2);
            editor.setRangeText(inner, start, end, 'select');
        } else {
            editor.setRangeText(`||${selection}||`, start, end, 'select');
        }
    } else {
        const before = value.slice(0, start);
        const after = value.slice(start);
        if (before.endsWith('||') && after.startsWith('||')) {
            editor.setRangeText('', start - 2, start + 2, 'end');
        } else {
            editor.setRangeText('||||', start, start, 'end');
            editor.setSelectionRange(start + 2, start + 2);
        }
    }
    editor.dispatchEvent(new Event('input', { bubbles: true }));
}
