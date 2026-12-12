// 数式・図・脚注・対象・アニメーションを含む本文の組み立て。
// 必要な本文が出てきた時点で読み込む。
export function createSpecialRenderer(deps) {
    const {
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
    } = deps;

    // 数式・図・脚注・対象・アニメーションを含む本文は、特殊な部分を印へ
    // 置き換えて残りを通常の高速経路で組み立て、最後に印を戻す。
    // 判定に合わない形は通常の解釈へ回す。
    const MATH_GREEK = {
        alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ',
        eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ',
        nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
        upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
        Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
        Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
    };
    const MATH_SYMBOLS = {
        infty: '∞', infinity: '∞', empty: '∅', forall: '∀', exists: '∃',
        in: '∈', notin: '∉', subset: '⊂', supset: '⊃', cup: '∪', cap: '∩',
        times: '×', div: '÷', pm: '±', mp: '∓', cdot: '⋅', le: '≤', ge: '≥',
        ne: '≠', approx: '≈', equiv: '≡', prop: '∝', to: '→', rightarrow: '→',
        leftarrow: '←', mapsto: '↦', angle: '∠', perp: '⊥', parallel: '∥',
        therefore: '∴', because: '∵', degree: '°', prime: '′', nabla: '∇',
        partial: '∂',
    };
    const MATH_BIG_OPERATORS = { sum: '∑', prod: '∏', int: '∫' };
    const MATH_FUNCTIONS = new Set([
        'sin', 'cos', 'tan', 'log', 'ln', 'lim', 'exp', 'min', 'max', 'sup',
        'inf', 'det', 'gcd', 'deg', 'arg',
    ]);
    const MATH_RELATIONS = new Set([
        '+', '-', '=', '<', '>', '≤', '≥', '≠', '≈', '≡', '∈', '∉', '⊂', '⊃',
        '∪', '∩', '∝', '→', '←', '↦',
    ]);

    function tokenizeMath(source) {
        const tokens = [];
        let index = 0;
        while (index < source.length) {
            const char = source[index];
            if (/\s/.test(char)) {
                index++;
                continue;
            }
            if (/[0-9]/.test(char)) {
                let end = index;
                while (end < source.length && /[0-9.]/.test(source[end])) end++;
                const value = source.slice(index, end);
                if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
                tokens.push({ type: 'num', value });
                index = end;
                continue;
            }
            if (/[a-zA-Z]/.test(char)) {
                let end = index;
                while (end < source.length && /[a-zA-Z]/.test(source[end])) end++;
                const word = source.slice(index, end);
                if (MATH_GREEK[word]) tokens.push({ type: 'mi', value: MATH_GREEK[word] });
                else if (MATH_BIG_OPERATORS[word]) tokens.push({ type: 'bigop', value: MATH_BIG_OPERATORS[word] });
                else if (word === 'sqrt') tokens.push({ type: 'sqrt', value: word });
                else if (MATH_FUNCTIONS.has(word)) tokens.push({ type: 'func', value: word });
                else if (MATH_SYMBOLS[word]) {
                    tokens.push({
                        type: MATH_RELATIONS.has(MATH_SYMBOLS[word]) ? 'rel' : 'mi',
                        value: MATH_SYMBOLS[word],
                    });
                } else {
                    for (const letter of word) tokens.push({ type: 'mi', value: letter });
                }
                index = end;
                continue;
            }
            const pair = source.slice(index, index + 2);
            if (pair === '<=' || pair === '>=' || pair === '!=' || pair === '->' || pair === '<-') {
                const value = { '<=': '≤', '>=': '≥', '!=': '≠', '->': '→', '<-': '←' }[pair];
                tokens.push({ type: 'rel', value });
                index += 2;
                continue;
            }
            if ('+-=<>'.includes(char)) {
                tokens.push({ type: 'rel', value: char === '-' ? '−' : char });
                index++;
                continue;
            }
            if (char === '*') {
                tokens.push({ type: 'mul', value: '⋅' });
                index++;
                continue;
            }
            if (char === '/') {
                tokens.push({ type: 'div', value: char });
                index++;
                continue;
            }
            if (char === '^' || char === '_') {
                tokens.push({ type: 'script', value: char });
                index++;
                continue;
            }
            if (char === '(' || char === ')' || char === '{' || char === '}' || char === '|') {
                tokens.push({ type: char, value: char });
                index++;
                continue;
            }
            if (char === '!') {
                tokens.push({ type: 'fact', value: char });
                index++;
                continue;
            }
            if (char === ',') {
                tokens.push({ type: 'mo', value: ',' });
                index++;
                continue;
            }
            if (/[\u0080-\uffff]/.test(char)) {
                let end = index;
                while (end < source.length && /[\u0080-\uffff]/.test(source[end])
                    && !'（）'.includes(source[end])) end++;
                if (end === index) {
                    tokens.push({ type: 'mo', value: char });
                    index++;
                    continue;
                }
                tokens.push({ type: 'mtext', value: source.slice(index, end) });
                index = end;
                continue;
            }
            tokens.push({ type: 'mo', value: char });
            index++;
        }
        return tokens;
    }

    function renderMathSpan(source) {
        const text = String(source || '').trim();
        if (!text || text.length > 1000) return null;
        const tokens = tokenizeMath(text);
        if (!tokens || tokens.length === 0) return null;
        let pos = 0;
        let absDepth = 0;
        const peek = () => tokens[pos] || null;
        const next = () => tokens[pos++] || null;
        const wrap = (node) => (node.group !== undefined ? node.group : node.html);
        const startsFactor = (token, allowMinus = true) => {
            if (!token) return false;
            if (token.type === 'rel') return allowMinus && token.value === '−';
            return ['num', 'mi', 'bigop', 'func', 'sqrt', 'mtext', 'mo', '(', '{', '|']
                .includes(token.type);
        };
        function parseExpression() {
            let node = parseProduct();
            for (;;) {
                const token = peek();
                if (!token || token.type !== 'rel') break;
                next();
                const right = parseProduct();
                node = { html: `<mrow>${node.html}<mo>${token.value}</mo>${right.html}</mrow>` };
            }
            return node;
        }
        function parseProduct() {
            let node = parsePower();
            for (;;) {
                const token = peek();
                if (!token) break;
                if (token.type === 'div') {
                    next();
                    const right = parsePower();
                    node = { html: `<mfrac>${wrap(node)}${wrap(right)}</mfrac>` };
                    continue;
                }
                if (token.type === 'mul') {
                    next();
                    const right = parsePower();
                    node = { html: `<mrow>${node.html}<mo>${token.value}</mo>${right.html}</mrow>` };
                    continue;
                }
                if (token.type === '|' && absDepth > 0) break;
                if (startsFactor(token, false)) {
                    const right = parsePower();
                    node = { html: `<mrow>${node.html}${right.html}</mrow>` };
                    continue;
                }
                break;
            }
            return node;
        }
        function parsePower() {
            let node = parseFactor();
            let sub = null;
            let sup = null;
            const flush = () => {
                if (!sub && !sup) return;
                const base = wrap(node);
                if (node.bigop) {
                    if (sub && sup) node = { html: `<munderover>${base}${wrap(sub)}${wrap(sup)}</munderover>` };
                    else if (sub) node = { html: `<munder>${base}${wrap(sub)}</munder>` };
                    else node = { html: `<mover>${base}${wrap(sup)}</mover>` };
                } else if (sub && sup) {
                    node = { html: `<msubsup>${base}${wrap(sub)}${wrap(sup)}</msubsup>` };
                } else if (sub) {
                    node = { html: `<msub>${base}${wrap(sub)}</msub>` };
                } else {
                    node = { html: `<msup>${base}${wrap(sup)}</msup>` };
                }
                sub = null;
                sup = null;
            };
            for (;;) {
                const token = peek();
                if (!token) break;
                if (token.type === 'fact') {
                    next();
                    flush();
                    node = { html: `<mrow>${node.html}<mo>!</mo></mrow>` };
                    continue;
                }
                if (token.type !== 'script') break;
                next();
                if (token.value === '^' && sup) flush();
                if (token.value === '_' && sub) flush();
                const script = parseFactor();
                if (token.value === '^') sup = script;
                else sub = script;
            }
            flush();
            return node;
        }
        function parseFactor() {
            const token = next();
            if (!token) throw new Error('invalid math');
            switch (token.type) {
                case 'num':
                    return { html: `<mn>${token.value}</mn>` };
                case 'mi':
                    return { html: `<mi>${escapeHTML(token.value)}</mi>` };
                case 'mtext':
                    return { html: `<mtext>${escapeHTML(token.value)}</mtext>` };
                case 'bigop':
                    return { html: `<mo>${token.value}</mo>`, bigop: true };
                case 'func': {
                    const name = `<mi mathvariant="normal">${token.value}</mi>`;
                    if (startsFactor(peek())) {
                        const arg = parseFactor();
                        return { html: `<mrow>${name}${arg.html}</mrow>` };
                    }
                    return { html: name };
                }
                case 'sqrt': {
                    const arg = parseFactor();
                    return { html: `<msqrt>${wrap(arg)}</msqrt>` };
                }
                case 'rel': {
                    if (token.value !== '−') throw new Error('invalid math');
                    return { html: `<mrow><mo>−</mo>${parseFactor().html}</mrow>` };
                }
                case 'mo':
                    return { html: `<mo>${escapeHTML(token.value)}</mo>` };
                case '(': {
                    const inner = parseExpression();
                    const close = next();
                    if (!close || close.type !== ')') throw new Error('invalid math');
                    return {
                        html: `<mrow><mo>(</mo>${inner.html}<mo>)</mo></mrow>`,
                        group: inner.html,
                    };
                }
                case '{': {
                    const inner = parseExpression();
                    const close = next();
                    if (!close || close.type !== '}') throw new Error('invalid math');
                    return { html: inner.html, group: inner.html };
                }
                case '|': {
                    absDepth++;
                    const inner = parseExpression();
                    absDepth--;
                    const close = next();
                    if (!close || close.type !== '|') throw new Error('invalid math');
                    const html = `<mrow><mo>|</mo>${inner.html}<mo>|</mo></mrow>`;
                    return { html, group: html };
                }
                default:
                    throw new Error('invalid math');
            }
        }
        try {
            const node = parseExpression();
            if (pos !== tokens.length) return null;
            return `<math>${node.html}</math>`;
        } catch {
            return null;
        }
    }

    const DRAW_NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/;

    function drawNumber(value) {
        if (!DRAW_NUMBER_PATTERN.test(value)) return null;
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }

    function drawFormat(value) {
        return String(Math.round(value * 1000) / 1000);
    }

    const DRAW_MAX_COORDINATE = 10000;
    const DRAW_MAX_DIMENSION = 10000;
    const DRAW_MAX_SCALE = 10;
    const DRAW_MAX_LINE_WIDTH = 100;
    const DRAW_MAX_FONT_SIZE = 200;
    const DRAW_MAX_ASPECT_RATIO = 100;

    const clampDrawCoordinate = (value) => Math.max(-DRAW_MAX_COORDINATE, Math.min(DRAW_MAX_COORDINATE, value));
    const clampDrawDimension = (value) => Math.max(0, Math.min(DRAW_MAX_DIMENSION, value));
    const clampDrawAspect = (width, height) => {
        if (width > 0 && height > 0) {
            if (width / height > DRAW_MAX_ASPECT_RATIO) width = height * DRAW_MAX_ASPECT_RATIO;
            else if (height / width > DRAW_MAX_ASPECT_RATIO) height = width * DRAW_MAX_ASPECT_RATIO;
        }
        return [width, height];
    };

    // 図の描画。定義のIDは通常の解釈と重ならない番号を付ける。
    let drawInstanceCount = 0;

    function renderDrawSpan(source) {
        const text = String(source || '');
        if (!text.trim() || text.length > 8000) return null;
        const shapes = [];
        const defs = [];
        let prefix = null;
        let gradientCount = 0;
        let markerCount = 0;
        const ensurePrefix = () => {
            if (!prefix) {
                drawInstanceCount += 1;
                prefix = `nd-draw-f${drawInstanceCount}`;
            }
            return prefix;
        };
        const paint = (value) => {
            if (!value.startsWith('grad:')) return decoColor(value);
            const parts = value.slice(5).split(':');
            if (parts.length !== 2) return null;
            const from = decoColor(parts[0]);
            const to = decoColor(parts[1]);
            if (!from || !to) return null;
            gradientCount += 1;
            const id = `${ensurePrefix()}-g${gradientCount}`;
            defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`);
            return `url(#${id})`;
        };
        const arrowAttributes = (arrows, stroke) => {
            const marker = () => {
                markerCount += 1;
                const id = `${ensurePrefix()}-m${markerCount}`;
                const fill = stroke && !stroke.startsWith('url(') && stroke !== 'none'
                    ? stroke : 'currentColor';
                defs.push(`<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${fill}"/></marker>`);
                return `url(#${id})`;
            };
            const parts = [];
            if (arrows.start) parts.push(`marker-start="${marker()}"`);
            if (arrows.end) parts.push(`marker-end="${marker()}"`);
            return parts.length ? ` ${parts.join(' ')}` : '';
        };
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        const extendBox = (x1, y1, x2, y2, pad = 0) => {
            minX = Math.min(minX, x1 - pad);
            minY = Math.min(minY, y1 - pad);
            maxX = Math.max(maxX, x2 + pad);
            maxY = Math.max(maxY, y2 + pad);
        };
        const readAttributes = (tokens) => {
            const attrs = {};
            const arrows = { start: false, end: false };
            for (const token of tokens) {
                if (token === '->') { arrows.end = true; continue; }
                if (token === '<-') { arrows.start = true; continue; }
                if (token === '<->') { arrows.start = true; arrows.end = true; continue; }
                const eq = token.indexOf('=');
                if (eq <= 0) continue;
                const name = token.slice(0, eq);
                const value = token.slice(eq + 1);
                if (name === 'fill' || name === 'stroke') {
                    const color = paint(value);
                    if (!color) return null;
                    attrs[name] = color;
                } else if (name === 'w') {
                    const width = drawNumber(value);
                    if (width === null || width <= 0) return null;
                    attrs.width = Math.min(width, DRAW_MAX_LINE_WIDTH);
                } else if (name === 'dash') {
                    if (!/^\d+(?:\.\d+)?(?:,\d+(?:\.\d+)?)*$/.test(value)) return null;
                    attrs.dash = value;
                } else if (name === 'opacity') {
                    const opacity = drawNumber(value);
                    if (opacity === null || opacity < 0 || opacity > 1) return null;
                    attrs.opacity = opacity;
                } else if (name === 'rotate') {
                    const rotate = drawNumber(value);
                    if (rotate === null) return null;
                    attrs.rotate = rotate;
                } else if (name === 'scale') {
                    const scale = drawNumber(value);
                    if (scale === null || scale <= 0) return null;
                    attrs.scale = Math.min(scale, DRAW_MAX_SCALE);
                } else if (name === 'size') {
                    const size = drawNumber(value);
                    if (size === null || size <= 0) return null;
                    attrs.size = Math.min(size, DRAW_MAX_FONT_SIZE);
                }
            }
            return { attrs, arrows };
        };
        const styleAttributes = (attrs, closed) => {
            const fill = attrs.fill ?? 'none';
            let stroke = attrs.stroke;
            if (!stroke) stroke = fill === 'none' ? 'currentColor' : 'none';
            const parts = [`fill="${fill}"`];
            if (stroke !== 'none') {
                parts.push(`stroke="${stroke}"`, `stroke-width="${drawFormat(attrs.width ?? 1.5)}"`);
                if (attrs.dash) parts.push(`stroke-dasharray="${attrs.dash}"`);
                parts.push(closed ? 'stroke-linejoin="round"' : 'stroke-linecap="round"');
            }
            if (attrs.opacity !== undefined) parts.push(`opacity="${drawFormat(attrs.opacity)}"`);
            return { text: parts.join(' '), stroke };
        };
        const transformAttribute = (attrs, cx, cy) => {
            if (attrs.rotate === undefined && attrs.scale === undefined) return '';
            let transform = '';
            if (attrs.rotate !== undefined) transform += ` rotate(${drawFormat(attrs.rotate)})`;
            if (attrs.scale !== undefined) transform += ` scale(${drawFormat(attrs.scale)})`;
            return ` transform="translate(${drawFormat(cx)} ${drawFormat(cy)})${transform} translate(-${drawFormat(cx)} -${drawFormat(cy)})"`;
        };
        const addShape = (html, x1, y1, x2, y2, attrs, cx = (x1 + x2) / 2, cy = (y1 + y2) / 2) => {
            shapes.push(html);
            if (attrs.rotate !== undefined || attrs.scale !== undefined) {
                const scale = attrs.scale ?? 1;
                const angle = (attrs.rotate ?? 0) * Math.PI / 180;
                const cos = Math.cos(angle) * scale;
                const sin = Math.sin(angle) * scale;
                const corners = [[x1, y1], [x2, y1], [x1, y2], [x2, y2]].map(([x, y]) => {
                    const dx = x - cx;
                    const dy = y - cy;
                    return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
                });
                x1 = Math.min(...corners.map(([x]) => x));
                x2 = Math.max(...corners.map(([x]) => x));
                y1 = Math.min(...corners.map(([, y]) => y));
                y2 = Math.max(...corners.map(([, y]) => y));
            }
            extendBox(x1, y1, x2, y2, (attrs.width ?? 1.5) / 2 + 1);
        };
        const numbersAndRest = (tokens) => {
            const numbers = [];
            let index = 0;
            while (index < tokens.length) {
                const number = drawNumber(tokens[index]);
                if (number === null) break;
                numbers.push(number);
                index++;
            }
            return { numbers, rest: tokens.slice(index) };
        };
        for (const rawLine of text.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line) continue;
            const tokens = line.split(/\s+/).filter(Boolean);
            const command = tokens[0];
            const rest = tokens.slice(1);
            if (command === 'rect' || command === 'circle' || command === 'ellipse' || command === 'line') {
                const count = command === 'circle' ? 3 : 4;
                const { numbers, rest: attrTokens } = numbersAndRest(rest);
                if (numbers.length !== count) return null;
                const parsed = readAttributes(attrTokens);
                if (!parsed) return null;
                const { attrs, arrows } = parsed;
                const style = styleAttributes(attrs, command !== 'line');
                if (command === 'rect') {
                    let [x, y, width, height] = numbers;
                    if (width <= 0 || height <= 0) return null;
                    x = clampDrawCoordinate(x);
                    y = clampDrawCoordinate(y);
                    [width, height] = clampDrawAspect(clampDrawDimension(width), clampDrawDimension(height));
                    const transform = transformAttribute(attrs, x + width / 2, y + height / 2);
                    addShape(
                        `<rect x="${drawFormat(x)}" y="${drawFormat(y)}" width="${drawFormat(width)}" height="${drawFormat(height)}" ${style.text}${transform}/>`,
                        x, y, x + width, y + height, attrs,
                    );
                } else if (command === 'circle') {
                    let [cx, cy, radius] = numbers;
                    if (radius <= 0) return null;
                    cx = clampDrawCoordinate(cx);
                    cy = clampDrawCoordinate(cy);
                    radius = clampDrawDimension(radius);
                    const transform = transformAttribute(attrs, cx, cy);
                    addShape(
                        `<circle cx="${drawFormat(cx)}" cy="${drawFormat(cy)}" r="${drawFormat(radius)}" ${style.text}${transform}/>`,
                        cx - radius, cy - radius, cx + radius, cy + radius, attrs,
                    );
                } else if (command === 'ellipse') {
                    let [cx, cy, rx, ry] = numbers;
                    if (rx <= 0 || ry <= 0) return null;
                    cx = clampDrawCoordinate(cx);
                    cy = clampDrawCoordinate(cy);
                    [rx, ry] = clampDrawAspect(clampDrawDimension(rx), clampDrawDimension(ry));
                    const transform = transformAttribute(attrs, cx, cy);
                    addShape(
                        `<ellipse cx="${drawFormat(cx)}" cy="${drawFormat(cy)}" rx="${drawFormat(rx)}" ry="${drawFormat(ry)}" ${style.text}${transform}/>`,
                        cx - rx, cy - ry, cx + rx, cy + ry, attrs,
                    );
                } else {
                    let [x1, y1, x2, y2] = numbers;
                    x1 = clampDrawCoordinate(x1);
                    y1 = clampDrawCoordinate(y1);
                    x2 = clampDrawCoordinate(x2);
                    y2 = clampDrawCoordinate(y2);
                    const transform = transformAttribute(attrs, (x1 + x2) / 2, (y1 + y2) / 2);
                    const markers = arrowAttributes(arrows, style.stroke);
                    addShape(
                        `<line x1="${drawFormat(x1)}" y1="${drawFormat(y1)}" x2="${drawFormat(x2)}" y2="${drawFormat(y2)}" ${style.text}${markers}${transform}/>`,
                        Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2), attrs,
                    );
                }
                continue;
            }
            if (command === 'polyline' || command === 'polygon') {
                const { numbers, rest: attrTokens } = numbersAndRest(rest);
                const minPoints = command === 'polygon' ? 3 : 2;
                if (numbers.length < minPoints * 2 || numbers.length % 2 !== 0) return null;
                const parsed = readAttributes(attrTokens);
                if (!parsed) return null;
                const { attrs, arrows } = parsed;
                const closed = command === 'polygon';
                const style = styleAttributes(attrs, closed);
                const points = [];
                let x1 = Infinity;
                let y1 = Infinity;
                let x2 = -Infinity;
                let y2 = -Infinity;
                for (let index = 0; index < numbers.length; index += 2) {
                    const px = clampDrawCoordinate(numbers[index]);
                    const py = clampDrawCoordinate(numbers[index + 1]);
                    points.push(`${drawFormat(px)},${drawFormat(py)}`);
                    x1 = Math.min(x1, px);
                    x2 = Math.max(x2, px);
                    y1 = Math.min(y1, py);
                    y2 = Math.max(y2, py);
                }
                const transform = transformAttribute(attrs, (x1 + x2) / 2, (y1 + y2) / 2);
                const markers = closed ? '' : arrowAttributes(arrows, style.stroke);
                addShape(
                    `<${command} points="${points.join(' ')}" ${style.text}${markers}${transform}/>`,
                    x1, y1, x2, y2, attrs,
                );
                continue;
            }
            if (command === 'path') {
                const pathTokens = [];
                let index = 0;
                while (index < rest.length && !rest[index].includes('=')
                    && rest[index] !== '->' && rest[index] !== '<-' && rest[index] !== '<->') {
                    pathTokens.push(rest[index]);
                    index++;
                }
                const pathData = pathTokens.join(' ');
                const rawBounds = drawPathBounds(pathData);
                if (!rawBounds) return null;
                const bounds = {
                    minX: clampDrawCoordinate(rawBounds.minX),
                    minY: clampDrawCoordinate(rawBounds.minY),
                    maxX: clampDrawCoordinate(rawBounds.maxX),
                    maxY: clampDrawCoordinate(rawBounds.maxY),
                };
                const parsed = readAttributes(rest.slice(index));
                if (!parsed) return null;
                const { attrs, arrows } = parsed;
                const style = styleAttributes(attrs, false);
                const transform = transformAttribute(
                    attrs, (bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2,
                );
                addShape(
                    `<path d="${pathData}" ${style.text}${arrowAttributes(arrows, style.stroke)}${transform}/>`,
                    bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, attrs,
                );
                continue;
            }
            if (command === 'text') {
                const match = /^text\s+(\S+)\s+(\S+)\s*(.*)$/.exec(line);
                if (!match) return null;
                const rawX = drawNumber(match[1]);
                const rawY = drawNumber(match[2]);
                if (rawX === null || rawY === null) return null;
                const x = clampDrawCoordinate(rawX);
                const y = clampDrawCoordinate(rawY);
                let tail = match[3];
                const attrTokens = [];
                for (;;) {
                    const head = /^(\S+)\s+(.+)$/.exec(tail);
                    if (!head || !isDrawAttributeToken(head[1])) break;
                    attrTokens.push(head[1]);
                    tail = head[2];
                }
                if (isDrawAttributeToken(tail)) {
                    attrTokens.push(tail);
                    tail = '';
                }
                const content = tail.trim();
                if (!content) return null;
                const parsed = readAttributes(attrTokens);
                if (!parsed) return null;
                const { attrs } = parsed;
                const size = attrs.size ?? 14;
                const parts = [`fill="${attrs.fill ?? 'currentColor'}"`, `font-size="${drawFormat(size)}"`];
                if (attrs.stroke) {
                    parts.push(`stroke="${attrs.stroke}"`, `stroke-width="${drawFormat(attrs.width ?? 1)}"`);
                }
                if (attrs.opacity !== undefined) parts.push(`opacity="${drawFormat(attrs.opacity)}"`);
                const transform = transformAttribute(attrs, x, y);
                let width = 0;
                for (const char of content) width += (DECO_WIDE_PATTERN.test(char) ? 1 : 0.6) * size;
                width = Math.min(width, DRAW_MAX_DIMENSION);
                addShape(
                    `<text x="${drawFormat(x)}" y="${drawFormat(y)}" ${parts.join(' ')}${transform}>${escapeHTML(content)}</text>`,
                    x, y - size, x + width, y + size * 0.3, attrs, x, y,
                );
                continue;
            }
            return null;
        }
        if (shapes.length === 0) return null;
        const viewX = Math.floor(minX - 8);
        const viewY = Math.floor(minY - 8);
        let viewWidth = Math.max(1, Math.ceil(maxX + 8) - viewX);
        let viewHeight = Math.max(1, Math.ceil(maxY + 8) - viewY);
        if (viewWidth / viewHeight > DRAW_MAX_ASPECT_RATIO) viewHeight = Math.ceil(viewWidth / DRAW_MAX_ASPECT_RATIO);
        else if (viewHeight / viewWidth > DRAW_MAX_ASPECT_RATIO) viewWidth = Math.ceil(viewHeight / DRAW_MAX_ASPECT_RATIO);
        const defsHtml = defs.length ? `<defs>${defs.join('')}</defs>` : '';
        return `<svg class="nd-draw" viewBox="${viewX} ${viewY} ${viewWidth} ${viewHeight}" width="${viewWidth}" height="${viewHeight}" role="img">${defsHtml}${shapes.join('')}</svg>`;
    }

    function isDrawAttributeToken(token) {
        const eq = token.indexOf('=');
        return eq > 0 && ['fill', 'stroke', 'w', 'dash', 'opacity', 'rotate', 'scale', 'size']
            .includes(token.slice(0, eq));
    }

    const DRAW_PATH_COMMANDS = new Set([
        'M', 'L', 'C', 'Q', 'A', 'Z', 'H', 'V', 'S', 'T',
        'm', 'l', 'c', 'q', 'a', 'z', 'h', 'v', 's', 't',
    ]);

    function drawPathBounds(pathData) {
        if (!pathData || pathData.length > 2000) return null;
        const tokens = [];
        const pattern = /\s*([A-Za-z])\s*|\s*(-?\d+(?:\.\d+)?)\s*|\s*(,)\s*/g;
        let consumed = 0;
        let match;
        while ((match = pattern.exec(pathData)) !== null) {
            if (match.index !== consumed && pathData.slice(consumed, match.index).trim() !== '') {
                return null;
            }
            consumed = pattern.lastIndex;
            if (match[1] !== undefined) tokens.push({ type: 'cmd', value: match[1] });
            else if (match[2] !== undefined) tokens.push({ type: 'num', value: Number(match[2]) });
        }
        if (pathData.slice(consumed).trim() !== '') return null;
        if (tokens.length === 0 || tokens[0].type !== 'cmd'
            || (tokens[0].value !== 'M' && tokens[0].value !== 'm')) return null;
        if (!tokens.every((token) => token.type !== 'cmd' || DRAW_PATH_COMMANDS.has(token.value))) {
            return null;
        }
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let found = false;
        const extend = (x, y) => {
            if (!Number.isFinite(x) || !Number.isFinite(y)) return;
            found = true;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
        };
        let currentX = 0;
        let currentY = 0;
        let startX = 0;
        let startY = 0;
        let index = 0;
        let command = null;
        const takeNumbers = (count) => {
            const values = [];
            for (let offset = 0; offset < count; offset++) {
                const token = tokens[index + offset];
                if (!token || token.type !== 'num') return null;
                values.push(token.value);
            }
            index += count;
            return values;
        };
        while (index < tokens.length) {
            if (tokens[index].type === 'cmd') {
                command = tokens[index].value;
                index++;
                if (command === 'Z' || command === 'z') {
                    currentX = startX;
                    currentY = startY;
                    command = null;
                }
                continue;
            }
            if (!command) break;
            const relative = command >= 'a' && command <= 'z';
            const upper = command.toUpperCase();
            if (upper === 'H' || upper === 'V') {
                const values = takeNumbers(1);
                if (!values) break;
                if (upper === 'H') currentX = relative ? currentX + values[0] : values[0];
                else currentY = relative ? currentY + values[0] : values[0];
                extend(currentX, currentY);
                continue;
            }
            if (upper === 'A') {
                const values = takeNumbers(7);
                if (!values) break;
                currentX = relative ? currentX + values[5] : values[5];
                currentY = relative ? currentY + values[6] : values[6];
                extend(currentX, currentY);
                continue;
            }
            const count = upper === 'C' ? 6 : (upper === 'S' || upper === 'Q') ? 4 : 2;
            const values = takeNumbers(count);
            if (!values) break;
            const baseX = currentX;
            const baseY = currentY;
            for (let offset = 0; offset < count; offset += 2) {
                extend(
                    relative ? baseX + values[offset] : values[offset],
                    relative ? baseY + values[offset + 1] : values[offset + 1],
                );
            }
            currentX = relative ? baseX + values[count - 2] : values[count - 2];
            currentY = relative ? baseY + values[count - 1] : values[count - 1];
            if (upper === 'M') {
                startX = currentX;
                startY = currentY;
                command = relative ? 'l' : 'L';
            }
        }
        return found ? { minX, minY, maxX, maxY } : null;
    }

    // アニメーションの指定値。装飾タグと同じ名前で受ける。
    function animatePropValue(name, value) {
        if (name === 'u' || name === 'underline') {
            return value === undefined ? ['underline', true] : null;
        }
        if (DECO_FLAG_NAMES.has(name) || name === 'hide') {
            return value === undefined ? [name, true] : null;
        }
        if (value === undefined) return null;
        if (['color', 'bg', 'shadow', 'glow', 'frame', 'highlight'].includes(name)) {
            const color = decoColor(value);
            return color === null ? null : [name, color];
        }
        if (name === 'grad') {
            const parts = value.trim().toLowerCase().split(/\s+/).filter(Boolean);
            if (parts.length !== 2) return null;
            const from = decoColor(parts[0]);
            const to = decoColor(parts[1]);
            return from === null || to === null ? null : ['grad', { from, to }];
        }
        if (name === 'origin' || name === 'flip' || name === 'shape') {
            const text = value.trim().toLowerCase();
            const allowed = name === 'origin' ? DECO_ORIGINS : name === 'flip' ? DECO_FLIPS : DECO_SHAPES;
            return allowed.has(text) ? [name, text] : null;
        }
        if (name === 'font') {
            const family = value.trim().toLowerCase();
            return DECO_FONT_FAMILIES[family] ? ['font', family] : null;
        }
        if (name === 'outline') {
            const parts = value.trim().split(/\s+/);
            if (parts.length !== 2) return null;
            const width = decoNumber(parts[0]);
            const color = decoColor(parts[1]);
            if (width === null || color === null) return null;
            return ['outline', { width: decoClamped(width, 0, 10), color }];
        }
        if (name === 'align') {
            const parsed = value.trim().toLowerCase();
            return ['left', 'center', 'right'].includes(parsed) ? ['align', parsed] : null;
        }
        if (name === 'z') {
            const text = value.trim();
            if (!/^-?\d+$/.test(text)) return null;
            return ['z', Math.min(100, Math.max(-100, Number(text)))];
        }
        const number = decoNumber(value);
        if (number === null) return null;
        switch (name) {
            case 'size': return ['size', decoClamped(number, 0, 10)];
            case 'weight': return ['weight', decoClamped(number, 0.1, 2.5)];
            case 'leading': return ['leading', decoClamped(number, 0, 4)];
            case 'spacing': return ['spacing', decoClamped(number, -0.5, 2)];
            case 'opacity': return ['opacity', decoClamped(number, 0, 1)];
            case 'reveal': return ['reveal', decoClamped(number, 0, 1)];
            case 'blur': return number < 0 ? null : ['blur', decoClamped(number, 0, 30)];
            case 'rotate':
            case 'skew': return [name, number];
            case 'x':
            case 'y': return [name, decoClamped(number, -30, 30)];
            case 'scale': return number <= 0 ? null : ['scale', Math.min(number, 5)];
            case 'width': return ['width', decoClamped(number, -5, 5)];
            case 'indent': return ['indent', decoClamped(number, -5, 20)];
            case 'blink': return number <= 0 ? null : ['blink', Math.max(number, 0.5)];
            default: return null;
        }
    }

    const ANIMATE_ALL_PROP_NAMES = [
        'color', 'size', 'rotate', 'x', 'y', 'opacity', 'scale', 'blur', 'spacing',
        'bg', 'highlight', 'origin', 'z', 'flip', 'shape', 'shadow', 'blink',
        'reveal', 'hide', 'weight', 'width', 'outline', 'leading', 'font', 'dot',
        'grad', 'wave', 'double', 'underline', 'glow', 'skew', 'align', 'vertical',
        'frame', 'indent',
    ];

    function parseAnimateProps(content) {
        const props = {};
        let count = 0;
        const pattern = /\[(\/?)([A-Za-z]+)?(?:=([^\]]*))?\]/g;
        let match;
        while ((match = pattern.exec(content)) !== null) {
            if (count >= 24) break;
            const [, slash, rawName, value] = match;
            if (slash) {
                if (value !== undefined) continue;
                if (!rawName) {
                    count++;
                    for (const name of ANIMATE_ALL_PROP_NAMES) props[name] = null;
                    continue;
                }
                const resolved = resolveBracketTagName(rawName);
                const name = resolved === 'u' ? 'underline' : resolved;
                if (!name || !ANIMATE_ALL_PROP_NAMES.includes(name)) continue;
                count++;
                props[name] = null;
                continue;
            }
            if (!rawName) continue;
            const resolved = resolveBracketTagName(rawName);
            if (!resolved) continue;
            const parsed = animatePropValue(resolved, value);
            if (parsed === null) continue;
            count++;
            props[parsed[0]] = parsed[1];
        }
        return props;
    }

    function parseAnimateOptions(value) {
        const tokens = String(value || '').trim().split(/\s+/).filter(Boolean);
        if (tokens.length === 0 || !/^[A-Za-z0-9_-]{1,32}$/.test(tokens[0])) return null;
        const options = { duration: 0, delay: 0, ease: 'ease', loop: 1, alternate: 0 };
        for (const token of tokens.slice(1)) {
            const eq = token.indexOf('=');
            if (eq === -1) continue;
            const name = token.slice(0, eq).toLowerCase();
            const raw = token.slice(eq + 1).toLowerCase();
            if (name === 'duration' || name === 'delay') {
                const number = Number(raw);
                if (Number.isFinite(number) && number >= 0) {
                    options[name] = Math.min(60000, Math.round(number));
                }
            } else if (name === 'ease') {
                if (['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'step'].includes(raw)) {
                    options.ease = raw;
                }
            } else if (name === 'loop') {
                if (raw === 'inf') options.loop = 'inf';
                else {
                    const number = Number(raw);
                    if (Number.isInteger(number) && number >= 1) {
                        options.loop = Math.min(1000, number);
                    }
                }
            } else if (name === 'alternate') {
                options.alternate = raw === '1' ? 1 : 0;
            }
        }
        return { objId: tokens[0], options };
    }

    // 脚注の番号付けは本文ごとに閉じる。印の番号は通常経路と重ならない範囲を使う。
    let footnoteSequence = 1000000000;

    function renderSpecialText(text, userCache, allowDecorations, allowAnimations, hasAttachment) {
        if (/[\r\t\uE000-\uE004`\\]/.test(text)) return null;
        if (hasCustomEmojiToken(text) || HUB_EMOJI_HEAD_PATTERN.test(text)) return null;
        if (/\[ruby(?:=|\])/.test(text) || /\[reveal(?:=|\])/.test(text)) return null;
        if (/#[A-Za-z0-9_-]+\[(?:object|obj)=/.test(text)) return null;
        if (hasAttachment && /\[(?:attach|a)=/.test(text)) return null;
        const placeholders = [];
        const placeholderFor = (kind, html) => {
            const token = `\uE002${kind}${placeholders.length}\uE003`;
            placeholders.push(html);
            return token;
        };
        const objects = new Map();
        const objectOrder = [];
        const steps = [];
        let animateCount = 0;
        let placements = 0;
        let source = '';
        let cursor = 0;
        let sawSpecial = false;
        const objectHtml = (id) => {
            const entry = objects.get(id);
            return entry === undefined
                ? ''
                : `<span class="nd-object" data-obj="${escapeHTML(id)}">${entry.html}</span>`;
        };
        while (cursor < text.length) {
            const index = text.indexOf('[', cursor);
            if (index === -1) break;
            source += text.slice(cursor, index);
            cursor = index;
            const rest = text.slice(index);
            let match = /^\[([a-z]{1,8})\]/.exec(rest);
            const tagName = match ? resolveBracketTagName(match[1]) : null;
            if (match && (tagName === 'math' || tagName === 'draw')) {
                const innerStart = index + match[0].length;
                const closePattern = /\[\/([a-z]{0,8})\]/g;
                closePattern.lastIndex = innerStart;
                let close = null;
                let candidate;
                while ((candidate = closePattern.exec(text)) !== null) {
                    if (resolveBracketTagName(candidate[1]) === tagName) {
                        close = candidate;
                        break;
                    }
                }
                if (!close) return null;
                const inner = text.slice(innerStart, close.index);
                const html = tagName === 'math' ? renderMathSpan(inner) : renderDrawSpan(inner);
                if (html === null) return null;
                source += placeholderFor(tagName === 'math' ? 'M' : 'D', html);
                cursor = close.index + close[0].length;
                sawSpecial = true;
                continue;
            }
            match = /^\[([a-z]{1,8})=([^\]\s]{1,40}?)\s*\/\]/.exec(rest);
            if (match && resolveBracketTagName(match[1]) === 'object') {
                if (!allowAnimations || !allowDecorations) return null;
                if (!/^[A-Za-z0-9_-]{1,32}$/.test(match[2])) return null;
                if (!objects.has(match[2])) return null;
                if (placements < 200) {
                    placements++;
                    source += placeholderFor('O', objectHtml(match[2]));
                }
                cursor = index + match[0].length;
                sawSpecial = true;
                continue;
            }
            match = /^\[([a-z]{1,8})=([^\]\r\n]{1,200})\]/.exec(rest);
            if (match && resolveBracketTagName(match[1]) === 'object') {
                if (!allowAnimations || !allowDecorations) return null;
                const id = match[2];
                if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) return null;
                const innerStart = index + match[0].length;
                const closePattern = /\[\/([a-z]{0,8})\]/g;
                closePattern.lastIndex = innerStart;
                let close = null;
                let candidate;
                while ((candidate = closePattern.exec(text)) !== null) {
                    if (resolveBracketTagName(candidate[1]) === 'object') {
                        close = candidate;
                        break;
                    }
                }
                if (!close) return null;
                const inner = text.slice(innerStart, close.index);
                if (objects.has(id)) {
                    if (placements < 200) {
                        placements++;
                        source += placeholderFor('O', objectHtml(id));
                    }
                } else if (objects.size < 50) {
                    const hideMatch = /^\s*\[hide\]([\s\S]*)\[\/(?:hide)?\]\s*$/.exec(inner);
                    const contentSource = hideMatch ? hideMatch[1] : inner;
                    const contentHtml = renderSpecialInline(
                        contentSource, userCache, allowDecorations, allowAnimations, hasAttachment,
                    );
                    if (contentHtml === null) return null;
                    objects.set(id, { hide: hideMatch ? 1 : 0, html: contentHtml });
                    objectOrder.push(id);
                    if (placements < 200) {
                        placements++;
                        source += placeholderFor('O', objectHtml(id));
                    }
                } else {
                    source += inner;
                }
                cursor = close.index + close[0].length;
                sawSpecial = true;
                continue;
            }
            if (match && resolveBracketTagName(match[1]) === 'animate') {
                if (!allowAnimations || !allowDecorations) return null;
                const parsed = parseAnimateOptions(match[2]);
                if (!parsed) return null;
                const innerStart = index + match[0].length;
                const scanPattern = /\[(?:\/([a-z]{0,8})|([a-z]{1,8})(?:=[^\]\r\n]{1,200})?)\]/g;
                scanPattern.lastIndex = innerStart;
                let depth = 1;
                let close = null;
                let candidate;
                while ((candidate = scanPattern.exec(text)) !== null) {
                    if (candidate[0].startsWith('[/')) {
                        if (resolveBracketTagName(candidate[1]) === 'animate') {
                            depth--;
                            if (depth === 0) {
                                close = candidate;
                                break;
                            }
                        }
                        continue;
                    }
                    if (candidate[2] && resolveBracketTagName(candidate[2]) === 'animate') depth++;
                }
                if (!close) return null;
                animateCount++;
                const inner = text.slice(innerStart, close.index);
                source += '\uE004';
                if (animateCount <= 100 && objects.has(parsed.objId)) {
                    steps.push({
                        obj: parsed.objId,
                        duration: parsed.options.duration,
                        delay: parsed.options.delay,
                        ease: parsed.options.ease,
                        loop: parsed.options.loop,
                        alternate: parsed.options.alternate,
                        props: parseAnimateProps(inner),
                    });
                } else if (animateCount <= 100 && !objects.has(parsed.objId)) {
                    // 対象が後から現れる場合に備えて控える。
                    steps.push({
                        obj: parsed.objId,
                        duration: parsed.options.duration,
                        delay: parsed.options.delay,
                        ease: parsed.options.ease,
                        loop: parsed.options.loop,
                        alternate: parsed.options.alternate,
                        props: parseAnimateProps(inner),
                        pendingObject: true,
                    });
                }
                cursor = close.index + close[0].length;
                sawSpecial = true;
                continue;
            }
            source += '[';
            cursor = index + 1;
        }
        source += text.slice(cursor);
        // 対象が定義されなかった手順は除く。
        for (let index = steps.length - 1; index >= 0; index--) {
            if (steps[index].pendingObject && !objects.has(steps[index].obj)) {
                steps.splice(index, 1);
            } else {
                delete steps[index].pendingObject;
            }
        }
        // 脚注の定義行を取り除く。
        const footnoteDefs = new Map();
        const bodyChunks = [[]];
        for (const line of source.split('\n')) {
            const def = /^\[\^([A-Za-z0-9_-]{1,32})\]:[ \t]*(.*)$/.exec(line);
            if (def) {
                if (!footnoteDefs.has(def[1])) footnoteDefs.set(def[1], def[2]);
                sawSpecial = true;
                bodyChunks.push([]);
                continue;
            }
            bodyChunks[bodyChunks.length - 1].push(line);
        }
        // 脚注の参照を印へ置き換える。番号は現れた順に付く。
        const footnoteOrder = [];
        const footnoteNumbers = new Map();
        const footnoteRefCounts = new Map();
        const sequence = ++footnoteSequence;
        const replaceFootnoteRefs = (value) => value.replace(
            /\[\^([A-Za-z0-9_-]{1,32})\]/g,
            (whole, id) => {
                if (!footnoteDefs.has(id)) return whole;
                if (!footnoteNumbers.has(id)) {
                    footnoteNumbers.set(id, footnoteOrder.length + 1);
                    footnoteOrder.push(id);
                }
                const number = footnoteNumbers.get(id);
                const refCount = (footnoteRefCounts.get(id) || 0) + 1;
                footnoteRefCounts.set(id, refCount);
                const refId = refCount === 1
                    ? `ndfnref-${sequence}-${number}`
                    : `ndfnref-${sequence}-${number}-${refCount}`;
                return placeholderFor(
                    'F',
                    `<sup class="markdown-footnote-ref" id="${refId}"><a href="#ndfn-${sequence}-${number}">[${number}]</a></sup>`,
                );
            },
        );
        if (!sawSpecial) return null;
        let html = '';
        for (const chunkLines of bodyChunks) {
            let chunk = replaceFootnoteRefs(chunkLines.join('\n'));
            if (/\[[^\]]*\uE002[^\]]*\]\(/.test(chunk)) return null;
            chunk = chunk
                .replace(/\n[ \t]*\uE004[ \t]*\n/g, '\n')
                .replace(/\n[ \t]*\uE004[ \t]*$/, '')
                .replace(/^[ \t]*\uE004[ \t]*\n/, '')
                .replace(/^[ \t]*\uE004[ \t]*$/, '')
                .replaceAll('\uE004', '');
            const chunkHtml = chunk === '' && animateCount > 0 && bodyChunks.length === 1
                ? '<p class="markdown-empty-line"><br></p>'
                : renderSpecialBody(chunk, userCache, allowDecorations);
            if (chunkHtml === null) return null;
            html += chunkHtml;
        }
        // 脚注の内容を組み立てる。内容の中の参照も番号付けに加わる。
        if (footnoteOrder.length > 0) {
            const items = [];
            for (let index = 0; index < footnoteOrder.length; index++) {
                const id = footnoteOrder[index];
                const number = footnoteNumbers.get(id);
                const defSource = replaceFootnoteRefs(footnoteDefs.get(id) || '');
                const defHtml = renderSpecialInline(
                    defSource, userCache, allowDecorations, allowAnimations, hasAttachment, placeholders,
                );
                if (defHtml === null) return null;
                items.push(
                    `<li id="ndfn-${sequence}-${number}">${defHtml} <a class="markdown-footnote-back" href="#ndfnref-${sequence}-${number}">↩</a></li>`,
                );
            }
            html += `<section class="markdown-footnotes"><hr class="markdown-hr"><ol>${items.join('')}</ol></section>`;
        }
        html = html.replace(
            new RegExp(SPECIAL_PLACEHOLDER_PATTERN.source, 'g'),
            (whole, kind, placeholderIndex) => placeholders[Number(placeholderIndex)] ?? whole,
        );
        if (html.includes('\uE002')) return null;
        if (objectOrder.length > 0) {
            const objectsData = {};
            for (const id of objectOrder) objectsData[id] = { hide: objects.get(id).hide };
            const data = { objects: objectsData, steps };
            html += `<span class="nd-animation-data" hidden data-animation="${escapeHTML(JSON.stringify(data))}"></span>`;
        }
        return html;
    }

    function renderSpecialBody(source, userCache, allowDecorations) {
        if (source === '') return '';
        const plain = renderPlainText(source, userCache);
        if (plain !== null) return plain;
        if (allowDecorations) {
            const blockStyle = {};
            const decorated = renderDecoratedInline(source, userCache, false, blockStyle);
            if (decorated !== null) return `<p${blockStyleAttr(blockStyle)}>${decorated}</p>`;
        }
        const simple = renderSimpleInline(source, userCache);
        if (simple !== null) return simple;
        const block = renderBlockText(source, userCache, allowDecorations);
        if (block !== null) return block;
        // 段落だけの本文は空行で分けて組み立てる。
        const lines = source.split('\n');
        const parts = [];
        let index = 0;
        while (index < lines.length) {
            if (lines[index].trim() === '') {
                parts.push('<p class="markdown-empty-line"><br></p>');
                index++;
                continue;
            }
            if (isBlockStart(lines, index) || /^```/.test(lines[index])) return null;
            const paragraph = [lines[index]];
            index++;
            while (index < lines.length && lines[index].trim() !== ''
                && !isBlockStart(lines, index) && !/^```/.test(lines[index])) {
                paragraph.push(lines[index]);
                index++;
            }
            const blockStyle = {};
            const inner = renderBlockInline(paragraph.join('\n'), userCache, allowDecorations, blockStyle);
            if (inner === null) return null;
            parts.push(`<p${blockStyleAttr(blockStyle)}>${inner}</p>`);
        }
        return parts.join('');
    }

    // 対象の中身と脚注の内容は、段落の外枠なしで組み立てる。
    function renderSpecialInline(source, userCache, allowDecorations, allowAnimations, hasAttachment, sharedPlaceholders = null) {
        if (source.includes('\n')) return null;
        let text = source;
        let placeholders = sharedPlaceholders;
        if (SPECIAL_MARKER_PATTERN.test(source) && !source.includes('\uE002')) {
            const html = renderSpecialText(
                source, userCache, allowDecorations, allowAnimations, hasAttachment,
            );
            if (html === null) return null;
            if (!html.startsWith('<p>') || !html.endsWith('</p>')) return null;
            return html.slice(3, -4);
        }
        if (!placeholders) placeholders = [];
        const plain = renderPlainInline(text, userCache);
        if (plain !== null) return plain;
        if (allowDecorations) {
            const decorated = renderDecoratedInline(text, userCache, true, null);
            if (decorated !== null) return decorated;
        }
        const simple = renderSimpleInlineInner(text, userCache);
        if (simple !== null) return simple;
        if (text === '') return '';
        return null;
    }

    return renderSpecialText;
}
