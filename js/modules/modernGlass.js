// Modern Style の液体ガラス：要素ごとに SVG 変位マップを作り、
// 浮遊する面の背後を縁の帯だけ曲げる。中心は曲げない。
// SVG の屈折が描画できないときは、CSS のぼかしと面の色を使う。

const SELECTOR = '#left-nav, .modal-overlay .post-form, .mobile-sidebar-menu, .nui-modal, .modal-content';
const SVG_NS = 'http://www.w3.org/2000/svg';

let svg = null;
let mutationObserver = null;
let resizeObserver = null;
let pending = null;
let enabled = false;
let counter = 0;
let transparencyPreference = null;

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
    if (!ctx) return null;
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
    document.documentElement.setAttribute('data-modern-glass-refraction', '');
    return svg;
}

function readRadius(element) {
    const raw = getComputedStyle(element).borderRadius.split(' ')[0] || '0';
    const value = parseFloat(raw);
    return Number.isFinite(value) ? value : 0;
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
    const dataUrl = buildMapDataUrl(rect.width, rect.height, readRadius(element));
    if (!dataUrl) {
        resizeObserver?.unobserve(element);
        return;
    }
    const id = `modern-glass-${++counter}`;
    const defs = ensureSvg().querySelector('defs');
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.setAttribute('id', id);
    filter.setAttribute('filterUnits', 'userSpaceOnUse');
    filter.setAttribute('primitiveUnits', 'userSpaceOnUse');
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    filter.setAttribute('width', String(rect.width));
    filter.setAttribute('height', String(rect.height));
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const image = document.createElementNS(SVG_NS, 'feImage');
    image.setAttribute('href', dataUrl);
    image.setAttribute('x', '0');
    image.setAttribute('y', '0');
    image.setAttribute('width', String(rect.width));
    image.setAttribute('height', String(rect.height));
    image.setAttribute('preserveAspectRatio', 'none');
    image.setAttribute('result', 'map');
    const displace = document.createElementNS(SVG_NS, 'feDisplacementMap');
    displace.setAttribute('in', 'SourceGraphic');
    displace.setAttribute('in2', 'map');
    displace.setAttribute('scale', '16');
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
    const url = 'url(#modern-glass-probe)';
    // WebKit は構文を受理しても SVG の背面フィルターを描画しない（WebKit #245510）。
    return globalThis.CSS?.supports?.('backdrop-filter', url)
        && !globalThis.CSS.supports('-webkit-backdrop-filter', url);
}

function stopRefraction() {
    document.documentElement.removeAttribute('data-modern-glass-refraction');
    mutationObserver?.disconnect();
    mutationObserver = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    pending = null;
    for (const element of document.querySelectorAll('[data-modern-glass]')) detach(element);
    svg?.remove();
    svg = null;
}

function syncRefraction() {
    if (!enabled) return;
    if (transparencyPreference?.matches) {
        stopRefraction();
        return;
    }
    if (resizeObserver) return;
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

export function setModernGlassEnabled(on) {
    if (on === enabled) return;
    enabled = on;
    if (!on) {
        transparencyPreference?.removeEventListener?.('change', syncRefraction);
        transparencyPreference = null;
        stopRefraction();
        return;
    }
    if (!supportsRefraction() || typeof ResizeObserver !== 'function' || typeof MutationObserver !== 'function') return;
    transparencyPreference = window.matchMedia('(prefers-reduced-transparency: reduce)');
    transparencyPreference.addEventListener?.('change', syncRefraction);
    syncRefraction();
}

// ボタンの液体効果：カーソルが近づくとボタンが引力で引っ張られた
// ように寄り、色が背景色からボタンの色へ滑らかに移る。ホバーできる
// ポインタのときだけ付ける。
let liquidButtonsOn = false;
let liquidButtonsFrame = null;
let liquidButtonsPointer = null;

function updateLiquidButtons() {
    liquidButtonsFrame = null;
    const pointer = liquidButtonsPointer;
    if (!pointer) return;
    const RADIUS = 200;
    const MAX_PULL = 10;
    for (const button of document.querySelectorAll('.nui-button, .nui-button-secondary, .nav-item-post')) {
        if (button.disabled || button.offsetParent === null) {
            button.style.removeProperty('--liquid-x');
            button.style.removeProperty('--liquid-y');
            button.style.removeProperty('--liquid-pull-x');
            button.style.removeProperty('--liquid-pull-y');
            continue;
        }
        const rect = button.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = pointer.x - cx;
        const dy = pointer.y - cy;
        const distance = Math.hypot(dx, dy);
        const near = Math.max(0, rect.width / 2 + RADIUS - distance);
        if (near <= 0) {
            button.style.removeProperty('--liquid-x');
            button.style.removeProperty('--liquid-y');
            button.style.removeProperty('--liquid-pull-x');
            button.style.removeProperty('--liquid-pull-y');
            continue;
        }
        const k = near / RADIUS;
        button.style.setProperty('--liquid-x', `${((pointer.x - rect.left) / rect.width * 100).toFixed(1)}%`);
        button.style.setProperty('--liquid-y', `${((pointer.y - rect.top) / rect.height * 100).toFixed(1)}%`);
        button.style.setProperty('--liquid-pull-x', `${(dx / (distance || 1) * MAX_PULL * k).toFixed(2)}px`);
        button.style.setProperty('--liquid-pull-y', `${(dy / (distance || 1) * MAX_PULL * k).toFixed(2)}px`);
    }
}

function onLiquidButtonsPointerMove(event) {
    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    liquidButtonsPointer = { x: event.clientX, y: event.clientY };
    if (liquidButtonsFrame === null) {
        liquidButtonsFrame = requestAnimationFrame(updateLiquidButtons);
    }
}

export function setLiquidButtonsEnabled(on) {
    if (on === liquidButtonsOn) return;
    liquidButtonsOn = on;
    if (!on) {
        document.removeEventListener('pointermove', onLiquidButtonsPointerMove);
        if (liquidButtonsFrame !== null) {
            cancelAnimationFrame(liquidButtonsFrame);
            liquidButtonsFrame = null;
        }
        liquidButtonsPointer = null;
        for (const button of document.querySelectorAll('.nui-button, .nui-button-secondary, .nav-item-post')) {
            button.style.removeProperty('--liquid-x');
            button.style.removeProperty('--liquid-y');
            button.style.removeProperty('--liquid-pull-x');
            button.style.removeProperty('--liquid-pull-y');
        }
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
}
