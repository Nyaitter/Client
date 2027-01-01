import { renderDocsFilters, bindDocsFilters } from './docs/filters.js';
import { createLoadingIndicator } from '../utils/loadingIndicator.js';
import { t } from '../modules/i18n.js';
import { renderDocsHeader } from './docs/header.js';
import { ICONS } from '../icons.js';
import { escapeHTML, getSafeConfiguredFileUrl, showLoading } from '../utils/helpers.js';
import { showScreenCompat, getActiveScreenContext } from '../screenManager.js';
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
    renderDocsHeader('portal');
    showScreenCompat('docs-portal-screen', showScreenFn);

    const context = getActiveScreenContext();
    const contentDiv = document.getElementById('docs-portal-content');
    if (!contentDiv) return;

    contentDiv.replaceChildren(createLoadingIndicator());
    showLoading(false);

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

        if (context?.signal.aborted) return;
        const options = categories.length > 2 ? categories : [];
        contentDiv.innerHTML = renderDocsFilters({
            listId: 'docs-portal-list', searchId: 'docs-portal-search-input', query: currentSearchQuery,
            options, selected: activeCategory, title: t('docsportal.title'),
        }) + `<div class="docs-portal-list nui-list" id="docs-portal-list" data-nui="list"></div>`;
        bindDocsFilters(contentDiv, document.getElementById('docs-portal-list'), context,
            query => { currentSearchQuery = query; renderPortalList(cachedDocuments); },
            key => { activeCategory = key; renderPortalList(cachedDocuments); });
        renderPortalList(cachedDocuments);
    } catch (err) {
        if (context?.signal.aborted) return;
        console.error('[docs] Failed to load documents from server:', err);
        contentDiv.innerHTML = `
            <div class="docs-empty nui-empty-text">
                <p class="error-message">${t('docsportal.load_failed')}</p>
            </div>
        `;
    }
}
