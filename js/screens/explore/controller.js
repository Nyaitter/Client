import {
    bindAdvancedSearch,
    renderAdvancedSearchButton,
} from '../searchScreen.js';
import { DOM } from '../../dom.js';
import { getCurrentUser } from '../../state.js';

import { initTabGroup } from '../../modules/tabGroup.js';
import { getActiveScreenContext } from '../../screenManager.js';

import { trackSearchComposition } from '../../utils/searchIme.js';
import { t } from '../../modules/i18n.js';
import { userAvatarAttributes } from '../../utils/userAvatar.js';
import { escapeHTML, getUserDisplayId } from '../../utils/helpers.js';
import { loadRecommendedUsers } from '../../modules/recommendedUsers.js';
import {
    getExploreTrendsGeneration,
    getOrStartExploreTrendsRequest,
    readExploreTrendsCache,
    writeExploreTrendsCache,
} from '../../modules/exploreTrendsState.js';

export { invalidateExploreTrends } from '../../modules/exploreTrendsState.js';

let activeExploreTab = 'tags';
const TRENDS_CACHE_TTL_MS = 60 * 1000;

const EXPLORE_TABS = [
    ['tags', 'explore.tab_topics'],
    ['hashtags', 'explore.tab_trending'],
    ['people', 'explore.tab_people'],
];

function normalizeTrends(data) {
    const explicitHashtags = Array.isArray(data?.hashtags) && data.hashtags.length ? data.hashtags : null;
    const explicitTags = Array.isArray(data?.tags) && data.tags.length ? data.tags : null;
    if (explicitHashtags && explicitTags) return { hashtags: explicitHashtags, tags: explicitTags };

    const fallbackHashtags = explicitHashtags ? null : [];
    const fallbackTags = explicitTags ? null : [];
    const all = Array.isArray(data?.trends) ? data.trends : (Array.isArray(data) ? data : []);
    all.forEach((item) => {
        const list = String(item.tag_name || '').startsWith('#') ? fallbackHashtags : fallbackTags;
        list?.push(item);
    });
    return { hashtags: explicitHashtags ?? fallbackHashtags, tags: explicitTags ?? fallbackTags };
}

export async function mountExploreScreen(showScreenFn) {
    renderHeader();
    if (typeof showScreenFn === 'function') showScreenFn('explore-screen');

    const context = getActiveScreenContext();
    const signal = context?.signal;
    bindAdvancedSearch(DOM.pageHeader, context);
    const searchInput = document.getElementById('search-input');
    const isComposing = searchInput && trackSearchComposition(searchInput);
    searchInput?.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || isComposing(event)) return;
        const query = searchInput.value.trim();
        if (query) window.location.hash = `#search/${encodeURIComponent(query)}`;
    });

    renderInitial(activeExploreTab);
    const tabs = document.getElementById('explore-tabs');
    const panel = document.getElementById('explore-trends-container');
    if (!tabs || !panel) return;

    let trends = readExploreTrendsCache();
    let people = null;
    let peopleViewer = getCurrentUser()?.id ?? null;
    let trendsPending = false;
    let peopleRequest = null;
    let trendsFailed = false;
    let peopleFailed = false;
    const alive = () => !signal?.aborted && panel.isConnected;

    function renderActiveTab() {
        if (!alive()) return;
        const isPeople = activeExploreTab === 'people';
        panel.setAttribute('aria-labelledby', `explore-tab-${activeExploreTab}`);
        if (isPeople) {
            renderPeople(panel, people, peopleFailed);
        } else if (trends) {
            renderTrends(panel, trends, activeExploreTab);
        } else if (trendsFailed) {
            renderError(panel);
        } else {
            panel.innerHTML = loadingHtml();
        }
    }

    async function loadTrends() {
        if (trendsPending || trends || !alive()) return;
        trendsPending = true;
        trendsFailed = false;
        renderActiveTab();
        const generation = getExploreTrendsGeneration();
        try {
            const result = await getOrStartExploreTrendsRequest(async () => normalizeTrends(
                await globalThis.NyaitterClientInstance.posts.getTrendingHashtags({ limit: 30 }),
            ));
            if (!alive() || generation !== getExploreTrendsGeneration()) return;
            trends = result;
            writeExploreTrendsCache(result, TRENDS_CACHE_TTL_MS);
        } catch (error) {
            if (!alive() || generation !== getExploreTrendsGeneration()) return;
            console.error('トレンドの取得に失敗:', error);
            trendsFailed = true;
        } finally {
            trendsPending = false;
            if (activeExploreTab !== 'people') renderActiveTab();
        }
    }

    async function loadPeople() {
        if (peopleRequest || people || !alive()) return;
        const request = loadRecommendedUsers();
        peopleRequest = request;
        peopleFailed = false;
        renderActiveTab();
        try {
            const result = await request;
            if (peopleRequest === request) people = result;
        } catch (_) {
            if (peopleRequest === request) peopleFailed = true;
        } finally {
            if (peopleRequest === request) {
                peopleRequest = null;
                if (activeExploreTab === 'people') renderActiveTab();
            }
        }
    }

    function selectTab(tab) {
        activeExploreTab = tab;
        for (const button of tabs.querySelectorAll('button')) {
            button.tabIndex = button.dataset.exploreTab === tab ? 0 : -1;
        }
        renderActiveTab();
        if (tab === 'people' && !peopleFailed) void loadPeople();
        else if (tab !== 'people' && !trendsFailed) void loadTrends();
    }

    const controller = initTabGroup({
        container: tabs,
        contentContainer: panel,
        getTabKey: (button) => button.dataset.exploreTab,
        onTabChange: selectTab,
    });
    context?.addCleanup(() => controller.destroy());
    document.addEventListener('current-user-change', () => {
        const viewer = getCurrentUser()?.id ?? null;
        if (peopleViewer === viewer) return;
        peopleViewer = viewer;
        people = null;
        peopleFailed = false;
        peopleRequest = null;
        renderActiveTab();
        if (activeExploreTab === 'people') void loadPeople();
    }, { signal });
    panel.addEventListener('click', (event) => {
        const action = event.target.closest('[data-explore-action]')?.dataset.exploreAction;
        if (action === 'people') controller.switchTab('people')?.focus();
        if (action === 'search') searchInput?.focus();
        if (action === 'retry-people' || action === 'retry-trends') {
            panel.focus({ preventScroll: true });
            if (action === 'retry-people') void loadPeople();
            else void loadTrends();
        }
    }, { signal });
    selectTab(activeExploreTab);
}

function loadingHtml() {
    return `<div class="spinner" role="status" aria-label="${t('common.loading')}"></div>`;
}

function discoveryActionsHtml({ retry = '', findPeople = false } = {}) {
    return `<div class="explore-discovery-actions">
        ${retry ? `<button type="button" class="nui-button-secondary" data-explore-action="${retry}">${t('common.retry')}</button>` : ''}
        ${findPeople
            ? `<button type="button" class="nui-button-secondary" data-explore-action="people">${t('explore.find_people')}</button>` : ''}
        ${getCurrentUser()
            ? `<a class="nui-button-secondary" href="#groups">${t('explore.browse_groups')}</a>`
            : `<button type="button" class="nui-button-secondary" data-explore-action="search">${t('settings.account.search_button')}</button>`}
    </div>`;
}

function renderPeople(container, users, failed) {
    const seen = new Set();
    const list = (users || []).flatMap((user) => {
        const id = Number(user?.id);
        if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return [];
        seen.add(id);
        return `<li><a class="explore-person nui-list-link" href="#profile/${id}">
            <img class="nui-avatar" alt="" width="40" height="40" loading="lazy" ${userAvatarAttributes(user)}>
            <span><strong>${escapeHTML(user.name || t('post.user_fallback'))}</strong>
                <small>${escapeHTML(getUserDisplayId(user))}</small></span>
        </a></li>`;
    });
    const content = failed
        ? `<p class="explore-empty-message" role="status">${t('explore.people_load_failed')}</p>`
        : users === null
            ? loadingHtml()
            : list.length
                ? `<ul class="explore-people-list nui-list">${list.join('')}</ul>`
                : `<p class="explore-empty-message" role="status">${t('explore.people_empty')}</p>`;
    container.innerHTML = `<h2 class="trends-widget-title nui-section-title">${t('nav.recommended_users')}</h2>
        ${content}${discoveryActionsHtml({ retry: failed ? 'retry-people' : '' })}`;
}

export function renderHeader() {
    DOM.pageHeaderMain.innerHTML = `
        <div class="header-search-bar">
            <input type="search" id="search-input" placeholder="${t('settings.account.search_button')}" aria-label="${t('settings.account.search_button')}">
            ${renderAdvancedSearchButton()}
        </div>`;
}

export function renderInitial(activeTab) {
    if (!DOM.exploreContent) return;
    DOM.exploreContent.innerHTML = `
        <div class="explore-tabs nui-tabs" id="explore-tabs" role="tablist" aria-label="${t('nav.explore')}">
            ${EXPLORE_TABS.map(([tab, label]) => {
                const selected = tab === activeTab;
                return `<button type="button" id="explore-tab-${tab}" role="tab" aria-selected="${selected}"
                    aria-controls="explore-trends-container" tabindex="${selected ? 0 : -1}"
                    class="tab-button nui-tab${selected ? ' active' : ''}" data-explore-tab="${tab}">${t(label)}</button>`;
            }).join('')}
        </div>
        <div id="explore-trends-container" class="trends-widget-container" role="tabpanel"
            tabindex="0" aria-labelledby="explore-tab-${activeTab}">
            ${loadingHtml()}
        </div>
    `;
}

export function renderTrends(container, trends, tab) {
    const currentList = tab === 'hashtags' ? trends.hashtags : trends.tags;
    const tabTitle = tab === 'hashtags' ? t('explore.tab_trending') : t('explore.tab_topics');
    const emptyMessage = tab === 'hashtags'
        ? t('explore.no_trending')
        : t('explore.no_topics');
    if (!currentList.length) {
        container.innerHTML = `<p class="explore-empty-message nui-empty-text" role="status">${emptyMessage}</p>${discoveryActionsHtml({ findPeople: true })}`;
        return;
    }
    container.innerHTML = `
        <div class="trends-widget-title nui-section-title">${escapeHTML(tabTitle)}</div>
        <div class="nui-list">
        ${currentList.map((trend, index) => `
            <a href="#search/${encodeURIComponent(trend.tag_name)}" class="trend-item nui-list-item">
                <div class="trend-item-meta nui-list-meta"><span>${t('explore.rank', { rank: index + 1 })}</span></div>
                <div class="trend-item-name nui-list-title">${escapeHTML(trend.tag_name)}</div>
                <div class="trend-item-count nui-list-meta">${t('explore.post_count', { count: Number(trend.occurrence_count) || 0 })}</div>
            </a>
        `).join('')}
        </div>
    `;
}

export function renderError(container) {
    if (container) container.innerHTML = `<p class="explore-empty-message nui-empty-text" role="status">${t('explore.load_failed')}</p>${discoveryActionsHtml({ retry: 'retry-trends', findPeople: true })}`;
}
