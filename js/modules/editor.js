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
        const mod = await import(new URL('vendor/nap/client/nap-page.js', root).href);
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
    attachDropIndicator.style.left = `${rect.left - 1}px`;
    attachDropIndicator.style.top = `${rect.top}px`;
    attachDropIndicator.style.height = `${Math.max(rect.height, 16)}px`;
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
        const style = window.getComputedStyle(editor);
        const mirror = document.createElement('div');
        mirrorState.mirror = mirror;
        mirror.className = 'markdown-attach-drop-mirror';
        Object.assign(mirror.style, {
            left: `${rect.left}px`,
            top: `${rect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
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