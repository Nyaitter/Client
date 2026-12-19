import { ICONS } from '../icons.js';
import { guardSearchFormComposition } from '../utils/searchIme.js';
import { getUserDisplayId } from '../utils/helpers.js';
import { t } from './i18n.js';

const activeSearches = new WeakMap();
let nextFormId = 0;

function normalize(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase().trim();
}

function userFields(user) {
    return user ? [user.name, user.handle_id, getUserDisplayId(user)] : [];
}

function matches(fields, query) {
    const text = fields.map(normalize).join(' ');
    return query.split(/\s+/).every((word) => text.includes(word));
}

export function matchScopedUser(user, query) {
    return matches([...userFields(user), user?.me || user?.bio], query);
}

export function matchScopedPost(post, query) {
    return matches([post.content, ...userFields(post.author)], query);
}

export function waitForScopedPage(signal) {
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
        const finish = () => {
            window.clearTimeout(timer);
            signal?.removeEventListener('abort', finish);
            resolve(!signal?.aborted);
        };
        const timer = window.setTimeout(finish, 160);
        signal?.addEventListener('abort', finish, { once: true });
    });
}

export function closeScopedListSearch(container) {
    activeSearches.get(container)?.();
}

export function loadScopedList(container, load, type, options = {}, { trigger, initialState, saveState } = {}) {
    if (!container?.isConnected || options.signal?.aborted) return;
    closeScopedListSearch(container);

    const toolbar = document.createElement('div');
    toolbar.className = 'scoped-list-search';
    const searchLabel = t('nav.search_placeholder');
    const button = trigger || document.createElement('button');
    if (!trigger) {
        button.className = 'nui-button-secondary scoped-list-search-toggle';
        button.type = 'button';
        button.innerHTML = ICONS.explore;
        button.firstElementChild?.setAttribute('aria-hidden', 'true');
        button.append(searchLabel);
        toolbar.append(button);
    }

    const form = document.createElement('form');
    form.className = 'scoped-list-search-form';
    form.id = `scoped-list-search-${++nextFormId}`;
    form.setAttribute('role', 'search');
    button.setAttribute('aria-controls', form.id);

    const input = document.createElement('input');
    input.className = 'nui-input';
    input.type = 'search';
    input.placeholder = searchLabel;
    input.setAttribute('aria-label', searchLabel);

    const submit = document.createElement('button');
    submit.className = 'nui-button-secondary';
    submit.type = 'submit';
    submit.textContent = searchLabel;

    const close = document.createElement('button');
    close.className = 'nui-button-secondary';
    close.type = 'button';
    close.textContent = t('common.close');

    form.append(input, submit, close);
    toolbar.append(form);

    const results = document.createElement('div');
    results.className = 'scoped-list-results';
    container.replaceChildren(toolbar, results);

    let currentQuery = null;
    let currentRequest;
    const abort = () => {
        currentRequest?.abort();
        button.removeEventListener('click', toggle);
        options.signal?.removeEventListener('abort', abort);
        activeSearches.delete(container);
    };
    options.signal?.addEventListener('abort', abort, { once: true });
    activeSearches.set(container, abort);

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

    function setOpen(open) {
        form.hidden = !open;
        if (trigger) toolbar.hidden = !open;
        else button.hidden = open;
        button.setAttribute('aria-expanded', String(open));
    }

    const isIme = guardSearchFormComposition(form);
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        saveState?.({ open: true, query: input.value.trim() });
        void run(normalize(input.value));
    });
    const dismiss = () => {
        setOpen(false);
        input.value = '';
        saveState?.(null);
        button.focus();
        void run('');
    };
    form.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || isIme(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dismiss();
    });
    close.addEventListener('click', dismiss);

    function toggle() {
        if (!form.hidden) return dismiss();
        setOpen(true);
        saveState?.({ open: true, query: input.value });
        input.focus();
    }
    button.addEventListener('click', toggle);
    if (initialState?.open) input.value = initialState.query || '';
    setOpen(Boolean(initialState?.open));
    return run(normalize(input.value));
}
