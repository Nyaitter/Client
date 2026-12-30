import { getTimelinePostIndex } from './timelinePostIndex.js';
import { t } from './i18n.js';
import { setLoadingButtonContent } from '../utils/loadingIndicator.js';
import { getCurrentUser, getCurrentTimelineTab, getAllUsersCache } from '../state.js';
import { cacheUser } from './cache.js';
import { filterBlockedPosts, ensureMentionedUsersCached, renderPost, finalizePostSizes } from './posts.js';
import { fetchOptimizedPostPage } from './pagination.js';
import { getActiveScreenContext } from '../screenManager.js';
import { preserveViewportAround } from './scrollAnchor.js';
import { selectLeadingNewPosts } from '../utils/timelineMerge.js';

export function createTimelineGapElement({ cursor, tab, type, options, viewerId, container, syncRealtimeTimelineCache }) {
    const gap = document.createElement('div');
    gap.className = 'timeline-gap';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'timeline-gap-button nui-button-secondary';
    button.dataset.nui = 'button-secondary';
    button.textContent = t('timeline.load_missing_posts');
    gap.appendChild(button);
    let nextCursor = cursor;
    let loading = false;
    const setLoading = value => {
        loading = value;
        button.disabled = value;
        setLoadingButtonContent(button, value ? null : t('timeline.load_missing_posts'));
    };

    const isCurrent = () => gap.isConnected
        && viewerId === getCurrentUser()?.id
        && getCurrentTimelineTab() === tab
        && (window.location.hash || '#') === '#'
        && document.body.dataset.activeScreen === 'main-screen';

    button.addEventListener('click', async () => {
        if (loading || !isCurrent()) return;
        setLoading(true);
        try {
            const page = await fetchOptimizedPostPage(
                type,
                { ...options, signal: getActiveScreenContext()?.signal },
                1,
                nextCursor,
            );
            if (!isCurrent()) return;
            for (const user of page?.context?.users || []) cacheUser(user);
            const fresh = filterBlockedPosts(page?.posts || []);
            const { postIds: displayedIds } = getTimelinePostIndex(container);
            const { posts: unseen, connected: reached } = selectLeadingNewPosts(fresh, displayedIds);
            if (unseen.length) {
                await ensureMentionedUsersCached(unseen.map((post) => post.content));
                const rendered = await Promise.all(unseen.map((post) => renderPost(post, post.author, {
                    mentionsCached: true,
                    userCache: getAllUsersCache(),
                    clampHeight: true,
                })));
                if (!isCurrent()) return;
                const { postIds: mountedIds } = getTimelinePostIndex(container);
                const elements = rendered.filter((element, index) => element && !mountedIds.has(Number(unseen[index].id)));
                preserveViewportAround(gap, () => {
                    const fragment = document.createDocumentFragment();
                    for (const element of elements) fragment.appendChild(element);
                    gap.before(fragment);
                    finalizePostSizes(elements);
                });
                if (!container._renderedPostIds) container._renderedPostIds = new Set();
                for (const element of elements) {
                    container._renderedPostIds.add(Number(element.dataset.postId));
                }
                syncRealtimeTimelineCache(unseen, page?.context?.users || [], tab);
            }
            nextCursor = page?.nextCursor ?? null;
            if (reached || !page?.hasMore || !nextCursor) {
                preserveViewportAround(gap, () => gap.remove());
                return;
            }
            setLoading(false);
        } catch (_) {
            if (gap.isConnected) {
                setLoading(false);
            }
        }
    });
    return gap;
}

