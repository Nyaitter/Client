// SVG絵文字のうち、コードの中で currentColor を使っているものを
// 画像ではなくコードとして取り込み、表示場所の文字色が効くようにする。

const MAX_SVG_BYTES = 512 * 1024;

const ALLOWED_ELEMENTS = new Set([
    'svg', 'g', 'defs', 'title', 'desc', 'path', 'circle', 'ellipse', 'rect',
    'line', 'polyline', 'polygon', 'text', 'tspan', 'textpath', 'use',
    'symbol', 'clippath', 'mask', 'pattern', 'lineargradient',
    'radialgradient', 'stop', 'marker',
]);

const MAX_SVG_CACHE_ENTRIES = 200;

const svgCache = new Map();

function isSafeStyleValue(value) {
    return !/url\s*\(|image-set\s*\(|cross-fade\s*\(|expression\s*\(|javascript:|-moz-binding/i.test(value);
}

const ALLOWED_STYLE_PROPERTIES = new Set([
    'fill', 'fill-opacity', 'fill-rule', 'clip-rule',
    'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
    'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset',
    'stroke-miterlimit',
    'opacity', 'color',
    'font-family', 'font-size', 'font-weight', 'font-style',
    'text-anchor', 'letter-spacing', 'word-spacing', 'line-height',
    'visibility', 'display',
]);

function sanitizeStyleAttribute(value) {
    const kept = [];
    for (const declaration of String(value).split(';')) {
        const colon = declaration.indexOf(':');
        if (colon < 0) continue;
        const property = declaration.slice(0, colon).trim().toLowerCase();
        const declValue = declaration.slice(colon + 1).trim();
        if (!property || !declValue) continue;
        if (!ALLOWED_STYLE_PROPERTIES.has(property)) continue;
        if (!isSafeStyleValue(declValue)) continue;
        kept.push(`${property}:${declValue}`);
    }
    return kept.join(';');
}

const MAX_TRANSFORM_SCALE = 2;

function clampTransformScale(value) {
    const clamp = (number) => Math.max(-MAX_TRANSFORM_SCALE, Math.min(MAX_TRANSFORM_SCALE, number));
    return String(value)
        .replace(/scale\(\s*(-?[\d.]+)(?:\s*[, ]\s*(-?[\d.]+))?\s*\)/g, (whole, sx, sy) => {
            const x = clamp(Number(sx));
            return sy === undefined ? `scale(${x})` : `scale(${x} ${clamp(Number(sy))})`;
        })
        .replace(/matrix\(\s*([^)]*)\)/g, (whole, args) => {
            const parts = args.split(/[\s,]+/).filter(Boolean);
            if (parts.length !== 6) return whole;
            const clamped = parts.map((part, index) => (
                index < 4 ? String(clamp(Number(part) || 0)) : part
            ));
            return `matrix(${clamped.join(' ')})`;
        });
}

function svgIdPrefix(text) {
    let hash = 5381;
    for (let index = 0; index < text.length; index++) {
        hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
    }
    return `se-${hash.toString(36)}-`;
}

function collectSvgIds(root) {
    const ids = new Map();
    const walker = (element) => {
        for (const attr of Array.from(element.attributes || [])) {
            if (attr.name.toLowerCase() === 'id' && attr.value) ids.set(attr.value, true);
        }
        for (const child of Array.from(element.childNodes || [])) {
            if (child.nodeType === Node.ELEMENT_NODE) walker(child);
        }
    };
    walker(root);
    return ids;
}

function rewriteSvgFragmentReferences(value, prefix, knownIds) {
    return String(value).replace(/url\(\s*['"]?#([^)'"]+)['"]?\s*\)/gi, (whole, id) => (
        knownIds.has(id) ? `url(#${prefix}${id})` : 'none'
    ));
}

function cleanSvgElement(element, prefix, knownIds) {
    for (const attr of Array.from(element.attributes || [])) {
        const name = attr.name.toLowerCase();
        const value = attr.value || '';
        if (name.startsWith('on')) {
            element.removeAttribute(attr.name);
            continue;
        }
        if (name === 'id') {
            if (value && knownIds.has(value)) element.setAttribute(attr.name, `${prefix}${value}`);
            else element.removeAttribute(attr.name);
            continue;
        }
        if (name === 'overflow') {
            element.removeAttribute(attr.name);
            continue;
        }
        if (name === 'href' || name.endsWith(':href')) {
            if (!value.trim().startsWith('#')) {
                element.removeAttribute(attr.name);
            } else {
                const id = value.trim().slice(1);
                if (knownIds.has(id)) element.setAttribute(attr.name, `#${prefix}${id}`);
                else element.removeAttribute(attr.name);
            }
            continue;
        }
        if (name === 'style') {
            const cleaned = sanitizeStyleAttribute(value);
            if (cleaned) element.setAttribute('style', cleaned);
            else element.removeAttribute(attr.name);
            continue;
        }
        if (name === 'transform') {
            element.setAttribute(attr.name, clampTransformScale(value));
            continue;
        }
        if (/url\s*\(/i.test(value)) {
            if (/url\(\s*['"]?#/i.test(value)) {
                element.setAttribute(attr.name, rewriteSvgFragmentReferences(value, prefix, knownIds));
            } else {
                element.removeAttribute(attr.name);
            }
        }
    }
    for (const child of Array.from(element.childNodes)) {
        if (child.nodeType === Node.COMMENT_NODE) {
            child.remove();
            continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        if (!ALLOWED_ELEMENTS.has(child.tagName.toLowerCase())) {
            child.remove();
            continue;
        }
        cleanSvgElement(child, prefix, knownIds);
    }
}

function sanitizeSvg(text) {
    if (!text || text.length > MAX_SVG_BYTES) return null;
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== 'svg') return null;
    const prefix = svgIdPrefix(text);
    cleanSvgElement(root, prefix, collectSvgIds(root));
    return new XMLSerializer().serializeToString(root);
}

async function fetchSvgText(url) {
    try {
        const response = await fetch(url, { credentials: 'include' });
        if (response.ok) return await response.text();
    } catch (_) {}
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
}

function loadSvg(url) {
    if (!svgCache.has(url)) {
        svgCache.set(
            url,
            (async () => {
                try {
                    const markup = sanitizeSvg(await fetchSvgText(url));
                    if (!markup) return null;
                    return { markup, usesCurrentColor: /currentcolor/i.test(markup) };
                } catch (_) {
                    return null;
                }
            })(),
        );
        while (svgCache.size > MAX_SVG_CACHE_ENTRIES) {
            svgCache.delete(svgCache.keys().next().value);
        }
    }
    return svgCache.get(url);
}

function isSvgUrl(url) {
    try {
        return new URL(url, window.location.href).pathname.toLowerCase().endsWith('.svg');
    } catch (_) {
        return false;
    }
}

function replaceImageWithSvg(img, markup) {
    const template = document.createElement('template');
    template.innerHTML = markup;
    const svg = template.content.querySelector('svg');
    if (!svg) return;
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.setAttribute('class', `${img.className || ''} svg-emoji-inline`.trim());
    const style = img.getAttribute('style');
    if (style) svg.setAttribute('style', style);
    if (img.dataset.emojiId) svg.dataset.emojiId = img.dataset.emojiId;
    svg.setAttribute('role', 'img');
    const alt = img.getAttribute('alt');
    if (alt) svg.setAttribute('aria-label', alt);
    else svg.setAttribute('aria-hidden', 'true');
    img.replaceWith(svg);
}

function upgradeSvgEmojiImage(img) {
    if (!(img instanceof HTMLImageElement)) return;
    if (img.dataset.svgEmojiState) return;
    const url = img.currentSrc || img.src || '';
    if (!url) return;
    if (!img.hasAttribute('data-svg-emoji') && !isSvgUrl(url)) return;
    img.dataset.svgEmojiState = 'loading';
    loadSvg(url).then((result) => {
        if (!result || !result.usesCurrentColor || !img.isConnected) {
            if (img.isConnected) img.dataset.svgEmojiState = 'done';
            else delete img.dataset.svgEmojiState;
            return;
        }
        img.dataset.svgEmojiState = 'done';
        replaceImageWithSvg(img, result.markup);
    });
}

function processSvgEmojiNode(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return;
    if (node instanceof HTMLImageElement) upgradeSvgEmojiImage(node);
    if (typeof node.querySelectorAll === 'function') {
        node.querySelectorAll('img.nyaitter-emoji, img[data-svg-emoji]').forEach(upgradeSvgEmojiImage);
    }
}

let observer = null;

export function startSvgEmojiObserver() {
    if (observer || typeof document === 'undefined') return;
    observer = new MutationObserver((records) => {
        for (const record of records) {
            for (const node of record.addedNodes) processSvgEmojiNode(node);
        }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    processSvgEmojiNode(document.documentElement);
}

startSvgEmojiObserver();
