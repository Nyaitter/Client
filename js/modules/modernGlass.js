// Modern Style の液体ガラス：要素ごとに SVG 変位マップを作り、
// 浮遊する面の背後を縁の帯だけ曲げる。中心は曲げない。
// backdrop-filter に url() が使えないブラウザでは何もしない。
// その場合は CSS のぼかしだけの足場が残る。

const SELECTOR = '#left-nav, .modal-overlay .post-form, .mobile-sidebar-menu, .nui-modal, .modal-content';
const SVG_NS = 'http://www.w3.org/2000/svg';
// 変位の強さの既定値。面ごとに CSS の --modern-glass-scale で変える。
const DEFAULT_SCALE = 16;

let svg = null;
let mutationObserver = null;
let resizeObserver = null;
let pending = null;
let enabled = false;
let counter = 0;
let supported = null;

// 角丸四角形の符号付き距離。内側が負。
function roundedRectSdf(px, py, cx, cy, hx, hy, r) {
    const qx = Math.abs(px - cx) - (hx - r);
    const qy = Math.abs(py - cy) - (hy - r);
    const ax = Math.max(qx, 0);
    const ay = Math.max(qy, 0);
    return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

function buildMapDataUrl(width, height, radius) {
    const maxSide = 480;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const w = Math.max(32, Math.round(width * scale));
    const h = Math.max(32, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(w, h);
    const data = image.data;
    const r = Math.min(radius, width / 2, height / 2);
    const band = Math.max(6, Math.min(20, 0.6 * r));
    const sx = w / width;
    const sy = h / height;
    const eps = 1;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const px = (x + 0.5) / sx;
            const py = (y + 0.5) / sy;
            const d = roundedRectSdf(px, py, width / 2, height / 2, width / 2, height / 2, r);
            let dx = 0;
            let dy = 0;
            if (d < 0 && d > -band) {
                const t = (d + band) / band;
                // 帯の両端で 0 になり、真ん中で一番曲がる。両端では
                // 傾きも 0 にして、屈折の境目に線が出ないようにする。
                const m = Math.sin(t * Math.PI) ** 2;
                const gx =
                    roundedRectSdf(px + eps, py, width / 2, height / 2, width / 2, height / 2, r) -
                    roundedRectSdf(px - eps, py, width / 2, height / 2, width / 2, height / 2, r);
                const gy =
                    roundedRectSdf(px, py + eps, width / 2, height / 2, width / 2, height / 2, r) -
                    roundedRectSdf(px, py - eps, width / 2, height / 2, width / 2, height / 2, r);
                const len = Math.hypot(gx, gy) || 1;
                dx = (-gx / len) * m;
                dy = (-gy / len) * m;
            }
            const i = (y * w + x) * 4;
            data[i] = Math.max(0, Math.min(255, Math.round(128 + dx * 127)));
            data[i + 1] = Math.max(0, Math.min(255, Math.round(128 + dy * 127)));
            data[i + 2] = 128;
            data[i + 3] = 255;
        }
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
}

function ensureSvg() {
    if (svg) return svg;
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    const defs = document.createElementNS(SVG_NS, 'defs');
    svg.appendChild(defs);
    document.body.appendChild(svg);
    return svg;
}

// アプリは html を --app-scale で zoom している。SVG フィルタの
// userSpaceOnUse は zoom 前の px で測られるので、見た目の px をこの倍率で
// 割って渡す。渡さないとフィルタの範囲が要素の左 80% で切れ、右端と下端だけ
// 屈折もぼかしも掛からない面になる。
function userUnitsPerPixel(element, rect) {
    const layoutWidth = element.offsetWidth;
    if (!layoutWidth || !rect.width) return 1;
    return layoutWidth / rect.width;
}

function readRadius(element) {
    const raw = getComputedStyle(element).borderRadius.split(' ')[0] || '0';
    const value = parseFloat(raw);
    return Number.isFinite(value) ? value : 0;
}

// 面ごとの屈折の強さ。縁の帯の幅は面の大きさで決まるので、同じ数値でも
// 広い面では弱く、狭い面では強く見える。強い面は CSS 側で数値を上げる。
function readScale(element) {
    const raw = getComputedStyle(element).getPropertyValue('--modern-glass-scale').trim();
    const value = Number.parseFloat(raw);
    if (!Number.isFinite(value)) return DEFAULT_SCALE;
    return Math.min(60, Math.max(0, value));
}

function attach(element) {
    if (element.dataset.modernGlass) return;
    // ガラスの内側のガラスは付けない。外側の屈折だけで見る。
    // 付け直しの順番で内側が先に付いていたら、ここで外す。
    if (element.parentElement?.closest('[data-modern-glass]')) return;
    const rect = element.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) {
        pending?.add(element);
        resizeObserver?.observe(element);
        return;
    }
    pending?.delete(element);
    const id = `modern-glass-${++counter}`;
    const unit = userUnitsPerPixel(element, rect);
    const width = rect.width * unit;
    const height = rect.height * unit;
    // 領域は要素より数px広く取る。ぴったりにすると端の1pxで切れる。
    const pad = 4 * unit;
    const defs = ensureSvg().querySelector('defs');
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.setAttribute('id', id);
    filter.setAttribute('filterUnits', 'userSpaceOnUse');
    filter.setAttribute('primitiveUnits', 'userSpaceOnUse');
    filter.setAttribute('x', String(-pad));
    filter.setAttribute('y', String(-pad));
    filter.setAttribute('width', String(width + pad * 2));
    filter.setAttribute('height', String(height + pad * 2));
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const image = document.createElementNS(SVG_NS, 'feImage');
    image.setAttribute('href', buildMapDataUrl(rect.width, rect.height, readRadius(element)));
    image.setAttribute('x', '0');
    image.setAttribute('y', '0');
    image.setAttribute('width', String(width));
    image.setAttribute('height', String(height));
    image.setAttribute('preserveAspectRatio', 'none');
    image.setAttribute('result', 'map');
    const displace = document.createElementNS(SVG_NS, 'feDisplacementMap');
    displace.setAttribute('in', 'SourceGraphic');
    displace.setAttribute('in2', 'map');
    displace.setAttribute('scale', String(readScale(element) * unit));
    displace.setAttribute('xChannelSelector', 'R');
    displace.setAttribute('yChannelSelector', 'G');
    filter.appendChild(image);
    filter.appendChild(displace);
    defs.appendChild(filter);
    element.dataset.modernGlass = id;
    element.dataset.modernGlassSize = `${Math.round(rect.width)}x${Math.round(rect.height)}`;
    element.style.backdropFilter =
        `url(#${id}) blur(2px) saturate(150%)`;
    element.style.webkitBackdropFilter = element.style.backdropFilter;
    for (const child of element.querySelectorAll('[data-modern-glass]')) {
        detach(child);
    }
    resizeObserver?.observe(element);
}

function detach(element) {
    const id = element.dataset.modernGlass;
    if (!id) return;
    pending?.delete(element);
    document.getElementById(id)?.remove();
    delete element.dataset.modernGlass;
    delete element.dataset.modernGlassSize;
    element.style.backdropFilter = '';
    element.style.webkitBackdropFilter = '';
    resizeObserver?.unobserve(element);
}

function scan(root = document) {
    for (const element of root.querySelectorAll(SELECTOR)) attach(element);
    if (root instanceof Element && root.matches?.(SELECTOR)) attach(root);
}

function onResize(entries) {
    for (const entry of entries) {
        const element = entry.target;
        if (!element.isConnected) {
            pending?.delete(element);
            resizeObserver?.unobserve(element);
            continue;
        }
        if (!element.dataset.modernGlass) {
            attach(element);
            continue;
        }
        const rect = element.getBoundingClientRect();
        const key = `${Math.round(rect.width)}x${Math.round(rect.height)}`;
        const old = element.dataset.modernGlassSize?.split('x').map(Number) || [];
        // 1px の揺れで変位マップを作り直すと遷移中に詰まるため、
        // 4px を超える変化のときだけ作り直す。
        if (
            element.dataset.modernGlassSize === key ||
            (old.length === 2 &&
                Math.abs(old[0] - Math.round(rect.width)) <= 4 &&
                Math.abs(old[1] - Math.round(rect.height)) <= 4)
        ) {
            continue;
        }
        detach(element);
        attach(element);
    }
}

function supportsRefraction() {
    if (supported === null) {
        try {
            supported =
                typeof CSS !== 'undefined' &&
                CSS.supports('backdrop-filter', 'url(#modern-glass-probe)') &&
                !window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
        } catch (_) {
            supported = false;
        }
    }
    return supported;
}

export function setModernGlassEnabled(on) {
    if (on === enabled) return;
    enabled = on;
    if (!on) {
        mutationObserver?.disconnect();
        mutationObserver = null;
        resizeObserver?.disconnect();
        resizeObserver = null;
        pending?.clear();
        pending = null;
        for (const element of document.querySelectorAll('[data-modern-glass]')) {
            detach(element);
        }
        svg?.remove();
        svg = null;
        return;
    }
    if (!supportsRefraction()) return;
    pending = new Set();
    resizeObserver = new ResizeObserver(onResize);
    scan();
    mutationObserver = new MutationObserver((records) => {
        for (const record of records) {
            for (const node of record.addedNodes) {
                if (node instanceof Element) scan(node);
            }
        }
    });
    mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
    });
}

// ボタンの液体効果：カーソルが近づくとボタンが引力で引っ張られた
// ように寄る。雫なので、寄るほど少し膨らむ。ホバーできるポインタの
// ときだけ付ける。
let liquidButtonsOn = false;
let liquidButtonsFrame = null;
let liquidPointer = null;

const LIQUID_TARGETS = '.nui-button, .nui-button-secondary, .nav-item-post';
// ボタンの周りこの距離まで近づくと引き寄せられる。
const LIQUID_RADIUS = 64;
// 一番近いときの寄り幅と膨らみ。
const LIQUID_MAX_PULL = 12;
const LIQUID_MAX_SWELL = 0.06;
// ボタンごとの引きの目標と現在値。目標へばねで寄せて、離すと戻る。
const liquidPulls = new Map();

function liquidRecord(button) {
    let record = liquidPulls.get(button);
    if (!record) {
        record = { targetX: 0, targetY: 0, targetScale: 1, x: 0, y: 0, scale: 1, vx: 0, vy: 0, vs: 0 };
        liquidPulls.set(button, record);
    }
    return record;
}

// display:none の要素だけでなく、position: fixed の要素でも正しく
// 判定する。offsetParent は fixed の要素で null になる。
function isLiquidShown(button) {
    return !button.disabled && button.getClientRects().length > 0;
}

const LIQUID_SETTLED_PULL = 0.08;
const LIQUID_SETTLED_SCALE = 0.001;

function writeLiquidPull(button, record) {
    if (
        Math.abs(record.x) < LIQUID_SETTLED_PULL &&
        Math.abs(record.y) < LIQUID_SETTLED_PULL &&
        Math.abs(record.scale - 1) < LIQUID_SETTLED_SCALE
    ) {
        button.style.removeProperty('--liquid-pull-x');
        button.style.removeProperty('--liquid-pull-y');
        button.style.removeProperty('--liquid-pull-scale');
        record.x = 0;
        record.y = 0;
        record.scale = 1;
        record.vx = 0;
        record.vy = 0;
        record.vs = 0;
        return true;
    }
    button.style.setProperty('--liquid-pull-x', `${record.x.toFixed(2)}px`);
    button.style.setProperty('--liquid-pull-y', `${record.y.toFixed(2)}px`);
    button.style.setProperty('--liquid-pull-scale', record.scale.toFixed(4));
    return false;
}

function stepLiquidButtons() {
    liquidButtonsFrame = null;
    // 目標はきまれたフレームで一度だけ測る。ポインタの移動ごとに
    // 計ると、ボタンの多い画面で重くなる。
    if (liquidPointer) updateLiquidTargets(liquidPointer);
    let moving = false;
    for (const [button, record] of liquidPulls) {
        if (!button.isConnected) {
            liquidPulls.delete(button);
            continue;
        }
        // ばねで目標へ寄せる。行き過ぎて戻るので、離したときも
        // ぷるんと戻る。
        record.vx += (record.targetX - record.x) * 0.22 - record.vx * 0.62;
        record.vy += (record.targetY - record.y) * 0.22 - record.vy * 0.62;
        record.vs += (record.targetScale - record.scale) * 0.22 - record.vs * 0.62;
        record.x += record.vx;
        record.y += record.vy;
        record.scale += record.vs;
        const settled = writeLiquidPull(button, record);
        const targetSettled =
            Math.abs(record.targetX) < LIQUID_SETTLED_PULL &&
            Math.abs(record.targetY) < LIQUID_SETTLED_PULL &&
            Math.abs(record.targetScale - 1) < LIQUID_SETTLED_SCALE;
        if (!settled || !targetSettled) moving = true;
    }
    if (moving) liquidButtonsFrame = requestAnimationFrame(stepLiquidButtons);
}

function requestLiquidStep() {
    if (liquidButtonsFrame === null) {
        liquidButtonsFrame = requestAnimationFrame(stepLiquidButtons);
    }
}

function resetLiquidPull(button) {
    const record = liquidRecord(button);
    record.targetX = 0;
    record.targetY = 0;
    record.targetScale = 1;
}

function onLiquidButtonsPointerMove(event) {
    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    liquidPointer = { x: event.clientX, y: event.clientY };
    requestLiquidStep();
}

function updateLiquidTargets(pointer) {
    for (const button of document.querySelectorAll(LIQUID_TARGETS)) {
        const record = liquidRecord(button);
        record.targetX = 0;
        record.targetY = 0;
        record.targetScale = 1;
        if (!isLiquidShown(button)) continue;
        const rect = button.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = pointer.x - cx;
        const dy = pointer.y - cy;
        const distance = Math.hypot(dx, dy);
        // 面の縁から LIQUID_RADIUS までを反応の範囲にする。
        const near = Math.max(0, rect.width / 2 + LIQUID_RADIUS - distance);
        if (near <= 0) continue;
        const k = Math.min(1, near / LIQUID_RADIUS);
        record.targetX = (dx / (distance || 1)) * LIQUID_MAX_PULL * k;
        record.targetY = (dy / (distance || 1)) * LIQUID_MAX_PULL * k;
        record.targetScale = 1 + LIQUID_MAX_SWELL * k;
    }
}

function onLiquidButtonsPointerLeave() {
    liquidPointer = null;
    for (const button of liquidPulls.keys()) resetLiquidPull(button);
    requestLiquidStep();
}

export function setLiquidButtonsEnabled(on) {
    if (on === liquidButtonsOn) return;
    liquidButtonsOn = on;
    if (!on) {
        document.removeEventListener('pointermove', onLiquidButtonsPointerMove);
        document.removeEventListener('pointerleave', onLiquidButtonsPointerLeave);
        if (liquidButtonsFrame !== null) {
            cancelAnimationFrame(liquidButtonsFrame);
            liquidButtonsFrame = null;
        }
        for (const button of liquidPulls.keys()) {
            button.style.removeProperty('--liquid-pull-x');
            button.style.removeProperty('--liquid-pull-y');
            button.style.removeProperty('--liquid-pull-scale');
        }
        liquidPulls.clear();
        liquidPointer = null;
        return;
    }
    if (
        typeof window === 'undefined' ||
        !window.matchMedia('(hover: hover)').matches ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
        return;
    }
    document.addEventListener('pointermove', onLiquidButtonsPointerMove, { passive: true });
    document.addEventListener('pointerleave', onLiquidButtonsPointerLeave, { passive: true });
}
