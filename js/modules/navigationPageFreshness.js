// 許可された公開投稿だけの先頭ページを、同じセッションの短い往復に使う。
export function createNavigationPageFreshness({ now = () => performance.now(), maxAge = 10_000 } = {}) {
    let readAt = new WeakMap();
    const reusable = post => post?.visibility === 'public' && post.private === false && !post.group_id && !post.repost_to
        && !post.quote_to && !post.reply_to && !post.reply_to_post && !post.reposted_post && !post.mask;
    return {
        received(cache, page, payload) {
            if (page !== 0) return;
            if (Array.isArray(payload?.posts) && payload.posts.length) readAt.set(cache, now());
            else readAt.delete(cache);
        },
        fresh(cache) {
            const start = cache && readAt.get(cache);
            if (start === undefined || now() - start >= maxAge || !cache.pages?.has(0)) return false;
            for (const payload of cache.pages.values()) {
                if (!Array.isArray(payload?.posts) || !payload.posts.every(reusable)) return false;
            }
            return true;
        },
        reset() { readAt = new WeakMap(); },
    };
}
