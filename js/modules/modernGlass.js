// Modern Style の液体ガラス：要素ごとに SVG 変位マップを作り、
// 浮遊する面の背後を縁の帯だけ曲げる。中心は曲げない。
// backdrop-filter に url() が使えないブラウザでは何もしない。
// その場合は CSS のぼかしだけの足場が残る。

const SELECTOR = '#page-header, #left-nav, .modal-overlay .post-form, .mobile-sidebar-menu, .timeline-tabs-sticky-container, #profile-tabs, #profile-sub-tabs-container, .settings-group-list, .group-ui-page-heading, #nav-menu-top > .nav-item-post';
const SVG_NS = 'http://www.w3.org/2000/svg';

let svg = null;
let mutationObserver = null;
let resizeObserver = null;
let profileObserver = null;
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
    const maxSide = 320;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const w = Math.max(32, Math.round(width * scale));
    const h = Math.max(32, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(w, h);
    const data = image.data;
    const r = Math.min(radius, w / 2, h / 2);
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
                // 帯の両端で 0 になり、真ん中で一番曲がる。縁で急に
                // 0 へ落ちると、屈折の境目が不自然に見える。
                const m = Math.sin(t * Math.PI);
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

function readRadius(element) {
    const raw = getComputedStyle(element).borderRadius.split(' ')[0] || '0';
    const value = parseFloat(raw);
    return Number.isFinite(value) ? value : 0;
}

function attach(element) {
    if (element.dataset.modernGlass) return;
    if (element.id === 'page-header' && !profileHeaderGlassReady()) {
        pending?.add(element);
        return;
    }
    const rect = element.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) {
        pending?.add(element);
        resizeObserver?.observe(element);
        return;
    }
    pending?.delete(element);
    const id = `modern-glass-${++counter}`;
    const defs = ensureSvg().querySelector('defs');
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.setAttribute('id', id);
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    filter.setAttribute('width', String(rect.width));
    filter.setAttribute('height', String(rect.height));
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const image = document.createElementNS(SVG_NS, 'feImage');
    image.setAttribute('href', buildMapDataUrl(rect.width, rect.height, readRadius(element)));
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

// プロフィールのヘッダーは、ヘッダーになってから屈折を付ける。
// 上の段階では CSS のぼかしだけが reveal に従って付く。
function profileHeaderGlassReady() {
    if (document.body.dataset.activeScreen !== 'profile-screen') return true;
    const reveal = Number.parseFloat(
        document.documentElement.style.getPropertyValue('--profile-header-reveal'),
    );
    return Number.isFinite(reveal) && reveal >= 1;
}

function syncProfileHeaderGlass() {
    const header = document.getElementById('page-header');
    if (!header) return;
    if (profileHeaderGlassReady()) {
        if (!header.dataset.modernGlass) attach(header);
    } else if (header.dataset.modernGlass) {
        detach(header);
    }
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
        profileObserver?.disconnect();
        profileObserver = null;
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
    profileObserver = new MutationObserver(() => syncProfileHeaderGlass());
    profileObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['style'],
    });
    profileObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['data-active-screen'],
    });
    syncProfileHeaderGlass();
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
// ように寄り、色が背景色からボタンの色へ滑らかに移る。ホバーできる
// ポインタのときだけ付ける。
let liquidButtonsOn = false;
let liquidButtonsFrame = null;
let liquidButtonsPointer = null;

function updateLiquidButtons() {
    liquidButtonsFrame = null;
    const pointer = liquidButtonsPointer;
    if (!pointer) return;
    const RADIUS = 120;
    const MAX_PULL = 5;
    for (const button of document.querySelectorAll('.nui-button')) {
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
        for (const button of document.querySelectorAll('.nui-button')) {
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
