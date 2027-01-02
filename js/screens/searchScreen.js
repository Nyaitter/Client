
import { postSearchParams, removePostOnlyFilters, searchHash, takePostSearchFocus, SEARCH_TOKEN_PATTERN } from '../utils/postSearchOptions.js';
import { t } from '../modules/i18n.js';
import { toggleTrack } from '../utils/uiControls.js';
import { observeVisualViewportBounds } from '../modules/dockKeyboard.js';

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
    const focus = takePostSearchFocus(window.location.hash);
    renderSearchHeader(query, tab, getEmoji(escapeHTML(query.trimEnd())), activePostSearch);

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
    if (focus && searchInput?.isConnected) {
        searchInput.focus({ preventScroll: true });
        searchInput.setSelectionRange(query.length, query.length);
    }

    const context = getActiveScreenContext();
    const viewerId = getCurrentUser()?.id;
    if ((activePostSearch.liked || activePostSearch.bookmarked) && !activePostSearch.reaction_user_id && viewerId != null) {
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
        const reactionUserId = activePostSearch.reaction_user_id;
        const reactionOnly = !reactionUserId && (activePostSearch.liked || activePostSearch.bookmarked);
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
        if (query && !hasPostSearch && getCurrentUser() && !/(?:^|\s)-?(?:from|at|since|until|has|is|content|me):/i.test(query)) {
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
        const type = reactionUserId ? (activePostSearch.liked ? 'likes' : 'stars') : 'search';
        await loadPostsWithPagination(postResultsContainer, type, {
            query,
            userId: reactionUserId,
            scopedQuery: reactionUserId ? query : undefined,
            postSearch: hasPostSearch && !reactionUserId ? activePostSearch : null,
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
function parseSearchToken(raw) {
    const negative = raw.startsWith('-');
    const body = negative ? raw.slice(1) : raw;
    const quoted = /^"((?:\\.|[^"\\])*)"$/.exec(body);
    if (quoted) return { kind: 'phrase', negative, value: quoted[1].replace(/\\(["\\])/g, '$1') };
    const operator = /^(\w+):([\s\S]+)$/.exec(body);
    if (operator) {
        const rawValue = operator[2];
        const inner = /^"((?:\\.|[^"\\])*)"$/.exec(rawValue);
        return {
            kind: 'operator',
            negative,
            key: operator[1].toLowerCase(),
            value: inner ? inner[1].replace(/\\(["\\])/g, '$1') : rawValue,
        };
    }
    if (!negative && raw === 'OR') return { kind: 'or' };
    return { kind: 'text', negative, value: negative ? body : raw };
}

export function readAdvancedSearch(query = '') {
    const source = String(query);
    const parsed = (source.match(SEARCH_TOKEN_PATTERN) || []).map(parseSearchToken);
    const fallback = () => ({ ...emptyAdvancedValues(), keywords: source ? [source] : [] });
    const values = emptyAdvancedValues();
    let tokens = parsed;

    if (parsed.some(token => token.kind === 'or')) {
        const branches = [[]];
        for (const token of parsed) {
            if (token.kind === 'or') branches.push([]);
            else branches[branches.length - 1].push(token);
        }
        const effective = branches.filter(branch => branch.length);
        if (effective.length < 2) return fallback();
        const authors = [];
        let sharedKey = null;
        let shared = [];
        for (const branch of effective) {
            const from = branch.filter(token => token.kind === 'operator' && token.key === 'from' && !token.negative);
            if (from.length !== 1) return fallback();
            const rest = branch.filter(token => token !== from[0]);
            const key = rest.map(token => JSON.stringify(token)).join('\u0000');
            if (sharedKey == null) { sharedKey = key; shared = rest; }
            else if (key !== sharedKey) return fallback();
            authors.push(from[0].value);
        }
        values.authors.push(...authors.map(value => ({ value, exclude: false })));
        tokens = shared;
    }

    for (const token of tokens) {
        if (token.kind === 'or') return fallback();
        if (token.kind === 'phrase') {
            if (token.negative) return fallback();
            values.phrases.push(token.value);
            continue;
        }
        if (token.kind === 'text') {
            values.keywords.push(token.negative ? `-${/[\s"\\]/.test(token.value) ? quote(token.value) : token.value}` : token.value);
            continue;
        }
        if (token.key === 'from') {
            values.authors.push({ value: token.value, exclude: token.negative });
        } else if (Object.hasOwn(ADVANCED_FIELD_OPERATORS, token.key)) {
            if (!token.value.trim()) return fallback();
            values[ADVANCED_FIELD_OPERATORS[token.key]].push({ value: token.value, exclude: token.negative });
        } else if (['at', 'since', 'until'].includes(token.key)) {
            if (token.negative || !isDateString(token.value)) return fallback();
            if (token.key === 'at') {
                if (values.at || values.since || values.until) return fallback();
                values.at = token.value;
                values.dateMode = 'day';
            } else {
                if (values.at || values[token.key]) return fallback();
                values[token.key] = token.value;
                values.dateMode = 'range';
            }
        } else if (token.key === 'has') {
            const normalized = token.value.toLowerCase();
            const field = normalized === 'media' ? 'media' : ['link', 'links'].includes(normalized) ? 'links' : null;
            if (!field) return fallback();
            const mode = token.negative ? 'exclude' : 'include';
            if (values[field] && values[field] !== mode) return fallback();
            values[field] = mode;
        } else if (token.key === 'is') {
            const normalized = token.value.toLowerCase();
            if (!['reply', 'quote', 'repost'].includes(normalized)) return fallback();
            const kind = token.negative ? `-${normalized}` : normalized;
            if (values.kind && values.kind !== kind) return fallback();
            values.kind = kind;
        } else return fallback();
    }
    return values;
}

export function buildAdvancedSearch(values) {
    const list = value => (Array.isArray(value) ? value : value ? [value] : [])
        .map(item => String(item ?? '').trim()).filter(Boolean);
    const token = value => /[\s"\\]/.test(value) ? quote(value) : value;
    const parts = list(values.keywords);
    for (const phrase of list(values.phrases)) parts.push(quote(phrase));
    for (const [operator, field] of Object.entries(ADVANCED_FIELD_OPERATORS)) {
        for (const condition of values[field] || []) {
            const value = String(condition.value ?? '').trim();
            if (value) parts.push(`${condition.exclude ? '-' : ''}${operator}:${token(value)}`);
        }
    }
    const authors = (Array.isArray(values.authors) ? values.authors : [])
        .map(author => ({ value: String(author?.value ?? '').trim(), exclude: Boolean(author?.exclude) }))
        .filter(author => author.value);
    if (values.dateMode === 'day' && values.at) parts.push(`at:${values.at}`);
    if (values.dateMode === 'range') {
        if (values.since) parts.push(`since:${values.since}`);
        if (values.until) parts.push(`until:${values.until}`);
    }
    for (const type of ['media', 'links']) if (values[type]) parts.push(`${values[type] === 'exclude' ? '-' : ''}has:${type}`);
    if (values.kind) parts.push(values.kind.startsWith('-') ? `-is:${values.kind.slice(1)}` : `is:${values.kind}`);
    for (const author of authors) if (author.exclude) parts.push(`-from:${token(author.value)}`);
    const included = [...new Set(authors.filter(author => !author.exclude).map(author => author.value))];
    if (included.length === 1) parts.push(`from:${token(included[0])}`);
    if (included.length <= 1) return parts.filter(Boolean).join(' ');
    // 複数の投稿者は OR でつなぎ、他の条件は各枝へ配る。
    const shared = parts.filter(Boolean).join(' ');
    return included.map(value => `${shared}${shared ? ' ' : ''}from:${token(value)}`).join(' OR ');
}

const ADVANCED_ORDER_OPTIONS = [
    ['latest', 'profile.sort_latest'],
    ['oldest', 'profile.sort_oldest'],
    ['recommended', 'timeline.tab.recommended'],
];

const ADVANCED_KIND_OPTIONS = [
    ['reply', 'advsearch.kind_reply'],
    ['quote', 'advsearch.kind_quote'],
    ['repost', 'advsearch.kind_repost'],
    ['-reply', 'advsearch.kind_exclude_reply'],
    ['-quote', 'advsearch.kind_exclude_quote'],
    ['-repost', 'advsearch.kind_exclude_repost'],
];

const ADVANCED_MEDIA_OPTIONS = [
    ['include', 'advsearch.media_include'],
    ['exclude', 'advsearch.media_exclude'],
];

const ADVANCED_LINKS_OPTIONS = [
    ['include', 'advsearch.links_include'],
    ['exclude', 'advsearch.links_exclude'],
];

const UTC_DAY_MS = 86400000;
const ADVANCED_FIELD_OPERATORS = { content: 'contents', me: 'bios' };
const ADVANCED_TEXT_FIELDS = { keywords: 'keywords', phrase: 'phrases', ...ADVANCED_FIELD_OPERATORS };

function emptyAdvancedValues() {
    return { keywords: [], phrases: [], contents: [], bios: [], authors: [], dateMode: 'any', at: '', since: '', until: '', media: '', links: '', kind: '' };
}

function utcDateOffset(days = 0) {
    const now = new Date();
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return new Date(today + days * UTC_DAY_MS).toISOString().slice(0, 10);
}

function isDateString(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const time = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function isImeKey(event) {
    return Boolean(event.isComposing || event.keyCode === 229 || event.key === 'Process');
}

function hasAdvancedDate(values) {
    return (values.dateMode === 'day' && Boolean(values.at)) || (values.dateMode === 'range' && Boolean(values.since || values.until));
}

function advancedDatePreset(values) {
    if (values.dateMode === 'day' && values.at) return 'day';
    if (values.dateMode === 'range' && (values.since || values.until)) {
        if (!values.until) {
            if (values.since === utcDateOffset(0)) return 'today';
            if (values.since === utcDateOffset(-6)) return '7d';
            if (values.since === utcDateOffset(-29)) return '30d';
        }
        return 'range';
    }
    return '';
}

function advancedDateLabel(values) {
    const preset = advancedDatePreset(values);
    if (preset === 'today') return t('advsearch.period_today');
    if (preset === '7d') return t('advsearch.period_7d');
    if (preset === '30d') return t('advsearch.period_30d');
    if (preset === 'day') return values.at;
    if (values.since && values.until) return `${values.since} – ${values.until}`;
    if (values.since) return `${t('advsearch.date_since')} ${values.since}`;
    return `${t('advsearch.date_until')} ${values.until}`;
}

function trapDialogFocus(container, event) {
    const controls = [...container.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]
        .filter(element => element.getClientRects().length > 0 && !element.closest('[hidden]'));
    if (!controls.length) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
    }
    const first = controls[0];
    const last = controls[controls.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !container.contains(active))) {
        event.preventDefault();
        last.focus({ preventScroll: true });
    } else if (!event.shiftKey && (active === last || !container.contains(active))) {
        event.preventDefault();
        first.focus({ preventScroll: true });
    }
}

export function bindAdvancedSearch(header, context, options = {}) {
    const button = header?.querySelector('.advanced-search-button');
    if (!button) return;
    const modalId = 'advanced-search';
    const editorModalId = 'advanced-search-edit';
    let closeModal = null;
    let editor = null;
    const viewportOptions = {
        mediaQuery: '(max-width: 640px)',
        heightProperty: '--advanced-search-viewport-height',
        topProperty: '--advanced-search-viewport-top',
    };

    const open = () => {
        if (closeModal || !button.isConnected) return;
        const initial = readAdvancedSearch(header.querySelector('#search-input')?.value || '');
        const state = {
            values: { ...emptyAdvancedValues(), ...initial },
            liked: Boolean(options.liked),
            bookmarked: Boolean(options.bookmarked),
            order: ADVANCED_ORDER_OPTIONS.some(([value]) => value === options.order) ? options.order : 'latest',
            explicitOrder: Boolean(options.order),
            reactionUserId: options.reaction_user_id || null,
        };

        const modal = document.createElement('div');
        modal.className = 'modal-overlay nui-modal-backdrop advanced-search-overlay';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'advanced-search-title');
        modal.innerHTML = `<section class="advanced-search-sheet nui-modal" data-nui="modal" tabindex="-1">
            <header class="adv-sheet-heading advanced-search-heading">
                <h2 id="advanced-search-title" class="adv-sheet-title nui-modal-title">${escapeHTML(t('advsearch.title'))}</h2>
                <button type="button" class="adv-icon-button advanced-search-close" aria-label="${escapeHTML(t('common.close'))}">${ICONS.close}</button>
            </header>
            <div class="advanced-search-body">
                <div class="advanced-search-summary">
                    <div class="advanced-search-order" data-slot="order"></div>
                    <section class="adv-section" aria-labelledby="adv-active-label">
                        <h3 class="adv-section-label" id="adv-active-label">${escapeHTML(t('advsearch.active_legend'))}</h3>
                        <div data-slot="active"></div>
                    </section>
                </div>
                <section class="adv-section advanced-search-add-section" aria-labelledby="adv-add-label">
                    <h3 class="adv-section-label" id="adv-add-label">${escapeHTML(t('advsearch.add_legend'))}</h3>
                    <div class="adv-groups" data-slot="add"></div>
                </section>
                <p class="advanced-search-error" role="alert" hidden></p>
            </div>
            <footer class="advanced-search-actions">
                <button type="button" class="nui-button-secondary adv-clear" data-action="clear" hidden>${escapeHTML(t('advsearch.clear'))}</button>
                <button type="button" class="nui-button" data-action="search">${escapeHTML(t('settings.account.search_button'))}</button>
            </footer>
        </section>`;
        const sheet = modal.querySelector('.advanced-search-sheet');
        const viewportController = new AbortController();
        const slots = {
            order: modal.querySelector('[data-slot="order"]'),
            active: modal.querySelector('[data-slot="active"]'),
            add: modal.querySelector('[data-slot="add"]'),
        };
        const clearButton = modal.querySelector('[data-action="clear"]');
        const errorEl = modal.querySelector('.advanced-search-error');
        const previousOverflow = document.body.style.overflow;

        const hasActiveValues = () => {
            const values = state.values;
            return Boolean(
                values.keywords.length || values.phrases.length || values.contents.length || values.bios.length || values.authors.length
                || hasAdvancedDate(values) || values.media || values.links || values.kind
            );
        };
        const canClear = () => hasActiveValues()
            || (!state.reactionUserId && (state.liked || state.bookmarked || state.explicitOrder));

        const activeConditionChips = () => {
            const values = state.values;
            const chips = [];
            values.keywords.forEach((value, index) => chips.push({ type: 'keywords', index, label: t('advsearch.keywords_chip'), value }));
            values.phrases.forEach((value, index) => chips.push({ type: 'phrase', index, label: t('advsearch.phrase_chip'), value }));
            for (const [type, field] of Object.entries(ADVANCED_FIELD_OPERATORS)) {
                values[field].forEach(({ value, exclude }, index) => chips.push({
                    type, index, label: t(`advsearch.${type}_${exclude ? 'exclude' : 'chip'}`), value,
                }));
            }
            values.authors.forEach((author, index) => chips.push({
                type: 'author',
                index,
                label: author.exclude ? t('advsearch.author_exclude_legend') : t('advsearch.author_legend'),
                value: author.value,
            }));
            if (hasAdvancedDate(values)) chips.push({ type: 'date', label: t('advsearch.date_range_label'), value: advancedDateLabel(values) });
            if (values.media) chips.push({ type: 'media', label: '', value: t(values.media === 'exclude' ? 'advsearch.media_exclude' : 'advsearch.media_include') });
            if (values.links) chips.push({ type: 'links', label: '', value: t(values.links === 'exclude' ? 'advsearch.links_exclude' : 'advsearch.links_include') });
            if (values.kind) {
                const kindKey = ADVANCED_KIND_OPTIONS.find(([value]) => value === values.kind)?.[1];
                chips.push({ type: 'kind', label: '', value: t(kindKey || 'advsearch.kind_label') });
            }
            if (state.liked) chips.push({ type: 'liked', label: '', value: t('advsearch.liked') });
            if (state.bookmarked) chips.push({ type: 'bookmarked', label: '', value: t('advsearch.bookmarked') });
            return chips;
        };

        const renderOrder = () => {
            if (state.reactionUserId) return '';
            return `<div class="adv-order" role="group" aria-label="${escapeHTML(t('advsearch.order'))}">
                <span class="adv-order-label" aria-hidden="true">${escapeHTML(t('advsearch.order'))}</span>
                <div class="adv-segment">${ADVANCED_ORDER_OPTIONS.map(([value, key]) => `<button type="button" class="adv-segment-button${state.order === value ? ' is-active' : ''}" data-action="order" data-value="${value}" aria-pressed="${state.order === value}">${escapeHTML(t(key))}</button>`).join('')}</div>
            </div>`;
        };

        const renderActive = () => {
            const chips = activeConditionChips();
            if (!chips.length) return `<p class="adv-empty">${escapeHTML(t('advsearch.empty_active'))}</p>`;
            return `<div class="adv-active-list">${chips.map(chip => {
                const locked = (chip.type === 'liked' || chip.type === 'bookmarked') && Boolean(state.reactionUserId);
                const text = chip.label
                    ? `<span class="adv-condition-label">${escapeHTML(chip.label)}</span><span class="adv-condition-value">${escapeHTML(chip.value)}</span>`
                    : `<span class="adv-condition-value">${escapeHTML(chip.value)}</span>`;
                const description = chip.label ? `${chip.label}: ${chip.value}` : chip.value;
                const indexAttr = chip.index == null ? '' : ` data-index="${chip.index}"`;
                if (locked) return `<div class="adv-condition is-locked"><span class="adv-condition-main adv-condition-static">${text}</span></div>`;
                return `<div class="adv-condition">
                    <button type="button" class="adv-condition-main" data-edit="${chip.type}"${indexAttr} aria-label="${escapeHTML(t('advsearch.edit'))}: ${escapeHTML(description)}">${text}</button>
                    <button type="button" class="adv-condition-remove" data-remove="${chip.type}"${indexAttr} aria-label="${escapeHTML(t('advsearch.remove'))}: ${escapeHTML(description)}">${ICONS.close}</button>
                </div>`;
            }).join('')}</div>`;
        };

        const renderAdd = () => {
            const values = state.values;
            const locked = Boolean(state.reactionUserId);
            const chip = (action, value, label, selected, disabled = false) => {
                const valueAttr = value == null ? '' : ` data-value="${escapeHTML(value)}"`;
                const isDisabled = selected || disabled;
                return `<button type="button" class="adv-add-chip${selected ? ' is-selected' : ''}" data-add="${action}"${valueAttr}${isDisabled ? ' disabled' : ''}><span class="adv-add-icon" aria-hidden="true">${selected ? ICONS.check : ICONS.plus}</span><span>${escapeHTML(label)}</span></button>`;
            };
            const group = (labelKey, chips, helpKey) => `<div class="adv-group">
                <span class="adv-group-label">${escapeHTML(t(labelKey))}</span>
                <div class="adv-chip-row">${chips.join('')}</div>
                ${helpKey ? `<p class="settings-help-text">${escapeHTML(t(helpKey))}</p>` : ''}
            </div>`;
            const groups = [
                group('advsearch.group_words', [
                    chip('keywords', null, t('advsearch.keywords_chip'), false),
                    chip('phrase', null, t('advsearch.phrase_chip'), false),
                    chip('content', null, t('advsearch.content_chip'), false),
                    chip('me', null, t('advsearch.me_chip'), false),
                ], 'advsearch.keywords_help'),
                group('advsearch.group_who', [
                    chip('author', 'include', t('advsearch.author_legend'), false),
                    chip('author', 'exclude', t('advsearch.author_exclude_legend'), false),
                ]),
                group('advsearch.group_when', [
                    chip('date', null, t('advsearch.date_range_label'), hasAdvancedDate(values)),
                ]),
                group('advsearch.group_content', [
                    chip('media', 'include', t('advsearch.media_include'), values.media === 'include'),
                    chip('media', 'exclude', t('advsearch.media_exclude'), values.media === 'exclude'),
                    chip('links', 'include', t('advsearch.links_include'), values.links === 'include'),
                    chip('links', 'exclude', t('advsearch.links_exclude'), values.links === 'exclude'),
                ]),
                group('advsearch.group_kind', ADVANCED_KIND_OPTIONS.map(([value, key]) => chip('kind', value, t(key), values.kind === value))),
            ];
            if (getCurrentUser() || state.reactionUserId) {
                groups.push(group('advsearch.group_status', [
                    chip('liked', null, t('advsearch.liked'), state.liked, locked),
                    chip('bookmarked', null, t('advsearch.bookmarked'), state.bookmarked, locked),
                ]));
            }
            return groups.join('');
        };

        const update = () => {
            slots.order.innerHTML = renderOrder();
            slots.order.hidden = Boolean(state.reactionUserId);
            slots.active.innerHTML = renderActive();
            slots.add.innerHTML = renderAdd();
            clearButton.hidden = !canClear();
            errorEl.hidden = true;
            errorEl.textContent = '';
        };

        const removeCondition = (type, index = null) => {
            const values = state.values;
            const remove = list => { if (Number.isInteger(index)) list.splice(index, 1); else list.length = 0; };
            if (ADVANCED_TEXT_FIELDS[type]) remove(values[ADVANCED_TEXT_FIELDS[type]]);
            else if (type === 'author') remove(values.authors);
            else if (type === 'date') { values.dateMode = 'any'; values.at = ''; values.since = ''; values.until = ''; }
            else if (type === 'media') values.media = '';
            else if (type === 'links') values.links = '';
            else if (type === 'kind') values.kind = '';
            else if (type === 'liked') { if (!state.reactionUserId) state.liked = false; }
            else if (type === 'bookmarked') { if (!state.reactionUserId) state.bookmarked = false; }
            update();
        };

        const focusCondition = (type, index = null) => {
            const edit = Number.isInteger(index)
                ? sheet.querySelector(`[data-edit="${type}"][data-index="${index}"]`)
                : sheet.querySelector(`[data-edit="${type}"]`);
            if (edit) { edit.focus({ preventScroll: true }); return; }
            const add = sheet.querySelector(`[data-add="${type}"]:not([disabled])`);
            if (add) { add.focus({ preventScroll: true }); return; }
            sheet.querySelector('[data-add]:not([disabled])')?.focus({ preventScroll: true });
        };

        function closeEditor({ history = true, focusType = null, focusIndex = null, returnFocus = null } = {}) {
            if (!editor) return;
            const activeEditor = editor;
            editor = null;
            document.removeEventListener('keydown', activeEditor.onKeyDown, true);
            activeEditor.viewportController.abort();
            if (history) trackModalClose(editorModalId);
            else trackModalForget(editorModalId);
            activeEditor.overlay.remove();
            if (!sheet.isConnected) return;
            if (focusType) focusCondition(focusType, focusIndex);
            else if (returnFocus && returnFocus.isConnected && !returnFocus.disabled) returnFocus.focus({ preventScroll: true });
            else sheet.focus({ preventScroll: true });
        }

        function openEditor(type, opts = {}) {
            if (editor) return;
            const values = state.values;
            const isNew = opts.mode === 'new';
            const index = Number.isInteger(opts.index) ? opts.index : null;
            const textField = ADVANCED_TEXT_FIELDS[type];
            const isFieldOperator = Object.hasOwn(ADVANCED_FIELD_OPERATORS, type);
            const existing = (() => {
                if (textField) return index == null ? '' : values[textField][index] ?? '';
                if (type === 'author') return index == null ? null : values.authors[index] ?? null;
                if (type === 'date') return hasAdvancedDate(values);
                if (type === 'media') return Boolean(values.media);
                if (type === 'links') return Boolean(values.links);
                if (type === 'kind') return Boolean(values.kind);
                if (type === 'liked') return state.liked;
                if (type === 'bookmarked') return state.bookmarked;
                return false;
            })();
            const shown = textField || type === 'author'
                ? index != null && existing != null && existing !== ''
                : Boolean(existing);
            const showDelete = shown && !((type === 'liked' || type === 'bookmarked') && state.reactionUserId);

            let titleText = '';
            let draft = {};
            let contentBuilder = () => '';
            let bindContent = () => {};
            let isDoneDisabled = () => false;
            let applyDraft = () => true;
            let updateTitle = null;

            if (textField) {
                const list = values[textField];
                const labelKey = `advsearch.${type}_${isFieldOperator ? 'chip' : 'label'}`;
                const placeholderKey = type === 'keywords' ? 'advsearch.keywords_placeholder' : 'advsearch.phrase_placeholder';
                titleText = t(`advsearch.${type}_chip`);
                draft = isFieldOperator ? { value: existing.value || '', exclude: Boolean(existing.exclude) } : { value: existing };
                contentBuilder = () => `<label class="adv-field">
                    <span class="adv-field-label">${escapeHTML(t(labelKey))}</span>
                    <input type="text" class="nui-input" data-editor-text value="${escapeHTML(draft.value)}" placeholder="${escapeHTML(t(placeholderKey))}" autocomplete="off" enterkeyhint="done">
                </label>${isFieldOperator ? `
                    <p class="settings-help-text">${escapeHTML(t(`advsearch.${type}_help`))}</p>
                    <label class="nui-toggle">
                        <input type="checkbox" class="nui-toggle-input" data-editor-exclude${draft.exclude ? ' checked' : ''}>
                        ${toggleTrack}
                        <span class="nui-toggle-label">${escapeHTML(t(`advsearch.${type}_exclude`))}</span>
                    </label>` : ''}`;
                bindContent = ({ contentEl, sync }) => {
                    const input = contentEl.querySelector('[data-editor-text]');
                    input.addEventListener('input', () => { draft.value = input.value; sync(); });
                    if (isFieldOperator) {
                        const toggle = contentEl.querySelector('[data-editor-exclude]');
                        toggle.addEventListener('change', () => { draft.exclude = toggle.checked; sync(); });
                    }
                    input.addEventListener('keydown', event => {
                        if (event.key !== 'Enter' || isImeKey(event)) return;
                        event.preventDefault();
                        applyAndClose();
                    });
                };
                isDoneDisabled = () => !draft.value.trim();
                applyDraft = () => {
                    const value = draft.value.trim();
                    if (!value) return false;
                    const item = isFieldOperator ? { value, exclude: draft.exclude } : value;
                    if (index == null) list.push(item); else list[index] = item;
                    return true;
                };
            } else if (type === 'author') {
                const item = index == null ? null : values.authors[index];
                draft = {
                    value: item ? item.value : '',
                    exclude: item ? Boolean(item.exclude) : Boolean(opts.excludeFrom),
                };
                titleText = draft.exclude ? t('advsearch.author_exclude_legend') : t('advsearch.author_legend');
                contentBuilder = () => `<label class="adv-field">
                        <span class="adv-field-label">${escapeHTML(t('advsearch.author_label'))}</span>
                        <input type="text" class="nui-input" data-editor-author value="${escapeHTML(draft.value)}" placeholder="${escapeHTML(t('advsearch.author_placeholder'))}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">
                    </label>
                    <p class="settings-help-text">${escapeHTML(t('advsearch.author_help'))}</p>
                    <label class="nui-toggle">
                        <input type="checkbox" class="nui-toggle-input" data-editor-exclude${draft.exclude ? ' checked' : ''}>
                        ${toggleTrack}
                        <span class="nui-toggle-label">${escapeHTML(t('advsearch.exclude_author'))}</span>
                    </label>`;
                bindContent = ({ contentEl, sync }) => {
                    const input = contentEl.querySelector('[data-editor-author]');
                    const toggle = contentEl.querySelector('[data-editor-exclude]');
                    input.addEventListener('input', () => { draft.value = input.value; sync(); });
                    input.addEventListener('keydown', event => {
                        if (event.key !== 'Enter' || isImeKey(event)) return;
                        event.preventDefault();
                        applyAndClose();
                    });
                    toggle.addEventListener('change', () => { draft.exclude = toggle.checked; sync(); });
                };
                updateTitle = titleEl => { titleEl.textContent = draft.exclude ? t('advsearch.author_exclude_legend') : t('advsearch.author_legend'); };
                isDoneDisabled = () => !draft.value.trim();
                applyDraft = () => {
                    const value = draft.value.trim();
                    if (!value) return false;
                    if (index == null) values.authors.push({ value, exclude: draft.exclude });
                    else values.authors[index] = { value, exclude: draft.exclude };
                    return true;
                };
            } else if (type === 'date') {
                const preset = advancedDatePreset(values);
                draft = preset ? {
                    preset: ['today', '7d', '30d'].includes(preset) ? preset : 'custom',
                    mode: preset === 'day' ? 'day' : 'range',
                    at: values.at || '',
                    since: values.since || '',
                    until: values.until || '',
                } : { preset: '7d', mode: 'range', at: '', since: utcDateOffset(-6), until: '' };
                titleText = t('advsearch.date_range_label');
                const dateContent = () => {
                    const presetButton = (key, label) => `<button type="button" class="adv-choice" data-date-preset="${key}" aria-pressed="${draft.preset === key}"><span>${escapeHTML(label)}</span><span class="adv-choice-check" aria-hidden="true">${ICONS.check}</span></button>`;
                    let html = `<div class="adv-field">
                        <span class="adv-field-label">${escapeHTML(t('advsearch.date_legend'))}<small class="adv-field-hint">UTC</small></span>
                        <div class="adv-choice-grid adv-choice-grid--two" role="group" aria-label="${escapeHTML(t('advsearch.date_range_label'))}">
                            ${presetButton('today', t('advsearch.period_today'))}
                            ${presetButton('7d', t('advsearch.period_7d'))}
                            ${presetButton('30d', t('advsearch.period_30d'))}
                            ${presetButton('custom', t('advsearch.period_custom'))}
                        </div>
                    </div>`;
                    if (draft.preset === 'custom') {
                        html += `<div class="adv-field">
                            <div class="adv-choice-grid adv-choice-grid--two" role="group" aria-label="${escapeHTML(t('advsearch.period_custom'))}">
                                <button type="button" class="adv-choice" data-date-mode="day" aria-pressed="${draft.mode === 'day'}"><span>${escapeHTML(t('advsearch.date_specific_day'))}</span><span class="adv-choice-check" aria-hidden="true">${ICONS.check}</span></button>
                                <button type="button" class="adv-choice" data-date-mode="range" aria-pressed="${draft.mode === 'range'}"><span>${escapeHTML(t('advsearch.date_range_option'))}</span><span class="adv-choice-check" aria-hidden="true">${ICONS.check}</span></button>
                            </div>
                        </div>`;
                        if (draft.mode === 'day') {
                            html += `<label class="adv-field"><span class="adv-field-label">${escapeHTML(t('advsearch.date_day_label'))}</span><input type="date" class="nui-input adv-date-input" data-date-field="at" value="${escapeHTML(draft.at)}"></label>`;
                        } else {
                            html += `<div class="adv-date-range">
                                <label class="adv-field"><span class="adv-field-label">${escapeHTML(t('advsearch.date_since'))}</span><input type="date" class="nui-input adv-date-input" data-date-field="since" value="${escapeHTML(draft.since)}"></label>
                                <label class="adv-field"><span class="adv-field-label">${escapeHTML(t('advsearch.date_until'))}</span><input type="date" class="nui-input adv-date-input" data-date-field="until" value="${escapeHTML(draft.until)}"></label>
                            </div>`;
                        }
                    }
                    return html;
                };
                contentBuilder = dateContent;
                bindContent = ({ contentEl, paint, setError }) => {
                    contentEl.addEventListener('click', event => {
                        const presetButton = event.target.closest('[data-date-preset]');
                        if (presetButton) {
                            const key = presetButton.dataset.datePreset;
                            const previous = draft.preset;
                            draft.preset = key;
                            if (key === 'custom' && previous !== 'custom') {
                                draft.mode = 'day';
                                draft.at = '';
                                draft.since = '';
                                draft.until = '';
                            }
                            setError('');
                            paint();
                            return;
                        }
                        const modeButton = event.target.closest('[data-date-mode]');
                        if (modeButton) {
                            draft.mode = modeButton.dataset.dateMode;
                            setError('');
                            paint();
                        }
                    });
                    contentEl.addEventListener('input', event => {
                        const field = event.target.closest('[data-date-field]');
                        if (!field) return;
                        draft[field.dataset.dateField] = field.value;
                        setError('');
                    });
                };
                applyDraft = () => {
                    if (draft.preset === 'today') {
                        values.dateMode = 'range'; values.at = ''; values.since = utcDateOffset(0); values.until = '';
                    } else if (draft.preset === '7d') {
                        values.dateMode = 'range'; values.at = ''; values.since = utcDateOffset(-6); values.until = '';
                    } else if (draft.preset === '30d') {
                        values.dateMode = 'range'; values.at = ''; values.since = utcDateOffset(-29); values.until = '';
                    } else if (draft.mode === 'day') {
                        if (!isDateString(draft.at)) { setEditorError(t('advsearch.date_required')); return false; }
                        values.dateMode = 'day'; values.at = draft.at; values.since = ''; values.until = '';
                    } else {
                        if (!draft.since && !draft.until) { setEditorError(t('advsearch.date_required')); return false; }
                        if (draft.since && draft.until && draft.since >= draft.until) { setEditorError(t('advsearch.invalid_range')); return false; }
                        values.dateMode = 'range'; values.at = ''; values.since = draft.since; values.until = draft.until;
                    }
                    return true;
                };
            } else if (type === 'media' || type === 'links' || type === 'kind') {
                const optionsList = type === 'media' ? ADVANCED_MEDIA_OPTIONS : type === 'links' ? ADVANCED_LINKS_OPTIONS : ADVANCED_KIND_OPTIONS;
                const titleKey = type === 'media' ? 'advsearch.media_label' : type === 'links' ? 'advsearch.links_label' : 'advsearch.kind_label';
                titleText = t(titleKey);
                draft = { selected: isNew ? '' : String(values[type] || '') };
                contentBuilder = () => `<div class="adv-choice-grid${type === 'kind' ? ' adv-choice-grid--two' : ''}" role="group" aria-label="${escapeHTML(t(titleKey))}">
                    ${optionsList.map(([value, key]) => `<button type="button" class="adv-choice" data-option="${escapeHTML(value)}" aria-pressed="${draft.selected === value}"><span>${escapeHTML(t(key))}</span><span class="adv-choice-check" aria-hidden="true">${ICONS.check}</span></button>`).join('')}
                </div>`;
                bindContent = ({ contentEl, paint }) => {
                    contentEl.addEventListener('click', event => {
                        const option = event.target.closest('[data-option]');
                        if (!option) return;
                        draft.selected = option.dataset.option;
                        paint();
                    });
                };
                isDoneDisabled = () => !draft.selected;
                applyDraft = () => {
                    if (!draft.selected) return false;
                    values[type] = draft.selected;
                    return true;
                };
            } else if (type === 'liked' || type === 'bookmarked') {
                const labelKey = type === 'liked' ? 'advsearch.liked' : 'advsearch.bookmarked';
                titleText = t(labelKey);
                draft = { checked: Boolean(state[type]) };
                contentBuilder = () => `<label class="nui-toggle">
                    <input type="checkbox" class="nui-toggle-input" data-editor-status${draft.checked ? ' checked' : ''}>
                    ${toggleTrack}
                    <span class="nui-toggle-label">${escapeHTML(t(labelKey))}</span>
                </label>`;
                bindContent = ({ contentEl }) => {
                    const toggle = contentEl.querySelector('[data-editor-status]');
                    toggle.addEventListener('change', () => { draft.checked = toggle.checked; });
                };
                applyDraft = () => {
                    state[type] = draft.checked;
                    return true;
                };
            }

            const overlay = document.createElement('div');
            overlay.className = 'advanced-search-editor-overlay';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');
            overlay.setAttribute('aria-labelledby', 'advanced-search-editor-title');
            overlay.innerHTML = `<section class="advanced-search-editor nui-modal" data-nui="modal" tabindex="-1">
                <header class="adv-sheet-heading adv-editor-heading">
                    <h3 id="advanced-search-editor-title" class="adv-sheet-title nui-modal-title">${escapeHTML(titleText)}</h3>
                    <button type="button" class="adv-icon-button" data-editor-close aria-label="${escapeHTML(t('common.close'))}">${ICONS.close}</button>
                </header>
                <div class="adv-editor-body">
                    <div data-editor-content></div>
                    <p class="adv-editor-error" role="alert" hidden></p>
                </div>
                <footer class="adv-editor-actions">
                    ${showDelete ? `<button type="button" class="nui-button-danger adv-editor-delete" data-editor-delete>${escapeHTML(t('advsearch.remove'))}</button>` : ''}
                    <button type="button" class="nui-button adv-editor-done" data-editor-done>${escapeHTML(isNew ? t('advsearch.add_button') : t('advsearch.done'))}</button>
                </footer>
            </section>`;
            const editorSheet = overlay.querySelector('.advanced-search-editor');
            const editorBody = editorSheet.querySelector('.adv-editor-body');
            const titleEl = overlay.querySelector('.adv-sheet-title');
            const contentEl = overlay.querySelector('[data-editor-content]');
            const errorEl2 = overlay.querySelector('.adv-editor-error');
            const doneButton = overlay.querySelector('[data-editor-done]');

            function setEditorError(message) {
                errorEl2.hidden = !message;
                errorEl2.textContent = message || '';
            }
            const paint = () => { contentEl.innerHTML = contentBuilder(); };
            const sync = () => {
                doneButton.disabled = Boolean(isDoneDisabled());
                if (updateTitle) updateTitle(titleEl);
            };

            function applyAndClose() {
                if (doneButton.disabled) return;
                if (!applyDraft()) return;
                update();
                const list = textField ? values[textField] : type === 'author' ? values.authors : null;
                const focusIndex = list ? (index == null ? list.length - 1 : index) : null;
                closeEditor({ history: true, focusType: type, focusIndex, returnFocus: opts.trigger || null });
            }

            paint();
            bindContent({ contentEl, sync, paint, setError: setEditorError });
            sync();

            overlay.addEventListener('click', event => {
                if (event.target === overlay) {
                    closeEditor({ history: true, returnFocus: opts.trigger || null });
                    return;
                }
                const target = event.target.closest('button');
                if (!target || !editorSheet.contains(target) || target.disabled) return;
                if (target.hasAttribute('data-editor-close')) {
                    closeEditor({ history: true, returnFocus: opts.trigger || null });
                } else if (target.hasAttribute('data-editor-done')) {
                    applyAndClose();
                } else if (target.hasAttribute('data-editor-delete')) {
                    removeCondition(type, index);
                    closeEditor({ history: true, focusType: type, focusIndex: index });
                }
            });

            const onEditorKeyDown = event => {
                if (!editor) return;
                if (isImeKey(event)) return;
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    closeEditor({ history: true, returnFocus: opts.trigger || null });
                    return;
                }
                if (event.key !== 'Tab') return;
                trapDialogFocus(editorSheet, event);
            };

            document.body.append(overlay);
            const viewportController = new AbortController();
            editor = { overlay, sheet: editorSheet, onKeyDown: onEditorKeyDown, viewportController };
            observeVisualViewportBounds(overlay, viewportController.signal, {
                ...viewportOptions,
                onUpdate() {
                    const input = document.activeElement;
                    if (!editorBody.contains(input) || !input.matches('input:not([type="checkbox"])')) return;
                    const field = input.getBoundingClientRect();
                    const body = editorBody.getBoundingClientRect();
                    if (field.top < body.top) editorBody.scrollTop += field.top - body.top;
                    else if (field.bottom > body.bottom) editorBody.scrollTop += field.bottom - body.bottom;
                },
            });
            trackModalOpen(editorModalId, () => closeEditor({ history: false, focusType: type, focusIndex: index }), { reuse: true });
            document.addEventListener('keydown', onEditorKeyDown, true);
            const firstField = editorSheet.querySelector('[data-editor-content] input:not([disabled]), [data-editor-content] button:not([disabled])');
            (firstField || editorSheet.querySelector('[data-editor-close]'))?.focus({ preventScroll: true });
        }

        const handleAdd = (action, value) => {
            if (ADVANCED_TEXT_FIELDS[action] || action === 'date') {
                openEditor(action, { mode: 'new' });
            } else if (action === 'author') {
                openEditor('author', { mode: 'new', excludeFrom: value === 'exclude' });
            } else if (action === 'media' || action === 'links') {
                state.values[action] = value;
                update();
                focusCondition(action);
            } else if (action === 'kind') {
                state.values.kind = value;
                update();
                focusCondition('kind');
            } else if (action === 'liked' || action === 'bookmarked') {
                if (state.reactionUserId) return;
                state[action] = true;
                update();
                focusCondition(action);
            }
        };

        const onSheetClick = event => {
            const target = event.target.closest('button');
            if (!target || !sheet.contains(target) || target.disabled) return;
            if (target.classList.contains('advanced-search-close')) {
                close();
                return;
            }
            const action = target.dataset.action;
            if (action === 'order') {
                state.order = target.dataset.value;
                state.explicitOrder = true;
                update();
                sheet.querySelector(`[data-action="order"][data-value="${state.order}"]`)?.focus({ preventScroll: true });
            } else if (action === 'clear') {
                state.values = emptyAdvancedValues();
                if (!state.reactionUserId) {
                    state.liked = false;
                    state.bookmarked = false;
                    state.order = 'latest';
                    state.explicitOrder = false;
                }
                update();
                sheet.querySelector('[data-add]:not([disabled])')?.focus({ preventScroll: true });
            } else if (action === 'search') {
                submitSearch();
            } else if (target.dataset.edit) {
                const index = target.dataset.index == null ? null : Number(target.dataset.index);
                openEditor(target.dataset.edit, { trigger: target, index });
            } else if (target.dataset.remove) {
                const index = target.dataset.index == null ? null : Number(target.dataset.index);
                removeCondition(target.dataset.remove, index);
                focusCondition(target.dataset.remove, index);
            } else if (target.dataset.add) {
                handleAdd(target.dataset.add, target.dataset.value);
            }
        };

        const submitSearch = () => {
            const values = state.values;
            const query = buildAdvancedSearch(values);
            const filters = options.reaction_user_id ? options : postSearchParams({
                liked: state.liked,
                bookmarked: state.bookmarked,
                order: state.explicitOrder || state.liked || state.bookmarked ? state.order : null,
            });
            const missing = !query && !Object.keys(filters).length;
            const invalidRange = values.dateMode === 'range' && values.since && values.until && values.since >= values.until;
            const message = missing ? t('advsearch.no_criteria') : invalidRange ? t('advsearch.invalid_range') : '';
            errorEl.hidden = !message;
            errorEl.textContent = message;
            if (message) {
                if (invalidRange) openEditor('date', { trigger: sheet.querySelector('[data-edit="date"]') });
                else sheet.querySelector('[data-add="keywords"]')?.focus({ preventScroll: true });
                return;
            }
            const searchInput = header.querySelector('#search-input');
            if (searchInput) searchInput.value = query;
            navigateFromModal(modalId, searchHash(query, filters));
            close();
        };

        function close() {
            if (!closeModal) return;
            if (editor) closeEditor({ history: false });
            trackModalClose(modalId);
            document.removeEventListener('keydown', onKeyDown, true);
            viewportController.abort();
            document.body.style.overflow = previousOverflow;
            modal.remove();
            closeModal = null;
            if (button.isConnected) button.focus({ preventScroll: true });
        }

        const onKeyDown = event => {
            if (isImeKey(event) || editor) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
                return;
            }
            if (event.key !== 'Tab') return;
            trapDialogFocus(sheet, event);
        };

        update();
        modal.addEventListener('click', event => { if (event.target === modal) close(); });
        sheet.addEventListener('click', onSheetClick);
        closeModal = close;
        trackModalOpen(modalId, close, { reuse: true });
        document.addEventListener('keydown', onKeyDown, true);
        document.body.append(modal);
        observeVisualViewportBounds(modal, viewportController.signal, viewportOptions);
        document.body.style.overflow = 'hidden';
        sheet.focus({ preventScroll: true });
    };
    button.addEventListener('click', open);
    restoreModalOnNavigation(modalId, open, context?.signal);
    context?.addCleanup(() => {
        trackModalForget(modalId);
        trackModalForget(editorModalId);
        closeModal?.();
        button.removeEventListener('click', open);
    });
}

const GROUP_VISIBILITIES = new Set(['open', 'open_invite', 'private', 'invite']);

export function renderSearchHeader(query, tab, title, options = {}) {
    const heading = title ? t('searchview.results_title', { query: title })
        : options.liked ? t('nav.likes')
        : options.bookmarked ? t('nav.stars')
        : t('settings.search.results');
    DOM.pageHeaderMain.innerHTML = `
        <div class="header-search-bar">
            <input type="search" id="search-input" class="nui-input" enterkeyhint="search" placeholder="${t('settings.account.search_button')}" aria-label="${t('settings.account.search_button')}">
            ${renderAdvancedSearchButton()}
        </div>
        <h2 id="page-title">${heading}</h2>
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
    const visibilityKey = group?.visibility || 'open';
    const visibility = escapeHTML(GROUP_VISIBILITIES.has(visibilityKey)
        ? t(`group.visibility.${visibilityKey}`)
        : visibilityKey);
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
