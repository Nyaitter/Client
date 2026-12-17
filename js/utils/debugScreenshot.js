import { createIconElement } from '../icons.js';

// 元のノードは複製しない。実測した位置と、参照先を持たない描画スタイルだけを
// 空の XHTML に写してから SVG foreignObject に入れる。
const tags = new Set(('html head body title link meta script style noscript div span p article section main aside nav ' +
    'header footer a button input textarea select option label form fieldset legend img video audio iframe canvas svg ' +
    'path g circle rect line polyline polygon ul ol li table thead tbody tr td th h1 h2 h3 h4 h5 h6 br hr em small ' +
    'strong time pre code blockquote details summary dialog progress figure figcaption picture source template').split(' '));
const ids = new Set(('app-root main-content page-header page-header-main content-area left-nav nav-logo nav-menu-top ' +
    'nav-menu-bottom right-sidebar account-button mobile-sidebar-overlay loading-overlay timeline dm-conversation-container ' +
    'dm-list-items-wrapper dm-message-input post-modal image-preview-modal mainjs-error-overlay').split(' '));
const classes = new Set(('screen hidden active is-visible screen-enter screen-leave post post-content post-actions ' +
    'nav-item nav-active-indicator nav-item-post mobile-sidebar-panel mobile-sidebar-menu home-header-logo ' +
    'user-icon dialog modal-overlay modal-content dm-list-item dm-conversation-view dm-message-form dm-message ' +
    'dm-list-item-link timeline-tabs tab-button modern-dock-composer post-form-container nui-button nui-card ' +
    'settings-group-panel nui-section error-message spinner').split(' '));
const maskTags = new Set(['input', 'textarea', 'select', 'img', 'video', 'audio', 'canvas', 'iframe', 'svg', 'object', 'embed']);
const navIcons = ['home', 'explore', 'dm', 'notifications', 'settings', 'likes', 'stars', 'profile', 'groups'];
const n = value => Math.round(value * 10) / 10;
const bounds = rect => [n(rect.left), n(rect.top), n(rect.width), n(rect.height)];
const inside = (r, v) => r.width > 0 && r.height > 0 && r.right > v.left && r.left < v.right && r.bottom > v.top && r.top < v.bottom;

function box(parent, rect) {
    const el = document.createElement('div');
    Object.assign(el.style, {
        boxSizing: 'border-box', position: 'absolute',
        left: n(rect.left - parent.x) + 'px', top: n(rect.top - parent.y) + 'px',
        width: n(rect.width) + 'px', height: n(rect.height) + 'px',
    });
    parent.el.append(el);
    return el;
}

// URL、変数、外部イメージ、独自の識別子を受け付けない。
function safePaint(value) {
    if (!value || value === 'none' || value.length > 1024) return '';
    const rest = value.replace(/(?:linear-gradient|radial-gradient|transparent|inset|rgb[a]?|color|srgb|blur|brightness|saturate|contrast|grayscale|opacity|px|deg|to|left|right|top|bottom|at|center|circle|ellipse)/g, '');
    return /^[\d.,()% +/e-]+$/.test(rest) ? value : '';
}

function styleBox(el, style) {
    for (const prop of ['backgroundColor', 'backgroundImage', 'boxShadow', 'filter', 'backdropFilter', 'webkitBackdropFilter']) {
        const value = safePaint(style[prop]);
        if (value) el.style[prop] = value;
    }
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        const key = 'border' + side;
        if (parseFloat(style[key + 'Width']) > 0) {
            el.style[key + 'Width'] = style[key + 'Width'];
            el.style[key + 'Style'] = style[key + 'Style'];
            el.style[key + 'Color'] = style[key + 'Color'];
        }
    }
    el.style.borderRadius = style.borderRadius;
    if (style.zIndex !== 'auto') el.style.zIndex = style.zIndex;
    if (style.opacity !== '1') el.style.opacity = style.opacity;
    if (style.overflowX !== 'visible') el.style.overflowX = 'hidden';
    if (style.overflowY !== 'visible') el.style.overflowY = 'hidden';
}

function maskContent(el, element, style) {
    // サイドメニューはアプリ同梱のアイコンを使う。画面内の SVG パス等は読まない。
    const link = element.localName === 'svg' && element.closest('#nav-menu-top a.nav-item, .mobile-sidebar-menu a.nav-item');
    const key = link && navIcons.find(name => link.matches(name === 'profile' ? '[href^="#profile/"]' :
        '[href="#' + (name === 'home' ? '' : name) + '"]'));
    if (key) {
        const glyph = createIconElement(key === 'groups' ? 'group' : key);
        glyph.setAttribute('width', '100%');
        glyph.setAttribute('height', '100%');
        glyph.setAttribute('fill', 'none');
        glyph.setAttribute('stroke', safePaint(style.color));
        glyph.setAttribute('stroke-width', '2');
        el.append(glyph);
    } else {
        const mask = document.createElement('div');
        Object.assign(mask.style, { width: '100%', height: '100%', borderRadius: 'inherit',
            backgroundColor: style.color, opacity: element.localName === 'svg' ? '0.55' : '0.2' });
        el.append(mask);
    }
}

export function captureViewport() {
    const view = window.visualViewport;
    const left = view?.offsetLeft || 0, top = view?.offsetTop || 0;
    const width = Math.ceil(view?.width || innerWidth), height = Math.ceil(view?.height || innerHeight);
    const viewport = { left, top, right: left + width, bottom: top + height };
    const root = { x: left, y: top, el: document.createElement('div') };
    Object.assign(root.el.style, { position: 'relative', width: width + 'px', height: height + 'px',
        overflow: 'hidden', backgroundColor: document.body.classList.contains('dark') ? '#18191d' : '#fff' });
    const tree = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    const parents = new WeakMap();
    const nodes = [];
    const range = document.createRange();
    let node = tree.currentNode, shapes = 0, truncated = false;
    while (node) {
        const parent = parents.get(node.parentElement) || root;
        if (nodes.length >= 25000 || shapes >= 8000) {
            truncated = true;
            break;
        }
        if (node.nodeType === Node.TEXT_NODE) {
            if (parent.visible && !parent.masked) {
                range.selectNodeContents(node);
                for (const rect of range.getClientRects()) {
                    if (!inside(rect, viewport)) continue;
                    if (++shapes >= 8000) { truncated = true; break; }
                    const bar = box(parent, {
                        left: rect.left, top: rect.top + rect.height * 0.22, width: rect.width, height: rect.height * 0.56,
                    });
                    Object.assign(bar.style, { borderRadius: '2px', backgroundColor: parent.ink, opacity: '0.65' });
                }
            }
        } else {
            const tag = node.localName;
            const index = nodes.length;
            const data = { parent: parent.index ?? null, tag: tags.has(tag) ? tag : 'other' };
            if (ids.has(node.id)) data.id = node.id;
            const names = Array.from(node.classList).filter(name => classes.has(name));
            if (names.length) data.classes = names;
            nodes.push(data);
            const state = { index, masked: parent.masked, el: parent.el, x: parent.x, y: parent.y };
            parents.set(node, state);
            if (!state.masked) {
                const rect = node.getBoundingClientRect();
                const style = getComputedStyle(node);
                state.masked = maskTags.has(tag) || node.isContentEditable || style.display === 'none';
                state.visible = style.visibility === 'visible' && inside(rect, viewport);
                if (state.visible) {
                    data.box = bounds(rect);
                    data.position = style.position;
                    if (style.zIndex !== 'auto') data.z = Number(style.zIndex);
                    if (node.scrollTop || node.scrollLeft) data.scroll = [n(node.scrollLeft), n(node.scrollTop)];
                    state.ink = style.color;
                    state.el = box(style.position === 'fixed' ? root : parent, rect);
                    shapes++;
                    styleBox(state.el, style);
                    state.x = rect.left + parseFloat(style.borderLeftWidth);
                    state.y = rect.top + parseFloat(style.borderTopWidth);
                    if (state.masked) maskContent(state.el, node, style);
                }
            }
        }
        node = tree.nextNode();
    }
    const html = new XMLSerializer().serializeToString(root.el);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
        '"><foreignObject width="100%" height="100%">' + html + '</foreignObject></svg>';
    return { svg, width, height, dom: { format: 'parent-index', truncated, nodes } };
}

export async function toPng({ svg, width, height }) {
    const image = new Image();
    await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
    const scale = Math.min(devicePixelRatio, 2, 4096 / Math.max(width, height), Math.sqrt(4000000 / (width * height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // foreignObject の描画・読み出しが許可されない場合は、空の PNG より元の SVG を残す。
    if (!context.getImageData(0, 0, 1, 1).data[3]) return null;
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}
