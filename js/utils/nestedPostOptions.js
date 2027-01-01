// A quote owns its presentation, not the parent screen's detail/reply/pinned context.
const MAX_QUOTE_DEPTH = 2;
export function canNestPost(options = {}) {
    return (options.quoteDepth || 0) < MAX_QUOTE_DEPTH;
}

export function nestedPostOptions(options = {}) {
    return {
        ...options,
        isNested: true,
        isDirectReply: false,
        isPinned: false,
        clampHeight: true,
        detailTimestamp: false,
        forceDetailedDate: false,
        quoteDepth: (options.quoteDepth || 0) + 1,
        mentionsCached: Boolean(options.readOnly && options.mentionsCached),
    };
}
