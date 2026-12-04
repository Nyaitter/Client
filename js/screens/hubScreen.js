import { DOM } from '../dom.js';
import { showScreenCompat, getActiveScreenContext } from '../screenManager.js';
import { initTabGroup } from '../modules/tabSwipe.js';
import { getCurrentUser, setCurrentUser } from '../state.js';
import { ICONS } from '../icons.js';
import { t } from '../modules/i18n.js';
import {
    escapeHTML,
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
    createHubTheme,
    hubEmojiFileUrl,
} from '../modules/hub.js';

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
let hubDetail = null;
let hubTabController = null;

function destroyHubTabController() {
    hubTabController?.destroy();
    hubTabController = null;
}

function syncHubTabButtons(content) {
    content.querySelectorAll('[data-hub-tab]').forEach((entry) => {
        const isActive = entry.dataset.hubTab === hubTab;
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
            <h3 class="hub-card-name">#${escapeHTML(set.name)}</h3>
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

function cardsHtml() {
    if (hubTab === 'emoji') {
        const sets = sortItems(filterItems(getCachedHubEmojiSets()));
        if (sets.length === 0) return `<p class="hub-empty">${t('hub.empty')}</p>`;
        return sets.map(emojiCardHtml).join('');
    }
    const themes = sortItems(filterItems(getCachedHubThemes()));
    if (themes.length === 0) return `<p class="hub-empty">${t('hub.empty')}</p>`;
    return themes.map(themeCardHtml).join('');
}

function renderCards() {
    const container = document.getElementById('hub-cards');
    if (container) container.innerHTML = cardsHtml();
}

function shellHtml() {
    return `
    <div class="hub-container">
        <div class="hub-search">
            ${ICONS.search}
            <input type="search" id="hub-search-input" placeholder="${t('nav.search_placeholder')}" value="${escapeHTML(hubQuery)}" aria-label="${t('nav.search_placeholder')}">
        </div>
        <div class="hub-title-row">
            <div>
                <h1 class="hub-title">NyaitterHub</h1>
                <p class="hub-tagline">Create, Share, Discover</p>
            </div>
            <button type="button" class="hub-add-button" id="hub-add-button" aria-label="${t('common.create')}">${ICONS.plus}</button>
        </div>
        <div class="hub-tabs nui-tabs" role="tablist" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${hubTab === 'emoji' ? 'active is-active' : ''}" data-hub-tab="emoji" role="tab" aria-selected="${hubTab === 'emoji'}">Emoji</button>
            <button type="button" class="tab-button nui-tab ${hubTab === 'theme' ? 'active is-active' : ''}" data-hub-tab="theme" role="tab" aria-selected="${hubTab === 'theme'}">Theme</button>
        </div>
        <div class="hub-sort-tabs nui-tabs" role="tablist" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${hubSort === 'recommended' ? 'active is-active' : ''}" data-hub-sort="recommended" role="tab" aria-selected="${hubSort === 'recommended'}">${t('hub.sort.recommended')}</button>
            <button type="button" class="tab-button nui-tab ${hubSort === 'popular' ? 'active is-active' : ''}" data-hub-sort="popular" role="tab" aria-selected="${hubSort === 'popular'}">${t('hub.sort.popular')}</button>
            <button type="button" class="tab-button nui-tab ${hubSort === 'latest' ? 'active is-active' : ''}" data-hub-sort="latest" role="tab" aria-selected="${hubSort === 'latest'}">${t('hub.sort.latest')}</button>
        </div>
        <div class="hub-cards" id="hub-cards">${cardsHtml()}</div>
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
            <div class="hub-card-mosaic hub-detail-mosaic">${cells}</div>
            <h1 class="hub-title" style="font-size: 1.5rem;">#${escapeHTML(set.name)}</h1>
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

function renderHub() {
    const content = document.getElementById('hub-content');
    if (!content) return;
    destroyHubTabController();
    content.innerHTML = hubDetail ? detailHtml() : shellHtml();
    attachHubListeners(content);
}

function attachHubListeners(content) {
    content.querySelector('#hub-back-button')?.addEventListener('click', () => {
        hubDetail = null;
        renderHub();
    });
    content.querySelector('#hub-apply-theme')?.addEventListener('click', () => {
        void applyHubTheme();
    });
    const searchInput = content.querySelector('#hub-search-input');
    if (searchInput) {
        let timer = null;
        searchInput.addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                hubQuery = searchInput.value;
                renderCards();
            }, 200);
        });
    }
    content.querySelector('#hub-add-button')?.addEventListener('click', () => {
        if (!getCurrentUser()) return void showLoginGuidance();
        if (hubTab === 'emoji') openEmojiUploadModal();
        else openThemeUploadModal();
    });
    const hubTabsContainer = content.querySelector('.hub-tabs');
    if (hubTabsContainer) {
        hubTabController = initTabGroup({
            container: hubTabsContainer,
            tabSelector: '.tab-button',
            contentContainer: content.querySelector('#hub-cards'),
            getTabKey: (button) => button.dataset.hubTab,
            onTabChange: (newTab) => {
                if (newTab !== 'emoji' && newTab !== 'theme') return;
                hubTab = newTab;
                hubDetail = null;
                syncHubTabButtons(content);
                renderCards();
            },
        });
    }
    content.querySelectorAll('[data-hub-sort]').forEach((button) => {
        button.addEventListener('click', () => {
            hubSort = button.dataset.hubSort;
            content.querySelectorAll('[data-hub-sort]').forEach((entry) => {
                const isActive = entry.dataset.hubSort === hubSort;
                entry.classList.toggle('active', isActive);
                entry.classList.toggle('is-active', isActive);
                entry.setAttribute('aria-selected', isActive ? 'true' : 'false');
            });
            renderCards();
        });
    });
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
            hubDetail = { type, id };
            renderHub();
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

function openEmojiUploadModal() {
    const overlay = openHubModal(t('hub.form.emoji_title'), `
        <label>${t('hub.form.set_id')}
            <input type="text" class="nui-input" name="setId" maxlength="40" required autocomplete="off">
        </label>
        <label>${t('hub.form.name')}
            <input type="text" class="nui-input" name="name" maxlength="50" required>
        </label>
        <label>${t('hub.form.summary')}
            <textarea class="nui-input" name="summary" rows="2" maxlength="200"></textarea>
        </label>
        ${creatorSuffixFieldHtml()}
        <label>${t('hub.form.files')}
            <input type="file" name="files" accept=".svg,.png,.jpg,.jpeg,.gif,.webp,image/*" multiple required>
        </label>
        <div class="hub-form-file-list"></div>
        <p class="hub-form-error hidden" role="alert"></p>
        <div class="hub-form-actions">
            <button type="button" class="login-secondary-button nui-button-secondary" data-close>${t('common.cancel')}</button>
            <button type="submit" class="settings-primary-button nui-button">${t('hub.form.submit')}</button>
        </div>`, async (form, modal) => {
        const files = [...(form.elements.files.files || [])];
        if (files.length === 0) return formError(modal, t('hub.form.file_required'));
        const rows = [...form.querySelectorAll('.hub-form-file-row')];
        try {
            const emojis = [];
            for (let index = 0; index < files.length; index += 1) {
                const file = files[index];
                const row = rows[index];
                const emojiId = row?.querySelector('[data-emoji-id]')?.value.trim() || '';
                const emojiName = row?.querySelector('[data-emoji-name]')?.value.trim() || emojiId;
                const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
                const base64 = await fileToBase64(file);
                const data = await globalThis.NyaitterClientInstance.request('POST', '/uploads', {
                    body: {
                        file: base64,
                        fileName: file.name,
                        contentType: isSvg ? 'image/svg+xml' : (file.type || 'application/octet-stream'),
                    },
                });
                const key = data?.key || data?.id;
                if (!key) throw new Error(t('common.error'));
                emojis.push({ id: emojiId, name: emojiName, key, format: isSvg ? 'svg' : 'webp' });
            }
            await createHubEmojiSet({
                id: form.elements.setId.value.trim(),
                name: form.elements.name.value.trim(),
                summary: form.elements.summary.value.trim(),
                creditSuffix: form.elements.creditSuffix.value.trim(),
                emojis,
            });
            closeHubModal();
            hubSort = 'latest';
            renderHub();
            showToast(t('hub.uploaded'));
        } catch (error) {
            formError(modal, error?.message || t('common.error'));
        }
    });
    overlay.querySelector('[data-close]')?.addEventListener('click', () => closeHubModal());
    const fileInput = overlay.querySelector('input[name="files"]');
    const list = overlay.querySelector('.hub-form-file-list');
    fileInput.addEventListener('change', () => {
        const files = [...(fileInput.files || [])];
        list.innerHTML = files.map((file) => {
            const base = file.name.replace(/\.[A-Za-z0-9]{1,10}$/, '');
            return `
                <div class="hub-form-file-row">
                    <img src="${URL.createObjectURL(file)}" alt="">
                    <input type="text" class="nui-input" data-emoji-id value="${escapeHTML(base)}" maxlength="40" aria-label="${t('hub.form.emoji_id')}">
                    <input type="text" class="nui-input" data-emoji-name value="${escapeHTML(base)}" maxlength="50" aria-label="${t('hub.form.name')}">
                </div>`;
        }).join('');
    });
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
        }
    });
    overlay.querySelector('[data-close]')?.addEventListener('click', () => closeHubModal());
}

export async function showHubScreen(showScreenFn = null) {
    DOM.pageHeaderMain.innerHTML = '';
    showScreenCompat('hub-screen', showScreenFn);
    getActiveScreenContext()?.addCleanup(destroyHubTabController);
    await Promise.all([loadHubEmojiSets(), loadHubThemes()]);
    renderHub();
    showLoading(false);
}
