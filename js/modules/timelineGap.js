import { t } from './i18n.js';
import { createLoadingIndicator } from '../utils/loadingIndicator.js';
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
        if (value) {
            button.setAttribute('aria-busy', 'true');
            button.setAttribute('aria-label', t('common.loading'));
            button.replaceChildren(createLoadingIndicator(true, false));
        } else {
            button.removeAttribute('aria-busy');
            button.removeAttribute('aria-label');
            button.textContent = t('timeline.load_missing_posts');
        }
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
            const displayedIds = new Set([...container.querySelectorAll(':scope > .post[data-post-id]')]
                .map((element) => Number(element.dataset.postId)));
            const { posts: unseen, connected: reached } = selectLeadingNewPosts(fresh, displayedIds);
            if (unseen.length) {
                await ensureMentionedUsersCached(unseen.map((post) => post.content));
                const rendered = await Promise.all(unseen.map((post) => renderPost(post, post.author, {
                    mentionsCached: true,
                    userCache: getAllUsersCache(),
                    clampHeight: true,
                })));
                if (!isCurrent()) return;
                const elements = rendered.filter(Boolean);
                preserveViewportAround(gap, () => {
                    for (const element of elements) gap.before(element);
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

