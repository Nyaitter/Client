// ドックの縁だけ SVG で背面を曲げる。未対応環境の縁は CSS で描く。
// 不透明なモーダルとその中の投稿欄には背面フィルターを付けない。

const DOCK_ID = 'left-nav';
const SVG_NS = 'http://www.w3.org/2000/svg';
// 変位の強さの既定値（0〜100）。面ごとに CSS の --modern-glass-scale で変える。
const DEFAULT_SCALE = 56;

// 縁の帯幅。角丸の半径に対する割合で、帯の外（内側の平坦部）は変位0のまま。
const BAND_RATIO = 0.60;
const BAND_MIN = 6;
const BAND_MAX = 16;
// 帯の中の変位のカーブ。(1 - v)^PROFILE_POWER（v は縁で0、平坦部との境界で1）。
// 縁で一番強く曲がり、内側へ向かって弱まって、平坦部との境界では傾き0でつながる。
const PROFILE_POWER = 1.45;
// 像が折り返して二重に映らない上限。変位の傾きが 1 を超えると、
// 同じ背景が帯の中と平坦部の両方に写り込む。
// 帯の縁での傾きは (A/B) * PROFILE_POWER なので、A/B は 1 より十分小さく保つ。
const MAX_SLOPE = 0.90;   // 帯の縁で残る像の伸びの下限 (1 - MAX_SLOPE)
const MAX_AMOUNT = (MAX_SLOPE * 0.99) / PROFILE_POWER; // 帯幅に対する変位の最大比
// 縁の色分散。赤と青で曲がり方をこれだけ変える（0 で無効）。
const DISPERSION = 0.05;

// 帯幅と、縁で背景を引き寄せる量（px）を面の大きさと強さから決める。
function glassParams(radius, strength) {
    const band = Math.max(BAND_MIN, Math.min(BAND_MAX, BAND_RATIO * radius));
    const amount = band * MAX_AMOUNT * (Math.min(100, Math.max(0, strength)) / 100);
    return { band, amount };
}

let svg = null;
let mutationObserver = null;
let dockTarget = null;
let resizeObserver = null;
let enabled = false;
let counter = 0;
let transparencyPreference = null;
const glassFilters = new WeakMap();
const dockMorphs = new WeakMap();
const GLASS_PAD = 4;
const PLAIN_GLASS = 'blur(1.4px) saturate(175%)';

// The collapsed dock retains its displacement map throughout the morph.
// Updating SVG primitive bounds and displacement strength avoids rasterising
// a new canvas at each animated height. In the expanded composer the
// refraction strength reaches zero; ordinary blur keeps the backdrop alive.
function applyDockGlass(element, state, rect = element.getBoundingClientRect()) {
    const glass = glassFilters.get(element);
    if (!glass || rect.width < 8 || rect.height < 8) return;
    const fraction = state.expanded ? 0 : Math.max(0, 1 - Math.max(0, rect.height - state.restHeight) / state.restHeight);
    const width = Math.round(rect.width * 10) / 10;
    const height = Math.round(rect.height * 10) / 10;
    const strength = Math.round(fraction * 1000) / 1000;
    if (glass.width !== width || glass.height !== height) {
        glass.filter.setAttribute('width', String(width + GLASS_PAD * 2));
        glass.filter.setAttribute('height', String(height + GLASS_PAD * 2));
        glass.image.setAttribute('width', String(width));
        glass.image.setAttribute('height', String(height));
        glass.width = width;
        glass.height = height;
    }
    if (glass.strength !== strength) {
        for (const { node, scale } of glass.displacements) node.setAttribute('scale', String(scale * strength));
        glass.strength = strength;
    }
    const backdrop = strength > 0 ? `url(#${glass.id}) ${PLAIN_GLASS}` : PLAIN_GLASS;
    if (glass.backdrop !== backdrop) {
        element.style.backdropFilter = backdrop;
        element.style.webkitBackdropFilter = backdrop;
        glass.backdrop = backdrop;
    }
}

export function beginDockGlassMorph(element, restHeight) {
    if (!element || !(restHeight > 0)) return;
    const state = { restHeight, expanded: false };
    dockMorphs.set(element, state);
    applyDockGlass(element, state);
}

export function finishDockGlassMorph(element, expanded = false) {
    const state = dockMorphs.get(element);
    if (!state) return;
    if (expanded) {
        state.expanded = true;
        applyDockGlass(element, state);
        return;
    }
    dockMorphs.delete(element);
    if (!glassFilters.has(element)) return;
    const rect = element.getBoundingClientRect();
    // A width change (rotation) legitimately needs a fresh resting map.
    if (mapNeedsRefresh(element, rect)) {
        detach(element);
        attach(element);
    } else {
        applyDockGlass(element, { restHeight: rect.height, expanded: false }, rect);
    }
}


// 角丸四角形の符号付き距離。内側が負。
function roundedRectSdf(px, py, cx, cy, hx, hy, r) {
    const qx = Math.abs(px - cx) - (hx - r);
    const qy = Math.abs(py - cy) - (hy - r);
    const ax = Math.max(qx, 0);
    const ay = Math.max(qy, 0);
    return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

function buildMapDataUrl(width, height, radius, band) {
    // 変位マップは表示の 2 倍まで細かく作る。拡大表示（高解像度の画面）でも
    // 帯の中のカーブが階段状にならない。
    const maxSide = 640;
    const scale = Math.min(2, maxSide / Math.max(width, height));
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
                // v: 縁で0、内側の平坦部との境界で1。
                // 変位は縁で一番大きく、内側へ向かって滑らかに 0 へ戻る。
                // 内側の平坦部は変位0（歪みなし）で、帯の中とも連続的につながる。
                const v = -d / band;
                const m = (1 - v) ** PROFILE_POWER;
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

function readRadius(element, rect) {
    const raw = getComputedStyle(element).borderRadius.split(' ')[0] || '0';
    const value = parseFloat(raw);
    if (!Number.isFinite(value)) return 0;
    // ピル型の 9999px のように実際の角丸より大きい指定は、短辺の半分に抑える。
    return Math.min(value, rect.width / 2, rect.height / 2);
}

// 面ごとの屈折の強さ（0〜100）。100 で、帯の縁で像が折り返さない上限
// （傾き MAX_SLOPE）いっぱいまで背景を引き寄せる。
function readScale(element) {
    const raw = getComputedStyle(element).getPropertyValue('--modern-glass-scale').trim();
    const value = Number.parseFloat(raw);
    if (!Number.isFinite(value)) return DEFAULT_SCALE;
    return Math.min(100, Math.max(0, value));
}

function attach(element) {
    if (element.dataset.modernGlass) return;
    // ガラスの内側のガラスは付けない。外側の屈折だけで見る。
    // 付け直しの順番で内側が先に付いていたら、ここで外す。
    if (element.parentElement?.closest('[data-modern-glass]')) return;
    const rect = element.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) {
        resizeObserver?.observe(element);
        return;
    }
    const id = `modern-glass-${++counter}`;
    const width = rect.width;
    const height = rect.height;
    const radius = readRadius(element, rect);
    const { band, amount } = glassParams(radius, readScale(element));
    const dataUrl = buildMapDataUrl(width, height, radius, band);
    if (!dataUrl) {
        resizeObserver?.unobserve(element);
        return;
    }
    // 領域は要素より数px広く取る。ぴったりにすると端の1pxで切れる。
    const pad = GLASS_PAD;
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
    image.setAttribute('href', dataUrl);
    image.setAttribute('x', '0');
    image.setAttribute('y', '0');
    image.setAttribute('width', String(width));
    image.setAttribute('height', String(height));
    image.setAttribute('preserveAspectRatio', 'none');
    image.setAttribute('result', 'map');
    // マップは 128 + 127・m で m（縁で1）を入れる。feDisplacementMap の変位は
    // scale × (チャンネル - 0.5) なので、縁でちょうど amount px になる scale。
    const scale = (amount * 255) / 127;
    filter.appendChild(image);
    const displacements = [];
    if (DISPERSION > 0) {
        // 縁で赤・緑・青の曲がり方をわずかに変える。赤は弱く、青は強く曲がり、
        // 縁のコントラストにうっすら虹色のフリンジが出て、プリズムらしく見える。
        const channels = [
            ['R', 1 - DISPERSION, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'],
            ['G', 1, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'],
            ['B', 1 + DISPERSION, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'],
        ];
        let previous = null;
        for (const [key, factor, matrix] of channels) {
            const d = document.createElementNS(SVG_NS, 'feDisplacementMap');
            d.setAttribute('in', 'SourceGraphic');
            d.setAttribute('in2', 'map');
            d.setAttribute('scale', String(scale * factor));
            displacements.push({ node: d, scale: scale * factor });
            d.setAttribute('xChannelSelector', 'R');
            d.setAttribute('yChannelSelector', 'G');
            d.setAttribute('result', `displaced-${key}`);
            const c = document.createElementNS(SVG_NS, 'feColorMatrix');
            c.setAttribute('in', `displaced-${key}`);
            c.setAttribute('type', 'matrix');
            c.setAttribute('values', matrix);
            c.setAttribute('result', `only-${key}`);
            filter.appendChild(d);
            filter.appendChild(c);
            if (previous) {
                const blend = document.createElementNS(SVG_NS, 'feBlend');
                blend.setAttribute('in', previous);
                blend.setAttribute('in2', `only-${key}`);
                blend.setAttribute('mode', 'screen');
                blend.setAttribute('result', `mixed-${key}`);
                filter.appendChild(blend);
                previous = `mixed-${key}`;
            } else {
                previous = `only-${key}`;
            }
        }
    } else {
        const displace = document.createElementNS(SVG_NS, 'feDisplacementMap');
        displace.setAttribute('in', 'SourceGraphic');
        displace.setAttribute('in2', 'map');
        displace.setAttribute('scale', String(scale));
        displacements.push({ node: displace, scale });
        displace.setAttribute('xChannelSelector', 'R');
        displace.setAttribute('yChannelSelector', 'G');
        filter.appendChild(displace);
    }
    defs.appendChild(filter);
    element.dataset.modernGlass = id;
    element.dataset.modernGlassSize = `${Math.round(rect.width)}x${Math.round(rect.height)}`;
    const backdrop = `url(#${id}) ${PLAIN_GLASS}`;
    glassFilters.set(element, { id, filter, image, displacements, width, height, strength: 1, backdrop });
    element.style.backdropFilter = backdrop;
    element.style.webkitBackdropFilter = backdrop;
    const morph = dockMorphs.get(element);
    if (morph) applyDockGlass(element, morph, rect);
    for (const child of element.querySelectorAll('[data-modern-glass]')) {
        detach(child);
    }
    resizeObserver?.observe(element);
}

function detach(element) {
    resizeObserver?.unobserve(element);
    const id = element.dataset.modernGlass;
    if (!id) return;
    document.getElementById(id)?.remove();
    delete element.dataset.modernGlass;
    delete element.dataset.modernGlassSize;
    glassFilters.delete(element);
    element.style.backdropFilter = '';
    element.style.webkitBackdropFilter = '';
}

// Only the dock shell can contain or replace the refraction target. A post,
// reaction, message, or composer descendant cannot change that target.
function syncDockTarget() {
    mutationObserver.disconnect();
    const next = document.getElementById(DOCK_ID);
    if (next !== dockTarget) {
        if (dockTarget) detach(dockTarget);
        dockTarget = next;
        if (dockTarget) attach(dockTarget);
    }
    const parent = dockTarget?.parentElement
        || document.querySelector('#app-root > .app-container')
        || document.getElementById('app-root') || document.body;
    for (let node = parent; node && node !== document.documentElement; node = node.parentElement) {
        mutationObserver.observe(node, { childList: true });
    }
}

function mapNeedsRefresh(element, rect) {
    const old = element.dataset.modernGlassSize?.split('x').map(Number) || [];
    // Do not build a new resting map for subpixel layout noise.
    return old.length !== 2 || Math.abs(old[0] - Math.round(rect.width)) > 4
        || Math.abs(old[1] - Math.round(rect.height)) > 4;
}

function onResize(entries) {
    for (const entry of entries) {
        const element = entry.target;
        if (element !== dockTarget || !element.isConnected) {
            detach(element);
            continue;
        }
        if (!element.dataset.modernGlass) {
            attach(element);
            continue;
        }
        const rect = element.getBoundingClientRect();
        const morph = dockMorphs.get(element);
        if (morph) {
            applyDockGlass(element, morph, rect);
            continue;
        }
        if (!mapNeedsRefresh(element, rect)) continue;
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
    if (dockTarget) detach(dockTarget);
    dockTarget = null;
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
    resizeObserver = new ResizeObserver(onResize);
    mutationObserver = new MutationObserver(syncDockTarget);
    syncDockTarget();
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
