export async function fetchProfileReactionPage(section, { userId, scopedQuery = '', signal }, limit, cursor) {
    const data = await globalThis.NyaitterClientInstance.request('GET', `/users/${encodeURIComponent(userId)}/${section}`, {
        query: { q: scopedQuery, limit, ...(cursor == null ? { offset: 0 } : { cursor }) },
        signal,
    });
    const rows = data?.posts;
    if (!Array.isArray(rows) ||
        typeof data.has_more !== 'boolean' || (data.has_more
            ? typeof data.next_cursor !== 'string' || !data.next_cursor || data.next_cursor === cursor
            : data.next_cursor !== null)) {
        throw new Error('Invalid profile reaction page');
    }
    return { rows, hasMore: data.has_more, nextCursor: data.next_cursor };
}
