import { clientBase } from './clientBase.js';
import { createIconElement, svgIcon } from '../icons.js';
import { t } from '../modules/i18n.js';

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
const chromeText = [
    ['.timeline-tab-button[data-tab="foryou"]', 'timeline.tab.foryou'],
    ['.timeline-tab-button[data-tab="all"]', 'timeline.tab.all'],
    ['.timeline-tab-button[data-tab="following"]', 'timeline.tab.following'],
    ['.timeline-tab-button[data-tab="announce"]', 'timeline.tab.announce_info'],
    ['#main-screen .markdown-editor-placeholder, #post-modal .markdown-editor-placeholder', 'composer.placeholder'],
    ['.post-form #post-submit-button, #left-nav .nav-item-post .nav-item-text', 'composer.submit'],
    ['button[data-action="refresh-realtime-timeline"]', 'timeline.new_posts'],
    ['#page-header-main #page-title:not(.dm-header-title)', {
        'main-screen': 'nav.home', 'dm-screen': 'nav.dm', 'settings-screen': 'settings.group.overview.title',
        'notifications-screen': 'nav.notifications', 'explore-screen': 'nav.explore',
        'post-detail-screen': 'composer.submit', 'likes-screen': 'nav.likes', 'stars-screen': 'nav.stars',
        'ranking-screen': 'nav.ranking',
    }],
];
const chromeIcons = [
    ['.nav-item-post > .nav-item-icon', 'send'], ['.header-back-btn', 'back'],
    ['.post-form .attachment-button', 'attachment'], ['.post-form .post-poll-button', 'poll'],
    ['.post-form .emoji-pic-button', 'emoji'], ['.post-form .post-announcement-button', 'megaphone'],
    ['.post-form .post-lock-button', 'lock'], ['.post-form .post-mask-button', 'mask'],
    ['.post-form .post-reply-control-button', 'reply_control'], ['.post-form .post-schedule-button', 'schedule'],
    ['.post-form .post-group-button', 'group'],
];
const cssGlyphs = {
    'reply-button': 'reply', 'repost-button': 'repost', 'like-button': 'likes',
    'impression-button': 'impressions', 'star-button': 'stars', 'post-menu-btn': 'more',
};
const fallbackIcons = {
    reply: svgIcon('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    impressions: svgIcon('<path d="M4 20v-6h3v6zM10.5 20V4h3v16zM17 20V9h3v11z"/>'),
    more: svgIcon('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
};
// 既存ロゴのアルファを縮小した定数。元ページの画像 URL を読んだり取得したりしない。
const logoMask = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACwAAAAzCAYAAADsBOpPAAAEUklEQVR42s2YS4gdRRSGv+6ZSWJAVAgmARV0oSDoJgiBuEwWLgSzEUFdCaIiiuAjPjERSQhJNIJoIMGdCG4MooIPUBFEBREhiAsfIAY1OEP0xuRmbne7mP+QQ9PVXd3TPXcKmu7bt6vOX3/959SpAzAP5ECmu7/s3QJwA0tthn7bDJAA1wOngUkNjnkEptCLouLKdP8USJ2BPgEDvCU7kwoMhm0hBrAf5BENPtsz2G2OnLwPwLYsI+BaGUl7AJxqtT6rYbcTYD/YJyXtLZfdnQ1gOwMugEXd71+mAyZidy1wQrYHAWzSOA1c7Qx3ZfeBCHaXBdgP/kFHlhNdlwK/OxIGA+ylcU8H0PbtC5Hs9gI40zUPXNlCGhYVrgL+qQljnQHHxObjLVi2b462YLc1w3mENO6OAG3/3ah+WcBW643D7r8AX5W255A0TgGbG6RhgN9ryW404J+BW4DzDVozw2/XsGzvdgTAGrOntDGVSYoC/B+wHngtghGTxu0B0Knyj68DY1n/XcCzpXfRgBcVAS6P8Gj77w99nzppGPi7AmCt75/a+Q7UAU4bnGQD8BdwUADymnCVAxuBl/RsIazQSu3Rczn/sHe7gTGwrinU1EWJmzTYxXLCpl3J2LtNY6/R/bEAu/b7W32bAIfbSsILfpub2J0RWrbl/U2rMwNskjNlFZO1sbY7Oy93lQTSFMAc8CbwpUBkDdK4QjLK5EgbnEysZRrrHeBjtxp0kYTN/NYS8JsjUkG/Qk+4M2NekfWdBa6TFNb0wfBFJTa+ULytY9mfRvYBl7kMzZqx/SrwY4NDVw4causrvPkpMWMRoK7lgXepQuBePRexcggBLioAm6Gf5MlpA8uh8X0Y+1vP+XIBE9ixDPR+4KT+jzbmpPUdcKyNFGIBh9hZAJ6PlEX5tAHwuJyqbf9O57FM/d4QUzMR0vD9jgMfRUqqF8DG1ERhq42tHHjObdt1/tMrYNPih8C7kSyb/u9o0O3iEIB9e1JJS5MejeFdwFY36XIbDwXYDJ4AjkR4fOKc9oh2z6rsbTwkw2bwAHBGEygawuRE57pnNMEyy+eGBlzIyLkWdQlLirZoAh702aE1TIPXh2LxrKQxV/r/TOm7QQAXLb83aWwR094BRyvBcNdyawY8LU2bs/27WgAXAWmsddJInIaTaQNOaljeCjzqkv+pAx67U0oVhkxb9jXKkwltROkKyeCkyqtVua8xuQ54XeFxPG0NXwIcUl2tKkuzvHqHSgIL0wZscfpBha2q5baj0sOqHlXqeKUA5yrG/KraWSjvsImkqyGsTQToFeDzmpQ0WU0bh9UY7mtx8p76TjcH/KAz4eCH0D6a5Q0HWarwx54Jpwa4cMDvZanCH51ATSv5yZRefg+82IZlXylPKiaSdJBXUuHxaY009gHfaAJFQx6SziqQz5bOVxOWqomLLZZ5pD5+HHseVYCx3+eBh4D3uVDBDFXpR/8DXVzWL1ieGzgAAAAASUVORK5CYII=';
const standardLogoUrl = new URL('logo.webp', clientBase).href;
const alwaysPrivate = [
    'input', 'textarea', 'select', '[contenteditable]', '[data-debug-private]', '.dm-key-code',
    '.markdown-editor-preview', '.markdown-editor-selection', '.markdown-editor-composition',
    '#settings-bot-token-newly-created', '#settings-bot-tokens-list',
    '#nyaitter-auth-screen', '#login-modal', '#auth-form', '#admin-logs-screen', '#admin-reports-screen',
].join(',');
// 公開の投稿に貼られた既知の機密トークン形式も、非マスク画像には描かない。
const credentialText = /(?:\bbot_[\da-f]{16,}_|\bBearer\s+\S+|\bsk-[a-z\d_-]{16,}|\beyJ[a-z\d_-]{8,}\.[a-z\d_-]+\.[a-z\d_-]+|-----BEGIN .*PRIVATE KEY-----)/i;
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
    el.style.backgroundClip = style.backgroundClip;
    for (const prop of ['outlineColor', 'outlineStyle', 'outlineWidth', 'outlineOffset']) {
        el.style[prop] = style[prop];
    }
    if (style.zIndex !== 'auto') el.style.zIndex = style.zIndex;
    else if (style.position === 'fixed' || style.position === 'sticky' || style.transform !== 'none'
        || style.isolation === 'isolate' || /transform|opacity|filter/.test(style.willChange)) {
        // 実測済みの座標に変形を掛け直さず、元の積層境界だけを再現する。
        el.style.isolation = 'isolate';
    }
    if (style.opacity !== '1') el.style.opacity = style.opacity;
    for (const prop of ['overflowX', 'overflowY']) {
        if (style[prop] === 'clip' || style[prop] === 'visible') el.style[prop] = style[prop];
        else el.style[prop] = 'hidden';
    }
}

function appGlyph(element) {
    if (element.localName !== 'svg') return null;
    const link = element.closest('#nav-menu-top a.nav-item, .mobile-sidebar-menu a.nav-item, .nav-overflow-panel a.nav-item');
    if (link) {
        const key = navIcons.find(name => link.matches(name === 'profile' ? '[href^="#profile/"]' :
            '[href="#' + (name === 'home' ? '' : name) + '"]'));
        if (key) return key === 'groups' ? 'group' : key;
    }
    return chromeIcons.find(([selector]) => element.parentElement.closest(selector))?.[1] ?? null;
}

function makeGlyph(key) {
    const glyph = createIconElement(key);
    if (glyph.nodeType === Node.ELEMENT_NODE) return glyph;
    const holder = document.createElement('template');
    holder.innerHTML = fallbackIcons[key] || '';
    return holder.content.firstElementChild;
}

function paintCssGlyph(el, element, style) {
    if (!element.matches('.post .post-actions button, .post .post-menu-btn')) return;
    const key = Object.keys(cssGlyphs).find(name => element.classList.contains(name));
    if (!key) return;
    const pseudo = getComputedStyle(element, '::before');
    if (pseudo.content !== '""' || pseudo.display === 'none' || pseudo.visibility !== 'visible' || pseudo.opacity === '0') return;
    // CSS マスクの URL や生成文字列を持ち出さず、既知の操作を静的なパスで描く。
    const glyph = makeGlyph(cssGlyphs[key]);
    if (!glyph) return;
    const color = safePaint(pseudo.backgroundColor) || safePaint(style.color) || '#333';
    Object.assign(glyph.style, { position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)',
        width: pseudo.width, height: pseudo.height, color, stroke: color, strokeWidth: '2px',
        strokeLinecap: 'round', strokeLinejoin: 'round', fill: element.matches('.liked,.starred') ? color : 'none' });
    el.append(glyph);
}

function maskContent(el, element, style) {
    const key = appGlyph(element);
    const glyph = key && makeGlyph(key);
    if (glyph) {
        glyph.setAttribute('width', '100%');
        glyph.setAttribute('height', '100%');
        const color = safePaint(style.color) || '#333';
        glyph.style.color = color;
        const fill = safePaint(style.fill);
        const stroke = safePaint(style.stroke);
        if (fill || style.fill === 'none') glyph.style.fill = fill || 'none';
        if (stroke) glyph.style.stroke = stroke;
        if (style.strokeWidth && /^[\d.]+(?:px)?$/.test(style.strokeWidth)) glyph.style.strokeWidth = style.strokeWidth;
        el.append(glyph);
        return;
    }
    if (element.matches('.post-form textarea#post-content:placeholder-shown') &&
        !element.parentElement.querySelector('.markdown-editor-placeholder')?.firstChild) {
        const text = document.createElement('div');
        const placeholder = getComputedStyle(element, '::placeholder');
        Object.assign(text.style, fontProperties(style), {
            color: safePaint(placeholder.color) || safePaint(style.color) || '#777',
            paddingTop: style.paddingTop, paddingLeft: style.paddingLeft, paddingRight: style.paddingRight,
            lineHeight: style.lineHeight, width: '100%', height: '100%', boxSizing: 'border-box',
        });
        text.textContent = t('composer.placeholder');
        el.append(text);
        return;
    }
    const mask = document.createElement('div');
    Object.assign(mask.style, { width: '100%', height: '100%', borderRadius: 'inherit',
        backgroundColor: safePaint(style.color) || '#777',
        opacity: element.localName === 'svg' ? '0.38' : '0.16' });
    el.append(mask);
}

function chromeLabel(element) {
    const key = chromeText.find(([selector]) => element.matches(selector))?.[1];
    return typeof key === 'string' ? t(key) : key?.[document.body.dataset.activeScreen] && t(key[document.body.dataset.activeScreen]);
}

function fontProperties(style) {
    return {
        color: safePaint(style.color) || '#333',
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        fontStyle: style.fontStyle,
        fontFamily: 'system-ui, sans-serif',
        letterSpacing: style.letterSpacing,
        textDecorationLine: style.textDecorationLine,
        textTransform: style.textTransform,
        direction: style.direction,
        textAlign: style.direction === 'rtl' ? 'right' : 'left',
        unicodeBidi: 'plaintext',
        whiteSpace: 'pre',
        overflow: 'hidden',
        maskImage: 'none',
    };
}

const emptyClip = { left: 0, top: 0, right: 0, bottom: 0 };
const overlap = (rect, clip, x = true, y = true) => ({
    left: x ? Math.max(rect.left, clip.left) : clip.left,
    right: x ? Math.min(rect.right, clip.right) : clip.right,
    top: y ? Math.max(rect.top, clip.top) : clip.top,
    bottom: y ? Math.min(rect.bottom, clip.bottom) : clip.bottom,
});
function textLines(node, range) {
    const lines = [];
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        const line = lines.find(value => Math.abs(value.top - rect.top) < 1 && Math.abs(value.height - rect.height) < 1);
        if (line) {
            line.left = Math.min(line.left, rect.left);
            line.right = Math.max(line.right, rect.right);
            line.width = line.right - line.left;
        } else {
            lines.push({ left: rect.left, right: rect.right, width: rect.width,
                top: rect.top, bottom: rect.bottom, height: rect.height, start: 0, end: node.length });
        }
    }
    if (lines.length < 2) return lines;
    // ラップした位置だけ保存する。伏字モードでは node.data に触れない。
    let start = 0;
    for (const [index, line] of lines.entries()) {
        line.start = start;
        if (index === lines.length - 1) break;
        let lower = start, upper = node.length;
        while (lower < upper) {
            const middle = Math.ceil((lower + upper) / 2);
            range.setStart(node, start);
            range.setEnd(node, middle);
            const extendsPastLine = Array.from(range.getClientRects())
                .some(rect => rect.width > 0 && Math.abs(rect.top - line.top) >= 1);
            if (extendsPastLine) upper = middle - 1;
            else lower = middle;
        }
        line.end = lower;
        start = lower;
    }
    return lines;
}

function safeImage(element, budget) {
    // 描画済みかつ Canvas の読み取りが許される画像だけ。src・レスポンスに触れない。
    if (!element.complete || !element.naturalWidth || !element.naturalHeight || budget.remaining < 1000) return '';
    const factor = Math.min(1, 520 / Math.max(element.naturalWidth, element.naturalHeight),
        Math.sqrt(budget.remaining / element.naturalWidth / element.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(factor * element.naturalWidth));
    canvas.height = Math.max(1, Math.floor(factor * element.naturalHeight));
    try {
        canvas.getContext('2d').drawImage(element, 0, 0, canvas.width, canvas.height);
        const png = canvas.toDataURL('image/png');
        if (!png.startsWith('data:image/png;base64,')) return '';
        budget.remaining -= canvas.width * canvas.height;
        return png;
    } catch {
        return ''; // クロスオリジンや読み込み途中は伏字のまま。
    } finally {
        canvas.width = canvas.height = 1;
    }
}
export function captureViewport() {
    const view = window.visualViewport;
    const left = view?.offsetLeft || 0, top = view?.offsetTop || 0;
    const width = Math.ceil(view?.width || innerWidth), height = Math.ceil(view?.height || innerHeight);
    const viewport = { left, top, right: left + width, bottom: top + height };
    const root = { x: left, y: top, el: document.createElement('div') };
    Object.assign(root.el.style, { position: 'relative', width: width + 'px', height: height + 'px',
        overflow: 'hidden', backgroundColor: document.documentElement.dataset.theme === 'dark' ? '#18191d' : '#fff' });
    const tree = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    root.clip = viewport;
    const parents = new WeakMap();
    const nodes = [], reveal = [];
    const range = document.createRange();
    let node = tree.currentNode, shapes = 0, truncated = false;
    while (node) {
        const parent = parents.get(node.parentElement) || root;
        if (nodes.length >= 25000 || shapes >= 8000) {
            truncated = true;
            break;
        }
        if (node.nodeType === Node.TEXT_NODE) {
            if (parent.visible && !parent.masked && node.length) {
                const visibleLines = textLines(node, range);
                const label = chromeLabel(node.parentElement);
                for (const [index, rect] of visibleLines.entries()) {
                    if (!inside(rect, parent.clip)) continue;
                    if (++shapes >= 8000) { truncated = true; break; }
                    const bar = box(parent, rect);
                    if (label && index === 0) {
                        Object.assign(bar.style, parent.font, { lineHeight: rect.height + 'px' });
                        bar.textContent = label;
                    } else {
                        const smudge = document.createElement('div');
                        Object.assign(smudge.style, { position: 'absolute', inset: '26% 0',
                            borderRadius: '2px', backgroundColor: parent.font.color, opacity: '0.38' });
                        bar.append(smudge);
                        if (!parent.privateContent) {
                            bar.dataset.reveal = String(reveal.length);
                            reveal.push({ type: 'text', source: node, parent: node.parentElement,
                                length: node.length, start: rect.start, end: rect.end, font: parent.font, height: rect.height });
                        }
                    }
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
            const state = { index, masked: parent.masked, el: parent.el, x: parent.x, y: parent.y,
                clip: parent.clip, fixedHost: parent.fixedHost, privateContent: parent.privateContent };
            parents.set(node, state);
            if (!state.masked) {
                const rect = node.getBoundingClientRect();
                const style = getComputedStyle(node);
                const container = style.position === 'fixed' ? parent.fixedHost || root : parent;
                state.clip = container.clip;
                const hidden = style.display === 'none' || style.contentVisibility === 'hidden' || style.opacity === '0' ||
                    (tag === 'dialog' && !node.open);
                state.masked = maskTags.has(tag) || node.isContentEditable || hidden;
                // Clipped descendants must not supply private text to an optional unmasked PNG.
                state.privateContent = parent.privateContent || node.matches(alwaysPrivate);
                state.visible = !hidden && style.visibility === 'visible' && inside(rect, state.clip);
                if (state.visible) {
                    data.box = bounds(rect);
                    data.position = style.position;
                    if (style.zIndex !== 'auto') data.z = Number(style.zIndex);
                    if (node.scrollTop || node.scrollLeft) data.scroll = [n(node.scrollLeft), n(node.scrollTop)];
                    state.font = fontProperties(style);
                    state.el = box(container, rect);
                    shapes++;
                    styleBox(state.el, style);
                    if (tag === 'button') paintCssGlyph(state.el, node, style);
                    if (node.matches('#nav-logo .nyaitter-logo-image, .mobile-sidebar-logo .nyaitter-logo-image, #page-header .home-header-logo .nyaitter-logo-image')) {
                        const url = (style.maskImage || style.webkitMaskImage)?.match(/^url\(["']?([^"')]+)["']?\)$/)?.[1];
                        if (url === standardLogoUrl) {
                            state.el.style.maskImage = 'url(' + logoMask + ')';
                            state.el.style.maskSize = 'contain';
                            state.el.style.maskPosition = 'center';
                            state.el.style.maskRepeat = 'no-repeat';
                            state.el.style.webkitMaskImage = state.el.style.maskImage;
                            state.el.style.webkitMaskSize = 'contain';
                            state.el.style.webkitMaskRepeat = 'no-repeat';
                            state.el.style.webkitMaskPosition = 'center';
                        } else {
                            // カスタム画像のマスクを参照せず、位置だけをプレースホルダーで示す。
                            state.el.style.backgroundColor = 'transparent';
                            maskContent(state.el, node, style);
                        }
                    }
                    state.x = rect.left + parseFloat(style.borderLeftWidth);
                    state.y = rect.top + parseFloat(style.borderTopWidth);
                    state.clip = overlap({
                        left: state.x, top: state.y, right: rect.right - parseFloat(style.borderRightWidth),
                        bottom: rect.bottom - parseFloat(style.borderBottomWidth),
                    }, state.clip, style.overflowX !== 'visible', style.overflowY !== 'visible');
                    if (style.transform !== 'none' || style.filter !== 'none' || style.perspective !== 'none' ||
                        /transform|filter|perspective/.test(style.willChange) ||
                        /paint|layout|strict|content/.test(style.contain)) state.fixedHost = state;
                    if (state.masked) {
                        maskContent(state.el, node, style);
                        if (tag === 'img' && !state.privateContent && node.complete && node.naturalWidth) {
                            state.el.dataset.reveal = String(reveal.length);
                            reveal.push({ type: 'image', source: node,
                                fit: style.objectFit, position: style.objectPosition });
                        }
                    }
                } else if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
                    state.clip = (rect.width && rect.height)
                        ? overlap(rect, state.clip, style.overflowX !== 'visible', style.overflowY !== 'visible') : emptyClip;
                }
            }
        }
        node = tree.nextNode();
    }
    const changed = new WeakSet();
    const noteChanges = entries => {
        for (const entry of entries) changed.add(entry.target);
    };
    const observer = new MutationObserver(noteChanges);
    for (const item of reveal) {
        if (item.type === 'text') observer.observe(item.source, { characterData: true });
        else observer.observe(item.source, { attributes: true, attributeFilter: ['src', 'srcset'] });
    }
    function render(includeContent = false) {
        noteChanges(observer.takeRecords());
        const allowed = root.el.cloneNode(true);
        const budget = { remaining: 1400000 };
        for (const el of allowed.querySelectorAll('[data-reveal]')) {
            const item = reveal[Number(el.dataset.reveal)];
            el.removeAttribute('data-reveal');
            if (!includeContent || !item?.source.isConnected || changed.has(item.source)) continue;
            if (item.type === 'text' && item.source.parentElement === item.parent && item.source.length === item.length) {
                if (item.parent.closest(alwaysPrivate)) continue;
                const value = item.source.data;
                if (credentialText.test(value)) continue;
                Object.assign(el.style, item.font, { lineHeight: item.height + 'px' });
                el.textContent = value.slice(item.start, item.end);
            } else if (item.type === 'image' && !item.source.closest(alwaysPrivate)) {
                const png = safeImage(item.source, budget);
                if (!png) continue;
                const img = document.createElement('img');
                img.src = png;
                Object.assign(img.style, { width: '100%', height: '100%', borderRadius: 'inherit',
                    objectFit: item.fit, objectPosition: item.position });
                el.replaceChildren(img);
            }
        }
        const html = new XMLSerializer().serializeToString(allowed);
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
            '"><foreignObject width="100%" height="100%">' + html + '</foreignObject></svg>';
        return { svg, width, height };
    }
    return { render, release: () => observer.disconnect(), dom: { format: 'parent-index', truncated, nodes } };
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
