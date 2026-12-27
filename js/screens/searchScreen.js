
import { postSearchParams, searchHash } from '../utils/postSearchOptions.js';
import { t } from '../modules/i18n.js';

import { DOM } from '../dom.js';
import {
    getCurrentUser,
    getCurrentSearchTab,
    setCurrentSearchTab,
    setIsLoadingMore,
    getPostLoadObserver,
} from '../state.js';
import { getAuxiliaryPostPageCache, getUserPageCache } from '../modules/auxiliaryCaches.js';
import {
    clearReactionSearchPageCache,
    getReactionSearchPageCache,
    retireReactionSearchPageCache,
    waitForReactionSearchMutation,
} from '../modules/reactionSearchCache.js';
import {
    navigateFromModal,
    restoreModalOnNavigation,
    trackModalClose,
    trackModalForget,
    trackModalOpen,
} from '../modules/modalHistory.js';
import { openPostModal } from '../modules/posts.js';
import { goToLoginPage } from '../modules/auth.js';
import { loadPostsWithPagination } from '../modules/pagination.js';
import { loadUsersWithPagination } from '../modules/userPagination.js';
import { getEmoji } from '../modules/format.js';
import { bindTabBar, setActiveTab } from '../modules/tabs.js';
import { getGroupImageUrl, groupAvatarImage } from '../utils/groupAvatar.js';
import { escapeHTML, showLoading } from '../utils/helpers.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { trackSearchComposition, guardSearchFormComposition } from '../utils/searchIme.js';
import { ICONS } from '../icons.js';
import '../iconsExtra.js';
import {
    beginScrollRouteTransition,
    getScrollRouteKey,
    replaceSearchHistoryTab,
    restoreScrollPosition,
} from '../modules/scroll.js';


let activeSearchRequestVersion = 0;
let activeSearchQuery = '';
let activeSearchEntry = '';
let activePostSearch = {};

export async function showSearchResults(query, tab = 'posts', showScreenFn = null, options = {}, { restoreHistory = false } = {}) {
    activePostSearch = postSearchParams(options);
    activeSearchQuery = query;
    activeSearchEntry = getScrollRouteKey(window.location.hash, 'posts');
    renderSearchHeader(query, tab, getEmoji(escapeHTML(query)));

    const searchInput = document.getElementById('search-input');
    let isComposing = () => false;
    const performSearch = () => {
        if (!searchInput?.isConnected || document.activeElement !== searchInput || isComposing({})) return;
        const newQuery = searchInput?.value.trim();
        if (newQuery || Object.keys(activePostSearch).length) {
            window.location.hash = searchHash(newQuery, activePostSearch);
        }
    };
    if (searchInput) {
        searchInput.value = query;
        isComposing = trackSearchComposition(searchInput);
        // 入力や変換確定では検索しない。実行は Enter の明示操作のみ。
        searchInput.onkeydown = (e) => {
            if (e.key === 'Enter' && !isComposing(e)) {
                performSearch();
            }
        };
    }

    bindTabBar(DOM.pageHeader, {
        containerSelector: '#search-tabs-container',
        getKey: (button) => button.dataset.searchTab || '',
        onChange: switchSearchTab,
    });

    showScreenCompat('search-results-screen', showScreenFn);


    const context = getActiveScreenContext();
    const viewerId = getCurrentUser()?.id;
    if ((activePostSearch.liked || activePostSearch.bookmarked) && viewerId != null) {
        const entry = activeSearchEntry;
        if (!restoreHistory) clearReactionSearchPageCache(viewerId, entry);
        context?.addCleanup(() => retireReactionSearchPageCache(viewerId, entry));
    }
    bindAdvancedSearch(DOM.pageHeader, context, activePostSearch);
    await loadSearchTabContent(query, tab);
}

async function switchSearchTab(tab) {
    const context = getActiveScreenContext();
    const hash = window.location.hash;
    if (
        context?.screenId !== 'search-results-screen' ||
        getScrollRouteKey(hash, 'posts') !== activeSearchEntry
    ) return;
    const previousTab = getCurrentSearchTab();
    beginScrollRouteTransition();
    if (tab !== previousTab) replaceSearchHistoryTab(tab);
    activeSearchEntry = getScrollRouteKey(hash, 'posts');

    const routeKey = getScrollRouteKey(hash, tab);
    const loading = loadSearchTabContent(activeSearchQuery, tab);
    const version = activeSearchRequestVersion;
    await loading;
    if (!context.signal.aborted && version === activeSearchRequestVersion && window.location.hash === hash) {
        restoreScrollPosition(routeKey);
    }
}

export async function loadSearchTabContent(query, tab) {
    const searchRequestVersion = ++activeSearchRequestVersion;
    const viewerId = getCurrentUser()?.id;
    const signal = getActiveScreenContext()?.signal;
    const isCurrent = () =>
        !signal?.aborted &&
        searchRequestVersion === activeSearchRequestVersion &&
        getCurrentUser()?.id === viewerId &&
        getCurrentSearchTab() === tab;
    setCurrentSearchTab(tab);
    setActiveTab(document.getElementById('search-tabs-container'), tab, {
        getKey: (button) => button.dataset.searchTab || '',
    });

    setIsLoadingMore(false);
    if (getPostLoadObserver()) getPostLoadObserver().disconnect();

    const contentDiv = DOM.searchResultsContent;
    contentDiv.innerHTML = '';

    const lookupQuery = tab === 'posts' ? query : removePostOnlyFilters(query);
    const hasPostSearch = Object.keys(activePostSearch).length > 0;
    if (!lookupQuery && (query || hasPostSearch) && tab !== 'posts') {
        if (tab === 'groups') renderGroupResults(contentDiv, []);
        else contentDiv.innerHTML = `<p class="settings-help-text nui-empty-text">${escapeHTML(t('pagination.empty_user_search'))}</p>`;
        if (isCurrent()) showLoading(false);
        return;
    }

    if (tab === 'groups') {
        contentDiv.innerHTML = `<div class="spinner" role="status" aria-label="${t('common.loading')}"></div>`;
        let data = null;
        let error = null;
        try {
            data = await globalThis.NyaitterClientInstance.groups.list(
                { query: String(lookupQuery || ''), limit: 100 },
                { signal },
            );
        } catch (e) {
            error = e;
        }
        if (!isCurrent()) return;
        if (error) {
            renderSearchError(contentDiv, error.message || '', () => {
                if (isCurrent()) void loadSearchTabContent(query, tab);
            });
        } else {
            const groups = Array.isArray(data?.groups) ? data.groups : [];
            renderGroupResults(contentDiv, groups);
        }
    } else if (tab === 'users') {
        const normalizedQuery = String(lookupQuery || '')
            .normalize('NFKC')
            .trim()
            .replace(/\s+/g, ' ');
        const normalizedIdQuery = normalizedQuery.replace(/^#/, '');

        const userScope = getCurrentUser()?.id ?? 'guest';
        const searchUsersCacheKey = `${userScope}:search:users:${normalizedQuery.toLocaleLowerCase('ja-JP')}`;
        const needle = normalizedQuery.toLocaleLowerCase('ja-JP');
        const scoreUser = (user) => {
            const id = String(user.id || '');
            const values = [user.name, user.handle_id, user.me]
                .filter((value) => typeof value === 'string')
                .map((value) => value.normalize('NFKC').toLocaleLowerCase('ja-JP'));
            if (id === normalizedIdQuery) return 0;
            if (values.some((value) => value === needle)) return 1;
            if (values.some((value) => value.startsWith(needle))) return 2;
            return 3;
        };

        await loadUsersWithPagination(contentDiv, 'search', {
            query: normalizedQuery,
            pageSize: 15,
            pageCache: getUserPageCache(searchUsersCacheKey),
            signal,
            sortResults: (left, right) =>
                scoreUser(left) - scoreUser(right) ||
                Number(left.id) - Number(right.id),
            isCurrent,
        });
    } else {
        const reactionOnly = activePostSearch.liked || activePostSearch.bookmarked;
        if (reactionOnly && viewerId == null) {
            contentDiv.innerHTML = `<p class="nui-empty-text">${escapeHTML(t('common.login_required'))}</p>`;
            if (isCurrent()) showLoading(false);
            return;
        }
        const pendingReaction = reactionOnly && waitForReactionSearchMutation(viewerId, signal);
        if (pendingReaction) {
            contentDiv.innerHTML = `<div class="spinner" role="status" aria-label="${t('common.loading')}"></div>`;
            await pendingReaction;
            if (!isCurrent()) return;
            contentDiv.replaceChildren();
        }
        if (query && !hasPostSearch && getCurrentUser() && !/(?:^|\s)-?(?:from|to|at|since|until|has|is|lang):/i.test(query)) {
            const tagPostButton = document.createElement('button');
            tagPostButton.className = 'tag-post-button nui-button-secondary';
            tagPostButton.setAttribute('data-nui', 'button-secondary');
            tagPostButton.innerHTML = t('search.post_with_tag');
            tagPostButton.addEventListener('click', () => {
                const user = getCurrentUser();
                if (!user) return goToLoginPage();
                const hash = window.location.hash;
                openPostModal(null, null, {
                    initialContent: `#${String(query).replace(/^[#＃]+/, '')}`,
                    isCurrent: () => isCurrent() && tagPostButton.isConnected
                        && window.location.hash === hash && getCurrentUser()?.id === user.id,
                });
            });
            contentDiv.appendChild(tagPostButton);
        }

        const postResultsContainer = document.createElement('div');
        contentDiv.appendChild(postResultsContainer);
        const userScope = viewerId ?? 'guest';
        await loadPostsWithPagination(postResultsContainer, 'search', {
            query,
            postSearch: hasPostSearch ? activePostSearch : null,
            pageCache: reactionOnly ? getReactionSearchPageCache(viewerId, activeSearchEntry) : getAuxiliaryPostPageCache(
                hasPostSearch ? `${userScope}:search:filtered:${searchHash(query, activePostSearch)}` : `${userScope}:search:posts:${query}`,
            ),
            signal,
            isCurrent,
        });
    }
    if (isCurrent()) showLoading(false);
}

const quote = value => `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export function readAdvancedSearch(query = '') {
    const values = { keywords: '', phrase: '', from: '', excludeFrom: false, to: '', excludeTo: false,
        lang: '', excludeLang: false, dateMode: 'any', at: '', since: '', until: '',
        media: '', links: '', image: '', video: '', kind: '' };
    const keywords = [];
    const seen = new Set();
    const tokens = String(query).match(/(?:-?\w+:)?"(?:\\.|[^"\\])*"|\S+/g) || [];
    const fallback = () => ({ ...defaults, keywords: String(query) });
    const defaults = { ...values };
    if (tokens.includes('OR')) return fallback();
    for (const raw of tokens) {
        const operator = /^(-?)(from|to|lang|at|since|until|has|is):(.+)$/i.exec(raw);
        if (!operator) {
            if (/^"(?:\\.|[^"\\])*"$/.test(raw)) {
                if (seen.has('phrase')) return fallback();
                seen.add('phrase'); values.phrase = raw.slice(1, -1).replace(/\\(["\\])/g, '$1');
            } else keywords.push(raw);
            continue;
        }
        const [, negative, rawType, rawValue] = operator;
        const type = rawType.toLowerCase();
        const value = /^"/.test(rawValue) ? rawValue.slice(1, -1).replace(/\\(["\\])/g, '$1') : rawValue;
        const operatorValue = value.toLowerCase();
        const key = type === 'has' ? (operatorValue === 'link' ? 'links' : operatorValue) : type;
        if (seen.has(key)) return fallback();
        seen.add(key);
        if (['from', 'to', 'lang'].includes(type)) {
            values[type] = value;
            values['exclude' + type[0].toUpperCase() + type.slice(1)] = Boolean(negative);
        }
        else if (['at', 'since', 'until'].includes(type)) {
            if (negative || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) return fallback();
            if ((type === 'at' && (seen.has('since') || seen.has('until'))) || (type !== 'at' && seen.has('at'))) return fallback();
            values[type] = value; values.dateMode = type === 'at' ? 'day' : 'range';
        } else if (type === 'has' && postOnlyFilters.includes(key)) values[key] = negative ? 'exclude' : 'include';
        else if (type === 'is' && ['reply', 'quote', 'repost'].includes(operatorValue)) values.kind = negative ? `-${operatorValue}` : operatorValue;
        else return fallback();
    }
    values.keywords = keywords.join(' ');
    return values;
}

export function buildAdvancedSearch(values) {
    const parts = [String(values.keywords || '').trim()];
    if (values.phrase?.trim()) parts.push(quote(values.phrase.trim()));
    for (const [key, exclude] of [['from', 'excludeFrom'], ['to', 'excludeTo'], ['lang', 'excludeLang']]) {
        const value = values[key]?.trim();
        if (value) parts.push(`${values[exclude] ? '-' : ''}${key}:${/[\s"\\]/.test(value) ? quote(value) : value}`);
    }
    if (values.dateMode === 'day' && values.at) parts.push(`at:${values.at}`);
    if (values.dateMode === 'range') {
        if (values.since) parts.push(`since:${values.since}`);
        if (values.until) parts.push(`until:${values.until}`);
    }
    for (const type of postOnlyFilters) if (values[type]) parts.push(`${values[type] === 'exclude' ? '-' : ''}has:${type}`);
    if (values.kind) parts.push(values.kind.startsWith('-') ? `-is:${values.kind.slice(1)}` : `is:${values.kind}`);
    return parts.filter(Boolean).join(' ');
}

const postOnlyFilters = ['media', 'links', 'image', 'video'];

function splitSearchBranches(query) {
    const branches = [[]];
    const tokens = String(query).match(/(?:-?\w+:)?"(?:\\.|[^"\\])*"|\S+/g) || [];
    for (const token of tokens) {
        if (token === 'OR') branches.push([]);
        else branches.at(-1).push(token);
    }
    return branches.filter(branch => branch.length);
}

function matchPostFilter(token, kind) {
    const filter = /^(-?)has:(?:"(media|links?|image|video)"|(media|links?|image|video))$/i.exec(token);
    if (!filter) return null;
    const type = (filter[2] || filter[3]).toLowerCase();
    return (type === 'link' ? 'links' : type) === kind ? (filter[1] ? 'exclude' : 'include') : null;
}

function removePostOnlyFilters(query) {
    let removed = false;
    const branches = splitSearchBranches(query).map(branch => branch.filter(token => {
        if (!postOnlyFilters.some(kind => matchPostFilter(token, kind))) return true;
        removed = true;
        return false;
    }).join(' '));
    return removed ? branches.filter(Boolean).join(' OR ') : query;
}

export function bindAdvancedSearch(header, context, options = {}) {
    const button = header?.querySelector('.advanced-search-button');
    if (!button) return;
    const modalId = 'advanced-search';
    let closeModal = null;
    const open = () => {
        if (closeModal || !button.isConnected) return;
        const initial = readAdvancedSearch(header.querySelector('#search-input')?.value || '');
        const modal = document.createElement('div');
        modal.className = 'modal-overlay nui-modal-backdrop advanced-search-overlay';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'advanced-search-title');
        modal.innerHTML = `<section class="modal-content nui-modal advanced-search-modal" data-nui="modal" style="width: min(496px, calc(100% - 2rem));">
            <header class="advanced-search-heading"><h2 id="advanced-search-title" class="nui-modal-title">${t('advsearch.title')}</h2><button type="button" class="advanced-search-close" aria-label="${t('common.close')}">×</button></header>
            <form class="advanced-search-form nui-form">
                <div class="advanced-search-fields">
                    <label>${t('advsearch.keywords_label')}<input name="keywords" type="text" class="nui-input" placeholder="${t('advsearch.keywords_placeholder')}" autocomplete="off"></label>
                    <label>${t('advsearch.phrase_label')}<input name="phrase" type="text" class="nui-input" placeholder="${t('advsearch.phrase_placeholder')}" autocomplete="off"></label>
                    <fieldset><legend>${t('advsearch.author_legend')}</legend><label>${t('advsearch.author_label')}<input name="from" type="text" class="nui-input" placeholder="${t('advsearch.author_placeholder')}" autocomplete="off"></label><label class="advanced-search-checkbox"><input name="excludeFrom" type="checkbox"><span>${t('advsearch.exclude_author')}</span></label></fieldset>
                    <label>${t('wave2.search_to')}<input name="to" type="text" class="nui-input" autocomplete="off"></label>
                    <label class="advanced-search-checkbox"><input name="excludeTo" type="checkbox"><span>${t('wave2.search_exclude_to')}</span></label>
                    <label>${t('wave2.search_language')}<input name="lang" type="text" class="nui-input" pattern="[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*" placeholder="ja" autocomplete="off"></label>
                    <label class="advanced-search-checkbox"><input name="excludeLang" type="checkbox"><span>${t('wave2.search_exclude_language')}</span></label>
                    <fieldset><legend>${t('advsearch.date_legend')} <small>UTC</small></legend><label>${t('advsearch.date_range_label')}<select name="dateMode" class="nui-input"><option value="any">${t('advsearch.date_any')}</option><option value="day">${t('advsearch.date_specific_day')}</option><option value="range">${t('advsearch.date_range_option')}</option></select></label>
                        <label data-search-date="day" hidden>${t('advsearch.date_day_label')}<input name="at" type="date" class="nui-input"></label>
                        <div class="advanced-search-date-range" data-search-date="range" hidden><label>${t('advsearch.date_since')}<input name="since" type="date" class="nui-input"></label><label>${t('advsearch.date_until')}<input name="until" type="date" class="nui-input"></label></div>
                    </fieldset>
                    <fieldset class="advanced-search-filters"><legend>${t('advsearch.content_legend')}</legend>
                        <label>${t('advsearch.media_label')}<select name="media" class="nui-input"><option value="">${t('advsearch.date_any')}</option><option value="include">${t('advsearch.media_include')}</option><option value="exclude">${t('advsearch.media_exclude')}</option></select></label>
                        <label>${t('advsearch.links_label')}<select name="links" class="nui-input"><option value="">${t('advsearch.date_any')}</option><option value="include">${t('advsearch.links_include')}</option><option value="exclude">${t('advsearch.links_exclude')}</option></select></label>
                        ${['image', 'video'].map(type => `<label>${t('wave2.search_' + type)}<select name="${type}" class="nui-input"><option value="">${t('advsearch.date_any')}</option><option value="include">${t('wave2.include')}</option><option value="exclude">${t('wave2.exclude')}</option></select></label>`).join('')}
                        ${getCurrentUser() ? `<label class="advanced-search-checkbox"><input name="liked" type="checkbox"><span>${t('advsearch.liked')}</span></label>
                        <label class="advanced-search-checkbox"><input name="bookmarked" type="checkbox"><span>${t('advsearch.bookmarked')}</span></label>` : ''}
                        <label class="advanced-search-kind">${t('advsearch.kind_label')}<select name="kind" class="nui-input"><option value="">${t('timeline.tab.all')}</option><option value="reply">${t('advsearch.kind_reply')}</option><option value="quote">${t('advsearch.kind_quote')}</option><option value="repost">${t('advsearch.kind_repost')}</option><option value="-reply">${t('advsearch.kind_exclude_reply')}</option><option value="-quote">${t('advsearch.kind_exclude_quote')}</option><option value="-repost">${t('advsearch.kind_exclude_repost')}</option></select></label>
                    </fieldset>
                    <label>${t('advsearch.order')}<select name="order" class="nui-input"><option value="latest">${t('profile.sort_latest')}</option><option value="oldest">${t('profile.sort_oldest')}</option><option value="recommended">${t('timeline.tab.recommended')}</option></select></label>
                    <p class="advanced-search-error" role="alert" hidden></p>
                </div>
                <footer class="advanced-search-actions"><button type="button" class="nui-button-secondary" data-search-cancel>${t('common.cancel')}</button><button type="submit" class="nui-button settings-primary-button">${t('settings.account.search_button')}</button></footer>
            </form>
        </section>`;
        const previousOverflow = document.body.style.overflow;
        const form = modal.querySelector('form');
        const isComposing = guardSearchFormComposition(form);
        for (const [name, value] of Object.entries({ ...initial, ...options })) {
            const input = form.elements.namedItem(name);
            if (!input) continue;
            if (input.type === 'checkbox') input.checked = Boolean(value);
            else input.value = value;
        }
        let explicitOrder = Boolean(options.order);
        form.elements.order.addEventListener('change', () => { explicitOrder = true; });
        const readValues = () => Object.fromEntries([...form.elements].filter(input => input.name).map(input => [input.name, input.type === 'checkbox' ? input.checked : input.value]));
        const updateDates = () => {
            form.elements.at.required = form.elements.dateMode.value === 'day';
            for (const row of modal.querySelectorAll('[data-search-date]')) {
                row.hidden = row.dataset.searchDate !== form.elements.dateMode.value;
                for (const input of row.querySelectorAll('input')) input.disabled = row.hidden;
            }
        };
        updateDates();
        form.elements.dateMode.addEventListener('change', updateDates);
        const close = () => {
            if (!closeModal) return;
            trackModalClose(modalId);
            document.removeEventListener('keydown', onKeyDown, true);
            document.body.style.overflow = previousOverflow;
            modal.remove();
            closeModal = null;
            if (button.isConnected) button.focus({ preventScroll: true });
        };
        const onKeyDown = event => {
            if (isComposing(event)) return;
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
            if (event.key !== 'Tab') return;
            const controls = [...modal.querySelectorAll('button,input,select')].filter(input => !input.disabled && !input.closest('[hidden]'));
            const first = controls[0], last = controls.at(-1);
            if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
        };
        closeModal = close;
        trackModalOpen(modalId, close, { reuse: true });
        document.addEventListener('keydown', onKeyDown, true);
        modal.querySelector('.advanced-search-close').addEventListener('click', close);
        modal.querySelector('[data-search-cancel]').addEventListener('click', close);
        modal.addEventListener('click', event => { if (event.target === modal) close(); });
        form.addEventListener('submit', event => {
            event.preventDefault();
            const values = readValues();
            const query = buildAdvancedSearch(values);
            const error = modal.querySelector('.advanced-search-error');
            const filters = postSearchParams({
                liked: values.liked,
                bookmarked: values.bookmarked,
                order: explicitOrder || values.liked || values.bookmarked ? values.order : null,
            });
            const missing = !query && !Object.keys(filters).length;
            const message = missing ? t('advsearch.no_criteria') : values.dateMode === 'range' && values.since && values.until && values.since >= values.until ? t('advsearch.invalid_range') : '';
            error.hidden = !message; error.textContent = message;
            if (message) { form.elements[missing ? 'keywords' : 'until'].focus(); return; }
            const searchInput = header.querySelector('#search-input');
            if (searchInput) searchInput.value = query;
            navigateFromModal(modalId, searchHash(query, filters));
            close();
        });
        document.body.append(modal);
        document.body.style.overflow = 'hidden';
        form.elements.keywords.focus({ preventScroll: true });
    };
    button.addEventListener('click', open);
    restoreModalOnNavigation(modalId, open, context?.signal);
    context?.addCleanup(() => {
        trackModalForget(modalId);
        closeModal?.();
        button.removeEventListener('click', open);
    });
}

const GROUP_VISIBILITY_LABELS = {
    open: 'Open',
    open_invite: 'OpenInvite',
};

export function renderSearchHeader(query, tab, title) {
    DOM.pageHeaderMain.innerHTML = `
        <div class="header-search-bar">
            <input type="search" id="search-input" class="nui-input" placeholder="${t('settings.account.search_button')}" aria-label="${t('settings.account.search_button')}">
            ${renderAdvancedSearchButton()}
        </div>
        <h2 id="page-title">${title ? t('searchview.results_title', { query: title }) : t('settings.search.results')}</h2>
        <div class="search-tabs nui-tabs" id="search-tabs-container" data-nui="tabs">
            <button type="button" class="tab-button nui-tab ${tab === 'posts' ? 'active is-active' : ''}" data-search-tab="posts">${t('composer.submit')}</button>
            <button type="button" class="tab-button nui-tab ${tab === 'users' ? 'active is-active' : ''}" data-search-tab="users">${t('post.user_fallback')}</button>
            <button type="button" class="tab-button nui-tab ${tab === 'groups' ? 'active is-active' : ''}" data-search-tab="groups">${t('nav.groups')}</button>
        </div>
    `;
}

export function renderGroupSearchResult(group) {
    const id = encodeURIComponent(String(group?.id || ''));
    const name = escapeHTML(group?.name || t('searchview.untitled_group'));
    const description = escapeHTML(group?.description || t('searchview.no_description'));
    const visibility = escapeHTML(GROUP_VISIBILITY_LABELS[group?.visibility] || group?.visibility || 'Open');
    const memberCount = Math.max(0, Number(group?.member_count || 0));
    const imageUrl = getGroupImageUrl(group?.icon_data);
    const avatar = groupAvatarImage(imageUrl, 'group-ui-avatar nui-avatar', { fallbackClass: 'group-ui-avatar-fallback' });
    return `<article class="settings-session-item group-ui-list-item nui-list-item" data-nui="list-item">
        <a class="group-ui-list-link nui-list-link" href="#group/${id}">
            ${avatar}
            <div class="settings-session-details nui-list-copy">
                <span class="settings-session-title nui-list-title">${name}</span>
                <p class="nui-list-meta">${visibility} ・ ${t('callview.count_people', { count: memberCount })}<br>${description}</p>
            </div>
        </a>
    </article>`;
}

export function renderGroupResults(container, groups) {
    if (!container) return;
    container.innerHTML = groups.length
        ? `<div class="settings-sessions-list nui-list" data-nui="list">${groups.map(renderGroupSearchResult).join('')}</div>`
        : `<p class="settings-help-text nui-empty-text">${t('searchview.no_groups')}</p>`;
}

export function renderSearchError(container, message = '', onRetry) {
    if (!container) return;
    container.innerHTML = `<p class="error-message" role="alert">${t('searchview.group_search_failed')}${escapeHTML(message)}</p>`;
    if (!onRetry) return;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'nui-button-secondary';
    retry.dataset.nui = 'button-secondary';
    retry.textContent = t('common.retry');
    retry.addEventListener('click', onRetry, { once: true });
    container.append(retry);
}

export function renderAdvancedSearchButton() {
    return `<button type="button" class="advanced-search-button" aria-label="${t('advsearch.title')}" title="${t('advsearch.title')}">${ICONS.filter}</button>`;
}
