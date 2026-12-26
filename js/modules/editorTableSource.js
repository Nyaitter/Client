export function buildTableSource(state) {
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

export function splitTableRowCells(line) {
    let text = line.trim();
    if (text.startsWith('|')) text = text.slice(1);
    if (text.endsWith('|')) text = text.slice(0, -1);
    return text.split('|').map((cell) => cell.trim());
}

export function isTableDelimiterLine(line) {
    const cells = splitTableRowCells(line);
    return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

// 値の中でキャレット位置を含む表ブロックの範囲を返す。
export function findMarkdownTableBlock(value, start, end) {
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
export function canRenderTableBlockAtCaret(value, block, caret) {
    if (caret.start !== caret.end) return false;
    if (!isCanonicalTableBlock(value, block)) return false;
    const lines = value.slice(block.start, block.end).split('\n');
    const headerEnd = block.start + lines[0].length;
    if (caret.start <= headerEnd) return true;
    return lines.length === 2 && caret.start === block.end;
}
