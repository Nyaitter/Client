import { DOM } from '../dom.js';
import { showScreenCompat, getActiveScreenContext } from '../screenManager.js';
import { initTabGroup } from '../modules/tabSwipe.js';
import { getCurrentUser, setCurrentUser } from '../state.js';
import { ICONS } from '../icons.js';
import { t } from '../modules/i18n.js';
import {
    escapeHTML,
    showAppConfirm,
    showLoading,
    showToast,
    showLoginGuidance,
    copyTextToClipboard,
} from '../utils/helpers.js';
import { cacheUser } from '../modules/cache.js';
import { applyColorTheme } from '../modules/theme.js';
import { trackModalOpen, trackModalClose } from '../modules/modalHistory.js';
import {
    loadHubEmojiSets,
    loadHubThemes,
    getCachedHubEmojiSets,
    getCachedHubThemes,
    toggleHubEmojiSetLike,
    toggleHubThemeLike,
    createHubEmojiSet,
    updateHubEmojiSet,
    deleteHubEmojiSet,
    createHubTheme,
    hubEmojiFileUrl,
    isPickerSetAdded,
    addPickerSet,
    getPickerSetIds,
} from '../modules/hub.js';
import { createZipBlob, readZipEntries } from '../utils/zip.js';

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
let hubQuery = '';
let hubLoading = false;
let hubDetail = null;
let hubPublish = false;
let hubEditSetId = null;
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
    content.querySelector('[data-hub-sort="pocketed"]')
        ?.classList.toggle('hidden', hubTab === 'theme');
}

function syncHubSortButtons(content) {
    content.querySelectorAll('[data-hub-sort]').forEach((entry) => {
        const isActive = entry.dataset.hubSort === hubSort;
        entry.classList.toggle('active', isActive);
        entry.classList.toggle('is-active', isActive);
        entry.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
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

function sortItems(items) {
    const list = [...items];
    if (hubSort === 'popular') {
        list.sort((a, b) => b.likes - a.likes || b.createdAt - a.createdAt);
    } else if (hubSort === 'latest') {
        list.sort((a, b) => b.createdAt - a.createdAt);
    } else {
        const score = (item) => {
            const ageMs = Date.now() - item.createdAt;
            const bonus = ageMs < 7 * 24 * 60 * 60 * 1000 ? 3 : ageMs < 30 * 24 * 60 * 60 * 1000 ? 1 : 0;
            return item.likes + bonus;
        };
        list.sort((a, b) => score(b) - score(a) || b.createdAt - a.createdAt);
    }
    return list;
}

function filterItems(items) {
    const query = hubQuery.trim().toLowerCase();
    if (!query) return items;
    return items.filter((item) =>
        [item.name, item.summary, item.owner?.name]
            .some((value) => String(value || '').toLowerCase().includes(query)),
    );
}

function metaHtml(item) {
    return `
        <div class="hub-card-meta">
            <span class="hub-card-meta-item">${ICONS.profile}<span>${escapeHTML(creatorText(item))}</span></span>
            <span class="hub-card-meta-item">${ICONS.clock}<span>${formatDate(item.createdAt)}</span></span>
            <span class="hub-card-meta-item">#${escapeHTML(item.id)}</span>
        </div>`;
}

function likeButtonHtml(item, kind) {
    return `
        <button type="button" class="hub-like-button ${item.liked ? 'liked' : ''}" data-like="${kind}:${escapeHTML(item.id)}" aria-label="${t('nav.likes')}">
            ${ICONS.likes}<span>${item.likes}</span>
        </button>`;
}

function emojiCardHtml(set) {
    const cells = [0, 1, 2].map((index) => {
        const emoji = set.emojis?.[index];
        return `<div class="hub-card-mosaic-cell">${emoji ? `<img src="${escapeHTML(hubEmojiFileUrl(set.id, emoji.id))}" alt="${escapeHTML(emoji.name || emoji.id)}" loading="lazy">` : ''}</div>`;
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

function themePreviewHtml(colors, large = false) {
    return `
        <div class="hub-theme-preview" ${large ? 'style="height:100%"' : ''}>
            <div class="hub-theme-preview-bar" style="background:${escapeHTML(colors.primary_color)}"></div>
            <div class="hub-theme-preview-body" style="background:${escapeHTML(colors.light_background_color)}">
                <span class="hub-theme-preview-post" style="background:${escapeHTML(colors.primary_color)}; width:64px; height:26px; border-radius:9999px;"></span>
                <span style="background:${escapeHTML(colors.light_surface_color)}; width:96px; height:26px; border-radius:6px; margin-left:8px;"></span>
            </div>
        </div>`;
}

function themeCardHtml(theme) {
    return `
        <article class="hub-card" data-open="theme:${escapeHTML(theme.id)}" tabindex="0" role="button">
            <div class="hub-card-mosaic">
                <div class="hub-card-mosaic-cell hub-theme-cell" style="grid-column: span 2; grid-row: span 2;">${themePreviewHtml(theme.colors)}</div>
            </div>
            <h3 class="hub-card-name">${escapeHTML(theme.name)}</h3>
            ${theme.summary ? `<p class="hub-card-summary">${escapeHTML(theme.summary)}</p>` : ''}
            ${metaHtml(theme)}
            <div class="hub-card-footer" style="justify-content: space-between;">
                <span class="hub-theme-swatches">${THEME_COLOR_FIELDS.slice(0, 4).map(([key]) => `<span style="background:${escapeHTML(theme.colors[key])}"></span>`).join('')}</span>
                ${likeButtonHtml(theme, 'theme')}
            </div>
        </article>`;
}

function visibleItems(items) {
    const filtered = filterItems(items);
    if (hubSort === 'pocketed') {
        if (hubTab !== 'emoji') return sortItems(filtered);
        const pickerSetIds = getPickerSetIds();
        return filtered
            .filter((item) => pickerSetIds.includes(item.id))
            .sort((a, b) => b.createdAt - a.createdAt);
    }
    if (hubSort === 'my') {
        const userId = getCurrentUser()?.id;
        if (userId == null) return [];
        return filtered
            .filter((item) => String(item.owner?.id ?? '') === String(userId))
            .sort((a, b) => b.createdAt - a.createdAt);
    }
    return sortItems(filtered);
}

function cardsHtml() {
    if (hubLoading) return '<div class="spinner"></div>';
    if (hubTab === 'emoji') {
        const sets = visibleItems(getCachedHubEmojiSets());
        if (sets.length === 0) return `<p class="hub-empty">${t('hub.empty')}</p>`;
        return sets.map(emojiCardHtml).join('');
    }
    const themes = visibleItems(getCachedHubThemes());
    if (themes.length === 0) return `<p class="hub-empty">${t('hub.empty')}</p>`;
    return themes.map(themeCardHtml).join('');
}

function renderCards() {
    const container = document.getElementById('hub-cards');
    if (container) container.innerHTML = cardsHtml();
}

async function refreshCards() {
    const container = document.getElementById('hub-cards');
    if (!container) return;
    container.innerHTML = '<div class="spinner"></div>';
    await new Promise((resolve) => requestAnimationFrame(resolve));
    renderCards();
}

function shellHtml() {
    return `
    <div class="hub-container">
        <div class="hub-search">
            ${ICONS.search}
            <input type="search" id="hub-search-input" placeholder="${t('nav.search_placeholder')}" value="${escapeHTML(hubQuery)}" aria-label="${t('nav.search_placeholder')}">
        </div>
        <div class="hub-title-row">
            <h1 class="hub-title">NyaitterHub</h1>
            <p class="hub-tagline">Create, Share, Discover</p>
        </div>
        <div class="hub-tabs nui-tabs" role="tablist" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${hubTab === 'emoji' ? 'active is-active' : ''}" data-hub-tab="emoji" role="tab" aria-selected="${hubTab === 'emoji'}">Emoji</button>
            <button type="button" class="tab-button nui-tab ${hubTab === 'theme' ? 'active is-active' : ''}" data-hub-tab="theme" role="tab" aria-selected="${hubTab === 'theme'}">Theme</button>
        </div>
        <button type="button" class="nui-button hub-publish-button" id="hub-publish-button">+ コンテンツを公開</button>
        <div class="hub-sort-tabs nui-tabs" role="tablist" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${hubSort === 'recommended' ? 'active is-active' : ''}" data-hub-sort="recommended" role="tab" aria-selected="${hubSort === 'recommended'}">${t('hub.sort.recommended')}</button>
            <button type="button" class="tab-button nui-tab ${hubSort === 'popular' ? 'active is-active' : ''}" data-hub-sort="popular" role="tab" aria-selected="${hubSort === 'popular'}">${t('hub.sort.popular')}</button>
            <button type="button" class="tab-button nui-tab ${hubSort === 'latest' ? 'active is-active' : ''}" data-hub-sort="latest" role="tab" aria-selected="${hubSort === 'latest'}">${t('hub.sort.latest')}</button>
            <button type="button" class="tab-button nui-tab ${hubSort === 'my' ? 'active is-active' : ''}" data-hub-sort="my" role="tab" aria-selected="${hubSort === 'my'}">My</button>
            <button type="button" class="tab-button nui-tab ${hubSort === 'pocketed' ? 'active is-active' : ''} ${hubTab === 'theme' ? 'hidden' : ''}" data-hub-sort="pocketed" role="tab" aria-selected="${hubSort === 'pocketed'}">Pocketed</button>
        </div>
        <div class="hub-cards" id="hub-cards">${cardsHtml()}</div>
    </div>`;
}

function publishHtml() {
    return `
    <div class="hub-container">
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
                ${hubEditSetId ? `<button type="button" class="nui-button-danger" data-nui="button-danger" id="hub-delete-set">${t('post.delete')}</button>` : ''}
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
        </form>
    </div>`;
}

function detailHtml() {
    if (hubDetail?.type === 'emoji') {
        const set = getCachedHubEmojiSets().find((entry) => entry.id === hubDetail.id);
        if (!set) { hubDetail = null; return shellHtml(); }
        const cells = [0, 1, 2].map((index) => {
            const emoji = set.emojis?.[index];
            return `<div class="hub-card-mosaic-cell">${emoji ? `<img src="${escapeHTML(hubEmojiFileUrl(set.id, emoji.id))}" alt="${escapeHTML(emoji.name || emoji.id)}">` : ''}</div>`;
        }).join('');
        return `
        <div class="hub-container">
            <div class="hub-detail-header">
                <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${t('common.back')}">${ICONS.back}</button>
            </div>
            <div class="hub-detail-actions">
                <button type="button" class="nui-button" id="hub-add-picker" ${isPickerSetAdded(set.id) ? 'disabled' : ''}>+ Pickerに追加</button>
                <button type="button" class="nui-button-secondary" id="hub-download-package">パッケージをダウンロード</button>
                ${isOwnSet(set) ? `<button type="button" class="nui-button-secondary" id="hub-edit-set">${t('post.edit')}</button>` : ''}
            </div>
            <div class="hub-card-mosaic hub-detail-mosaic">${cells}</div>
            <h1 class="hub-title" style="font-size: 1.5rem;">${escapeHTML(set.name)}</h1>
            ${set.summary ? `<p class="hub-card-summary" style="display:block;">${escapeHTML(set.summary)}</p>` : ''}
            ${metaHtml(set)}
            <div class="hub-card-footer">${likeButtonHtml(set, 'emoji')}</div>
            <div class="hub-emoji-grid">
                ${(set.emojis || []).map((emoji) => `
                    <button type="button" class="hub-emoji-cell" data-copy="_${escapeHTML(set.id)}:${escapeHTML(emoji.id)}_">
                        <img src="${escapeHTML(hubEmojiFileUrl(set.id, emoji.id))}" alt="${escapeHTML(emoji.name || emoji.id)}">
                        <code>_${escapeHTML(set.id)}:${escapeHTML(emoji.id)}_</code>
                    </button>`).join('')}
            </div>
        </div>`;
    }
    if (hubDetail?.type === 'theme') {
        const theme = getCachedHubThemes().find((entry) => entry.id === hubDetail.id);
        if (!theme) { hubDetail = null; return shellHtml(); }
        return `
        <div class="hub-container">
            <div class="hub-detail-header">
                <button type="button" class="hub-back-button" id="hub-back-button" aria-label="${t('common.back')}">${ICONS.back}</button>
            </div>
            <div class="hub-card-mosaic hub-detail-mosaic">
                <div class="hub-card-mosaic-cell hub-theme-cell" style="grid-column: span 2; grid-row: span 2;">${themePreviewHtml(theme.colors, true)}</div>
            </div>
            <h1 class="hub-title" style="font-size: 1.5rem;">${escapeHTML(theme.name)}</h1>
            ${theme.summary ? `<p class="hub-card-summary" style="display:block;">${escapeHTML(theme.summary)}</p>` : ''}
            ${metaHtml(theme)}
            <div class="hub-card-footer">${likeButtonHtml(theme, 'theme')}</div>
            <div class="hub-theme-colors">
                ${THEME_COLOR_FIELDS.map(([key, labelKey]) => `
                    <div class="hub-theme-color-row">
                        <span class="hub-theme-swatches"><span style="background:${escapeHTML(theme.colors[key])}"></span></span>
                        <span>${t(labelKey)}</span>
                        <code>${escapeHTML(theme.colors[key])}</code>
                    </div>`).join('')}
            </div>
            <button type="button" class="nui-button hub-apply-button" id="hub-apply-theme">${t('hub.use_theme')}</button>
        </div>`;
    }
    return shellHtml();
}

function isOwnSet(set) {
    const userId = getCurrentUser()?.id;
    return userId != null && String(set.owner?.id ?? '') === String(userId);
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

function renderHub() {
    const content = document.getElementById('hub-content');
    if (!content) return;
    destroyHubSortController();
    content.innerHTML = hubPublish ? publishHtml() : hubDetail ? detailHtml() : shellHtml();
    attachHubListeners(content);
    if (hubPublish) renderPublishRows();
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
        if (hubPublish || window.location.hash === '#hub') {
            hubDetail = null;
            hubPublish = false;
            renderHub();
        } else {
            window.location.hash = '#hub';
        }
    });
    content.querySelector('#hub-apply-theme')?.addEventListener('click', () => {
        void applyHubTheme();
    });
    content.querySelector('#hub-add-picker')?.addEventListener('click', (event) => {
        const set = getCachedHubEmojiSets().find((entry) => entry.id === hubDetail?.id);
        if (!set) return;
        addPickerSet(set.id);
        event.currentTarget.disabled = true;
    });
    content.querySelector('#hub-edit-set')?.addEventListener('click', () => {
        const set = getCachedHubEmojiSets().find((entry) => entry.id === hubDetail?.id);
        if (!set) return;
        openEmojiEdit(set);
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
    const searchInput = content.querySelector('#hub-search-input');
    if (searchInput) {
        let timer = null;
        searchInput.addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                hubQuery = searchInput.value;
                void refreshCards();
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
        } else openThemeUploadModal();
    });
    content.querySelectorAll('[data-hub-tab]').forEach((button) => {
        button.addEventListener('click', () => {
            hubTab = button.dataset.hubTab;
            hubDetail = null;
            if (hubTab === 'theme' && hubSort === 'pocketed') hubSort = 'recommended';
            syncHubTabButtons(content);
            syncHubSortButtons(content);
            void refreshCards();
        });
    });
    const hubSortTabsContainer = content.querySelector('.hub-sort-tabs');
    if (hubSortTabsContainer) {
        hubSortController = initTabGroup({
            container: hubSortTabsContainer,
            tabSelector: '.tab-button',
            contentContainer: content.querySelector('#hub-cards'),
            getTabKey: (button) => button.dataset.hubSort,
            onTabChange: (newSort) => {
                if (newSort !== 'recommended' && newSort !== 'popular' && newSort !== 'latest' && newSort !== 'my' && newSort !== 'pocketed') return;
                hubSort = newSort;
                syncHubSortButtons(content);
                void refreshCards();
            },
        });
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
        if (kind === 'emoji') await toggleHubEmojiSetLike(id);
        else await toggleHubThemeLike(id);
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

function openHubModal(title, formHtml, onSubmit) {
    closeHubModal();
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay nui-modal-backdrop';
    overlay.id = 'hub-upload-modal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `
        <div class="modal-content nui-modal" style="width: min(560px, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); overflow-y: auto; padding: 1.5rem;">
            <button type="button" class="modal-close-btn" aria-label="${t('common.close')}">×</button>
            <h3 class="nui-modal-title" style="margin-top: 0;">${escapeHTML(title)}</h3>
            <form class="hub-form">${formHtml}</form>
        </div>`;
    document.body.appendChild(overlay);
    trackModalOpen('hub-upload', () => closeHubModal({ fromHistory: true }));
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) closeHubModal();
    });
    overlay.querySelector('.modal-close-btn')?.addEventListener('click', () => closeHubModal());
    const form = overlay.querySelector('form');
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        void onSubmit(form, overlay);
    });
    return overlay;
}

function closeHubModal({ fromHistory = false } = {}) {
    const overlay = document.getElementById('hub-upload-modal');
    if (!overlay) return;
    overlay.remove();
    if (!fromHistory) trackModalClose('hub-upload');
}

function formError(overlay, message) {
    const error = overlay.querySelector('.hub-form-error');
    if (error) {
        error.textContent = message || '';
        error.classList.toggle('hidden', !message);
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
            <img ${row.previewUrl ? `src="${row.previewUrl}"` : ''} alt="">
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
            const data = await globalThis.NyaitterClientInstance.request('POST', '/uploads', {
                body: {
                    file: base64,
                    fileName: row.fileName,
                    contentType: isSvg ? 'image/svg+xml' : (row.blob.type || 'application/octet-stream'),
                },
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

function openThemeUploadModal() {
    const defaults = {
        primary_color: '#ff9900',
        primary_hover_color: '#e88b00',
        light_primary_color: '#ffebcc',
        dark_light_primary_color: '#8f5600',
        light_background_color: '#f9f9f9',
        light_surface_color: '#ffffff',
        dark_background_color: '#18191d',
        dark_surface_color: '#1c1d21',
    };
    const overlay = openHubModal(t('hub.form.theme_title'), `
        <label>${t('hub.form.name')}
            <input type="text" class="nui-input" name="name" maxlength="50" required>
        </label>
        <label>${t('hub.form.summary')}
            <textarea class="nui-input" name="summary" rows="2" maxlength="200"></textarea>
        </label>
        ${creatorSuffixFieldHtml()}
        <div class="hub-color-inputs">
            ${THEME_COLOR_FIELDS.map(([key, labelKey]) => `
                <label><input type="color" name="color_${key}" value="${defaults[key]}"><span>${t(labelKey)}</span></label>`).join('')}
        </div>
        <p class="hub-form-error hidden" role="alert"></p>
        <div class="hub-form-actions">
            <button type="button" class="login-secondary-button nui-button-secondary" data-close>${t('common.cancel')}</button>
            <button type="submit" class="settings-primary-button nui-button">${t('hub.form.submit')}</button>
        </div>`, async (form, modal) => {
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
            await createHubTheme({
                name: form.elements.name.value.trim(),
                summary: form.elements.summary.value.trim(),
                creditSuffix: form.elements.creditSuffix.value.trim(),
                colors,
            });
            closeHubModal();
            hubSort = 'latest';
            renderHub();
            showToast(t('hub.uploaded'));
        } catch (error) {
            formError(modal, error?.message || t('common.error'));
            if (submitButton) {
                submitButton.disabled = false;
                submitButton.innerHTML = submitLabel;
            }
        }
    });
    overlay.querySelector('[data-close]')?.addEventListener('click', () => closeHubModal());
}

export async function showHubScreen(params = {}, showScreenFn = null) {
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
    hubEditSetId = null;
    hubLoading = true;
    if (requested) {
        destroyHubSortController();
        const content = document.getElementById('hub-content');
        if (content) content.innerHTML = '<div class="spinner"></div>';
    } else {
        renderHub();
    }
    showLoading(false);
    await Promise.all([loadHubEmojiSets(), loadHubThemes()]);
    hubLoading = false;
    if (requested) {
        const exists = requested.type === 'emoji'
            ? getCachedHubEmojiSets().some((set) => set.id === requested.id)
            : getCachedHubThemes().some((theme) => theme.id === requested.id);
        hubDetail = exists ? requested : null;
        renderHub();
    } else {
        renderCards();
    }
}
