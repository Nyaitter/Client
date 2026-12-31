import { lazyModule } from '../utils/lazyModule.js';
import { ensureNyarkDownReady } from './nyarkdown.js';
import { t } from './i18n.js';

import {
    getAllUsersCache,
    getCurrentUser,
    getCurrentPagination,
    setCurrentPagination,
} from '../state.js';
import {
    cacheUser,
    savePostPageCache,
    isPinnedPost,
    clearRealtimeTimelineUpdate,
} from './cache.js';
import {
    renderPost,
    finalizePostSizes,
    filterBlockedPosts,
    ensureMentionedUsersCached,
} from './posts.js';
import { getSavedScrollTargetY, scrollWindowTo } from './scroll.js';
import { createViewportObserver } from '../utils/viewport.js';
import { getPostsPerPage } from './theme.js';
import { ICONS } from '../icons.js';

export function isPrivateSectionError(error) {
    return error?.status === 403 && error?.data?.visibility === 'private';
}

export function privateSectionNoticeHtml(messageKey) {
    return `<div class="profile-private-notice nui-empty-text"><span class="profile-private-notice-icon" aria-hidden="true">${ICONS.lock}</span><p>${t(messageKey)}</p></div>`;
}

let paginationObserver = null;
let activePostLoad = null;
export let currentRouterGeneration = 0;
export function incrementRouterGeneration() {
    paginationObserver?.disconnect();
    paginationObserver = null;
    activePostLoad?.abort();
    activePostLoad = null;
    currentRouterGeneration += 1;
    return currentRouterGeneration;
}

export async function fetchOptimizedPostPage(
    type,
    options,
    page,
    beforeCursor = null,
) {
    const pageSize = getPostsPerPage();
    const pageQuery = {
        limit: pageSize,
        offset: page * pageSize,
    };
    const usesOffsetOrder = (type === 'timeline' && options.tab === 'foryou')
        || ((type === 'profile_posts' || type === 'group_posts') && options.order && options.order !== 'latest');
    if (beforeCursor != null && !usesOffsetOrder) {
        const cursorValue = String(beforeCursor).trim();
        if (cursorValue) {
            pageQuery.cursor = cursorValue;
            if (/^\d+$/.test(cursorValue)) {
                pageQuery.beforeId = cursorValue;
            }
            pageQuery.offset = null;
        }
    }
    let showPinPost = false;

    if (type === 'timeline') {
        if (options.tab === 'foryou') {
            pageQuery.mode = 'recommended';
        } else {
            if (options.tab && !['following', 'friends', 'announce'].includes(options.tab)) throw new Error('Invalid timeline tab');
            pageQuery.mode = 'timeline';
            pageQuery.tab = options.tab === 'following' && options.followingMode === 'friends'
                ? 'friends'
                : (options.tab || 'following');
        }
    } else if (type === 'search') {
        pageQuery.mode = 'search';
        pageQuery.query = options.query || '';
    } else if (type === 'profile_posts') {
        pageQuery.mode = 'profile';
        pageQuery.userId = String(options.userId || '');
        pageQuery.subType = options.subType || 'all';
        pageQuery.order = options.order || 'latest';
        if (
            options.pinId &&
            page === 0 &&
            options.subType === 'posts_only'
        ) {
            pageQuery.pinId = String(options.pinId);
            showPinPost = true;
        }
    } else if (type === 'group_posts') {
        const groupId = String(options.groupId || '');
        if (!groupId) throw new Error(t('pagination.group_id_required'));
        const data = await globalThis.NyaitterClientInstance.groups.getPosts(groupId, {
            limit: pageQuery.limit,
            offset: pageQuery.offset,
            cursor: pageQuery.cursor,
            beforeId: pageQuery.beforeId,
            mode: options.mode,
            subType: options.subType,
            order: options.order,
            authorId: options.authorId,
        }, { signal: options.signal });
        const posts = data.posts || [];
        const hasMore = !!(data.has_next ?? data.has_more);
        const nextCursor = options.order && options.order !== 'latest'
            ? null
            : (data.next_cursor ?? (
                hasMore && posts.length > 0 ? String(posts[posts.length - 1].id) : null
            ));
        return {
            posts,
            hasMore,
            nextCursor,
            showPinPost: false,
            context: null,
        };
    } else if (type === 'list_posts') {
        const listId = String(options.listId || '');
        if (!listId) throw new Error(t('pagination.list_id_required'));
        const data = await globalThis.NyaitterClientInstance.lists.timeline(listId, {
            limit: pageQuery.limit,
            cursor: pageQuery.cursor,
        });
        const posts = data.posts || [];
        const nextCursor = data.next_cursor ?? null;
        return {
            posts,
            hasMore: Boolean(nextCursor) || !!(data.has_next ?? data.has_more),
            nextCursor,
            showPinPost: false,
            context: data.context || null,
        };
    } else if (type === 'likes' || type === 'stars') {
        const from = page * pageSize;
        if (options.userId != null) {
            const { fetchProfileReactionPage } = await import('./profileReactionSearch.js');
            const { rows: posts, hasMore, nextCursor } = await fetchProfileReactionPage(type, options, pageSize, beforeCursor);
            return { posts, hasMore, nextCursor, showPinPost: false, context: null };
        }
        const ids = Array.isArray(options.ids) ? options.ids : [];
        const pageIds = ids.slice(from, from + pageSize);
        const data = await globalThis.NyaitterClientInstance.posts.getPage({
            mode: 'ids',
            ids: pageIds,
            limit: pageSize,
            offset: 0,
        }, { signal: options.signal });
        return {
            posts: data.posts || [],
            hasMore: ids.length > from + pageSize,
            nextCursor: null,
            showPinPost: false,
            context: data.context || null,
        };
    } else {
        return null;
    }

    const client = globalThis.NyaitterClientInstance;
    const advanced = type === 'search' && options.postSearch;
    const history = type === 'timeline' && options.tab === 'foryou' && page === 0 && getCurrentUser()
        ? await import('./foryouHistory.js') : null;
    const seen = history?.getForyouSeen();
    const useHead = history && (options.freshRecommendation || seen?.length);
    if (useHead && options.freshRecommendation) history.markForyouHeadRun();
    const data = useHead ? await history.fetchForyouHead(client, { limit: pageSize, seen, signal: options.signal }) : advanced
        ? await client.request('GET', '/posts/page', {
            query: { mode: 'search', q: pageQuery.query, limit: pageSize, ...advanced,
                ...(pageQuery.cursor ? { cursor: pageQuery.cursor } : { offset: pageQuery.offset }) },
            signal: options.signal,
        })
        : await client.posts.getPage(pageQuery, { signal: options.signal });
    const posts = data.posts || [];
    const hasMore = !!(data.has_more ?? data.has_next);
    const nextCursor = usesOffsetOrder ? null : (data.next_cursor ?? (
        !advanced && hasMore && posts.length > 0 ? String(posts[posts.length - 1].id) : null
    ));
    return {
        posts,
        hasMore,
        nextCursor,
        showPinPost,
        context: data.context || null,
    };
}

export function bindPaginationOptionsToRoute(options) {
    const routeGeneration = currentRouterGeneration;
    const callerIsCurrent = options.isCurrent;
    return {
        ...options,
        isCurrent: () =>
            routeGeneration === currentRouterGeneration &&
            !options.signal?.aborted &&
            (typeof callerIsCurrent !== 'function' || callerIsCurrent()),
    };
}

export function isActivePaginationLoader(container, trigger, options) {
    return (
        getCurrentPagination().options === options &&
        container.isConnected &&
        container.contains(trigger) &&
        options.isCurrent()
    );
}

// 読み込み中・再試行待ちは一覧ごとに持つ。前のタブの完了で新しい一覧を解放しない。
export function createPaginationControls(container, pagination, loadPage) {
    const trigger = document.createElement('div');
    trigger.className = 'load-more-trigger';
    trigger.setAttribute('role', 'status');
    container.querySelectorAll('.load-more-trigger').forEach((element) => element.remove());
    container.appendChild(trigger);

    const isActive = () => isActivePaginationLoader(container, trigger, pagination.options);
    let loading = false;
    let waitingForRetry = false;
    const canLoad = () => !loading && !waitingForRetry && pagination.hasMore && isActive();
    const checkVisibility = () => {
        if (!canLoad()) return;
        const rect = trigger.getBoundingClientRect();
        const height = window.innerHeight || document.documentElement.clientHeight || 0;
        if (rect.top <= height + 240 && rect.bottom >= -240) void loadMore();
    };
    const loadMore = async ({ cachedOnly = false } = {}) => {
        if (!canLoad()) return false;
        loading = true;
        trigger.innerHTML = '<div class="spinner"></div>';
        trigger.setAttribute('aria-busy', 'true');
        try {
            return await loadPage(cachedOnly);
        } finally {
            loading = false;
            trigger.removeAttribute('aria-busy');
            if (!isActive() || !pagination.hasMore) {
                observer.disconnect();
            } else if (!waitingForRetry) {
                trigger.replaceChildren();
                requestAnimationFrame(checkVisibility);
            }
        }
    };

    const showLoadError = (error, messageKey) => {
        trigger.textContent = t(messageKey);
        const status = Number(error?.status);
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
            pagination.hasMore = false;
            return;
        }
        waitingForRetry = true;
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'nui-button-secondary';
        retry.dataset.nui = 'button-secondary';
        retry.textContent = t('common.retry');
        retry.addEventListener('click', () => {
            waitingForRetry = false;
            void loadMore();
        }, { once: true });
        trigger.append(retry);
    };

    const observer = createViewportObserver((entries) => {
        if (entries[0].isIntersecting) void loadMore();
    }, { rootMargin: '240px' });
    paginationObserver?.disconnect();
    paginationObserver = observer;
    observer.observe(trigger);
    return { trigger, isActive, loadMore, showLoadError, disconnect: () => observer.disconnect() };
}

const loadAdvertisingModule = lazyModule(() => import('./advertising.js'));

async function loadAdvertisingState() {
    const raw = globalThis.NyaitterClientConfig?.advertising;
    if (!raw || typeof raw !== 'object' || raw.enabled === false) {
        return { config: null, count: 0, create: null };
    }
    try {
        const module = loadAdvertisingModule.current || await loadAdvertisingModule();
        return { config: module.getAdvertisingConfig(), count: 0, create: module.createAdvertisingPost };
    } catch (error) {
        console.error(error);
        return { config: null, count: 0, create: null };
    }
}

function insertRenderedPosts(trigger, posts, state) {
    const fragment = document.createDocumentFragment();
    for (const post of posts) {
        if (!post) continue;
        fragment.appendChild(post);
        state.count += 1;
        if (state.config && state.count % state.config.interval === 0) {
            fragment.appendChild(state.create(state.config));
        }
    }
    if (fragment.childNodes.length > 0) trigger.before(fragment);
    finalizePostSizes(posts.filter(Boolean));
}

// A retained timeline may rebind its observer without rebuilding the rows or
// losing their measured intrinsic heights. Only reuse fully committed pages.
const retainedPages = new WeakMap();
function retainedPagesMatch(previous, pageCache) {
    return Boolean(previous && previous.cache === pageCache
        && previous.pages.every((page, i) => page === pageCache.pages.get(i)));
}
export function canResumePostRows(container, pageCache) {
    const previous = retainedPages.get(container);
    return retainedPagesMatch(previous, pageCache)
        && previous.ids === container._renderedPostIds && previous.first?.parentNode === container;
}

// Keep the rendered rows and their exact pagination generation together. A
// cached tab must not render all its already-measured rows again on return.
export function takeRetainedPostRows(container, pageCache) {
    if (!canResumePostRows(container, pageCache)) return null;
    const state = retainedPages.get(container);
    retainedPages.delete(container);
    const rows = document.createDocumentFragment();
    // Disconnecting a content-visibility:auto row can discard the browser's
    // remembered height. Retain its measured block size as the fallback so
    // a later attach does not transiently move the tab's saved anchor.
    const sizes = Array.from(container.children)
        .filter(row => row.classList.contains('post'))
        .map(row => [row, row.getBoundingClientRect().height]);
    for (const [row, height] of sizes) {
        if (height > 0) row.style.containIntrinsicBlockSize = `auto ${height}px`;
    }
    rows.append(...Array.from(container.childNodes));
    return { state, rows };
}

export function matchesDetachedPostRows(retained, pageCache) {
    return retainedPagesMatch(retained?.state, pageCache)
        && retained.state.first?.parentNode === retained.rows;
}

export function restoreRetainedPostRows(container, retained, pageCache) {
    if (!matchesDetachedPostRows(retained, pageCache)) return false;
    container.replaceChildren(retained.rows);
    container._renderedPostIds = retained.state.ids;
    retainedPages.set(container, retained.state);
    finalizePostSizes(container);
    return true;
}
export async function loadPostsWithPagination(container, type, options = {}) {
    options = bindPaginationOptionsToRoute(options);
    if (!container.isConnected || !options.isCurrent()) return;
    activePostLoad?.abort();
    const controller = new AbortController();
    const parentSignal = options.signal;
    const abort = () => controller.abort();
    parentSignal?.addEventListener('abort', abort, { once: true });
    controller.signal.addEventListener('abort', () => parentSignal?.removeEventListener('abort', abort), { once: true });
    activePostLoad = controller;
    options.signal = controller.signal;
    const pagination = setCurrentPagination({ page: 0, hasMore: true, type, options });
    // 設定の読み込み中に別の一覧へ移った場合も、新しい一覧を上書きしない。
    await globalThis.NyaitterClientConfig?.ready;
    if (getCurrentPagination() !== pagination || !container.isConnected || !options.isCurrent()) return;
    const previous = retainedPages.get(container);
    const resume = options.resumeRows && canResumePostRows(container, options.pageCache);
    retainedPages.delete(container);
    const { trigger, isActive, loadMore, showLoadError, disconnect } =
        createPaginationControls(container, pagination, loadPage);
    const postPageCache = (!options.scopedQuery && options.pageCache) || { pages: new Map() };
    // 広告の読み込みはポスト取得と並行し、差し込む時点で待つ。
    const advertisingStatePromise = resume ? previous.advertising : loadAdvertisingState();
    // 同じコンテナ要素で再入される（タイムラインのタブ切替・プロフィールのタブ切替・forceRefresh）ため、
    // 描画済みIDはここで必ずリセットする。残すと既出IDが無言に落ち続けて投稿が消える。
    if (!resume) container._renderedPostIds = new Set();
    container.classList.add('post-list');
    let nextCursor = resume ? previous.nextCursor : null;
    const committed = resume ? [...previous.pages] : [];

    async function loadPage(cachedOnly) {
        let fetching = false;
        try {
            const pageNumber = pagination.page;
            let optimizedPage = postPageCache.pages.get(pageNumber);
            if (!optimizedPage && cachedOnly) return false;
            if (!optimizedPage) {
                fetching = true;
                optimizedPage = await fetchOptimizedPostPage(type, options, pageNumber, nextCursor);
                fetching = false;
                if (!isActive()) return false;
                if (optimizedPage) {
                    if (pageNumber === 0) optimizedPage = options.onTimelineHead?.(optimizedPage) ?? optimizedPage;
                    savePostPageCache(postPageCache, pageNumber, optimizedPage);
                }
            }

            let posts = optimizedPage?.posts || [];
            const hasMoreItems = optimizedPage?.hasMore ?? false;
            const showPinPost = optimizedPage?.showPinPost || false;
            const pageContext = optimizedPage?.context || null;

            if (posts.length) {
                await ensureNyarkDownReady();
                if (!isActive()) return false;
            }

            const replaceHead = () => {
                if (pageNumber !== 0) return;
                retainedPages.delete(container);
                for (const child of [...container.childNodes]) {
                    if (child !== trigger) child.remove();
                }
            };
            const pendingRows = [];
            if (posts && posts.length > 0) {
                for (const user of pageContext?.users || []) {
                    cacheUser(user);
                }
                posts = filterBlockedPosts(posts);
                const renderedPostIds = container._renderedPostIds;
                const pendingIds = new Set();

                await ensureMentionedUsersCached(posts.map((p) => p.content));
                if (!isActive()) return false;

                if (showPinPost) {
                    const pinPost = posts.find((p) => isPinnedPost(p.id, options.pinId));
                    if (pinPost) {
                        const postEl = await renderPost(pinPost, pinPost.author, {
                            mentionsCached: true,
                            userCache: getAllUsersCache(),
                            isPinned: true,
                            clampHeight: true,
                            hideGroupIndicator: Boolean(options.hideGroupIndicator),
                            groupModerator: Boolean(options.groupModerator),
                        });
                        if (!isActive()) return false;
                        if (postEl) pendingRows.push(postEl);
                        if (Number.isInteger(Number(pinPost.id))) pendingIds.add(Number(pinPost.id));
                    }
                }

                retainedPages.delete(container);
                const regularPosts = posts
                    .filter((post) => !(showPinPost && isPinnedPost(post.id, options.pinId)))
                    // スコア順の窓送りで重複することがあるため、描画済みIDは除外する。
                    .filter((post) => {
                        const id = Number(post?.id);
                        if (!Number.isInteger(id)) return true;
                        if (renderedPostIds.has(id) || pendingIds.has(id)) return false;
                        pendingIds.add(id);
                        return true;
                    });

                const renderedPosts = await Promise.all(regularPosts.map((post) => renderPost(post, post.author, {
                    mentionsCached: true,
                    userCache: getAllUsersCache(),
                    clampHeight: true,
                    hideGroupIndicator: Boolean(options.hideGroupIndicator),
                    groupModerator: Boolean(options.groupModerator),
                })));
                if (!isActive()) return false;
                if (options.decoratePost) {
                    renderedPosts.forEach((node, index) => {
                        if (node) options.decoratePost(node, regularPosts[index]);
                    });
                }
                const advertisingState = await advertisingStatePromise;
                if (!isActive()) return false;
                replaceHead();
                for (const id of pendingIds) renderedPostIds.add(id);
                insertRenderedPosts(trigger, [...pendingRows, ...renderedPosts], advertisingState);
            } else {
                replaceHead();
            }

            if (pageNumber === 0 && type === 'timeline') {
                clearRealtimeTimelineUpdate(options.tab);
            }
            pagination.page++;
            pagination.hasMore = hasMoreItems;
            nextCursor = optimizedPage?.nextCursor ?? null;
            if (!hasMoreItems) {
                const emptyMessages = {
                    timeline: 'pagination.empty_timeline',
                    profile_posts: 'pagination.empty_profile_posts',
                    replies: 'pagination.empty_replies',
                    search: 'pagination.empty_search',
                    likes: 'pagination.empty_likes',
                    stars: 'pagination.empty_stars',
                    group_posts: 'pagination.empty_group_posts',
                    list_posts: 'lists.empty_posts',
                };
                const key = options.subType === 'replies_only' ? 'replies' : type;
                trigger.textContent = container.querySelector('.post')
                    ? t('pagination.all_posts_loaded')
                    : t(options.scopedQuery ? 'pagination.empty_search' : emptyMessages[key]);
            }
            if (options.rememberRows && optimizedPage) {
                committed[pageNumber] = optimizedPage;
                retainedPages.set(container, {
                    cache: postPageCache, pages: committed, ids: container._renderedPostIds,
                    first: container.querySelector(':scope > .post'), advertising: advertisingStatePromise,
                    nextCursor, hasMore: pagination.hasMore, tailLabel: trigger.textContent,
                });
            }
            return true;
        } catch (error) {
            if (!isActive()) return false;
            container.querySelector('.timeline-skeleton')?.remove();
            if (fetching && await options.onTimelineFetchError?.(error)) return false;
            if (!isActive()) return false;
            const postPrivateMessageKeys = {
                likes: 'profile.likes_private',
                stars: 'profile.stars_private',
            };
            if (isPrivateSectionError(error) && postPrivateMessageKeys[type]) {
                pagination.hasMore = false;
                container.innerHTML = privateSectionNoticeHtml(postPrivateMessageKeys[type]);
            } else {
                console.error('ポストの読み込みに失敗:', error);
                if (fetching) {
                    showLoadError(error, 'pagination.post_load_failed');
                } else {
                    pagination.hasMore = false;
                    trigger.textContent = t('pagination.post_load_failed');
                }
            }
            return false;
        }
    }

    if (resume) {
        pagination.page = committed.length;
        pagination.hasMore = previous.hasMore;
        if (!previous.hasMore) { trigger.textContent = previous.tailLabel; disconnect(); }
        retainedPages.set(container, previous);
        return { loadMore, isActive, disconnect, resumed: true };
    }
    const loadedFirstPage = await loadMore({ cachedOnly: Boolean(options.cachedOnly) });

    // スクロール位置が保存されており、かつキャッシュが存在する場合、
    // 目標のスクロール位置を十分にカバーできる高さになるまでキャッシュから連続ロードする
    const targetScrollY = getSavedScrollTargetY();
    if (loadedFirstPage && !options.scopedQuery && isActive() && targetScrollY > 0) {
        const MAX_AUTO_RESTORE_PAGES = 30;
        let iteration = 0;
        while (
            iteration < MAX_AUTO_RESTORE_PAGES &&
            pagination.hasMore &&
            isActive()
        ) {
            const nextPageNum = pagination.page;
            if (!postPageCache.pages.has(nextPageNum)) {
                break;
            }
            const currentDocHeight = document.documentElement.scrollHeight || 0;
            if (currentDocHeight >= targetScrollY + window.innerHeight) {
                break;
            }
            const loaded = await loadMore({ cachedOnly: true });
            if (!loaded) break;
            iteration += 1;
        }

        // スクロール位置までページを読みだした後、追加でキャッシュがあれば1ページ読み込む
        if (
            pagination.hasMore &&
            isActive() &&
            postPageCache.pages.has(pagination.page)
        ) {
            await loadMore({ cachedOnly: true });
        }

        // キャッシュ復元完了直後に即座にスクロール位置を適用
        if (isActive()) scrollWindowTo(targetScrollY);
    }

    return { loadMore, isActive, disconnect };
}

