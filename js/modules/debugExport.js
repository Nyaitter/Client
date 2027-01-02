import { sanitizeHomeTabs } from '../utils/homeTimelineTabs.js';
import { getCurrentUser, getRealtimeReconnectAttempts } from '../state.js';
import { getLanguage, t } from './i18n.js';
import { showMobileDmDock } from './dmDock.js';
import { showLoadingStatus } from '../utils/loadingIndicator.js';
import { createZipBlob } from '../utils/zip.js';
import { captureViewport, toPng } from '../utils/debugScreenshot.js';

const screens = new Set(('main explore notifications likes hub stars profile stages call groups settings post-detail ' +
    'post-activity search-results dm admin-logs admin-reports rule nyaitter-auth docs-portal docs-api doc-detail')
    .split(' ').map(name => name + '-screen'));
const enumValues = {
    theme: ['auto', 'dark', 'light'], color_theme: ['nyaitter', 'nyax', 'custom'],
    emoji: ['default', 'emojione', 'twemoji'], content_editor: ['nyaitter', 'textarea'],
    post_timestamp_format: ['relative', 'relative_detailed', 'absolute_24', 'absolute_12'],
    large_post_display: ['clamp', 'shrink'], post_action_layout: ['standard', 'legacy'],
    dm_invitation: ['always', 'allow', 'approval', 'require_approval', 'deny', 'reject'],
};
const allowedMenu = ['home', 'explore', 'notifications', 'likes', 'stars', 'dm', 'profile',
    'settings', 'spaces', 'groups', 'hub', 'admin_reports'];
const pick = (value, allowed) => allowed.includes(value) ? value : undefined;
function list(values, allowed) {
    if (Array.isArray(values)) return values.slice(0, allowed.length).filter(name => allowed.includes(name));
}

// 設定の自由記述、プロフィール、識別子、アカウントの認証情報には触れない。
function settingsSnapshot() {
    const prefs = getCurrentUser()?.settings ?? {};
    const user = {};
    for (const [key, values] of Object.entries(enumValues)) user[key] = pick(prefs[key], values);
    for (const key of ['data_saver', 'auto_translate', 'show_community_notes', 'show_ranks',
        'show_like', 'show_follow', 'show_follower', 'show_star', 'lock']) {
        if (typeof prefs[key] === 'boolean') user[key] = prefs[key];
    }
    if (Number.isFinite(prefs.toast_duration) && prefs.toast_duration > 0 && prefs.toast_duration <= 300) {
        user.toast_duration = prefs.toast_duration;
    }
    user.home_tabs = Array.isArray(prefs.home_tabs) ? sanitizeHomeTabs(prefs.home_tabs) : undefined;
    if (prefs.side_menu) {
        user.side_menu = {};
        for (const outlet of ['pc', 'mobile']) {
            const zone = prefs.side_menu[outlet];
            if (zone) user.side_menu[outlet] = { bar: list(zone.bar, allowedMenu), more: list(zone.more, allowedMenu) };
        }
    }
    const { theme } = document.documentElement.dataset;
    return {
        user,
        device: {
            language: pick(getLanguage(), ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'ar', 'emoji']),
            theme: pick(theme, enumValues.theme),
            show_mobile_dm_dock: showMobileDmDock(),
        },
    };
}

function version() {
    try {
        const id = localStorage.getItem('nyaitter-current-version') || '';
        return /^[a-f0-9]{40}$/.test(id) ? { commit: id.slice(0, 7) } : {};
    } catch { return null; }
}

function browserHint() {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const os = ios ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' :
        /Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'other';
    const identity = [
        ['Edge', /(?:Edg|EdgA|EdgiOS)\/(\d{1,3})/],
        ['Firefox', /(?:Firefox|FxiOS)\/(\d{1,3})/],
        ['Chrome', /(?:Chrome|CriOS)\/(\d{1,3})/],
        ['Safari', /Version\/(\d{1,3})[^\n]*Safari\//],
    ].find(([, pattern]) => pattern.test(ua));
    const engine = ios ? 'WebKit' : /Chrome\//.test(ua) ? 'Blink' : /Firefox\//.test(ua) ? 'Gecko' :
        /AppleWebKit\//.test(ua) ? 'WebKit' : 'other';
    return { os, engine, family: identity?.[0] || 'other', major: identity && Number(identity[1].exec(ua)[1]) };
}

// Only fixed chrome is inspected. Keep hit-test categories and flags, never
// selectors, URLs, identifiers, text, event payloads or arbitrary attributes.
function dockInputSnapshot() {
    const nav = document.getElementById('left-nav');
    if (!nav) return { present: false };
    const root = document.documentElement;
    const style = getComputedStyle(nav);
    const candidates = [...document.querySelectorAll('.modal-overlay:not(.hidden):not([hidden]):not(.modal-animate-leave)')];
    const items = [...nav.querySelectorAll('#nav-menu-top > a.nav-item')].filter(item => item.getClientRects().length)
        .map((item, index) => {
            const r = item.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return { index, pointerEvents: getComputedStyle(item).pointerEvents, inert: Boolean(item.closest('[inert]')),
                hit: !hit ? 'none' : item.contains(hit) ? 'item' : nav.contains(hit) ? 'dock' :
                    hit.closest('dialog, .modal-overlay, #mobile-sidebar-overlay') ? 'modal' : 'outside' };
        });
    return {
        present: true, pointerEvents: style.pointerEvents, visibility: style.visibility,
        inert: Boolean(nav.closest('[inert]')), hiddenDocument: document.hidden,
        guestReady: root.dataset.guestAccess === 'ready', offline: root.dataset.offlineSession === 'true',
        drawerOpen: document.body.classList.contains('mobile-sidebar-open'),
        holding: Boolean(nav.querySelector('#nav-menu-top.nav-pill-holding')),
        composerOpen: root.classList.contains('modern-dock-composer-open'),
        composerAnimating: root.classList.contains('modern-dock-composer-animating'),
        composerClosing: root.classList.contains('modern-dock-composer-closing'),
        dragging: root.classList.contains('modern-dock-dragging') || root.classList.contains('modern-dock-composer-tracking'),
        modalGateCount: candidates.length, visibleModalCount: candidates.filter(el => el.getClientRects().length).length,
        nativeDialogsOpen: document.querySelectorAll('dialog[open]').length, items,
    };
}

function diagnostics(time) {
    const viewport = window.visualViewport;
    const navigation = performance.getEntriesByType('navigation')[0];
    const http = {};
    for (const item of performance.getEntriesByType('resource')) {
        if (['fetch', 'xmlhttprequest'].includes(item.initiatorType)
            && Number.isInteger(item.responseStatus) && item.responseStatus >= 100 && item.responseStatus <= 599) {
            http[item.responseStatus] = (http[item.responseStatus] || 0) + 1;
        }
    }
    return {
        format: 1, browserHint: browserHint(), captured: time.toISOString(), versionMirror: version(), uptimeMs: Math.round(performance.now()),
        screen: pick(document.body.dataset.activeScreen, [...screens]) || 'other',
        dockInput: dockInputSnapshot(),
        viewport: {
            width: innerWidth, height: innerHeight, dpr: devicePixelRatio, scrollX, scrollY,
            visualWidth: viewport?.width, visualHeight: viewport?.height, scale: viewport?.scale,
            offsetLeft: viewport?.offsetLeft, offsetTop: viewport?.offsetTop,
        },
        capabilities: {
            touch: navigator.maxTouchPoints > 0, standalone: matchMedia('(display-mode: standalone)').matches,
            reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
            reducedTransparency: matchMedia('(prefers-reduced-transparency: reduce)').matches,
            backdropFilter: CSS.supports('backdrop-filter', 'blur(1px)'),
            webkitBackdropFilter: CSS.supports('-webkit-backdrop-filter', 'blur(1px)'),
            viewTransition: typeof document.startViewTransition === 'function',
            serviceWorkerControlled: Boolean(navigator.serviceWorker?.controller),
            crypto: Boolean(window.crypto?.subtle), visualViewport: Boolean(viewport),
        },
        network: { online: navigator.onLine, reconnects: Number(getRealtimeReconnectAttempts()) || 0,
            httpStatusCounts: http, responseMs: navigation?.responseStart, loadedMs: navigation?.loadEventEnd },
        redactions: ['untrusted log arguments', 'free text', 'media', 'form values', 'links', 'account identifiers'],
    };
}

function entry(name, value) {
    return { name: name + '.json', data: JSON.stringify(value, null, 2) };
}

async function bundle(report, fixedFiles, screen, includeContent) {
    const screenshot = { mask: includeContent ? 'visible-content' : 'masked' };
    const files = [...fixedFiles];
    let preview = null;
    if (screen) {
        const frame = screen.render(includeContent);
        const png = await toPng(frame).catch(() => null);
        // SVG には覆われた文字も残る。画面内容を含む選択では PNG 以外を保存しない。
        if (includeContent && !png) throw new Error('PNG required for visible-content capture');
        screenshot.file = png ? 'screenshot.png' : 'screenshot.svg';
        screenshot.format = 'XHTML / SVG foreignObject';
        files.push({ name: screenshot.file, data: png || frame.svg });
        preview = png || new Blob([frame.svg], { type: 'image/svg+xml' });
    } else if (includeContent) {
        throw new Error('Viewport capture unavailable');
    }
    files.push(entry('diagnostics', {
        ...report,
        screenshot: screenshot.file || null, screenshotMask: screenshot.mask, capture: screenshot.format,
        redactions: {
            logs: ['untrusted log arguments'], settings: ['free text', 'account identifiers'],
            dom: ['text', 'attributes', 'account identifiers'],
            screenshot: includeContent ? ['form values', 'credential surfaces', 'unreadable media'] :
                ['untrusted text', 'untrusted media', 'form values', 'credential surfaces'],
        },
    }));
    return { blob: await createZipBlob(files), names: files.map(file => file.name), preview };
}

// WebKit の一部は Blob URL の画像を読み込めない。プレビューは同じローカル画像を
// data URL として表示し、PNG を確認できない時は非マスク ZIP へのリンクを作らない。
async function previewSource(blob) {
    const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
    const probe = new Image();
    await new Promise((resolve, reject) => {
        probe.onload = resolve;
        probe.onerror = reject;
        probe.src = url;
    });
    return url;
}

function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
}

function openExport(snapshot) {
    if (document.getElementById('debug-export')) return;
    // フォーカス移動でキーボードやメニューが閉じる前の位置と構造を固定する。
    const time = new Date();
    const report = { ...diagnostics(time), ...window.NyaitterDebugSession?.details?.(time) };
    const fixedFiles = [entry('console', snapshot), entry('settings', settingsSnapshot())];
    let screen;
    try {
        screen = captureViewport();
        fixedFiles.push(entry('dom', screen.dom));
    } catch { /* ログと設定は、画面の取得に失敗しても保存できる。 */ }

    const dialog = document.createElement('dialog');
    dialog.id = 'debug-export';
    dialog.setAttribute('aria-labelledby', 'debug-export-title');
    const heading = element('h2', t('debug.title'));
    heading.id = 'debug-export-title';
    const info = element('p', t('debug.privacy'));
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.disabled = !screen;
    toggle.setAttribute('aria-describedby', 'debug-export-mode');
    const option = document.createElement('label');
    option.append(toggle, document.createTextNode(t('debug.include_content')));
    const mode = element('p', t('debug.masked_note'));
    mode.id = 'debug-export-mode';
    mode.setAttribute('aria-live', 'polite');
    const preview = document.createElement('details');
    preview.hidden = true;
    const image = document.createElement('img');
    image.alt = t('debug.preview');
    preview.append(element('summary', t('debug.preview')), image);
    const status = element('p', '');
    status.setAttribute('role', 'status');
    const cancel = element('button', t('common.cancel'));
    cancel.type = 'button';
    cancel.autofocus = true;
    cancel.addEventListener('click', () => dialog.close());
    const save = element('a', t('debug.save'));
    save.hidden = true;
    save.download = 'Nyaitter_Debug_' + time.toISOString().replace(/:/g, '-') + '.zip';
    const actions = document.createElement('div');
    actions.append(cancel, save);
    dialog.append(heading, info, option, mode, preview, status, actions);
    dialog.addEventListener('click', event => event.stopPropagation());
    let url, revision = 0, saved = false;

    function clearResult() {
        save.hidden = true;
        save.removeAttribute('href');
        preview.hidden = true;
        image.removeAttribute('src');
        if (url) URL.revokeObjectURL(url);
        url = null;
    }

    save.addEventListener('click', event => {
        if (!url || !save.hasAttribute('href')) { event.preventDefault(); return; }
        saved = true;
        setTimeout(() => dialog.close(), 0);
    });
    dialog.addEventListener('close', () => {
        ++revision;
        if (saved && url) {
            const used = url;
            setTimeout(() => URL.revokeObjectURL(used), 30000);
            url = null;
        }
        clearResult();
        dialog.remove();
        screen?.release();
        screen = null;
    }, { once: true });

    async function update() {
        const ticket = ++revision;
        const includeContent = toggle.checked;
        clearResult();
        mode.textContent = t(includeContent ? 'debug.unmasked_warning' : 'debug.masked_note');
        mode.classList.toggle('debug-export-warning', includeContent);
        // 明示的に非マスクへ切り替えた時はプレビューを開いて差を見られるようにする。
        preview.open = includeContent;
        showLoadingStatus(status, true);
        try {
            const { blob, names, preview: picture } = await bundle(report, fixedFiles, screen, includeContent);
            if (!dialog.open || revision !== ticket) return;
            const src = picture ? await previewSource(picture).catch(() => null) : null;
            if (!dialog.open || revision !== ticket) return;
            if (includeContent && !src) throw new Error('Preview unavailable');
            if (src) {
                image.src = src;
                preview.hidden = false;
            }
            status.textContent = names.join(' · ');
            url = URL.createObjectURL(blob);
            save.href = url;
            save.hidden = false;
        } catch {
            if (dialog.open && revision === ticket) {
                status.textContent = t(includeContent ? 'debug.unmasked_failed' : 'debug.failed');
            }
        }
    }
    toggle.addEventListener('change', () => void update());
    document.body.append(dialog);
    dialog.showModal();
    void update();
}

export function showDebugExport() {
    try {
        openExport(window.NyaitterDebugSession?.() ?? { unavailable: true });
    } catch {
        document.getElementById('debug-export')?.remove();
        void window.NyaitterDebugSession?.downloadFallbackZip?.();
    }
}
