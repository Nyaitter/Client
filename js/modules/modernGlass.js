// Modern Style の液体ガラス：要素ごとに SVG 変位マップを作り、
// 浮遊する面の背後を縁の帯だけ曲げる。中心は曲げない。
// backdrop-filter に url() が使えないブラウザでは何もしない。
// その場合は CSS のぼかしだけの足場が残る。

const SELECTOR = '#left-nav, .modal-overlay .post-form, .mobile-sidebar-menu, .nui-modal, .modal-content';
const SVG_NS = 'http://www.w3.org/2000/svg';
// 変位の強さの既定値。面ごとに CSS の --modern-glass-scale で変える。
const DEFAULT_SCALE = 56;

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
    const band = Math.max(7, Math.min(26, 0.56 * r));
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
                // 縁で一番曲がり、内側へ向かってなめらかに弱まる。
                // 帯の中でできるだけ広く曲げて、縁のレンズらしく見せる。
                const m = (1 - t) ** 1.6;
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
    return Math.min(150, Math.max(0, value));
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
        `url(#${id}) blur(0.75px) saturate(170%)`;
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
