import { getCurrentUser, getRealtimeReconnectAttempts } from '../state.js';
import { getLanguage, t } from './i18n.js';
import { showMobileDmDock } from './dmDock.js';
import { createZipBlob } from '../utils/zip.js';
import { captureViewport, toPng } from '../utils/debugScreenshot.js';

const screens = new Set(('main explore notifications likes hub stars profile stages call groups settings post-detail ' +
    'post-activity search-results dm admin-logs admin-reports rule nyaitter-auth docs-portal docs-api doc-detail')
    .split(' ').map(name => name + '-screen'));
const enumValues = {
    theme: ['auto', 'dark', 'light'], ui_style: ['modern', 'nyax'], color_theme: ['nyaitter', 'nyax', 'custom'],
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
    user.home_tabs = list(prefs.home_tabs, ['foryou', 'all', 'following', 'announce', 'groups']);
    if (prefs.side_menu) {
        user.side_menu = {};
        for (const outlet of ['pc', 'mobile']) {
            const zone = prefs.side_menu[outlet];
            if (zone) user.side_menu[outlet] = { bar: list(zone.bar, allowedMenu), more: list(zone.more, allowedMenu) };
        }
    }
    const { theme, uiStyle } = document.documentElement.dataset;
    return {
        user,
        device: {
            language: pick(getLanguage(), ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'ar', 'emoji']),
            theme: pick(theme, enumValues.theme), ui_style: pick(uiStyle, enumValues.ui_style),
            show_mobile_dm_dock: showMobileDmDock(),
        },
    };
}

function version() {
    try {
        const id = localStorage.getItem('nyaitter-current-version');
        const code = localStorage.getItem('nyaitter-current-version-code');
        return { idPrefix: /^[a-f0-9]{64}$/.test(id || '') ? id.slice(0, 12) : undefined,
            code: /^[a-z0-9]{3}$/.test(code || '') ? code : undefined };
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

async function bundle(time, snapshot) {
    const report = diagnostics(time);
    const files = [entry('console', snapshot), entry('settings', settingsSnapshot())];
    try {
        const screen = captureViewport();
        files.push(entry('dom', screen.dom));
        const png = await toPng(screen).catch(() => null);
        report.capture = 'masked XHTML / SVG foreignObject';
        report.screenshot = png ? 'screenshot.png' : 'screenshot.svg';
        files.push({ name: report.screenshot, data: png || screen.svg });
    } catch {
        report.screenshot = null;
    }
    files.push(entry('diagnostics', report));
    return { blob: await createZipBlob(files), names: files.map(file => file.name) };
}

function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
}

async function openExport(snapshot) {
    if (document.getElementById('debug-export')) return;
    // フォーカス移動でキーボードやメニューが閉じる前の状態を採取する。
    const time = new Date();
    const result = bundle(time, snapshot);
    const dialog = document.createElement('dialog');
    dialog.id = 'debug-export';
    dialog.setAttribute('aria-labelledby', 'debug-export-title');
    const heading = element('h2', t('debug.title'));
    heading.id = 'debug-export-title';
    const status = element('p', t('common.loading'));
    status.setAttribute('role', 'status');
    const cancel = element('button', t('common.cancel'));
    cancel.type = 'button';
    cancel.autofocus = true;
    cancel.addEventListener('click', () => dialog.close());
    const actions = document.createElement('div');
    actions.append(cancel);
    dialog.append(heading, element('p', t('debug.privacy')), status, actions);
    dialog.addEventListener('click', event => event.stopPropagation());
    let url, saved = false;
    dialog.addEventListener('close', () => {
        dialog.remove();
        if (url) setTimeout(() => URL.revokeObjectURL(url), saved ? 30000 : 0);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    try {
        const { blob, names } = await result;
        if (!dialog.open) return;
        status.textContent = names.join(' · ');
        const save = element('a', t('debug.save'));
        url = URL.createObjectURL(blob);
        save.href = url;
        save.download = 'Nyaitter_Debug_' + time.toISOString().replace(/:/g, '-') + '.zip';
        save.addEventListener('click', () => {
            saved = true;
            setTimeout(() => dialog.close(), 0);
        }, { once: true });
        actions.append(save);
    } catch {
        status.textContent = t('debug.failed');
    }
}

export function setupDebugExport() {
    window.addEventListener('nyaitter:debug-export', event => {
        event.preventDefault();
        void openExport(window.NyaitterDebugSession?.() ?? { unavailable: true }).catch(() => {
            document.getElementById('debug-export')?.remove();
            window.alert(t('debug.failed'));
        });
    });
}
