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

export function loadScopedList(container, load, type, options = {}) {
    if (!container?.isConnected || options.signal?.aborted) return;
    closeScopedListSearch(container);

    const toolbar = document.createElement('div');
    toolbar.className = 'scoped-list-search';
    const searchLabel = t('nav.search_placeholder');
    const button = document.createElement('button');
    button.className = 'nui-button-secondary scoped-list-search-toggle';
    button.type = 'button';
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = ICONS.explore;
    button.firstElementChild?.setAttribute('aria-hidden', 'true');
    button.append(searchLabel);

    const form = document.createElement('form');
    form.className = 'scoped-list-search-form';
    form.id = `scoped-list-search-${++nextFormId}`;
    form.setAttribute('role', 'search');
    button.setAttribute('aria-controls', form.id);
    form.hidden = true;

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
    toolbar.append(button, form);

    const results = document.createElement('div');
    results.className = 'scoped-list-results';
    container.replaceChildren(toolbar, results);

    let currentQuery = null;
    let currentRequest;
    const abort = () => {
        currentRequest?.abort();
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

    const isIme = guardSearchFormComposition(form);
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        void run(normalize(input.value));
    });
    const dismiss = () => {
        form.hidden = true;
        button.hidden = false;
        button.setAttribute('aria-expanded', 'false');
        input.value = '';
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
    button.addEventListener('click', () => {
        button.setAttribute('aria-expanded', 'true');
        button.hidden = true;
        form.hidden = false;
        input.focus();
    });

    return run('');
}
