import { t } from '../../modules/i18n.js';
import { DOM } from '../../dom.js';
import { renderNyarkDown } from '../../modules/nyarkdown.js';
import { getAllUsersCache } from '../../state.js';
import { getActiveScreenContext } from '../../screenManager.js';
import { showLoading, escapeHTML } from '../../utils/helpers.js';
import { ICONS } from '../../icons.js';


export async function mountRuleScreen(showScreenFn) {
    renderHeader(DOM.pageHeaderMain);
    if (typeof showScreenFn === 'function') {
        showScreenFn('rule-screen');
    }

    const content = document.getElementById('rule-content') || DOM.mainContent;
    if (!content) return;
    const context = getActiveScreenContext();
    const signal = context?.signal;

    renderLoading(content);
    showLoading(true);

    try {
        const response = await globalThis.NyaitterClientInstance.system.getRulesResponse({ signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const data = await response.json();
        if (signal?.aborted) return;
        const rulesText = data?.rules || t('rulecontroller.fallback_text');
        const updatedAt = data?.updated_at
            ? new Date(data.updated_at).toLocaleDateString('ja-JP', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
            })
            : '';
        const renderedHtml = renderNyarkDown(rulesText, getAllUsersCache(), {
            allowMarkdown: true,
            allowContentDecorations: true,
            allowHeadings: true,
            allowBlockquotes: true,
        });
        renderRules(content, renderedHtml, updatedAt);
    } catch (error) {
        if (error?.name === 'AbortError' || signal?.aborted) return;
        console.error('[rules] Failed to load rules:', error);
        renderError(content);
    } finally {
        if (!signal?.aborted) showLoading(false);
    }
}

export function renderHeader(pageHeader) {
    if (!pageHeader) return;
    pageHeader.innerHTML = `
        <div class="header-with-back-button">
            <button type="button" class="header-back-btn" data-action="history-back" aria-label="${t('admin.back_label')}">
                ${ICONS.back || '←'}
            </button>
            <h2 id="page-title">${t('ruleview.title')}</h2>
        </div>
    `;
}

export function renderLoading(content) {
    if (content) content.innerHTML = `<div class="spinner" aria-label="${t('common.loading')}"></div>`;
}

export function renderRules(content, renderedHtml, updatedAt) {
    if (!content) return;
    content.innerHTML = `
        <div class="rule-container nui-page" data-nui="page">
            <article class="nui-card rule-markdown-body" data-nui="card">${renderedHtml}</article>
            ${updatedAt ? `<div class="rule-footer-meta nui-help-text"><small>${t('docsdetail.last_updated', { date: escapeHTML(updatedAt) })}</small></div>` : ''}
        </div>
    `;
}

export function renderError(content) {
    if (!content) return;
    content.innerHTML = `
        <div class="rule-container nui-page" data-nui="page">
            <p class="error-message nui-empty-text">${t('ruleview.load_failed')}</p>
        </div>
    `;
}
