import { t } from '../../modules/i18n.js';
import { escapeHTML } from '../../utils/helpers.js';

export function renderLoading(content) {
    if (content) content.innerHTML = `<div class="spinner" aria-label="${t('common.loading')}"></div>`;
}

export function renderDocument(content, title, renderedBody, updatedAt) {
    const titleElement = document.getElementById('doc-detail-header-title');
    if (titleElement && title) titleElement.textContent = title;
    if (!content) return;
    content.innerHTML = `
        <article class="doc-detail-container nui-page" data-nui="page">
            <div class="nui-card rule-markdown-body" data-nui="card">${renderedBody}</div>
            ${updatedAt ? `<div class="rule-footer-meta nui-help-text"><small>${t('docsdetail.last_updated', { date: escapeHTML(updatedAt) })}</small></div>` : ''}
        </article>
    `;
}

export function renderError(content) {
    if (content) content.innerHTML = `<div class="docs-empty nui-page" data-nui="page"><p class="error-message nui-empty-text">${t('docsdetail.load_failed')}</p></div>`;
}
