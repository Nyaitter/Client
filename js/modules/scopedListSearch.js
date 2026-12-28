import { ICONS, svgIcon } from '../icons.js';
import { trackAnchoredElement } from '../utils/anchorPosition.js';
import { guardSearchFormComposition } from '../utils/searchIme.js';
import { t } from './i18n.js';

const activeSearches = new WeakMap();

function normalize(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase().trim();
}

export async function fetchProfileSearchPage(section, { userId, scopedQuery, signal }, limit, cursor) {
    const reactions = section === 'likes' || section === 'stars';
    const data = await globalThis.NyaitterClientInstance.request('GET', `/users/${encodeURIComponent(userId)}/${section}`, {
        query: { q: scopedQuery, limit, ...(cursor == null ? { offset: 0 } : { cursor }) },
        signal,
    });
    const rows = data?.[reactions ? 'posts' : section];
    // 古いフォロー一覧は検索語を無視して同じ形式のページを返す。
    if ((!reactions && data?.search_applied !== true) || !Array.isArray(rows) ||
        typeof data.has_more !== 'boolean' || (data.has_more
            ? typeof data.next_cursor !== 'string' || !data.next_cursor || data.next_cursor === cursor
            : data.next_cursor !== null)) {
        throw new Error('Invalid profile search page');
    }
    return { rows, hasMore: data.has_more, nextCursor: data.next_cursor };
}

export function closeScopedListSearch(container) {
    activeSearches.get(container)?.abort();
}

export function openScopedListSearch(container, trigger) {
    activeSearches.get(container)?.open(trigger);
}

export function loadScopedList(container, load, type, options = {}) {
    if (!container?.isConnected || options.signal?.aborted) return;
    closeScopedListSearch(container);

    const searchLabel = t('nav.search_placeholder');
    const form = document.createElement('form');
    form.className = 'scoped-list-search-form';
    form.hidden = true;
    form.popover = 'manual';
    form.setAttribute('role', 'search');

    const input = document.createElement('input');
    input.type = 'search';
    input.enterKeyHint = 'search';
    input.placeholder = searchLabel;
    input.setAttribute('aria-label', searchLabel);

    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.innerHTML = ICONS.explore;
    submit.setAttribute('aria-label', searchLabel);

    const close = document.createElement('button');
    close.type = 'button';
    close.innerHTML = svgIcon('<path d="m6 6 12 12M18 6 6 18"/>', undefined, true);
    close.setAttribute('aria-label', t('common.close'));

    form.append(submit, input, close);

    const results = document.createElement('div');
    results.className = 'scoped-list-results';
    container.replaceChildren(form, results);

    let currentQuery = null;
    let currentRequest;
    let overlay;
    let opener;
    function hide() {
        overlay?.abort();
        overlay = null;
        form.hidePopover?.();
        form.hidden = true;
    }
    const abort = () => {
        hide();
        currentRequest?.abort();
        options.signal?.removeEventListener('abort', abort);
        activeSearches.delete(container);
    };
    options.signal?.addEventListener('abort', abort, { once: true });
    activeSearches.set(container, { abort, open });

    function run(query) {
        if (query === currentQuery || !results.isConnected || options.signal?.aborted) return;
        currentQuery = query;
        currentRequest?.abort();
        const request = new AbortController();
        currentRequest = request;
        results.replaceChildren();
        return load(results, type, {
            ...options,
            signal: request.signal,
            scopedQuery: query,
        });
    }

    const isIme = guardSearchFormComposition(form);
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        void run(normalize(input.value));
    });

    function dismiss(restoreFocus) {
        hide();
        input.value = '';
        if (restoreFocus) opener?.focus({ preventScroll: true });
        void run('');
    }
    close.addEventListener('click', () => dismiss(true));

    function open(trigger) {
        const header = trigger?.closest('#page-header');
        if (!form.hidden || !header) return;
        opener = trigger;
        form.hidden = false;
        form.showPopover?.();
        overlay = new AbortController();
        const { signal } = overlay;
        const back = header.querySelector('.header-back-btn');
        const position = () => {
            const bounds = header.getBoundingClientRect();
            const style = getComputedStyle(header);
            const rightInset = parseFloat(style.paddingRight) + parseFloat(style.borderRightWidth);
            const leftInset = parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
            const backBounds = back?.getBoundingClientRect();
            const left = backBounds?.width ? backBounds.right + 8 : bounds.left + leftInset;
            const right = Math.min(bounds.right - rightInset, window.innerWidth - 8);
            const height = form.getBoundingClientRect().height;
            form.style.left = left + 'px';
            form.style.width = Math.max(0, right - left) + 'px';
            form.style.top = (bounds.top + (header.clientHeight - height) / 2) + 'px';
        };
        trackAnchoredElement(position, signal);
        const observer = new ResizeObserver(position);
        observer.observe(header);
        header.classList.add('has-scoped-search');
        signal.addEventListener('abort', () => {
            observer.disconnect();
            header.classList.remove('has-scoped-search');
        }, { once: true });
        document.addEventListener('pointerdown', (event) => {
            if (!form.contains(event.target)) dismiss(false);
        }, { capture: true, signal });
        document.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape' || isIme(event)) return;
            event.preventDefault();
            event.stopPropagation();
            dismiss(true);
        }, { capture: true, signal });
        input.focus({ preventScroll: true });
    }

    return run('');
}
