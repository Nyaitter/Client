import { t } from './i18n.js';
import { getCurrentUser } from '../state.js';
import { escapeHTML } from '../utils/helpers.js';
import {
    getMarkdownEditorSelectionSnapshot,
    getMarkdownEditorValue,
    replaceMarkdownEditorRange,
} from './markdownEditorShim.js';

const TAG_CHAR = /[\p{L}\p{N}_-]/u;
const QUERY_MAX = 48;
const SEARCH_DEBOUNCE_MS = 150;
const TRENDING_CACHE_MS = 60 * 1000;
const SEARCH_CACHE_MS = 15 * 1000;
const MAX_CACHED_QUERIES = 24;
const SUGGEST_LIMIT = 10;

// カーソル直前の # から始まる入力中の断片を返す。断片がないときは null。
// # の直前が文字に続いているときは URL などの一部とみなして出さない。
export function findHashtagQuery(value, caret) {
    const text = String(value || '');
    if (!Number.isInteger(caret) || caret < 0 || caret > text.length) return null;
    if (caret < text.length && TAG_CHAR.test(text[caret])) return null;
    let index = caret - 1;
    const earliest = Math.max(0, caret - QUERY_MAX - 1);
    while (index > earliest && TAG_CHAR.test(text[index])) index -= 1;
    if (index < 0 || (text[index] !== '#' && text[index] !== '＃')) return null;
    const query = text.slice(index + 1, caret);
    if (index > 0 && !/[\s([{「『（【〈《、。，；：！？・…]/.test(text[index - 1])) return null;
    return { query, start: index, end: caret };
}

function normalizeTagList(response, trending) {
    const raw = Array.isArray(response)
        ? response
        : (Array.isArray(response?.hashtags)
            ? response.hashtags
            : (Array.isArray(response?.trends) ? response.trends : []));
    const seen = new Set();
    const tags = [];
    for (const item of raw || []) {
        const name = String(item?.tag_name || item?.tag || '');
        if (!name.startsWith('#')) continue;
        const tag = name.slice(1);
        if (!tag) continue;
        const key = tag.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        tags.push({ tag, trending });
        if (tags.length >= SUGGEST_LIMIT) break;
    }
    return tags;
}

let suggestionScope;

function getSuggestionScope() {
    const client = globalThis.NyaitterClientInstance;
    const viewerId = getCurrentUser()?.id;
    if (!suggestionScope || suggestionScope.client !== client || suggestionScope.viewerId !== viewerId) {
        suggestionScope = { client, viewerId, cached: new Map(), pending: new Map() };
    }
    return suggestionScope;
}

function fetchItems(scope, query) {
    const { client, cached, pending } = scope;
    if (!client?.posts) return [];
    const cachedItems = cached.get(query);
    if (cachedItems && cachedItems.expiresAt > Date.now()) return cachedItems.items;
    if (pending.has(query)) return pending.get(query);
    cached.delete(query);

    const request = (query
        ? client.posts.searchHashtags({ query, limit: SUGGEST_LIMIT })
        : client.posts.getTrendingHashtags({ limit: SUGGEST_LIMIT }))
        .then(response => {
            const items = normalizeTagList(response, !query);
            cached.set(query, { items, expiresAt: Date.now() + (query ? SEARCH_CACHE_MS : TRENDING_CACHE_MS) });
            if (cached.size > MAX_CACHED_QUERIES) cached.delete(cached.keys().next().value);
            return items;
        })
        .finally(() => pending.delete(query));
    pending.set(query, request);
    return request;
}

export function setupHashtagSuggest(container) {
    if (!(container instanceof HTMLElement) || container._hashtagSuggest) {
        return container?._hashtagSuggest || null;
    }
    const state = {
        popup: null,
        items: [],
        selected: -1,
        query: null,
        start: -1,
        open: false,
        version: 0,
        timer: null,
        accepted: null,
        scope: null,
    };
    container._hashtagSuggest = state;

    const getEditor = () => container.querySelector('#post-content');
    const isEditorEventTarget = (target) => {
        const editor = getEditor();
        return Boolean(editor && (target === editor || editor.contains(target)));
    };
    const isComposing = (editor) => Boolean(
        editor?._markdownEditorCompositionActive
        || editor?._markdownEditorComposition?.active
        || editor?._nyaitterImeComposition?.active,
    );

    function ensurePopup() {
        if (state.popup) return state.popup;
        const popup = document.createElement('div');
        popup.className = 'hashtag-suggest';
        popup.setAttribute('role', 'listbox');
        popup.hidden = true;
        popup.addEventListener('pointerdown', (event) => {
            const item = event.target instanceof Element
                ? event.target.closest('.hashtag-suggest-item')
                : null;
            if (!item) return;
            event.preventDefault();
            accept(Number(item.dataset.hashtagIndex));
        });
        popup.addEventListener('pointerover', (event) => {
            const item = event.target instanceof Element
                ? event.target.closest('.hashtag-suggest-item')
                : null;
            if (!item) return;
            setSelected(Number(item.dataset.hashtagIndex));
        });
        const editor = getEditor();
        const anchor = editor?.closest('.markdown-textarea-editor') || editor;
        if (anchor) anchor.after(popup);
        else container.appendChild(popup);
        state.popup = popup;
        return popup;
    }

    function setSelected(index) {
        if (state.selected === index) return;
        const previous = state.popup?.children[state.selected];
        const current = state.popup?.children[index];
        previous?.classList.remove('is-selected');
        previous?.setAttribute('aria-selected', 'false');
        current?.classList.add('is-selected');
        current?.setAttribute('aria-selected', 'true');
        state.selected = index;
    }

    function close() {
        state.version += 1;
        state.open = false;
        state.items = [];
        state.selected = -1;
        state.query = null;
        state.start = -1;
        state.scope = null;
        if (state.timer) {
            clearTimeout(state.timer);
            state.timer = null;
        }
        if (state.popup) state.popup.hidden = true;
    }

    function render(items) {
        state.items = items;
        state.selected = -1;
        if (items.length === 0) {
            close();
            return;
        }
        const popup = ensurePopup();
        popup.innerHTML = items.map((item, index) => `<button type="button" class="hashtag-suggest-item" role="option" aria-selected="false" data-hashtag-index="${index}"><span class="hashtag-suggest-tag">#${escapeHTML(item.tag)}</span>${item.trending ? `<span class="hashtag-suggest-label">${escapeHTML(t('explore.tab_trending'))}</span>` : ''}</button>`).join('');
        popup.hidden = false;
        state.open = true;
    }

    function scheduleUpdate(immediate = false) {
        const editor = getEditor();
        if (!editor) return;
        if (isComposing(editor)) {
            close();
            return;
        }
        const value = getMarkdownEditorValue(editor);
        if (!value.includes('#') && !value.includes('＃')) {
            if (state.query !== null) close();
            return;
        }
        const snapshot = getMarkdownEditorSelectionSnapshot(editor);
        if (snapshot.start !== snapshot.end) {
            close();
            return;
        }
        const found = findHashtagQuery(value, snapshot.start);
        if (!found) {
            close();
            return;
        }
        if (state.accepted
            && found.start === state.accepted.start
            && found.query === state.accepted.tag) {
            close();
            return;
        }
        // Key and selection events can describe the same token. Keep its request,
        // options and keyboard selection until the actual token or caret changes.
        const scope = getSuggestionScope();
        if (found.start === state.start && found.query === state.query && scope === state.scope) return;
        close();
        state.accepted = null;
        state.query = found.query;
        state.start = found.start;
        state.scope = scope;
        const version = state.version;
        const run = async () => {
            try {
                if (scope !== getSuggestionScope()) {
                    close();
                    return;
                }
                let items = await fetchItems(scope, found.query);
                if (version !== state.version) return;
                if (scope !== getSuggestionScope() || !editor.isConnected || getEditor() !== editor) {
                    close();
                    return;
                }
                if (items.length === 0 && found.query) {
                    items = [{ tag: found.query, trending: false }];
                }
                render(items);
            } catch (error) {
                if (version !== state.version) return;
                close();
                console.error('タグ候補の取得に失敗しました:', error);
            }
        };
        if (immediate || !found.query) {
            void run();
            return;
        }
        state.timer = setTimeout(() => {
            state.timer = null;
            void run();
        }, SEARCH_DEBOUNCE_MS);
    }

    function accept(index) {
        const item = state.items[index];
        const editor = getEditor();
        if (!item || !editor) return;
        if (state.scope !== getSuggestionScope()) {
            close();
            return;
        }
        const value = getMarkdownEditorValue(editor);
        const snapshot = getMarkdownEditorSelectionSnapshot(editor);
        const found = findHashtagQuery(value, snapshot.start);
        if (!found || found.start !== state.start || found.query !== state.query) {
            close();
            return;
        }
        state.accepted = { start: found.start, tag: item.tag };
        editor.focus();
        replaceMarkdownEditorRange(editor, `#${item.tag}`, found.start, snapshot.start, 'end');
        close();
        state.accepted = { start: found.start, tag: item.tag };
    }

    container.addEventListener('compositionstart', (event) => {
        if (isEditorEventTarget(event.target)) close();
    });
    container.addEventListener('input', (event) => {
        if (event.isComposing || !isEditorEventTarget(event.target)) return;
        scheduleUpdate();
    });
    container.addEventListener('keyup', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        if (!isEditorEventTarget(event.target)) return;
        scheduleUpdate(true);
    });
    container.addEventListener('click', (event) => {
        if (event.target instanceof Element && event.target.closest('#post-submit-button')) {
            close();
            return;
        }
        if (state.open && isEditorEventTarget(event.target)) scheduleUpdate(true);
    });
    container.addEventListener('keydown', (event) => {
        if (event.isComposing || !isEditorEventTarget(event.target)) return;
        if (!state.open) {
            if (event.key === 'Escape' && state.query !== null) close();
            return;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close();
            return;
        }
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();
            const next = event.key === 'ArrowDown'
                ? (state.selected + 1) % state.items.length
                : (state.selected < 0 ? state.items.length - 1
                    : (state.selected - 1 + state.items.length) % state.items.length);
            setSelected(next);
            return;
        }
        if ((event.key === 'Enter' || event.key === 'Tab') && state.selected >= 0) {
            event.preventDefault();
            event.stopPropagation();
            accept(state.selected);
        }
    }, true);
    container.addEventListener('focusout', (event) => {
        if (state.query === null) return;
        const next = event.relatedTarget;
        if (next instanceof Element
            && (state.popup?.contains(next) || isEditorEventTarget(next))) return;
        close();
    });
    document.addEventListener('pointerdown', (event) => {
        if (state.query === null) return;
        const target = event.target;
        if (target instanceof Element
            && (state.popup?.contains(target) || isEditorEventTarget(target))) return;
        close();
    }, true);
    document.addEventListener('current-user-change', () => {
        if (state.scope && state.scope !== getSuggestionScope()) close();
    });
    document.addEventListener('selectionchange', () => {
        if (state.query === null) return;
        if (document.activeElement === getEditor()) scheduleUpdate(true);
    });

    return state;
}
