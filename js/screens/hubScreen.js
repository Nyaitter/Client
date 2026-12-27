import { loadStylesheets } from '../modules/stylesheets.js';
import { DOM } from '../dom.js';
import { showScreenCompat, getActiveScreenContext } from '../screenManager.js';
import { animateTabContentSwitch, initTabGroup } from '../modules/tabSwipe.js';
import { getCurrentUser, setCurrentUser } from '../state.js';
import { ICONS } from '../icons.js';
import { t } from '../modules/i18n.js';
import {
    escapeHTML,
    svgEmojiAttr,
    showAppAlert,
    showAppConfirm,
    showLoading,
    showToast,
    showLoginGuidance,
    copyTextToClipboard,
} from '../utils/helpers.js';
import {
    importAdvancedThemeData,
    loadAdvancedThemeBody,
    loadAdvancedThemeIndex,
    toNythData,
    validateAdvancedThemeData,
} from '../modules/advancedTheme.js';
import { cacheUser } from '../modules/cache.js';
import { applyColorTheme, getSafeColorPalette } from '../modules/theme.js';
import { positionElementRelativeToAnchor } from '../utils/anchorPosition.js';
import {
    fetchAllHubList,
    loadHubTheme,
    loadMyHubEmojiSets,
    loadMyHubThemes,
    loadLikedHubEmojiSets,
    loadLikedHubThemes,
    loadPocketedHubEmojiSets,
    loadPickerSets,
    getCachedHubThemes,
    mergeHubThemes,
    toggleHubEmojiSetLike,
    toggleHubThemeLike,
    createHubEmojiSet,
    updateHubEmojiSet,
    deleteHubEmojiSet,
    createHubTheme,
    updateHubTheme,
    deleteHubTheme,
    isPickerSetAdded,
    addPickerSet,
    removePickerSet,
    getPickerSetIds,
} from '../modules/hub.js';
import {
    lookupHubEmojiSets,
    getCachedHubEmojiSets,
    mergeHubEmojiSets,
    hubEmojiFileUrl,
} from '../modules/hubEmoji.js';

const openReportModal = async (...args) => (await import('./adminScreen.js')).openReportModal(...args);
import { createZipBlob, readZipEntries } from '../utils/zip.js';
import '../modules/svgEmoji.js';
import '../iconsExtra.js';

const THEME_COLOR_FIELDS = [
    ['primary_color', 'settings.color.primary'],
    ['primary_hover_color', 'settings.color.primary_hover'],
    ['light_primary_color', 'settings.color.light_primary'],
    ['dark_light_primary_color', 'settings.color.dark_light_primary'],
    ['light_background_color', 'settings.color.light_background'],
    ['light_surface_color', 'settings.color.light_surface'],
    ['dark_background_color', 'settings.color.dark_background'],
    ['dark_surface_color', 'settings.color.dark_surface'],
];

let hubTab = 'emoji';
let hubSort = 'recommended';
let hubMyMode = 'my';
let hubQuery = '';
const hubViewCache = new Map();
const HUB_VIEW_CACHE_LIMIT = 20;

export function clearHubViewCache() {
    hubViewCache.clear();
}

let hubViewLoading = false;
let hubFetchSeq = 0;
let hubDetail = null;
let hubPublish = false;
let hubThemePublish = false;
let hubEditSetId = null;
let hubEditThemeId = null;
let hubThemeAdvanced = null;
let publishRows = [];
let hubSortController = null;

function destroyHubSortController() {
    hubSortController?.destroy();
    hubSortController = null;
}

function syncHubTabButtons(content) {
    content.querySelectorAll('[data-hub-tab]').forEach((entry) => {
        const isActive = entry.dataset.hubTab === hubTab;
        entry.classList.toggle('active', isActive);
        entry.classList.toggle('is-active', isActive);
        entry.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
}

function syncHubSortButtons(content) {
    content.querySelectorAll('[data-hub-sort]').forEach((entry) => {
        const isActive = entry.dataset.hubSort === hubSort;
        entry.classList.toggle('active', isActive);
        entry.classList.toggle('is-active', isActive);
        entry.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
}

function closeHubMyMenu() {
    document.querySelector('.hub-my-mode-menu')?.remove();
}

function openHubMyMenu(button, content) {
    closeHubMyMenu();
    const menu = document.createElement('div');
    menu.className = 'group-timeline-mode-menu hub-my-mode-menu';
    const options = [
        { value: 'my', label: t('hub.sort.my'), icon: 'profile_outline' },
        ...(hubTab === 'emoji' ? [{ value: 'pocketed', label: t('hub.sort.pocketed'), icon: 'pocket' }] : []),
        { value: 'liked', label: t('hub.sort.liked'), icon: 'likes_outline' },
    ];
    menu.innerHTML = options.map((option) => `<button type="button" class="${option.value === hubMyMode ? 'active' : ''}" data-hub-my-mode="${option.value}"><span class="menu-item-icon" aria-hidden="true">${ICONS[option.icon]}</span><span class="menu-item-label">${option.label}</span></button>`).join('');
    document.body.appendChild(menu);
    positionElementRelativeToAnchor(menu, button, { placement: 'bottom-start', gap: 6 });
    menu.querySelectorAll('[data-hub-my-mode]').forEach((item) => item.addEventListener('click', () => {
        hubMyMode = item.dataset.hubMyMode;
        closeHubMyMenu();
        if (hubSort !== 'my') {
            hubSort = 'my';
            hubSortController?.switchTab('my', false);
            syncHubSortButtons(content);
        }
        void fetchHubView();
    }));
    setTimeout(() => document.addEventListener('click', closeHubMyMenu, { once: true }), 0);
}

function attachHubMyMenu(button, content) {
    let longPressTimer = null;
    let touchActive = false;
    let suppressNextClick = false;
    const clearLongPressTimer = () => {
        if (longPressTimer) window.clearTimeout(longPressTimer);
        longPressTimer = null;
    };
    button.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        clearLongPressTimer();
        if (touchActive) suppressNextClick = true;
        openHubMyMenu(button, content);
    });
    button.addEventListener('touchstart', () => {
        touchActive = true;
        longPressTimer = window.setTimeout(() => {
            suppressNextClick = true;
            openHubMyMenu(button, content);
        }, 600);
    }, { passive: true });
    ['touchend', 'touchcancel'].forEach((eventName) => button.addEventListener(eventName, () => {
        touchActive = false;
        clearLongPressTimer();
        if (suppressNextClick) window.setTimeout(() => { suppressNextClick = false; }, 500);
    }, { passive: true }));
    button.addEventListener('touchmove', clearLongPressTimer, { passive: true });
    button.addEventListener('click', (event) => {
        if (!suppressNextClick) return;
        suppressNextClick = false;
        event.preventDefault();
        event.stopPropagation();
    }, true);
}

function formatDate(timestamp) {
    const date = new Date(timestamp);
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}

function creatorText(item) {
    const base = `@${item.owner?.name || ''}`;
    return item.creditSuffix ? `${base}, ${item.creditSuffix}` : base;
}

function metaHtml(item, detail = false) {
    const creator = detail
        ? `${ICONS.profile_outline}<span><a class="hub-creator-link" href="#profile/${escapeHTML(String(item.owner?.id ?? ''))}">@${escapeHTML(item.owner?.name || '')}</a>${item.creditSuffix ? `<span>, ${escapeHTML(item.creditSuffix)}</span>` : ''}</span>`
        : `${ICONS.profile_outline}<span>${escapeHTML(creatorText(item))}</span>`;
    return `
        <div class="hub-card-meta">
            <span class="hub-card-meta-item">${creator}</span>
            <span class="hub-card-meta-item">${ICONS.clock}<span>${formatDate(item.createdAt)}</span></span>
            <span class="hub-card-meta-item">#${escapeHTML(item.id)}</span>
        </div>`;
}

function likeButtonHtml(item, kind) {
    return `
        <button type="button" class="hub-like-button ${item.liked ? 'liked' : ''}" data-like="${kind}:${escapeHTML(item.id)}" aria-label="${t('nav.likes')}">
            ${ICONS.likes}<span>${escapeHTML(String(item.likes ?? 0))}</span>
        </button>`;
}

function emojiCardHtml(set) {
    const cells = [0, 1, 2].map((index) => {
        const emoji = set.emojis?.[index];
        return `<div class="hub-card-mosaic-cell">${emoji ? `<img src="${escapeHTML(hubEmojiFileUrl(set.id, emoji.id))}" alt="${escapeHTML(emoji.name || emoji.id)}"${svgEmojiAttr(emoji.format)} loading="lazy">` : ''}</div>`;
    }).join('');
    return `
        <article class="hub-card" data-open="emoji:${escapeHTML(set.id)}" tabindex="0" role="button">
            <div class="hub-card-mosaic">${cells}</div>
            <h3 class="hub-card-name">${escapeHTML(set.name)}</h3>
            ${set.summary ? `<p class="hub-card-summary">${escapeHTML(set.summary)}</p>` : ''}
            ${metaHtml(set)}
            <div class="hub-card-footer">${likeButtonHtml(set, 'emoji')}</div>
        </article>`;
}

function themePreviewHtml(colors, large = false, safeColors = null) {
    const safe = safeColors || getSafeColorPalette('custom', colors || {});
    return `
        <div class="hub-theme-preview" ${large ? 'style="height:100%"' : ''}>
            <div class="hub-theme-preview-bar" style="background:${escapeHTML(safe.primary_color)}"></div>
            <div class="hub-theme-preview-body" style="background:${escapeHTML(safe.light_background_color)}">
                <span class="hub-theme-preview-post" style="background:${escapeHTML(safe.primary_color)}; width:64px; height:26px; border-radius:9999px;"></span>
                <span style="background:${escapeHTML(safe.light_surface_color)}; width:76.8px; height:20.8px; border-radius:4.8px; margin-left:6.4px;"></span>
            </div>
        </div>`;
}

function themeCardHtml(theme) {
    const safeColors = getSafeColorPalette('custom', theme.colors || {});
    return `
        <article class="hub-card" data-open="theme:${escapeHTML(theme.id)}" tabindex="0" role="button">
            <div class="hub-card-mosaic">
                <div class="hub-card-mosaic-cell hub-theme-cell" style="grid-column: span 2; grid-row: span 2;">${themePreviewHtml(theme.colors, false, safeColors)}</div>
            </div>
            <h3 class="hub-card-name">${escapeHTML(theme.name)}</h3>
            ${theme.summary ? `<p class="hub-card-summary">${escapeHTML(theme.summary)}</p>` : ''}
            ${metaHtml(theme)}
            <div class="hub-card-footer" style="justify-content: space-between;">
                <span class="hub-theme-swatches">${THEME_COLOR_FIELDS.slice(0, 4).map(([key]) => `<span style="background:${escapeHTML(safeColors[key])}"></span>`).join('')}</span>
                ${likeButtonHtml(theme, 'theme')}
            </div>
        </article>`;
}

function hubViewKey() {
    let key = `${hubTab}|${hubSort}|${hubQuery}|${getCurrentUser()?.id ?? ''}`;
    if (hubSort === 'my') {
        key += `|${hubMyMode}`;
        if (hubMyMode === 'pocketed') key += `|${getPickerSetIds().join(',')}`;
    }
    return key;
}

async function loadHubViewItems() {
    if (hubSort === 'my') {
        if (hubMyMode === 'pocketed') {
            if (hubTab !== 'emoji' || !getCurrentUser()) return [];
            return loadPocketedHubEmojiSets({ query: hubQuery });
        }
        if (!getCurrentUser()) return [];
        const query = hubQuery.trim();
        if (hubMyMode === 'liked') {
            return hubTab === 'emoji'
                ? loadLikedHubEmojiSets({ query })
                : loadLikedHubThemes({ query });
        }
        return hubTab === 'emoji'
            ? loadMyHubEmojiSets({ query })
            : loadMyHubThemes({ query });
    }
    const query = { sort: hubSort };
    const q = hubQuery.trim();
    if (q) query.q = q;
    const viewerId = getCurrentUser()?.id ?? null;
    const items = hubTab === 'emoji'
        ? await fetchAllHubList((page) => globalThis.NyaitterClientInstance.hub.listEmojiSets(page), query, 'sets')
        : await fetchAllHubList((page) => globalThis.NyaitterClientInstance.hub.listThemes(page), query, 'themes');
    if (hubTab === 'emoji') mergeHubEmojiSets(items, viewerId);
    else mergeHubThemes(items, viewerId);
    return items;
}

async function fetchHubView({ force = false } = {}) {
    if (hubSort === 'my' && hubMyMode === 'pocketed') await loadPickerSets();
    const key = hubViewKey();
    const seq = ++hubFetchSeq;
    if (!force && hubViewCache.has(key)) {
        hubViewLoading = false;
        renderCards();
        return;
    }
    hubViewLoading = true;
    renderCards();
    try {
        const items = await loadHubViewItems();
        if (seq !== hubFetchSeq) return;
        hubViewCache.set(key, items);
        while (hubViewCache.size > HUB_VIEW_CACHE_LIMIT) {
            hubViewCache.delete(hubViewCache.keys().next().value);
        }
    } catch (_) {
        if (seq !== hubFetchSeq) return;
    }
    hubViewLoading = false;
    renderCards();
}

function refreshHubList() {
    return fetchHubView({ force: true });
}

// Pocket の読み込みや変更が画面表示の後に届いたら、表示へ合わせる。
if (typeof window !== 'undefined') {
    window.addEventListener('nyaitter:pocket-changed', () => {
        if (!document.getElementById('hub-content')) return;
        const button = document.getElementById('hub-add-picker');
        if (button && hubDetail?.type === 'emoji') {
            button.textContent = isPickerSetAdded(hubDetail.id) ? t('hub.picker_remove') : t('hub.picker_add');
        }
        if (!hubDetail && !hubPublish && !hubThemePublish && hubSort === 'my' && hubMyMode === 'pocketed') {
            void fetchHubView();
        }
    });
}

function cardsHtml() {
    if (hubViewLoading) return '<div class="spinner"></div>';
    const items = hubViewCache.get(hubViewKey()) || [];
    if (items.length === 0) return `<p class="hub-empty">${t('hub.empty')}</p>`;
    return items.map(hubTab === 'emoji' ? emojiCardHtml : themeCardHtml).join('');
}

function renderCards() {
    const container = document.getElementById('hub-cards');
    if (container) container.innerHTML = cardsHtml();
}

function shellHtml() {
    return `
    <div class="hub-container hub-catalog">
        <div class="hub-title-row">
            <h1 class="hub-title">NyaitterHub</h1>
            <p class="hub-tagline">${t('hub.tagline')}</p>
        </div>
        <div class="hub-tabs nui-tabs" role="tablist" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${hubTab === 'emoji' ? 'active is-active' : ''}" data-hub-tab="emoji" role="tab" aria-selected="${hubTab === 'emoji'}">${t('hub.tab.emoji')}</button>
            <button type="button" class="tab-button nui-tab ${hubTab === 'theme' ? 'active is-active' : ''}" data-hub-tab="theme" role="tab" aria-selected="${hubTab === 'theme'}">${t('hub.tab.theme')}</button>
        </div>
        <button type="button" class="nui-button hub-publish-button" id="hub-publish-button">+ コンテンツを公開</button>
        <div class="hub-sort-tabs nui-tabs" id="hub-sort-tabs" role="tablist" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${hubSort === 'recommended' ? 'active is-active' : ''}" data-hub-sort="recommended" role="tab" aria-selected="${hubSort === 'recommended'}">${t('hub.sort.recommended')}</button>
            <button type="button" class="tab-button nui-tab ${hubSort === 'popular' ? 'active is-active' : ''}" data-hub-sort="popular" role="tab" aria-selected="${hubSort === 'popular'}">${t('hub.sort.popular')}</button>
            <button type="button" class="tab-button nui-tab ${hubSort === 'latest' ? 'active is-active' : ''}" data-hub-sort="latest" role="tab" aria-selected="${hubSort === 'latest'}">${t('hub.sort.latest')}</button>
            <button type="button" class="tab-button nui-tab ${hubSort === 'my' ? 'active is-active' : ''}" data-hub-sort="my" role="tab" aria-selected="${hubSort === 'my'}">${t('hub.sort.my')}</button>
        </div>
        <div class="hub-list-scroll">
            <div class="hub-search">
                ${ICONS.search}
                <input type="search" id="hub-search-input" placeholder="${t('nav.search_placeholder')}" value="${escapeHTML(hubQuery)}" aria-label="${t('nav.search_placeholder')}">
            </div>
            <div class="hub-cards" id="hub-cards">${cardsHtml()}</div>
        </div>
    </div>`;
}

function publishHtml() {
    return `
    <div class="hub-container hub-form-view">
        <div class="hub-detail-header">
            <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${t('common.back')}">${ICONS.back}</button>
        </div>
        <h1 class="hub-title" style="font-size: 1.5rem;">${hubEditSetId ? t('post.edit') : t('hub.form.emoji_title')}</h1>
        <form class="hub-form" id="hub-publish-form" style="margin-top: 1rem;">
            <label>${t('hub.form.name')}
                <input type="text" class="nui-input" name="name" maxlength="50" required>
            </label>
            <label>${t('hub.form.summary')}
                <textarea class="nui-input" name="summary" rows="2" maxlength="200"></textarea>
            </label>
            ${creatorSuffixFieldHtml()}
            <div class="hub-form-upload">
                <label>${t('hub.form.files')}</label>
                <input type="file" id="hub-publish-files" class="hidden" accept=".svg,.png,.jpg,.jpeg,.gif,.webp,.zip,image/*,application/zip" multiple>
                <button type="button" class="nui-button" id="hub-publish-upload">+ アップロード</button>
            </div>
            <div class="hub-form-files">
                <div class="hub-form-file-header" id="hub-publish-header" hidden>
                    <span class="hub-file-header-cell hub-file-header-preview" role="img" title="${t('hub.form.files')}" aria-label="${t('hub.form.files')}">${ICONS.emoji}</span>
                    <span class="hub-file-header-cell hub-file-header-field" role="img" title="${t('hub.form.emoji_id')}" aria-label="${t('hub.form.emoji_id')}">${ICONS.code}</span>
                    <span class="hub-file-header-cell hub-file-header-field" role="img" title="${t('hub.form.name')}" aria-label="${t('hub.form.name')}">${ICONS.edit}</span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                    <span class="hub-file-header-cell hub-file-header-button"></span>
                </div>
                <div class="hub-form-file-list nui-list" id="hub-publish-rows"></div>
            </div>
            <p class="hub-form-error hidden" id="hub-publish-error" role="alert"></p>
            <button type="submit" class="settings-primary-button nui-button">${hubEditSetId ? t('common.save') : t('hub.form.submit')}</button>
            ${hubEditSetId ? `<button type="button" class="nui-button-danger" data-nui="button-danger" id="hub-delete-set">${t('post.delete')}</button>` : ''}
        </form>
    </div>`;
}

function currentThemeColors() {
    const settings = getCurrentUser()?.settings || {};
    return getSafeColorPalette(settings.color_theme, settings.custom_colors);
}

function themePublishHtml() {
    const editTheme = hubEditThemeId
        ? getCachedHubThemes().find((entry) => entry.id === hubEditThemeId)
        : null;
    const colors = editTheme ? getSafeColorPalette('custom', editTheme.colors) : currentThemeColors();
    return `
    <div class="hub-container hub-form-view">
        <div class="hub-detail-header">
            <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${t('common.back')}">${ICONS.back}</button>
        </div>
        <h1 class="hub-title" style="font-size: 1.5rem;">${hubEditThemeId ? t('post.edit') : t('hub.form.theme_title')}</h1>
        <form class="hub-form" id="hub-theme-publish-form" style="margin-top: 1rem;">
            <label>${t('hub.form.name')}
                <input type="text" class="nui-input" name="name" maxlength="50" required>
            </label>
            <label>${t('hub.form.summary')}
                <textarea class="nui-input" name="summary" rows="2" maxlength="200"></textarea>
            </label>
            ${creatorSuffixFieldHtml()}
            <div class="hub-color-inputs">
                ${THEME_COLOR_FIELDS.map(([key, labelKey]) => `
                    <label><input type="color" name="color_${key}" value="${colors[key]}"><span>${t(labelKey)}</span></label>`).join('')}
            </div>
            <div class="hub-advanced-theme">
                <label>${t('hub.form.advanced_theme')}
                    <select class="nui-input" id="hub-advanced-source">
                        <option value="none">${t('hub.form.advanced_none')}</option>
                        ${editTheme?.advancedTheme ? `<option value="keep">${t('hub.form.advanced_keep')}: ${escapeHTML(editTheme.advancedTheme.title || '')}</option>` : ''}
                        <option value="file">${t('hub.form.advanced_file')}</option>
                        <option value="mine">${t('hub.form.advanced_mine')}</option>
                    </select>
                </label>
                <input type="file" id="hub-advanced-file" accept=".nyth,application/json" class="hidden">
                <div class="hub-advanced-file-pick" id="hub-advanced-file-pick" hidden>
                    <button type="button" class="nui-button-secondary" id="hub-advanced-file-button">${t('hub.form.advanced_file_select')}</button>
                    <span class="hub-advanced-file-name" id="hub-advanced-file-name"></span>
                </div>
                <select class="nui-input" id="hub-advanced-mine" hidden></select>
            </div>
            <p class="hub-form-error hidden" id="hub-publish-error" role="alert"></p>
            <button type="submit" class="settings-primary-button nui-button">${hubEditThemeId ? t('common.save') : t('hub.form.submit')}</button>
            ${hubEditThemeId ? `<button type="button" class="nui-button-danger" data-nui="button-danger" id="hub-delete-theme">${t('post.delete')}</button>` : ''}
        </form>
    </div>`;
}

function detailHtml() {
    if (hubDetail?.type === 'emoji') {
        const set = getCachedHubEmojiSets().find((entry) => entry.id === hubDetail.id);
        if (!set) { hubDetail = null; return shellHtml(); }
        const cells = [0, 1, 2].map((index) => {
            const emoji = set.emojis?.[index];
            return `<div class="hub-card-mosaic-cell">${emoji ? `<img src="${escapeHTML(hubEmojiFileUrl(set.id, emoji.id))}" alt="${escapeHTML(emoji.name || emoji.id)}"${svgEmojiAttr(emoji.format)}>` : ''}</div>`;
        }).join('');
        return `
        <div class="hub-container hub-set-detail">
            <div class="hub-detail-header">
                <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${t('common.back')}">${ICONS.back}</button>
            </div>
            <div class="hub-detail-actions">
                <button type="button" class="nui-button" id="hub-add-picker">${isPickerSetAdded(set.id) ? t('hub.picker_remove') : t('hub.picker_add')}</button>
                <button type="button" class="nui-button-secondary" id="hub-download-package">パッケージをダウンロード</button>
                <div class="hub-detail-actions-row">
                    <button type="button" class="nui-button-secondary" id="hub-share">${t('hub.share')}</button>
                    <button type="button" class="nui-button-secondary" id="hub-report">${t('hub.report')}</button>
                </div>
                ${isOwnItem(set) ? `<button type="button" class="nui-button-secondary" id="hub-edit-set">${t('post.edit')}</button>` : ''}
            </div>
            <div class="hub-card-mosaic hub-detail-mosaic">${cells}</div>
            <h1 class="hub-title" style="font-size: 1.5rem;">${escapeHTML(set.name)}</h1>
            ${set.summary ? `<p class="hub-card-summary" style="display:block;">${escapeHTML(set.summary)}</p>` : ''}
            ${metaHtml(set, true)}
            <div class="hub-card-footer">${likeButtonHtml(set, 'emoji')}</div>
            <div class="hub-emoji-grid">
                ${(set.emojis || []).map((emoji) => `
                    <button type="button" class="hub-emoji-cell" data-copy="_${escapeHTML(set.id)}:${escapeHTML(emoji.id)}_">
                        <img src="${escapeHTML(hubEmojiFileUrl(set.id, emoji.id))}" alt="${escapeHTML(emoji.name || emoji.id)}"${svgEmojiAttr(emoji.format)}>
                        <code>_${escapeHTML(set.id)}:${escapeHTML(emoji.id)}_</code>
                    </button>`).join('')}
            </div>
        </div>`;
    }
    if (hubDetail?.type === 'theme') {
        const theme = getCachedHubThemes().find((entry) => entry.id === hubDetail.id);
        if (!theme) { hubDetail = null; return shellHtml(); }
        const safeColors = getSafeColorPalette('custom', theme.colors || {});
        return `
        <div class="hub-container hub-theme-detail">
            <div class="hub-detail-header">
                <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${t('common.back')}">${ICONS.back}</button>
            </div>
            <div class="hub-detail-actions">
                <button type="button" class="nui-button" id="hub-apply-theme">${t('hub.use_theme')}</button>
                ${isOwnItem(theme) ? `<button type="button" class="nui-button-secondary" id="hub-edit-theme">${t('post.edit')}</button>` : ''}
                ${theme.advancedTheme ? `<button type="button" class="nui-button-secondary" id="hub-import-advanced">${t('hub.import_advanced')}</button>` : ''}
                <div class="hub-detail-actions-row">
                    <button type="button" class="nui-button-secondary" id="hub-share">${t('hub.share')}</button>
                    <button type="button" class="nui-button-secondary" id="hub-report">${t('hub.report')}</button>
                </div>
            </div>
            <div class="hub-card-mosaic hub-detail-mosaic">
                <div class="hub-card-mosaic-cell hub-theme-cell" style="grid-column: span 2; grid-row: span 2;">${themePreviewHtml(theme.colors, true, safeColors)}</div>
            </div>
            <h1 class="hub-title" style="font-size: 1.5rem;">${escapeHTML(theme.name)}</h1>
            ${theme.summary ? `<p class="hub-card-summary" style="display:block;">${escapeHTML(theme.summary)}</p>` : ''}
            ${metaHtml(theme, true)}
            <div class="hub-card-footer">${likeButtonHtml(theme, 'theme')}</div>
            <div class="hub-theme-colors nui-list nui-list--flush">
                ${THEME_COLOR_FIELDS.map(([key, labelKey]) => `
                    <div class="hub-theme-color-row nui-list-item" data-nui="list-item">
                        <span class="hub-theme-swatches"><span style="background:${escapeHTML(safeColors[key])}"></span></span>
                        <span>${t(labelKey)}</span>
                        <code>${escapeHTML(theme.colors[key])}</code>
                    </div>`).join('')}
            </div>
        </div>`;
    }
    return shellHtml();
}

function isOwnItem(item) {
    const userId = getCurrentUser()?.id;
    return userId != null && String(item.owner?.id ?? '') === String(userId);
}

function openEmojiEdit(set) {
    hubEditSetId = set.id;
    publishRows = (set.emojis || []).map((emoji) => ({
        blob: null,
        fileName: `${emoji.id}.${emoji.format || 'svg'}`,
        id: emoji.id,
        name: emoji.name || emoji.id,
        previewUrl: hubEmojiFileUrl(set.id, emoji.id),
        existing: true,
    }));
    hubPublish = true;
    renderHub();
    const form = document.getElementById('hub-publish-form');
    if (form) {
        form.elements.name.value = set.name || '';
        form.elements.summary.value = set.summary || '';
        form.elements.creditSuffix.value = set.creditSuffix || '';
    }
}

function openThemeEdit(theme) {
    hubEditThemeId = theme.id;
    hubThemeAdvanced = theme.advancedTheme || null;
    hubThemePublish = true;
    renderHub();
    const form = document.getElementById('hub-theme-publish-form');
    if (form) {
        form.elements.name.value = theme.name || '';
        form.elements.summary.value = theme.summary || '';
        form.elements.creditSuffix.value = theme.creditSuffix || '';
    }
    const sourceSelect = document.getElementById('hub-advanced-source');
    if (sourceSelect && theme.advancedTheme) sourceSelect.value = 'keep';
}

function renderHub() {
    const content = document.getElementById('hub-content');
    if (!content) return;
    destroyHubSortController();
    closeHubMyMenu();
    content.innerHTML = hubPublish ? publishHtml() : hubThemePublish ? themePublishHtml() : hubDetail ? detailHtml() : shellHtml();
    attachHubListeners(content);
    if (hubPublish) renderPublishRows();
    if (!hubPublish && !hubThemePublish && !hubDetail) void fetchHubView();
}

function attachHubListeners(content) {
    content.querySelector('#hub-back-button')?.addEventListener('click', () => {
        if (hubEditSetId) {
            hubEditSetId = null;
            hubPublish = false;
            resetPublishRows();
            renderHub();
            return;
        }
        if (hubEditThemeId) {
            hubEditThemeId = null;
            hubThemePublish = false;
            hubThemeAdvanced = null;
            renderHub();
            return;
        }
        if (hubPublish || hubThemePublish || window.location.hash === '#hub') {
            hubDetail = null;
            hubPublish = false;
            hubThemePublish = false;
            renderHub();
        } else {
            window.location.hash = '#hub';
        }
    });
    content.querySelector('#hub-apply-theme')?.addEventListener('click', () => {
        void applyHubTheme();
    });
    content.querySelector('#hub-import-advanced')?.addEventListener('click', async () => {
        const theme = getCachedHubThemes().find((entry) => entry.id === hubDetail?.id);
        if (!theme?.advancedTheme) return;
        if (!getCurrentUser()) return void showLoginGuidance();
        try {
            await importAdvancedThemeData(theme.advancedTheme);
            showToast(t('hub.advanced_imported'));
        } catch (error) {
            showAppAlert(error?.message || t('common.error'));
        }
    });
    content.querySelector('#hub-add-picker')?.addEventListener('click', (event) => {
        const set = getCachedHubEmojiSets().find((entry) => entry.id === hubDetail?.id);
        if (!set) return;
        if (!getCurrentUser()) return void showLoginGuidance();
        const button = event.currentTarget;
        if (isPickerSetAdded(set.id)) {
            removePickerSet(set.id);
            button.textContent = t('hub.picker_add');
        } else {
            addPickerSet(set.id);
            button.textContent = t('hub.picker_remove');
        }
    });
    content.querySelector('#hub-share')?.addEventListener('click', async () => {
        const isTheme = hubDetail?.type === 'theme';
        const item = isTheme
            ? getCachedHubThemes().find((entry) => entry.id === hubDetail?.id)
            : getCachedHubEmojiSets().find((entry) => entry.id === hubDetail?.id);
        if (!item) return;
        const url = `${window.location.origin}${window.location.pathname}#hub/${isTheme ? 'themes' : 'emojis'}/${item.id}`;
        await copyTextToClipboard(url);
        showToast(t('share.copied'));
    });
    content.querySelector('#hub-report')?.addEventListener('click', () => {
        const isTheme = hubDetail?.type === 'theme';
        const item = isTheme
            ? getCachedHubThemes().find((entry) => entry.id === hubDetail?.id)
            : getCachedHubEmojiSets().find((entry) => entry.id === hubDetail?.id);
        if (!item) return;
        void openReportModal({
            targetKind: isTheme ? 'hub_theme' : 'hub_emoji_set',
            targetId: item.id,
            targetLabel: t(isTheme ? 'hub.this_theme' : 'hub.this_set'),
        });
    });
    content.querySelector('#hub-edit-set')?.addEventListener('click', () => {
        const set = getCachedHubEmojiSets().find((entry) => entry.id === hubDetail?.id);
        if (!set) return;
        openEmojiEdit(set);
    });
    content.querySelector('#hub-edit-theme')?.addEventListener('click', () => {
        const theme = getCachedHubThemes().find((entry) => entry.id === hubDetail?.id);
        if (!theme) return;
        openThemeEdit(theme);
    });
    content.querySelector('#hub-download-package')?.addEventListener('click', async (event) => {
        const set = getCachedHubEmojiSets().find((entry) => entry.id === hubDetail?.id);
        if (!set) return;
        const button = event.currentTarget;
        const original = button.innerHTML;
        button.disabled = true;
        button.innerHTML = '<div class="spinner"></div>';
        try {
            await downloadHubPackage(set);
        } finally {
            button.disabled = false;
            button.innerHTML = original;
        }
    });
    if (hubPublish) attachPublishListeners(content);
    if (hubThemePublish) attachThemePublishListeners(content);
    const searchInput = content.querySelector('#hub-search-input');
    if (searchInput) {
        let timer = null;
        searchInput.addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                hubQuery = searchInput.value;
                void fetchHubView();
            }, 200);
        });
    }
    content.querySelector('#hub-publish-button')?.addEventListener('click', () => {
        if (!getCurrentUser()) return void showLoginGuidance();
        if (hubTab === 'emoji') {
            resetPublishRows();
            hubEditSetId = null;
            hubDetail = null;
            hubPublish = true;
            renderHub();
        } else {
            hubDetail = null;
            hubEditThemeId = null;
            hubThemeAdvanced = null;
            hubThemePublish = true;
            renderHub();
        }
    });
    content.querySelectorAll('[data-hub-tab]').forEach((button) => {
        button.addEventListener('click', () => {
            if (button.dataset.hubTab === hubTab) {
                content.querySelector('.hub-list-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
                void refreshHubList();
                return;
            }
            const order = ['emoji', 'theme'];
            const direction =
                order.indexOf(button.dataset.hubTab) > order.indexOf(hubTab) ? 1 : -1;
            hubTab = button.dataset.hubTab;
            hubDetail = null;
            if (hubTab === 'theme' && hubSort === 'my' && hubMyMode === 'pocketed') hubMyMode = 'my';
            syncHubTabButtons(content);
            syncHubSortButtons(content);
            void animateTabContentSwitch(
                document.getElementById('hub-cards'),
                direction,
                () => fetchHubView(),
            );
        });
    });
    const hubSortTabsContainer = content.querySelector('.hub-sort-tabs');
    if (hubSortTabsContainer) {
        hubSortTabsContainer.querySelectorAll('[data-hub-sort]').forEach((button) => {
            button.addEventListener('click', (event) => {
                if (button.dataset.hubSort !== hubSort) return;
                event.stopPropagation();
                content.querySelector('.hub-list-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
                void refreshHubList();
            });
        });
        hubSortController = initTabGroup({
            container: hubSortTabsContainer,
            tabSelector: '.tab-button',
            contentContainer: content.querySelector('#hub-cards'),
            getTabKey: (button) => button.dataset.hubSort,
            groupId: 'hub-sort-tabs',
            onRefresh: refreshHubList,
            onTabChange: (newSort) => {
                if (newSort !== 'recommended' && newSort !== 'popular' && newSort !== 'latest' && newSort !== 'my') return;
                hubSort = newSort;
                syncHubSortButtons(content);
                void fetchHubView();
            },
        });
        const hubMyButton = hubSortTabsContainer.querySelector('[data-hub-sort="my"]');
        if (hubMyButton) attachHubMyMenu(hubMyButton, content);
    }
    if (content.dataset.hubDelegated === '1') return;
    content.dataset.hubDelegated = '1';
    content.addEventListener('click', (event) => {
        const likeButton = event.target.closest('[data-like]');
        if (likeButton) {
            event.stopPropagation();
            void handleLike(likeButton);
            return;
        }
        const copyCell = event.target.closest('[data-copy]');
        if (copyCell) {
            void copyTextToClipboard(copyCell.dataset.copy).then(() => showToast(t('common.copied')));
            return;
        }
        const card = event.target.closest('[data-open]');
        if (card) {
            const [type, id] = card.dataset.open.split(':');
            window.location.hash = type === 'emoji'
                ? `#hub/emojis/${encodeURIComponent(id)}`
                : `#hub/themes/${encodeURIComponent(id)}`;
        }
    });
}

async function handleLike(button) {
    if (!getCurrentUser()) return void showLoginGuidance();
    const [kind, id] = button.dataset.like.split(':');
    try {
        const updated = kind === 'emoji'
            ? await toggleHubEmojiSetLike(id)
            : await toggleHubThemeLike(id);
        if (updated) {
            for (const items of hubViewCache.values()) {
                const index = items.findIndex((item) => item.id === id);
                if (index >= 0) items[index] = updated;
            }
        }
        if (hubDetail) renderHub();
        else renderCards();
    } catch (_) {}
}

async function applyHubTheme() {
    const user = getCurrentUser();
    if (!user) return void showLoginGuidance();
    const theme = getCachedHubThemes().find((entry) => entry.id === hubDetail?.id);
    if (!theme) return;
    try {
        const data = await globalThis.NyaitterClientInstance.users.updateProfile({
            settings: { color_theme: 'custom', custom_colors: { ...theme.colors } },
        });
        const updatedUser = {
            ...user,
            ...(data && typeof data === 'object' ? data : {}),
            settings: {
                ...(user.settings || {}),
                ...(data?.settings || {}),
                color_theme: 'custom',
                custom_colors: { ...theme.colors },
            },
        };
        setCurrentUser(updatedUser);
        cacheUser(updatedUser);
        applyColorTheme(updatedUser.settings);
        showToast(t('hub.theme_applied'));
    } catch (error) {
        showToast(error?.message || t('common.error'));
    }
}

function creatorSuffixFieldHtml() {
    const user = getCurrentUser();
    return `
        <label>${t('hub.form.creator')}
            <span style="display: flex; align-items: center; gap: 0.4rem;">
                <span style="color: var(--secondary-text-color); white-space: nowrap;">@${escapeHTML(user?.name || '')}, </span>
                <input type="text" class="nui-input" name="creditSuffix" maxlength="100" style="flex: 1;">
            </span>
        </label>`;
}

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result) || '');
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

const IMAGE_EXTENSIONS = ['svg', 'png', 'jpg', 'jpeg', 'gif', 'webp'];
const IMAGE_MIME = {
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
};

function imageExtension(name) {
    const match = /\.([A-Za-z0-9]{1,10})$/.exec(String(name || ''));
    const ext = match ? match[1].toLowerCase() : '';
    return IMAGE_EXTENSIONS.includes(ext) ? ext : '';
}

function resetPublishRows() {
    publishRows = [];
}

function addPublishRow(blob, fileName, id, name) {
    const row = {
        blob,
        fileName,
        id: id || '',
        name: name || id || '',
        previewUrl: '',
    };
    publishRows.push(row);
    void fileToDataUrl(blob).then((url) => {
        row.previewUrl = url;
        if (publishRows.includes(row)) renderPublishRows();
    }).catch(() => {});
}

function renderPublishRows() {
    const list = document.getElementById('hub-publish-rows');
    if (!list) return;
    const header = document.getElementById('hub-publish-header');
    if (header) header.hidden = publishRows.length === 0;
    list.innerHTML = publishRows.map((row, index) => `
        <div class="hub-form-file-row nui-list-item" data-nui="list-item" data-row-index="${index}">
            <img ${row.previewUrl ? `src="${escapeHTML(row.previewUrl)}"` : ''} alt="">
            <input type="text" class="nui-input" data-emoji-id value="${escapeHTML(row.id)}" maxlength="40" aria-label="${t('hub.form.emoji_id')}">
            <input type="text" class="nui-input" data-emoji-name value="${escapeHTML(row.name)}" maxlength="50" aria-label="${t('hub.form.name')}">
            <button type="button" class="hub-row-button" data-move="-1" ${index === 0 ? 'disabled' : ''} aria-label="${t('settings.menu.up')}">↑</button>
            <button type="button" class="hub-row-button" data-move="1" ${index === publishRows.length - 1 ? 'disabled' : ''} aria-label="${t('settings.menu.down')}">↓</button>
            <button type="button" class="hub-row-button" data-remove aria-label="${t('post.delete')}">${ICONS.trash}</button>
        </div>`).join('');
    list.querySelectorAll('.hub-form-file-row').forEach((rowElement) => {
        const index = Number(rowElement.dataset.rowIndex);
        rowElement.querySelector('[data-emoji-id]')?.addEventListener('input', (event) => {
            publishRows[index].id = event.target.value;
        });
        rowElement.querySelector('[data-emoji-name]')?.addEventListener('input', (event) => {
            publishRows[index].name = event.target.value;
        });
        rowElement.querySelectorAll('[data-move]').forEach((button) => {
            button.addEventListener('click', () => {
                const target = index + Number(button.dataset.move);
                if (target < 0 || target >= publishRows.length) return;
                [publishRows[index], publishRows[target]] = [publishRows[target], publishRows[index]];
                renderPublishRows();
            });
        });
        rowElement.querySelector('[data-remove]')?.addEventListener('click', () => {
            publishRows.splice(index, 1);
            renderPublishRows();
        });
    });
}

function publishError(message) {
    const error = document.getElementById('hub-publish-error');
    if (error) {
        error.textContent = message || '';
        error.classList.toggle('hidden', !message);
    }
}

async function addZipPublishRows(file) {
    const entries = await readZipEntries(file);
    const baseName = (name) => String(name).split('/').pop() || '';
    const listEntry = entries.find((entry) => baseName(entry.name).toLowerCase() === 'list.json');
    let list = null;
    if (listEntry) {
        try {
            const parsed = JSON.parse(new TextDecoder().decode(listEntry.data));
            if (Array.isArray(parsed)) list = parsed;
        } catch (_) {}
    }
    const images = entries.filter((entry) => imageExtension(baseName(entry.name)));
    const used = new Set();
    const ordered = [];
    if (list) {
        for (const item of list) {
            const id = String(item?.id || '');
            const image = images.find((entry) => !used.has(entry)
                && baseName(entry.name).replace(/\.[A-Za-z0-9]{1,10}$/, '') === id);
            if (image) { used.add(image); ordered.push({ entry: image, id, name: String(item?.name || id) }); }
        }
    }
    for (const entry of images) {
        if (used.has(entry)) continue;
        const base = baseName(entry.name).replace(/\.[A-Za-z0-9]{1,10}$/, '');
        ordered.push({ entry, id: base, name: base });
    }
    for (const { entry, id, name } of ordered) {
        const fileName = baseName(entry.name);
        addPublishRow(
            new Blob([entry.data], { type: IMAGE_MIME[imageExtension(fileName)] || 'application/octet-stream' }),
            fileName,
            id,
            name,
        );
    }
}

function attachPublishListeners(content) {
    const fileInput = content.querySelector('#hub-publish-files');
    content.querySelector('#hub-publish-upload')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', async () => {
        const files = [...(fileInput.files || [])];
        fileInput.value = '';
        publishError('');
        for (const file of files) {
            try {
                if (/\.zip$/i.test(file.name) || file.type === 'application/zip') {
                    await addZipPublishRows(file);
                } else if (imageExtension(file.name) || file.type.startsWith('image/')) {
                    const base = file.name.replace(/\.[A-Za-z0-9]{1,10}$/, '');
                    addPublishRow(file, file.name, base, base);
                }
            } catch (error) {
                publishError(error?.message || t('common.error'));
            }
        }
        renderPublishRows();
    });
    const deleteButton = content.querySelector('#hub-delete-set');
    deleteButton?.addEventListener('click', async () => {
        if (!hubEditSetId) return;
        if (!await showAppConfirm(t('hub.delete_confirm'))) return;
        const setId = hubEditSetId;
        const original = deleteButton.innerHTML;
        deleteButton.disabled = true;
        deleteButton.innerHTML = '<div class="spinner"></div>';
        try {
            await deleteHubEmojiSet(setId);
            hubViewCache.clear();
            resetPublishRows();
            hubEditSetId = null;
            hubPublish = false;
            hubDetail = null;
            renderHub();
        } catch (error) {
            publishError(error?.message || t('common.error'));
            deleteButton.disabled = false;
            deleteButton.innerHTML = original;
        }
    });
    const form = content.querySelector('#hub-publish-form');
    form?.addEventListener('submit', (event) => {
        event.preventDefault();
        void submitPublish(form);
    });
}

function attachThemePublishListeners(content) {
    const deleteButton = content.querySelector('#hub-delete-theme');
    deleteButton?.addEventListener('click', async () => {
        if (!hubEditThemeId) return;
        if (!await showAppConfirm(t('hub.theme_delete_confirm'))) return;
        const themeId = hubEditThemeId;
        const original = deleteButton.innerHTML;
        deleteButton.disabled = true;
        deleteButton.innerHTML = '<div class="spinner"></div>';
        try {
            await deleteHubTheme(themeId);
            hubViewCache.clear();
            hubEditThemeId = null;
            hubThemePublish = false;
            hubDetail = null;
            renderHub();
        } catch (error) {
            publishError(error?.message || t('common.error'));
            deleteButton.disabled = false;
            deleteButton.innerHTML = original;
        }
    });
    const sourceSelect = content.querySelector('#hub-advanced-source');
    const fileInput = content.querySelector('#hub-advanced-file');
    const filePick = content.querySelector('#hub-advanced-file-pick');
    const fileName = content.querySelector('#hub-advanced-file-name');
    const mineSelect = content.querySelector('#hub-advanced-mine');
    if (sourceSelect) {
        const clearAdvancedFile = () => {
            if (fileInput) fileInput.value = '';
            if (fileName) fileName.textContent = '';
        };
        const syncAdvancedInputs = async () => {
            const source = sourceSelect.value;
            if (filePick) filePick.hidden = source !== 'file';
            if (mineSelect) mineSelect.hidden = source !== 'mine';
            if (source === 'none') hubThemeAdvanced = null;
            if (source === 'keep') {
                const theme = getCachedHubThemes().find((entry) => entry.id === hubEditThemeId);
                hubThemeAdvanced = theme?.advancedTheme || null;
            }
            if (source === 'mine' && mineSelect && mineSelect.options.length === 0) {
                try {
                    const index = await loadAdvancedThemeIndex();
                    for (const entry of index.themes) {
                        const option = document.createElement('option');
                        option.value = entry.id;
                        option.textContent = entry.title || '';
                        mineSelect.appendChild(option);
                    }
                    if (index.themes.length > 0) {
                        mineSelect.value = index.themes[0].id;
                        mineSelect.dispatchEvent(new Event('change'));
                    }
                } catch (_) {
                    publishError(t('settings.advanced_theme.load_failed'));
                }
            }
        };
        sourceSelect.addEventListener('change', () => {
            hubThemeAdvanced = null;
            clearAdvancedFile();
            void syncAdvancedInputs();
        });
        content.querySelector('#hub-advanced-file-button')?.addEventListener('click', () => {
            fileInput?.click();
        });
        fileInput?.addEventListener('change', async () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            if (fileName) fileName.textContent = file.name;
            try {
                const validated = validateAdvancedThemeData(JSON.parse(await file.text()));
                hubThemeAdvanced = toNythData(validated);
            } catch (error) {
                hubThemeAdvanced = null;
                clearAdvancedFile();
                publishError(error?.message || t('settings.advanced_theme.invalid_file'));
            }
        });
        mineSelect?.addEventListener('change', async () => {
            if (!mineSelect.value) return;
            try {
                const theme = await loadAdvancedThemeBody(mineSelect.value);
                hubThemeAdvanced = theme ? toNythData(theme) : null;
            } catch (_) {
                hubThemeAdvanced = null;
                publishError(t('settings.advanced_theme.load_failed'));
            }
        });
    }
    const form = content.querySelector('#hub-theme-publish-form');
    form?.addEventListener('submit', (event) => {
        event.preventDefault();
        void submitThemePublish(form);
    });
}

async function submitThemePublish(form) {
    publishError('');
    const submitButton = form.querySelector('button[type="submit"]');
    const submitLabel = submitButton?.innerHTML;
    if (submitButton) {
        submitButton.disabled = true;
        submitButton.innerHTML = '<div class="spinner"></div>';
    }
    try {
        const colors = {};
        for (const [key] of THEME_COLOR_FIELDS) {
            colors[key] = form.elements[`color_${key}`].value;
        }
        const advancedSource = form.querySelector('#hub-advanced-source')?.value || 'none';
        if (advancedSource !== 'none' && !hubThemeAdvanced) {
            publishError(t('hub.form.advanced_not_selected'));
            return;
        }
        const payload = {
            name: form.elements.name.value.trim(),
            summary: form.elements.summary.value.trim(),
            creditSuffix: form.elements.creditSuffix.value.trim(),
            colors,
            advancedTheme: advancedSource === 'none' ? null : hubThemeAdvanced,
        };
        if (hubEditThemeId) {
            const editedId = hubEditThemeId;
            const updated = await updateHubTheme(editedId, payload);
            hubViewCache.clear();
            hubEditThemeId = null;
            hubThemePublish = false;
            hubThemeAdvanced = null;
            hubDetail = { type: 'theme', id: updated?.id || editedId };
            renderHub();
            showToast(t('hub.updated'));
            return;
        }
        await createHubTheme(payload);
        hubViewCache.clear();
        hubThemePublish = false;
        hubThemeAdvanced = null;
        hubSort = 'latest';
        renderHub();
        showToast(t('hub.uploaded'));
    } catch (error) {
        publishError(error?.message || t('common.error'));
        if (submitButton) {
            submitButton.disabled = false;
            submitButton.innerHTML = submitLabel;
        }
    }
}

function generateHubSetId() {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const values = new Uint8Array(16);
    crypto.getRandomValues(values);
    return [...values].map((value) => chars[value % chars.length]).join('');
}

async function submitPublish(form) {
    if (publishRows.length === 0) return publishError(t('hub.form.file_required'));
    if (publishRows.some((row) => !row.id.trim())) return publishError(t('common.error'));
    publishError('');
    const submitButton = form.querySelector('button[type="submit"]');
    const submitLabel = submitButton?.innerHTML;
    if (submitButton) {
        submitButton.disabled = true;
        submitButton.innerHTML = '<div class="spinner"></div>';
    }
    try {
        const emojis = [];
        for (const row of publishRows) {
            const emojiId = row.id.trim();
            if (row.existing && !row.blob) {
                emojis.push({ id: emojiId, name: row.name.trim() || emojiId });
                continue;
            }
            const isSvg = imageExtension(row.fileName) === 'svg' || row.blob.type === 'image/svg+xml';
            const base64 = await fileToBase64(row.blob);
            const data = await globalThis.NyaitterClientInstance.uploads.upload({
                file: base64,
                fileName: row.fileName,
                contentType: isSvg ? 'image/svg+xml' : (row.blob.type || 'application/octet-stream'),
            });
            const key = data?.key || data?.id;
            if (!key) throw new Error(t('common.error'));
            emojis.push({ id: emojiId, name: row.name.trim() || emojiId, key, format: isSvg ? 'svg' : 'webp' });
        }
        const payload = {
            name: form.elements.name.value.trim(),
            summary: form.elements.summary.value.trim(),
            creditSuffix: form.elements.creditSuffix.value.trim(),
            emojis,
        };
        if (hubEditSetId) {
            const editedId = hubEditSetId;
            const updated = await updateHubEmojiSet(editedId, payload);
            hubViewCache.clear();
            resetPublishRows();
            hubEditSetId = null;
            hubPublish = false;
            hubDetail = { type: 'emoji', id: updated?.id || editedId };
            renderHub();
            showToast(t('hub.updated'));
            return;
        }
        let created = null;
        let lastError = null;
        for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
            try {
                created = await createHubEmojiSet({ ...payload, id: generateHubSetId() });
            } catch (error) {
                lastError = error;
                if (error?.status !== 409) throw error;
            }
        }
        if (!created) throw lastError || new Error(t('common.error'));
        hubViewCache.clear();
        resetPublishRows();
        hubPublish = false;
        hubSort = 'latest';
        renderHub();
        showToast(t('hub.uploaded'));
    } catch (error) {
        publishError(error?.message || t('common.error'));
        if (submitButton) {
            submitButton.disabled = false;
            submitButton.innerHTML = submitLabel;
        }
    }
}

async function downloadHubPackage(set) {
    try {
        const entries = [];
        const list = [];
        for (const emoji of set.emojis || []) {
            const response = await fetch(hubEmojiFileUrl(set.id, emoji.id));
            if (!response.ok) throw new Error(t('common.error'));
            const data = new Uint8Array(await response.arrayBuffer());
            const ext = IMAGE_EXTENSIONS.includes(emoji.format) ? emoji.format : 'svg';
            entries.push({ name: `${emoji.id}.${ext}`, data });
            list.push({ id: emoji.id, name: emoji.name || emoji.id });
        }
        entries.push({ name: 'list.json', data: JSON.stringify(list, null, 2) });
        const blob = await createZipBlob(entries);
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${set.id}.zip`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
        showToast(error?.message || t('common.error'));
    }
}

export async function showHubScreen(params = {}, showScreenFn = null) {
    await loadStylesheets('advancedTheme');
    DOM.pageHeaderMain.innerHTML = '';
    showScreenCompat('hub-screen', showScreenFn);
    getActiveScreenContext()?.addCleanup(destroyHubSortController);
    const requested = params.hubKind === 'emojis' && params.hubId
        ? { type: 'emoji', id: params.hubId }
        : params.hubKind === 'themes' && params.hubId
            ? { type: 'theme', id: params.hubId }
            : null;
    if (requested) hubTab = requested.type;
    hubDetail = null;
    hubPublish = false;
    hubThemePublish = false;
    hubEditSetId = null;
    hubEditThemeId = null;
    if (requested) {
        destroyHubSortController();
        const content = document.getElementById('hub-content');
        if (content) content.innerHTML = '<div class="spinner"></div>';
        showLoading(false);
        if (requested.type === 'emoji') {
            if (!getCachedHubEmojiSets().some((set) => set.id === requested.id)) {
                await lookupHubEmojiSets([requested.id]).catch(() => []);
            }
        } else if (!getCachedHubThemes().some((theme) => theme.id === requested.id)) {
            await loadHubTheme(requested.id).catch(() => null);
        }
        const exists = requested.type === 'emoji'
            ? getCachedHubEmojiSets().some((set) => set.id === requested.id)
            : getCachedHubThemes().some((theme) => theme.id === requested.id);
        hubDetail = exists ? requested : null;
    }
    renderHub();
    showLoading(false);
}
