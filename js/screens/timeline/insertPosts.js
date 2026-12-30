import { getAllUsersCache } from '../../state.js';
import { getDisplayedPostElements } from '../../modules/cache.js';
import { ensureMentionedUsersCached, renderPost, finalizePostSizes } from '../../modules/posts.js';
import { findScrollAnchor, startScrollAnchorSession, stopScrollAnchorSession } from '../../modules/scrollAnchor.js';

// 既存の投稿と表示位置を保ち、新しい投稿を先頭に追加する。
export async function insertPostsAtTimelineTop(container, posts, { isCurrent, createInsertionFilter } = {}) {
    if (isCurrent && !isCurrent()) return [];
    if (!container || !Array.isArray(posts) || posts.length === 0) return [];
    if (!container._renderedPostIds) container._renderedPostIds = new Set();
    const renderedIds = container._renderedPostIds;
    const candidateIds = new Set();
    const candidates = posts.filter(post => {
        const id = Number(post?.id);
        if (!Number.isSafeInteger(id) || id <= 0 || renderedIds.has(id) || candidateIds.has(id)) return false;
        candidateIds.add(id);
        return true;
    });
    // 表示済みかどうかは候補ごとに表示要素の索引で確かめ、一覧全体は走査しない。
    let displayedIds = null;
    const freshPosts = candidates.filter((post) => {
        const displayed = getDisplayedPostElements(post.id);
        if (displayed) return !displayed.some((element) => element.parentElement === container);
        if (!displayedIds) {
            displayedIds = new Set([...container.querySelectorAll(':scope > .post[data-post-id]')]
                .map((element) => Number(element.dataset.postId)));
        }
        return !displayedIds.has(Number(post.id));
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
    const mounted = new Set([...container.querySelectorAll(':scope > .post[data-post-id]')]
        .map(node => Number(node.dataset.postId)));
    const accept = createInsertionFilter ? createInsertionFilter(container) : () => true;
    const pairs = rendered.map((element, index) => ({ element, post: freshPosts[index] }))
        .filter(({ element, post }) => element && !mounted.has(Number(post.id)) && accept(element));
    const elements = pairs.map(({ element }) => element);
    if (!elements.length) return [];

    elements.forEach((element, index) => {
        element.classList.add('post-realtime-enter');
        element.style.animationDelay = `${Math.min(index, 5) * 45}ms`;
    });

    const scrollYBefore = window.scrollY || 0;
    // 差し込み前に、画面の上端にかかっているポストをアンカーとして記録する。
    const anchor = scrollYBefore > 0 ? findScrollAnchor(container) : null;
    let firstPost = null;
    let trigger = null;
    for (const child of container.children) {
        if (!trigger && child.classList.contains('load-more-trigger')) trigger = child;
        if (!firstPost && child.classList.contains('post')) firstPost = child;
        if (firstPost && trigger) break;
    }
    const fragment = document.createDocumentFragment();
    // 逆順に先頭へ入れていくと、元の順序のまま先頭に並ぶ。
    for (const element of [...elements].reverse()) fragment.prepend(element);
    if (firstPost) container.insertBefore(fragment, firstPost);
    else if (trigger) container.insertBefore(fragment, trigger);
    else container.appendChild(fragment);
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
