import { DOM } from '../../dom.js';
import { t } from '../../modules/i18n.js';
import { escapeHTML } from '../../utils/helpers.js';
import { renderNyaitterLogo } from '../../icons.js';
import { getSavedHomeGroupTabs, applyHomeGroupTabPrefs, getSavedHomeListTabs, applyHomeListTabPrefs } from '../settings/homeTabs.js';

export function renderHeader() {
    DOM.pageHeaderMain.innerHTML = `
        <div class="header-with-back-button">
            <h2 id="page-title" class="nui-heading">${t('nav.home')}</h2>
            <a href="#" class="home-header-logo" aria-label="${t('nav.home')}">${renderNyaitterLogo('header')}</a>
        </div>`;
}

export function renderTabs(container, savedTabs, { joinedGroups = [], homeLists = [], homeTabLimit = 0, guest = false } = {}) {
    if (!container) return;
    container.classList.add('nui-tabs');
    const orderedGroups = applyHomeGroupTabPrefs(joinedGroups, getSavedHomeGroupTabs());
    const visibleGroups = homeTabLimit > 0 ? orderedGroups.slice(0, homeTabLimit) : orderedGroups;
    const visibleLists = guest ? [] : applyHomeListTabPrefs(homeLists, getSavedHomeListTabs());
    const tabs = [];
    for (const tabKey of savedTabs) {
        if (tabKey === 'all') {
            tabs.push(`<button class="timeline-tab-button" data-tab="all">${t('timeline.tab.all')}</button>`);
        } else if (tabKey === 'foryou') {
            tabs.push(`<button class="timeline-tab-button" data-tab="foryou">${t('timeline.tab.foryou')}</button>`);
        } else if (tabKey === 'following' && !guest) {
            tabs.push(`<button class="timeline-tab-button" data-tab="following">${t('timeline.tab.following')}</button>`);
        } else if (tabKey === 'announce') {
            tabs.push(`<button class="timeline-tab-button" data-tab="announce">${t('timeline.tab.announce_info')}</button>`);
        } else if (tabKey === 'groups' && !guest) {
            visibleGroups.forEach((group) => {
                const id = escapeHTML(String(group.id));
                const name = escapeHTML(group.name || t('timeline.untitled_group'));
                tabs.push(`<button class="timeline-tab-button group-timeline-tab" data-tab="group:${id}" title="${name}" data-group-id="${id}"><span>${name}</span></button>`);
            });
        }
    }
    visibleLists.forEach((list) => {
        const id = escapeHTML(String(list.id));
        const name = escapeHTML(list.name || t('nav.lists'));
        tabs.push(`<button class="timeline-tab-button list-timeline-tab" data-tab="list:${id}" title="${name}" data-list-id="${id}"><span>${name}</span></button>`);
    });
    container.innerHTML = tabs.join('');
    container.parentElement.hidden = tabs.length === 0;
}
