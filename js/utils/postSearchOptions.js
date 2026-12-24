const orders = new Set(['latest', 'oldest', 'recommended']);

export function postSearchParams({ liked, bookmarked, order } = {}) {
    const params = {};
    if (liked) params.liked = '1';
    if (bookmarked) params.bookmarked = '1';
    if (orders.has(order)) params.order = order;
    return params;
}

export function searchHash(query, options) {
    const params = new URLSearchParams(postSearchParams(options)).toString();
    return '#search/' + encodeURIComponent(query) + (params ? '?' + params : '');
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
        order: params.get('order'),
    });
    return { query: decodeURIComponent(path.slice(0, split)), ...filters };
}
