import { getAllUsersCache } from '../../state.js';
import { getTimelinePostIndex } from '../../modules/timelinePostIndex.js';
import { ensureMentionedUsersCached, renderPost, finalizePostSizes } from '../../modules/posts.js';
import { findScrollAnchor, startScrollAnchorSession, stopScrollAnchorSession } from '../../modules/scrollAnchor.js';

// 既存の投稿と表示位置を保ち、新しい投稿を先頭に追加する。
export async function insertPostsAtTimelineTop(container, posts, { isCurrent, createInsertionFilter } = {}) {
    if (isCurrent && !isCurrent()) return [];
    if (!container || !Array.isArray(posts) || posts.length === 0) return [];
    if (!container._renderedPostIds) container._renderedPostIds = new Set();
    const renderedIds = container._renderedPostIds;
    const { postIds: displayedIds } = getTimelinePostIndex(container);
    const candidateIds = new Set();
    const freshPosts = posts.filter(post => {
        const id = Number(post?.id);
        if (!Number.isSafeInteger(id) || id <= 0 || renderedIds.has(id) || displayedIds.has(id) || candidateIds.has(id)) return false;
        candidateIds.add(id);
        return true;
    });
    if (freshPosts.length === 0) return [];

    await ensureMentionedUsersCached(freshPosts.map((post) => post.content));
    if (isCurrent && !isCurrent()) return [];
    const rendered = await Promise.all(freshPosts.map((post) => renderPost(post, post.author, {
        mentionsCached: true,
        userCache: getAllUsersCache(),
        clampHeight: true,
    })));
    if (isCurrent && !isCurrent()) return [];
    const { postIds: mountedIds } = getTimelinePostIndex(container);
    const accept = createInsertionFilter ? createInsertionFilter(container) : () => true;
    const pairs = rendered.map((element, index) => ({ element, post: freshPosts[index] }))
        .filter(({ element, post }) => element && !mountedIds.has(Number(post.id)) && accept(element));
    const elements = pairs.map(({ element }) => element);
    if (!elements.length) return [];

    elements.forEach((element, index) => {
        element.classList.add('post-realtime-enter');
        element.style.animationDelay = `${Math.min(index, 5) * 45}ms`;
    });

    const scrollYBefore = window.scrollY || 0;
    // 差し込み前に、画面の上端にかかっているポストをアンカーとして記録する。
    const anchor = scrollYBefore > 0 ? findScrollAnchor(container) : null;
    const before = container.querySelector(':scope > .post')
        || container.querySelector(':scope > .load-more-trigger');
    const fragment = document.createDocumentFragment();
    for (const element of elements) fragment.appendChild(element);
    container.insertBefore(fragment, before);
    finalizePostSizes(elements);
    for (const { post } of pairs) renderedIds.add(Number(post.id));
    if (anchor) {
        startScrollAnchorSession(anchor.element, anchor.top, {
            watch: [container, ...elements],
            timeoutMs: 10000,
        });
    } else {
        stopScrollAnchorSession();
    }
    return pairs.map(({ post }) => post);
}
