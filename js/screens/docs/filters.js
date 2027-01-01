import { t } from '../../modules/i18n.js';
import { ICONS } from '../../icons.js';
import { initTabGroup } from '../../modules/tabGroup.js';
import { escapeHTML } from '../../utils/helpers.js';

export function renderDocsFilters({ listId, searchId, query, options, selected, title }) {
    const label = escapeHTML(t('nav.search_placeholder'));
    return `<div class="docs-controls">
        <label class="docs-search-wrapper"><span class="docs-search-icon" aria-hidden="true">${ICONS.search}</span>
            <input type="search" id="${searchId}" class="docs-search-input nui-input" aria-label="${label}" placeholder="${label}" value="${escapeHTML(query)}">
        </label>
        ${options.length > 1 ? `<div class="docs-category-tags nui-tabs" role="tablist" aria-label="${escapeHTML(title)}">
            ${options.map(({id,label}, index) => `<button type="button" role="tab" id="${listId}-tab-${index}" data-tab="${escapeHTML(id)}"
                aria-controls="${listId}" aria-selected="${id === selected}" tabindex="${id === selected ? 0 : -1}"
                class="nui-tab${id === selected ? ' active' : ''}">${escapeHTML(label)}</button>`).join('')}
        </div>` : ''}
    </div>`;
}

export function bindDocsFilters(root, panel, context, changeQuery, changeTab) {
    const search = root.querySelector('input[type="search"]');
    search.addEventListener('input', () => changeQuery(search.value), {signal: context?.signal});
    const container = root.querySelector('[role="tablist"]');
    if (!container) return;
    panel.setAttribute('role','tabpanel');
    function select(tab) {
        for (const button of container.children) button.tabIndex = button === tab ? 0 : -1;
        panel.setAttribute('aria-labelledby', tab.id);
    }
    select(container.querySelector('[aria-selected="true"]'));
    const tabs = initTabGroup({container, groupId: panel.id, enableSwipe: false, onTabChange(key, button) {
        select(button);
        changeTab(key);
    }});
    context?.addCleanup(tabs.destroy);
}
