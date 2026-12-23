// QRコード生成（バイトモード、誤り訂正レベルM、バージョン1〜10）

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
    let x = 1;
    for (let i = 0; i < 255; i += 1) {
        GF_EXP[i] = x;
        GF_LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsDivisor(degree) {
    const result = new Array(degree).fill(0);
    result[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i += 1) {
        for (let j = 0; j < result.length; j += 1) {
            result[j] = gfMul(result[j], root);
            if (j + 1 < result.length) result[j] ^= result[j + 1];
        }
        root = gfMul(root, 0x02);
    }
    return result;
}

function rsRemainder(data, degree) {
    const divisor = rsDivisor(degree);
    const res = new Array(degree).fill(0);
    for (const d of data) {
        const factor = d ^ res.shift();
        res.push(0);
        for (let i = 0; i < degree; i += 1) {
            res[i] ^= gfMul(divisor[i], factor);
        }
    }
    return res;
}

// [誤り訂正コード数/ブロック, [[ブロック数, 総コード数, データコード数], ...]]
const RS_BLOCKS_M = [
    [10, [[1, 26, 16]]],
    [16, [[1, 44, 28]]],
    [26, [[1, 70, 44]]],
    [18, [[2, 50, 32]]],
    [24, [[2, 67, 43]]],
    [16, [[4, 43, 27]]],
    [18, [[4, 49, 31]]],
    [22, [[2, 60, 38], [2, 61, 39]]],
    [22, [[3, 58, 36], [2, 59, 37]]],
    [26, [[4, 69, 43], [1, 70, 44]]],
];
const ALIGNMENT_POSITIONS = [
    [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
];
const REMAINDER_BITS = [0, 7, 7, 7, 7, 7, 0, 0, 0, 0];

function totalDataCodewords(version) {
    return RS_BLOCKS_M[version - 1][1]
        .reduce((sum, [count, , data]) => sum + count * data, 0);
}

function buildDataCodewords(bytes, version) {
    const total = totalDataCodewords(version);
    const bits = [];
    const push = (value, length) => {
        for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
    };
    push(0b0100, 4);
    push(bytes.length, version >= 10 ? 16 : 8);
    for (const b of bytes) push(b, 8);
    const capacity = total * 8;
    push(0, Math.min(4, capacity - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
        let v = 0;
        for (let j = 0; j < 8; j += 1) v = (v << 1) | bits[i + j];
        codewords.push(v);
    }
    for (let pad = 0xec; codewords.length < total; pad = pad === 0xec ? 0x11 : 0xec) {
        codewords.push(pad);
    }
    return codewords;
}

function interleaveWithEc(dataCodewords, version) {
    const [ecPerBlock, groups] = RS_BLOCKS_M[version - 1];
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, totalCount, dataCount] of groups) {
        for (let i = 0; i < count; i += 1) {
            const block = dataCodewords.slice(offset, offset + dataCount);
            offset += dataCount;
            dataBlocks.push(block);
            ecBlocks.push(rsRemainder(block, totalCount - dataCount));
        }
    }
    const result = [];
    const maxData = Math.max(...dataBlocks.map((b) => b.length));
    for (let i = 0; i < maxData; i += 1) {
        for (const block of dataBlocks) if (i < block.length) result.push(block[i]);
    }
    for (let i = 0; i < ecPerBlock; i += 1) {
        for (const block of ecBlocks) if (i < block.length) result.push(block[i]);
    }
    return result;
}

function bchRemainder(data, generator) {
    let d = data;
    const digit = (v) => {
        let n = 0;
        while (v !== 0) { n += 1; v >>>= 1; }
        return n;
    };
    while (digit(d) - digit(generator) >= 0) {
        d ^= generator << (digit(d) - digit(generator));
    }
    return d;
}

function formatBits(mask) {
    const data = mask; // 誤り訂正レベルMのビットは00
    return ((data << 10) | bchRemainder(data << 10, 0x537)) ^ 0x5412;
}

function versionBits(version) {
    return (version << 12) | bchRemainder(version << 12, 0x1f25);
}

const MASK_FUNCTIONS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function buildMatrix(version, codewords, mask) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Array(size).fill(null));
    const setFunction = (row, col, dark) => { modules[row][col] = dark; };

    const placeFinder = (top, left) => {
        for (let r = -1; r <= 7; r += 1) {
            for (let c = -1; c <= 7; c += 1) {
                const row = top + r;
                const col = left + c;
                if (row < 0 || row >= size || col < 0 || col >= size) continue;
                const dark = (0 <= r && r <= 6 && (c === 0 || c === 6))
                    || (0 <= c && c <= 6 && (r === 0 || r === 6))
                    || (2 <= r && r <= 4 && 2 <= c && c <= 4);
                setFunction(row, col, dark);
            }
        }
    };
    placeFinder(0, 0);
    placeFinder(size - 7, 0);
    placeFinder(0, size - 7);

    const positions = ALIGNMENT_POSITIONS[version - 1];
    for (const row of positions) {
        for (const col of positions) {
            if (modules[row][col] !== null) continue;
            for (let r = -2; r <= 2; r += 1) {
                for (let c = -2; c <= 2; c += 1) {
                    modules[row + r][col + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1;
                }
            }
        }
    }

    for (let i = 8; i < size - 8; i += 1) {
        if (modules[i][6] === null) modules[i][6] = i % 2 === 0;
        if (modules[6][i] === null) modules[6][i] = i % 2 === 0;
    }

    // 形式情報の領域を予約する
    for (let i = 0; i < 9; i += 1) {
        if (modules[i][8] === null) modules[i][8] = false;
        if (modules[8][i] === null) modules[8][i] = false;
    }
    for (let i = 0; i < 8; i += 1) {
        if (modules[8][size - 1 - i] === null) modules[8][size - 1 - i] = false;
        if (modules[size - 1 - i][8] === null) modules[size - 1 - i][8] = false;
    }
    modules[size - 8][8] = true;

    if (version >= 7) {
        const bits = versionBits(version);
        for (let i = 0; i < 18; i += 1) {
            const dark = ((bits >>> i) & 1) === 1;
            modules[Math.floor(i / 3)][(i % 3) + size - 11] = dark;
            modules[(i % 3) + size - 11][Math.floor(i / 3)] = dark;
        }
    }

    const isFunction = modules.map((row) => row.map((v) => v !== null));

    // データ配置
    const bits = [];
    for (const b of codewords) {
        for (let i = 7; i >= 0; i -= 1) bits.push((b >>> i) & 1);
    }
    for (let i = 0; i < REMAINDER_BITS[version - 1]; i += 1) bits.push(0);

    const maskFn = MASK_FUNCTIONS[mask];
    let bitIndex = 0;
    let direction = -1;
    let row = size - 1;
    for (let col = size - 1; col > 0; col -= 2) {
        if (col === 6) col -= 1;
        while (true) {
            for (let c = 0; c < 2; c += 1) {
                if (!isFunction[row][col - c]) {
                    let dark = bitIndex < bits.length ? bits[bitIndex] === 1 : false;
                    bitIndex += 1;
                    if (maskFn(row, col - c)) dark = !dark;
                    modules[row][col - c] = dark;
                }
            }
            row += direction;
            if (row < 0 || row >= size) {
                row -= direction;
                direction = -direction;
                break;
            }
        }
    }

    // 形式情報
    const fbits = formatBits(mask);
    for (let i = 0; i < 15; i += 1) {
        const dark = ((fbits >>> i) & 1) === 1;
        if (i < 6) modules[i][8] = dark;
        else if (i < 8) modules[i + 1][8] = dark;
        else modules[size - 15 + i][8] = dark;
        if (i < 8) modules[8][size - 1 - i] = dark;
        else if (i < 9) modules[8][15 - i] = dark;
        else modules[8][14 - i] = dark;
    }
    modules[size - 8][8] = true;

    return modules;
}

function penaltyScore(modules) {
    const size = modules.length;
    let score = 0;
    const lines = [];
    for (let i = 0; i < size; i += 1) {
        lines.push(modules[i]);
        lines.push(modules.map((row) => row[i]));
    }
    for (const line of lines) {
        let runColor = line[0];
        let runLength = 1;
        for (let i = 1; i < size; i += 1) {
            if (line[i] === runColor) {
                runLength += 1;
            } else {
                if (runLength >= 5) score += 3 + (runLength - 5);
                runColor = line[i];
                runLength = 1;
            }
        }
        if (runLength >= 5) score += 3 + (runLength - 5);
        for (let i = 0; i + 11 <= size; i += 1) {
            const slice = line.slice(i, i + 11).map((v) => (v ? 1 : 0)).join('');
            if (slice === '10111010000' || slice === '00001011101') score += 40;
        }
    }
    for (let r = 0; r < size - 1; r += 1) {
        for (let c = 0; c < size - 1; c += 1) {
            const v = modules[r][c];
            if (modules[r][c + 1] === v && modules[r + 1][c] === v && modules[r + 1][c + 1] === v) {
                score += 3;
            }
        }
    }
    return score;
}

function penaltyN4(modules) {
    const size = modules.length;
    let darkCount = 0;
    for (const row of modules) for (const v of row) if (v) darkCount += 1;
    const percent = (darkCount * 100) / (size * size);
    const prevMultiple = Math.floor(percent / 5) * 5;
    const nextMultiple = prevMultiple + 5;
    const k = Math.min(Math.abs(prevMultiple - 50), Math.abs(nextMultiple - 50)) / 5;
    return k * 10;
}

export function createQrMatrix(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text)));
    let version = 0;
    for (let v = 1; v <= 10; v += 1) {
        const overhead = v >= 10 ? 3 : 2;
        if (bytes.length <= totalDataCodewords(v) - overhead) { version = v; break; }
    }
    if (!version) throw new Error('QRコードに収まりません');
    const codewords = interleaveWithEc(buildDataCodewords(bytes, version), version);
    let best = null;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask += 1) {
        const modules = buildMatrix(version, codewords, mask);
        const total = penaltyScore(modules) + penaltyN4(modules);
        if (total < bestScore) {
            bestScore = total;
            best = modules;
        }
    }
    return { size: version * 4 + 17, modules: best };
}

export function drawQrCode(canvas, text) {
    const { size, modules } = createQrMatrix(text);
    const quiet = 4;
    const cell = Math.max(2, Math.floor(232 / (size + quiet * 2)));
    const pixels = (size + quiet * 2) * cell;
    canvas.width = pixels;
    canvas.height = pixels;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pixels, pixels);
    ctx.fillStyle = '#000000';
    for (let r = 0; r < size; r += 1) {
        for (let c = 0; c < size; c += 1) {
            if (modules[r][c]) {
                ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
            }
        }
    }
}
