import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { copyTextToClipboard, escapeHTML, showAppAlert, showLoading } from '../utils/helpers.js';
import { showScreenCompat } from '../screenManager.js';
import '../iconsExtra.js';

let cachedEndpoints = null;
let cachedTagLabels = {};
let activeTag = 'all';
let currentSearchQuery = '';

function renderAuthBadge(badge) {
    if (!badge) return `<span class="docs-api-auth-tag nui-badge">${t('docsapi.auth_not_required')}</span>`;
    const typeClass = badge.type === 'required' ? 'docs-api-auth-required'
        : badge.type === 'admin' ? 'docs-api-auth-admin'
        : '';
    const nuiTone = badge.type === 'required' ? ' nui-badge-danger'
        : badge.type === 'admin' ? ' nui-badge-accent'
        : '';
    return `<span class="docs-api-auth-tag nui-badge${nuiTone} ${typeClass}">${escapeHTML(badge.label || t('docsapi.auth_not_required'))}</span>`;
}

function renderEndpointsList(endpoints) {
    const listContainer = document.getElementById('docs-api-endpoints-list');
    if (!listContainer) return;

    const query = currentSearchQuery.trim().toLowerCase();
    const filtered = endpoints.filter((ep) => {
        if (activeTag !== 'all' && ep.tag !== activeTag) return false;
        if (!query) return true;
        return (
            (ep.fullPath && ep.fullPath.toLowerCase().includes(query)) ||
            (ep.summary && ep.summary.toLowerCase().includes(query)) ||
            (ep.description && ep.description.toLowerCase().includes(query)) ||
            (ep.method && ep.method.toLowerCase().includes(query)) ||
            (ep.tag && ep.tag.toLowerCase().includes(query)) ||
            (ep.tagLabel && ep.tagLabel.toLowerCase().includes(query))
        );
    });

    const countBadge = document.getElementById('docs-api-count-badge');
    if (countBadge) {
        countBadge.textContent = t('docsapi.endpoint_count', { count: filtered.length });
    }

    if (filtered.length === 0) {
        listContainer.innerHTML = `
            <div class="docs-empty nui-empty-text">
                <p>${t('docsapi.no_endpoints')}</p>
            </div>
        `;
        return;
    }

    listContainer.innerHTML = filtered.map((ep, idx) => {
        const methodUpper = String(ep.method || 'GET').toUpperCase();
        const sdkSnippet = ep.snippets?.sdk || '';
        const curlSnippet = ep.snippets?.curl || '';
        const tagLabel = ep.tagLabel || cachedTagLabels[ep.tag] || ep.tag;

        return `
            <article class="docs-api-item nui-list-item" data-index="${idx}" data-nui="list-item">
                <div class="docs-api-item-header" role="button" tabindex="0" aria-expanded="false">
                    <div class="docs-api-item-left">
                        <span class="docs-api-method-badge docs-api-method-${escapeHTML(methodUpper)} nui-badge">${escapeHTML(methodUpper)}</span>
                        <span class="docs-api-path">${escapeHTML(ep.fullPath)}</span>
                        ${ep.summary ? `<span class="docs-api-summary" title="${escapeHTML(ep.summary)}">${escapeHTML(ep.summary)}</span>` : ''}
                    </div>
                    <div class="docs-api-item-right">
                        ${renderAuthBadge(ep.authBadge)}
                        <span class="docs-api-chevron">${ICONS.chevron_down}</span>
                    </div>
                </div>
                <div class="docs-api-item-body">
                    ${ep.description ? `<p style="margin:0 0 0.75rem; color:var(--text-color);">${escapeHTML(ep.description)}</p>` : ''}
                    <div class="docs-api-section-title nui-section-title">${t('docsapi.category')}</div>
                    <p style="margin:0 0 0.5rem; font-weight:600;">${escapeHTML(tagLabel)} (<code>${escapeHTML(ep.tag)}</code>)</p>

                    ${sdkSnippet ? `
                        <div class="docs-api-section-title nui-section-title">${t('docsapi.sdk_example')}</div>
                        <div class="docs-api-code-block">
                            <button type="button" class="docs-api-copy-btn nui-button-secondary" data-copy="${escapeHTML(sdkSnippet)}">${t('docsapi.copy')}</button>
                            <pre><code>${escapeHTML(sdkSnippet)}</code></pre>
                        </div>
                    ` : ''}

                    ${curlSnippet ? `
                        <div class="docs-api-section-title nui-section-title">${t('docsapi.curl_example')}</div>
                        <div class="docs-api-code-block">
                            <button type="button" class="docs-api-copy-btn nui-button-secondary" data-copy="${escapeHTML(curlSnippet)}">${t('docsapi.copy')}</button>
                            <pre><code>${escapeHTML(curlSnippet)}</code></pre>
                        </div>
                    ` : ''}
                </div>
            </article>
        `;
    }).join('');

    listContainer.querySelectorAll('.docs-api-item-header').forEach((header) => {
        header.addEventListener('click', () => {
            const item = header.closest('.docs-api-item');
            const isOpen = item.classList.toggle('open');
            header.setAttribute('aria-expanded', String(isOpen));
        });
        header.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                header.click();
            }
        });
    });

    listContainer.querySelectorAll('.docs-api-copy-btn').forEach((btn) => {
        let copiedTimer;
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const text = btn.getAttribute('data-copy');
            if (!text) return;
            try {
                await copyTextToClipboard(text);
                clearTimeout(copiedTimer);
                btn.textContent = t('docsapi.copied');
                copiedTimer = setTimeout(() => { btn.textContent = t('docsapi.copy'); }, 1500);
            } catch (_) {
                await showAppAlert(t('common.copy_failed'));
            }
        });
    });
}

export async function showDocsApiScreen(showScreenFn) {
    DOM.pageHeaderMain.innerHTML = `
        <div style="display: flex; align-items: center; justify-content: space-between; width: 100%;">
            <div style="display: flex; align-items: center; gap: 0.8rem;">
                <button type="button" class="back-button" onclick="history.back()" title="${t('admin.back_label')}" style="border:none; background:none; cursor:pointer; color:var(--text-color); display:flex; align-items:center; justify-content:center; padding:0.4rem; border-radius:50%;">
                    ${ICONS.back}
                </button>
                <h2 style="margin: 0; font-size: 1.25rem;">${t('docsapi.title')}</h2>
            </div>
            <a href="${escapeHTML(globalThis.NyaitterClientConfig.apiUrl('/api/spec'))}" target="_blank" rel="noopener noreferrer" download="nyaitter-openapi.json" class="docs-btn-outline" title="${t('docsapi.download_title')}">
                ${ICONS.download}
            </a>
        </div>
    `;

    showScreenCompat('docs-api-screen', showScreenFn);

    const contentDiv = document.getElementById('docs-api-content');
    if (!contentDiv) return;

    contentDiv.innerHTML = '<div class="spinner" style="margin: 3rem auto;"></div>';
    showLoading(true);

    try {
        if (!cachedEndpoints) {
            const res = await globalThis.NyaitterClientInstance.system.getApiSpecResponse();
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            const data = await res.json();
            cachedEndpoints = data.endpoints || [];
            cachedTagLabels = data.tagLabels || {};
        }

        const tags = ['all', ...new Set(cachedEndpoints.map((ep) => ep.tag))];

        contentDiv.innerHTML = `
            <div class="docs-controls">
                <div class="docs-search-wrapper">
                    <span class="docs-search-icon">${ICONS.search}</span>
                    <input type="search" id="docs-api-search-input" class="docs-search-input" placeholder="${t('settings.account.search_button')}" value="${escapeHTML(currentSearchQuery)}" />
                </div>
                <div class="docs-category-tags" role="tablist">
                    ${tags.map((tag) => `
                        <button type="button" class="docs-tag-btn ${tag === activeTag ? 'active' : ''}" data-tag="${escapeHTML(tag)}">
                            ${escapeHTML(tag === 'all' ? t('timeline.tab.all') : (cachedTagLabels[tag] || tag))}
                        </button>
                    `).join('')}
                </div>
            </div>

            <div class="docs-api-list nui-list" id="docs-api-endpoints-list" data-nui="list"></div>
        `;

        const searchInput = document.getElementById('docs-api-search-input');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                currentSearchQuery = e.target.value;
                renderEndpointsList(cachedEndpoints);
            });
        }

        contentDiv.querySelectorAll('.docs-tag-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                contentDiv.querySelectorAll('.docs-tag-btn').forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                activeTag = btn.getAttribute('data-tag') || 'all';
                renderEndpointsList(cachedEndpoints);
            });
        });

        renderEndpointsList(cachedEndpoints);
    } catch (err) {
        console.error('[docs] Failed to load API spec:', err);
        contentDiv.innerHTML = `
            <div class="docs-empty nui-empty-text">
                <p class="error-message">${t('docsapi.spec_load_failed')}</p>
            </div>
        `;
    } finally {
        showLoading(false);
    }
}
