import { i18nReady, t } from './i18n.js';
import { beginQuickSpaceToastNavigation, endQuickSpaceToastNavigation } from './quickspaceBridge.js';
import { internalLinkDestination } from '../utils/internalLink.js';

const ENABLED_KEY = 'nyaitter-quickspace';
const DETAIL_KEY = 'nyaitter-quickspace-detail';
const MMB_KEY = 'nyaitter-quickspace-mmb';
const CHANGE_EVENT = 'nyaitter-quickspace-change';
const WIDE_QUERY = '(min-width: 1440px)';
const DESKTOP_QUERY = '(min-width: 545px)';

let source = 'empty';
let currentHash = '';
let frame = null;
let themeObserver = null;
let started = false;
export { beginQuickSpaceToastNavigation, endQuickSpaceToastNavigation };

function readFlag(key, fallback) {
    try {
        const value = window.localStorage.getItem(key);
        if (value === '1' || value === 'true') return true;
        if (value === '0' || value === 'false') return false;
    } catch (_) {}
    return fallback;
}

function writeFlag(key, enabled) {
    try {
        window.localStorage.setItem(key, enabled ? '1' : '0');
    } catch (_) {}
}

export function isQuickSpaceEmbed() {
    try {
        if (window !== window.top) return true;
    } catch (_) {
        return true;
    }
    return new URLSearchParams(window.location.search).get('quickspace') === '1';
}

export function isQuickSpaceEnabled() {
    return readFlag(ENABLED_KEY, false);
}

export function isQuickSpaceDetailEnabled() {
    return readFlag(DETAIL_KEY, true);
}

export function isQuickSpaceMmbEnabled() {
    return readFlag(MMB_KEY, true);
}

export function isDesktopUi() {
    return window.matchMedia?.(DESKTOP_QUERY)?.matches !== false;
}

export function isQuickSpaceVisible() {
    if (isQuickSpaceEmbed() || !isQuickSpaceEnabled() || !isDesktopUi()) return false;
    const pane = document.getElementById('quickspace');
    if (!pane) return false;
    return window.getComputedStyle(pane).display !== 'none';
}

function emitChange() {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

function applyDocumentFlags() {
    const root = document.documentElement;
    if (isQuickSpaceEmbed()) {
        root.dataset.quickspaceEmbed = '1';
        delete root.dataset.quickspace;
        return;
    }
    delete root.dataset.quickspaceEmbed;
    if (isQuickSpaceEnabled()) root.dataset.quickspace = 'on';
    else delete root.dataset.quickspace;
}

function pane() {
    return document.getElementById('quickspace');
}

function setSource(next) {
    source = next;
    const host = pane();
    if (host) host.dataset.source = next;
}

function normalizeHash(hash) {
    const value = String(hash || '').trim();
    if (!value || value === '#') return '#';
    return value.startsWith('#') ? value : `#${value}`;
}

function isInternalHash(hash) {
    const value = normalizeHash(hash);
    return value === '#' || /^#[A-Za-z0-9/_?=&.%-]+$/.test(value);
}

// 詳細画面として QuickSpace に開ける行き先。
// ホーム・検索トップ・通知・メッセージ一覧・設定・グループ一覧・リスト一覧・
// ステージ一覧・リクエスト一覧などの上位画面はメイン側に残す。
const DETAIL_HASH_PATTERNS = [
    /^#\/?post\/\d+/i,
    /^#profile\/[^/]+/i,
    /^#group\/[^/]+/i,
    /^#lists\/(?!user\/$)[^/]+/i,
    /^#stage\/[a-f0-9-]+/i,
    /^#admin\/reports\/[^/]+/i,
    /^#search\/[^/?]+/i,
    /^#docs\/(?!$)[^/]+/i,
    /^#hub\/[^/]+\/[^/]+/i,
    /^#dm\/[^/]+/i,
    /^#rules?$/i,
];

function isDetailHash(hash) {
    const value = normalizeHash(hash);
    // #lists/user/<id> はユーザーのリスト一覧なので、リスト詳細と同じ扱いにする。
    return DETAIL_HASH_PATTERNS.some((pattern) => pattern.test(value));
}

function frameUrl(hash) {
    const url = new URL(window.location.href);
    url.searchParams.set('quickspace', '1');
    for (const key of [...url.searchParams.keys()]) {
        if (key.startsWith('push_')) url.searchParams.delete(key);
    }
    url.hash = normalizeHash(hash);
    return `${url.pathname}${url.search}${url.hash}`;
}

function copyThemeToFrame() {
    const doc = frame?.contentDocument;
    if (!doc?.documentElement) return;
    const parentRoot = document.documentElement;
    const parentBody = document.body;
    const childRoot = doc.documentElement;
    const childBody = doc.body;
    for (const attr of ['data-theme', 'data-nui-theme', 'data-ui-style', 'data-color-theme', 'lang']) {
        const value = parentRoot.getAttribute(attr);
        if (value == null) childRoot.removeAttribute(attr);
        else childRoot.setAttribute(attr, value);
    }
    childRoot.style.cssText = parentRoot.style.cssText;
    if (childBody && parentBody) {
        childBody.classList.toggle('dark', parentBody.classList.contains('dark'));
        childBody.classList.toggle('light', parentBody.classList.contains('light'));
    }
}

function watchTheme() {
    themeObserver?.disconnect();
    themeObserver = new MutationObserver(() => copyThemeToFrame());
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-nui-theme', 'data-ui-style', 'data-color-theme', 'style', 'lang'] });
    if (document.body) {
        themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
}

function frameTitle() {
    const doc = frame?.contentDocument;
    const heading = doc?.getElementById('page-title')?.textContent?.trim();
    if (heading) return heading;
    const hash = currentHash || '';
    if (hash === '#explore' || hash.startsWith('#search')) return t('nav.explore');
    if (hash === '#' || hash === '') return t('nav.home');
    if (hash.startsWith('#notifications')) return t('nav.notifications');
    if (hash.startsWith('#settings')) return t('nav.settings');
    if (hash.startsWith('#profile')) return t('nav.profile');
    if (hash.startsWith('#dm') || hash.startsWith('#messages')) return t('nav.dm');
    const title = doc?.title?.trim();
    if (title && title !== 'Nyaitter') return title;
    return t('quickspace.title');
}

function updateChrome() {
    const host = pane();
    if (!host) return;
    const empty = host.querySelector('.quickspace-empty');
    const loaded = host.querySelector('.quickspace-loaded');
    const title = host.querySelector('.quickspace-title');
    const showing = source !== 'empty';
    if (empty) empty.hidden = showing;
    if (loaded) loaded.hidden = !showing;
    if (title) title.textContent = showing ? frameTitle() : t('quickspace.title');
    host.dataset.source = source;
}

function syncToggleInputs() {
    const detail = isQuickSpaceDetailEnabled();
    const mmb = isQuickSpaceMmbEnabled();
    const enabled = isQuickSpaceEnabled();
    const enabledInput = document.querySelector('#setting-quickspace');
    if (enabledInput) enabledInput.checked = enabled;
    for (const input of document.querySelectorAll('#setting-quickspace-detail, #quickspace-detail-toggle')) {
        input.checked = detail;
    }
    for (const input of document.querySelectorAll('#setting-quickspace-mmb, #quickspace-mmb-toggle')) {
        input.checked = mmb;
    }
    const settingsBlock = document.querySelector('.settings-quickspace');
    if (settingsBlock) settingsBlock.hidden = !isDesktopUi();
    const sub = document.querySelector('.settings-quickspace-options');
    if (sub) sub.hidden = !enabled;
}

function renderEmptyToggles(host) {
    const detail = host.querySelector('#quickspace-detail-toggle');
    const mmb = host.querySelector('#quickspace-mmb-toggle');
    if (detail) detail.checked = isQuickSpaceDetailEnabled();
    if (mmb) mmb.checked = isQuickSpaceMmbEnabled();
}

function refreshQuickSpaceCopy() {
    const host = pane();
    if (!host) return;
    host.setAttribute('aria-label', t('quickspace.title'));
    const detailLabel = host.querySelector('[data-i18n="settings.quickspace.detail"]');
    const mmbLabel = host.querySelector('[data-i18n="settings.quickspace.mmb"]');
    if (detailLabel) detailLabel.textContent = t('settings.quickspace.detail');
    if (mmbLabel) mmbLabel.textContent = t('settings.quickspace.mmb');
    const openMain = host.querySelector('.quickspace-open-main');
    if (openMain) openMain.textContent = t('quickspace.open_main');
    const close = host.querySelector('.quickspace-close');
    if (close) close.setAttribute('aria-label', t('common.close'));
    updateChrome();
}

export function closeQuickSpace() {
    currentHash = '';
    if (frame) {
        frame.remove();
        frame = null;
    }
    themeObserver?.disconnect();
    themeObserver = null;
    setSource('empty');
    updateChrome();
}

export function openQuickSpace(hash, nextSource) {
    const host = pane();
    if (!host || isQuickSpaceEmbed()) return false;
    const target = normalizeHash(hash);
    if (!isInternalHash(target)) return false;
    currentHash = target;
    setSource(nextSource);
    const mount = host.querySelector('.quickspace-frame-host');
    if (!mount) return false;
    if (frame) frame.remove();
    frame = document.createElement('iframe');
    frame.className = 'quickspace-frame';
    frame.title = t('quickspace.title');
    frame.setAttribute('referrerpolicy', 'same-origin');
    frame.src = frameUrl(target);
    frame.addEventListener('load', () => {
        copyThemeToFrame();
        try {
            const innerHash = frame.contentWindow?.location?.hash;
            if (innerHash) currentHash = normalizeHash(innerHash);
        } catch (_) {}
        updateChrome();
        let tries = 0;
        const refreshTitle = () => {
            updateChrome();
            tries += 1;
            const heading = frame?.contentDocument?.getElementById('page-title')?.textContent?.trim()
                || frame?.contentDocument?.getElementById('page-header-main')?.querySelector('input, h2');
            if (!heading && tries < 20) window.setTimeout(refreshTitle, 150);
        };
        window.setTimeout(refreshTitle, 150);
        try {
            frame.contentWindow?.addEventListener('hashchange', () => {
                try {
                    currentHash = normalizeHash(frame.contentWindow.location.hash);
                } catch (_) {}
                tries = 0;
                refreshTitle();
            });
        } catch (_) {}
    });
    mount.replaceChildren(frame);
    watchTheme();
    updateChrome();
    return true;
}

export function tryOpenQuickSpaceDetail(hash) {
    if (!isQuickSpaceVisible() || !isQuickSpaceDetailEnabled()) return false;
    if (source === 'mmb') return false;
    return openQuickSpace(hash, 'detail');
}

export function tryOpenQuickSpaceMmb(hash) {
    if (!isQuickSpaceVisible() || !isQuickSpaceMmbEnabled()) return false;
    return openQuickSpace(hash, 'mmb');
}

function openInMain() {
    const hash = currentHash || '#';
    if (window.location.hash !== hash) window.location.hash = hash;
}

function bindPane(host) {
    host.querySelector('#quickspace-detail-toggle')?.addEventListener('change', (event) => {
        setQuickSpaceDetailEnabled(event.currentTarget.checked);
    });
    host.querySelector('#quickspace-mmb-toggle')?.addEventListener('change', (event) => {
        setQuickSpaceMmbEnabled(event.currentTarget.checked);
    });
    host.querySelector('.quickspace-open-main')?.addEventListener('click', openInMain);
    host.querySelector('.quickspace-close')?.addEventListener('click', closeQuickSpace);
}

function isNavMenuTarget(node) {
    return Boolean(node?.closest('#left-nav a[href], .nav-overflow-panel a[href], .mobile-sidebar-menu a[href], #mobile-nav-overflow-panel a[href]'));
}

function navHashFromEvent(event) {
    const link = event.target.closest('a[href]');
    if (!link || !isNavMenuTarget(link)) return null;
    const href = link.getAttribute('href') || '';
    if (!href.startsWith('#')) return null;
    return href;
}

function onMiddlePointer(event) {
    if (event.button !== 1) return;
    const hash = navHashFromEvent(event);
    if (!hash) return;
    if (!isQuickSpaceVisible() || !isQuickSpaceMmbEnabled()) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'auxclick') tryOpenQuickSpaceMmb(hash);
}

function detailHashFromClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) return null;

    // リクエスト一覧のカードはリンクではなく data-action で詳細を開く。
    const reportCard = target.closest('[data-action="open-admin-report"]');
    if (reportCard) {
        const reportId = Number(reportCard.dataset.reportId);
        return Number.isInteger(reportId) && reportId > 0 ? `#admin/reports/${reportId}` : null;
    }

    // Hub のカードもリンクではなく data-open で詳細を開く。
    const hubCard = target.closest('[data-open]');
    if (hubCard && !target.closest('button, a')) {
        const [type, id] = String(hubCard.dataset.open || '').split(':');
        if (id && (type === 'emoji' || type === 'theme')) {
            return `#hub/${type === 'emoji' ? 'emojis' : 'themes'}/${encodeURIComponent(id)}`;
        }
    }

    // ポストメニューの「アクティビティ」はボタン側で直接ハッシュを変える。
    const activityButton = target.closest('.activity-btn');
    if (activityButton) {
        const postElement = activityButton.closest('.post');
        const targetId = Number(
            postElement?.dataset.actionTargetId
            || postElement?.dataset.postId,
        );
        return Number.isInteger(targetId) && targetId > 0 ? `#post/${targetId}/activity` : null;
    }

    const link = target.closest('a[href]');
    if (!link || link.hasAttribute('data-action') || link.hasAttribute('download')) return null;
    if (isNavMenuTarget(link)) return null;
    const href = link.getAttribute('href') || '';
    if (href.startsWith('#ndfn-') || href.startsWith('#ndfnref-')) return null;
    if (href.startsWith('#')) {
        if (isDetailHash(href) || link.classList.contains('notification-actor-link')) return href;
        return null;
    }
    let destination = null;
    try {
        const url = new URL(link.href);
        if (url.protocol === 'http:' || url.protocol === 'https:') {
            destination = internalLinkDestination(url);
        }
    } catch (_) {}
    return destination && isDetailHash(destination) ? destination : null;
}

function onDetailLinkClick(event) {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (isQuickSpaceEmbed()) return;
    const hash = detailHashFromClick(event);
    if (!hash) return;
    if (!tryOpenQuickSpaceDetail(hash)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.target instanceof Element && event.target.closest('.activity-btn')) {
        for (const menu of document.querySelectorAll('.post-menu.is-visible')) {
            menu.classList.remove('is-visible', 'post-menu-popover');
            menu.style.inset = '';
        }
    }
}

export function setQuickSpaceEnabled(enabled) {
    initQuickSpace();
    writeFlag(ENABLED_KEY, Boolean(enabled));
    applyDocumentFlags();
    if (!enabled) closeQuickSpace();
    syncToggleInputs();
    emitChange();
}

export function setQuickSpaceDetailEnabled(enabled) {
    writeFlag(DETAIL_KEY, Boolean(enabled));
    syncToggleInputs();
    emitChange();
}

export function setQuickSpaceMmbEnabled(enabled) {
    writeFlag(MMB_KEY, Boolean(enabled));
    syncToggleInputs();
    emitChange();
}

export function syncQuickSpaceSettingsForm(root = document) {
    const enabled = root.querySelector('#setting-quickspace');
    const detail = root.querySelector('#setting-quickspace-detail');
    const mmb = root.querySelector('#setting-quickspace-mmb');
    if (enabled) enabled.checked = isQuickSpaceEnabled();
    if (detail) detail.checked = isQuickSpaceDetailEnabled();
    if (mmb) mmb.checked = isQuickSpaceMmbEnabled();
    const block = root.querySelector('.settings-quickspace');
    if (block) block.hidden = !isDesktopUi();
    const options = root.querySelector('.settings-quickspace-options');
    if (options) options.hidden = !isQuickSpaceEnabled();
}

export function handleQuickSpaceSettingChange(control) {
    if (!control) return false;
    if (control.id === 'setting-quickspace') {
        setQuickSpaceEnabled(control.checked);
        return true;
    }
    if (control.id === 'setting-quickspace-detail') {
        setQuickSpaceDetailEnabled(control.checked);
        return true;
    }
    if (control.id === 'setting-quickspace-mmb') {
        setQuickSpaceMmbEnabled(control.checked);
        return true;
    }
    return false;
}

export function initQuickSpace() {
    globalThis.NyaitterQuickSpace = {
        tryOpenDetail: tryOpenQuickSpaceDetail,
        tryOpenMmb: tryOpenQuickSpaceMmb,
    };
    applyDocumentFlags();
    if (started) {
        syncToggleInputs();
        return;
    }
    started = true;
    if (isQuickSpaceEmbed()) {
        document.documentElement.dataset.quickspaceEmbed = '1';
        return;
    }
    const host = pane();
    if (host) {
        host.dataset.source = source;
        bindPane(host);
        renderEmptyToggles(host);
        refreshQuickSpaceCopy();
        void i18nReady.then(() => refreshQuickSpaceCopy());
    }
    document.addEventListener('click', onDetailLinkClick, true);
    document.addEventListener('mousedown', onMiddlePointer, true);
    document.addEventListener('auxclick', onMiddlePointer, true);
    window.addEventListener('hashchange', (event) => {
        if (document.documentElement.dataset.quickspaceToastNav !== '1') return;
        const next = new URL(event.newURL).hash || '#';
        if (!tryOpenQuickSpaceDetail(next)) return;
        event.stopImmediatePropagation();
        const previous = new URL(event.oldURL);
        history.replaceState(history.state, '', `${previous.pathname}${previous.search}${previous.hash}`);
        endQuickSpaceToastNavigation();
    }, true);
    window.addEventListener(CHANGE_EVENT, () => {
        applyDocumentFlags();
        syncToggleInputs();
        const current = pane();
        if (current) renderEmptyToggles(current);
        if (!isQuickSpaceVisible() && source !== 'empty') closeQuickSpace();
    });
    window.addEventListener('storage', (event) => {
        if (![ENABLED_KEY, DETAIL_KEY, MMB_KEY].includes(event.key)) return;
        applyDocumentFlags();
        syncToggleInputs();
        emitChange();
    });
    window.matchMedia?.(WIDE_QUERY)?.addEventListener('change', () => {
        if (!isQuickSpaceVisible() && source !== 'empty') closeQuickSpace();
        syncToggleInputs();
    });
    window.matchMedia?.(DESKTOP_QUERY)?.addEventListener('change', () => {
        syncToggleInputs();
        if (!isQuickSpaceVisible() && source !== 'empty') closeQuickSpace();
    });
}
