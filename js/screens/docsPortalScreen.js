import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { escapeHTML, getSafeConfiguredFileUrl, showLoading } from '../utils/helpers.js';
import { showScreenCompat } from '../screenManager.js';
import '../iconsExtra.js';

let cachedDocuments = null;
let activeCategory = 'all';
let currentSearchQuery = '';

function getDocumentIcon(iconName) {
    return ICONS[iconName] || ICONS.book || '';
}

function renderPortalList(documents) {
    const listContainer = document.getElementById('docs-portal-list');
    if (!listContainer) return;

    const query = currentSearchQuery.trim().toLowerCase();
    const filtered = (documents || []).filter((doc) => {
        if (activeCategory !== 'all' && doc.category !== activeCategory) return false;
        if (!query) return true;
        return (
            (doc.title && doc.title.toLowerCase().includes(query)) ||
            (doc.description && doc.description.toLowerCase().includes(query))
        );
    });

    if (filtered.length === 0) {
        listContainer.innerHTML = `
            <div class="docs-empty nui-empty-text">
                <p>${t('docsportal.no_documents')}</p>
            </div>
        `;
        return;
    }

    listContainer.innerHTML = filtered.map((doc) => {
        const rawUrl = typeof doc.url === 'string' ? doc.url.trim() : '';
        const safeUrl = /^#[^\u0000-\u001F\u007F"'<>]+$/.test(rawUrl)
            ? rawUrl
            : (getSafeConfiguredFileUrl(rawUrl) || '#');
        const isExternal = /^https?:\/\//i.test(safeUrl);
        return `
        <a href="${escapeHTML(safeUrl)}" class="docs-portal-item nui-list-item nui-list-link" ${isExternal ? 'target="_blank" rel="noopener noreferrer"' : ''}>
            <div class="docs-portal-item-icon">
                ${getDocumentIcon(doc.icon)}
            </div>
            <div class="docs-portal-item-main nui-list-copy">
                <div class="docs-portal-item-header">
                    <h4 class="docs-portal-item-title nui-list-title">${escapeHTML(doc.title)}</h4>
                </div>
                <p class="docs-portal-item-desc nui-list-meta">${escapeHTML(doc.description || '')}</p>
            </div>
            <div class="docs-portal-item-arrow">
                ${isExternal ? ICONS.external_link : (ICONS.chevron_down ? `<span style="transform: rotate(-90deg); display:inline-flex;">${ICONS.chevron_down}</span>` : '→')}
            </div>
        </a>
    `;
    }).join('');
}

export async function showDocsPortalScreen(showScreenFn) {
    DOM.pageHeaderMain.innerHTML = `
        <div style="display: flex; align-items: center; gap: 0.8rem;">
            <button type="button" class="back-button" onclick="history.back()" title="${t('admin.back_label')}" style="border:none; background:none; cursor:pointer; color:var(--text-color); display:flex; align-items:center; justify-content:center; padding:0.4rem; border-radius:50%;">
                ${ICONS.back}
            </button>
            <h2 style="margin: 0; font-size: 1.25rem;">${t('docsportal.title')}</h2>
        </div>
    `;

    showScreenCompat('docs-portal-screen', showScreenFn);

    const contentDiv = document.getElementById('docs-portal-content');
    if (!contentDiv) return;

    contentDiv.innerHTML = '<div class="spinner" style="margin: 3rem auto;"></div>';
    showLoading(true);

    try {
        if (!cachedDocuments) {
            const res = await globalThis.NyaitterClientInstance.system.getDocsResponse();
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            const data = await res.json();
            cachedDocuments = data.documents || [];
        }

        const categories = [
            { id: 'all', label: t('timeline.tab.all') },
            ...[...new Set(cachedDocuments.map((d) => d.category).filter(Boolean))].map((cat) => ({
                id: cat,
                label: cat === 'developer' ? t('docsportal.cat_developer') : cat === 'guidelines' ? t('docsportal.cat_guidelines') : cat,
            })),
        ];

        contentDiv.innerHTML = `
            <div class="docs-controls">
                <div class="docs-search-wrapper">
                    <span class="docs-search-icon">${ICONS.search}</span>
                    <input type="search" id="docs-portal-search-input" class="docs-search-input" placeholder="${t('settings.account.search_button')}" value="${escapeHTML(currentSearchQuery)}" />
                </div>
                ${categories.length > 2 ? `
                    <div class="docs-category-tags" role="tablist">
                        ${categories.map((cat) => `
                            <button type="button" class="docs-tag-btn ${cat.id === activeCategory ? 'active' : ''}" data-cat="${escapeHTML(cat.id)}">
                                ${escapeHTML(cat.label)}
                            </button>
                        `).join('')}
                    </div>
                ` : ''}
            </div>

            <div class="docs-portal-list nui-list" id="docs-portal-list" data-nui="list"></div>
        `;

        const searchInput = document.getElementById('docs-portal-search-input');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                currentSearchQuery = e.target.value;
                renderPortalList(cachedDocuments);
            });
        }

        contentDiv.querySelectorAll('.docs-tag-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                contentDiv.querySelectorAll('.docs-tag-btn').forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                activeCategory = btn.getAttribute('data-cat') || 'all';
                renderPortalList(cachedDocuments);
            });
        });

        renderPortalList(cachedDocuments);
    } catch (err) {
        console.error('[docs] Failed to load documents from server:', err);
        contentDiv.innerHTML = `
            <div class="docs-empty nui-empty-text">
                <p class="error-message">${t('docsportal.load_failed')}</p>
            </div>
        `;
    } finally {
        showLoading(false);
    }
}
