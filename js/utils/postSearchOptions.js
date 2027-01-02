const orders = new Set(['latest', 'oldest', 'recommended']);
export const SEARCH_TOKEN_PATTERN = /(?:-?\w+:|-)?"(?:\\.|[^"\\])*"|\S+/g;
let focusOnSearchHash;

export function postSearchParams({ liked, bookmarked, order, reaction_user_id } = {}) {
    const params = {};
    if (liked) params.liked = '1';
    if (bookmarked) params.bookmarked = '1';
    if ((liked || bookmarked) && /^\d+$/.test(reaction_user_id) && Number.isSafeInteger(Number(reaction_user_id))) {
        params.reaction_user_id = String(reaction_user_id);
    } else if (orders.has(order)) params.order = order;
    return params;
}

export function searchHash(query, options) {
    const params = new URLSearchParams(postSearchParams(options)).toString();
    return '#search/' + encodeURIComponent(query) + (params ? '?' + params : '');
}

export function openPostSearch(query, options) {
    focusOnSearchHash = searchHash(query, options);
    window.location.hash = focusOnSearchHash;
}

export function takePostSearchFocus(hash) {
    const focus = hash === focusOnSearchHash;
    focusOnSearchHash = undefined;
    return focus;
}

export function parseSearchHash(hash) {
    const path = hash.slice('#search/'.length);
    const split = path.indexOf('?');
    if (split < 0) return { query: decodeURIComponent(path) };
    const params = new URLSearchParams(path.slice(split + 1));
    if (!['liked', 'bookmarked', 'order'].some(key => params.has(key))) {
        return { query: decodeURIComponent(path) };
    }
    const filters = postSearchParams({
        liked: params.get('liked') === '1',
        bookmarked: params.get('bookmarked') === '1',
        reaction_user_id: params.get('reaction_user_id'),
        order: params.get('order'),
    });
    return { query: decodeURIComponent(path.slice(0, split)), ...filters };
}

export function removePostOnlyFilters(query) {
    if (!/(?:has|content|me):/i.test(query)) return query;
    const branches = [];
    let words = [];
    let removed = false;
    const tokens = String(query).match(SEARCH_TOKEN_PATTERN) || [];
    for (const token of tokens) {
        if (token === 'OR') {
            if (words.length) branches.push(words.join(' '));
            words = [];
        } else if (/^-?has:(?:"(?:media|links?)"|media|links?)$/i.test(token)
            || /^-?(?:content|me):(?:"(?:\\.|[^"\\])*"|[^"\s]+)$/i.test(token)) {
            removed = true;
        } else {
            words.push(token);
        }
    }
    if (!removed) return query;
    if (words.length) branches.push(words.join(' '));
    return branches.join(' OR ');
}
