import { DOM } from '../../dom.js';
import { ICONS } from '../../icons.js';
import { t } from '../../modules/i18n.js';
import { escapeHTML } from '../../utils/helpers.js';

export function renderDocsHeader(view) {
    const backLabel = escapeHTML(t('admin.back_label'));
    const fallback = view === 'portal' ? '#' : '#docs';
    const title = t(view === 'api' ? 'docsapi.title' : 'docsportal.title');
    const download = view === 'api' ? `
        <a href="${escapeHTML(globalThis.NyaitterClientConfig.apiUrl('/api/spec'))}" target="_blank" rel="noopener noreferrer"
           download="nyaitter-openapi.json" class="docs-btn-outline" title="${escapeHTML(t('docsapi.download_title'))}">
            ${ICONS.download}
        </a>` : '';

    DOM.pageHeaderMain.innerHTML = `
        <div class="header-with-back-button">
            <button type="button" class="header-back-btn" data-action="history-back" data-back-fallback="${fallback}"
                    aria-label="${backLabel}" title="${backLabel}">${ICONS.back}</button>
            <h2 id="${view === 'detail' ? 'doc-detail-header-title' : 'page-title'}">${escapeHTML(title)}</h2>
            ${download}
        </div>`;
}
