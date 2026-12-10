import { t } from './i18n.js';

import {
    getAllUsersCache,
    getIsLoadingMore,
    setIsLoadingMore,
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

export let currentRouterGeneration = 0;
export function incrementRouterGeneration() {
    currentRouterGeneration += 1;
    return currentRouterGeneration;
}
export function getRouterGeneration() {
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
    const usesOffsetOrder = (type === 'profile_posts' || type === 'group_posts')
        && options.order && options.order !== 'latest';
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
    } else if (type === 'likes' || type === 'stars') {
        const from = page * pageSize;
        if (options.userId) {
            const data = type === 'likes'
                ? await globalThis.NyaitterClientInstance.users.getLikes(options.userId, { limit: pageSize, offset: from }, { signal: options.signal })
                : await globalThis.NyaitterClientInstance.users.getStars(options.userId, { limit: pageSize, offset: from }, { signal: options.signal });
            const posts = data.posts || [];
            const hasMore = !!(data.has_more ?? data.has_next);
            const nextCursor = data.next_cursor ?? (
                hasMore && posts.length > 0 ? String(posts[posts.length - 1].id) : null
            );
            return {
                posts,
                hasMore,
                nextCursor,
                showPinPost: false,
                context: null,
            };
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

    const data = await globalThis.NyaitterClientInstance.posts.getPage(pageQuery, { signal: options.signal });
    const posts = data.posts || [];
    const hasMore = !!(data.has_more ?? data.has_next);
    const nextCursor = usesOffsetOrder ? null : (data.next_cursor ?? (
        hasMore && posts.length > 0 ? String(posts[posts.length - 1].id) : null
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

let advertisingScriptPromise = null;

function getAdvertisingConfig() {
    const config = globalThis.NyaitterClientConfig?.advertising;
    if (!config || typeof config !== 'object' || config.enabled === false) return null;
    const interval = Number(config.interval);
    const provider = config.provider === 'adsense' ? 'adsense' : config.provider === 'generic' ? 'generic' : null;
    if (!provider || !Number.isSafeInteger(interval) || interval < 1) {
        console.error('[advertising] invalid provider or interval in manifest.json');
        return null;
    }
    const configuredScriptUrl = String(config.script_url || '').trim();
    const defaultScriptUrl = provider === 'adsense'
        ? 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'
        : '';
    if (!configuredScriptUrl && !defaultScriptUrl) {
        console.error('[advertising] script_url is required for the generic provider');
        return null;
    }
    let scriptUrl;
    try {
        scriptUrl = new URL(configuredScriptUrl || defaultScriptUrl, globalThis.location.href);
    } catch (_) {
        console.error('[advertising] invalid script_url in manifest.json');
        return null;
    }
    if (scriptUrl.protocol !== 'https:' || scriptUrl.username || scriptUrl.password
        || (provider === 'adsense'
            && (scriptUrl.hostname !== 'pagead2.googlesyndication.com'
                || scriptUrl.pathname !== '/pagead/js/adsbygoogle.js'))) {
        console.error('[advertising] script_url must be an allowed HTTPS URL');
        return null;
    }
    if (provider === 'adsense'
        && (!/^ca-pub-\d+$/.test(String(config.client || ''))
            || !/^\d+$/.test(String(config.slot || '')))) {
        console.error('[advertising] AdSense client and slot must be configured');
        return null;
    }
    if (config.init_function != null
        && (provider !== 'generic'
            || !/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(String(config.init_function)))) {
        console.error('[advertising] init_function must be a generic provider function path');
        return null;
    }
    return { ...config, interval, scriptUrl: scriptUrl.href, provider };
}

function loadAdvertisingScript(config) {
    if (advertisingScriptPromise) return advertisingScriptPromise;
    advertisingScriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.async = true;
        script.src = config.scriptUrl;
        script.onload = resolve;
        script.onerror = () => reject(new Error(t('pagination.ad_script_failed')));
        document.head.appendChild(script);
    }).catch((error) => {
        advertisingScriptPromise = null;
        console.error('[advertising] script load failed:', error);
        throw error;
    });
    return advertisingScriptPromise;
}

function createAdvertisingPost(config) {
    const post = document.createElement('article');
    post.className = 'post advertising-post nui-card';
    post.dataset.nui = 'card';
    post.setAttribute('aria-label', t('pagination.ad_label'));
    const label = document.createElement('span');
    label.className = 'advertising-post-label nui-badge';
    label.textContent = t('pagination.ad_label');
    const slot = document.createElement(config.provider === 'adsense' ? 'ins' : 'div');
    slot.className = config.provider === 'adsense'
        ? 'adsbygoogle nyaitter-ad-slot'
        : 'nyaitter-ad-slot';
    if (config.provider === 'adsense') {
        slot.style.display = 'block';
        slot.setAttribute('data-ad-client', config.client);
        slot.setAttribute('data-ad-slot', config.slot);
        slot.setAttribute('data-ad-format', String(config.format || 'auto'));
        if (config.full_width_responsive !== false) {
            slot.setAttribute('data-full-width-responsive', 'true');
        }
    } else if (config.attributes && typeof config.attributes === 'object') {
        for (const [name, value] of Object.entries(config.attributes)) {
            if (/^data-[a-z0-9_-]+$/.test(name) && typeof value === 'string') {
                slot.setAttribute(name, value);
            }
        }
    }
    post.append(label, slot);
    void loadAdvertisingScript(config).then(() => {
        try {
            if (config.provider === 'adsense') {
                globalThis.adsbygoogle = globalThis.adsbygoogle || [];
                globalThis.adsbygoogle.push({});
            } else if (config.init_function) {
                const path = String(config.init_function).split('.');
                const functionName = path.pop();
                const owner = path.reduce((value, key) => value?.[key], globalThis);
                const initialize = owner?.[functionName];
                if (typeof initialize !== 'function') {
                    throw new Error(t('pagination.ad_init_missing', { name: config.init_function }));
                }
                initialize.call(owner, slot);
            }
        } catch (error) {
            console.error('[advertising] ad slot initialization failed:', error);
            post.remove();
        }
    }).catch(() => {
        console.error('[advertising] 広告枠を表示できませんでした。manifest の広告設定と CSP の許可オリジンが一致しているか確認してください。');
        post.remove();
    });
    return post;
}

function insertRenderedPosts(trigger, posts, state) {
    const fragment = document.createDocumentFragment();
    for (const post of posts) {
        if (!post) continue;
        fragment.appendChild(post);
        state.count += 1;
        if (state.config && state.count % state.config.interval === 0) {
            fragment.appendChild(createAdvertisingPost(state.config));
        }
    }
    if (fragment.childNodes.length > 0) trigger.before(fragment);
    for (const post of posts) finalizePostSizes(post);
}

export async function loadPostsWithPagination(container, type, options = {}) {
    await globalThis.NyaitterClientConfig?.ready;
    options = bindPaginationOptionsToRoute(options);
    const pageSize = getPostsPerPage();
    let localPostLoadObserver;
    const postPageCache = options.pageCache || { pages: new Map() };
    const preloadPromises = new Map();
    const advertisingState = { config: getAdvertisingConfig(), count: 0 };
    // 同じコンテナ要素で再入される（タイムラインのタブ切替・プロフィールのタブ切替・forceRefresh）ため、
    // 描画済みIDはここで必ずリセットする。残すと既出IDが無言に落ち続けて投稿が消える。
    container._renderedPostIds = new Set();
    setCurrentPagination({ page: 0, hasMore: true, type, options });

    const trigger = document.createElement('div');
    trigger.className = 'load-more-trigger';
    container.querySelectorAll('.load-more-trigger').forEach((staleTrigger) => staleTrigger.remove());
    container.appendChild(trigger);

    const triggerPreloadNext = (nextPage, cursor) => {
        if (!getCurrentPagination().hasMore) return;
        if (postPageCache.pages.has(nextPage) || preloadPromises.has(nextPage)) return;

        const promise = fetchOptimizedPostPage(type, options, nextPage, cursor)
            .then((result) => {
                if (result) {
                    savePostPageCache(postPageCache, nextPage, result);
                }
                return result;
            })
            .catch(() => null)
            .finally(() => {
                preloadPromises.delete(nextPage);
            });

        preloadPromises.set(nextPage, promise);
    };

    const checkAndTriggerNextIfVisible = () => {
        if (!getCurrentPagination().hasMore || getIsLoadingMore()) return;
        const currentTrigger = container.querySelector('.load-more-trigger');
        if (!isActivePaginationLoader(container, currentTrigger, options)) return;
        const rect = currentTrigger.getBoundingClientRect();
        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
        if (rect.top <= vh + 300 && rect.bottom >= -300) {
            void loadMore();
        }
    };

    const loadMore = async ({ cachedOnly = false } = {}) => {
        const currentTrigger = container.querySelector('.load-more-trigger');
        if (
            !isActivePaginationLoader(container, currentTrigger, options) ||
            getIsLoadingMore() ||
            !getCurrentPagination().hasMore
        ) {
            if (!currentTrigger && localPostLoadObserver) {
                localPostLoadObserver.disconnect();
            }
            return false;
        }

        setIsLoadingMore(true);
        currentTrigger.innerHTML = '<div class="spinner"></div>';
        let posterror = null;

        try {
            const pageNumber = getCurrentPagination().page;
            let isLoadedFromCache = Boolean(postPageCache?.pages?.has(pageNumber));
            let optimizedPage = postPageCache?.pages.get(pageNumber);
            if (!optimizedPage && preloadPromises.has(pageNumber)) {
                optimizedPage = await preloadPromises.get(pageNumber);
                isLoadedFromCache = Boolean(optimizedPage);
            }
            if (!optimizedPage && cachedOnly) return false;
            if (!optimizedPage) {
                const previousPage =
                    pageNumber > 0
                        ? postPageCache?.pages.get(pageNumber - 1)
                        : null;
                optimizedPage = await fetchOptimizedPostPage(
                    type,
                    options,
                    pageNumber,
                    previousPage?.nextCursor ?? null,
                );
                if (postPageCache && optimizedPage) {
                    savePostPageCache(postPageCache, pageNumber, optimizedPage);
                }
            }

            let posts = optimizedPage?.posts || [];
            let hasMoreItems = optimizedPage?.hasMore ?? true;
            let showPinPost = optimizedPage?.showPinPost || false;
            const pageContext = optimizedPage?.context || null;

            if (!isActivePaginationLoader(container, currentTrigger, options)) {
                return false;
            }

            if (pageNumber === 0) {
                // 描画の直前に古い投稿と入れ替える。読み込み中は古い投稿を表示したままにする。
                for (const child of [...container.childNodes]) {
                    if (child !== currentTrigger) child.remove();
                }
            }

            if (posts && posts.length > 0) {
                for (const user of pageContext?.users || []) {
                    cacheUser(user);
                }
                posts = filterBlockedPosts(posts);
                const renderedPostIds = container._renderedPostIds;
                const metricsPromise = Promise.resolve();

                await ensureMentionedUsersCached(posts.map((p) => p.content));

                if (showPinPost) {
                    const pinPost = posts.find((p) => isPinnedPost(p.id, options.pinId));
                    if (pinPost) {
                        const postEl = await renderPost(pinPost, pinPost.author, {
                            userCache: getAllUsersCache(),
                            metricsPromise,
                            isPinned: true,
                            clampHeight: true,
                            hideGroupIndicator: Boolean(options.hideGroupIndicator),
                            groupModerator: Boolean(options.groupModerator),
                        });
                        if (!isActivePaginationLoader(container, currentTrigger, options)) {
                            return false;
                        }
                        if (postEl) insertRenderedPosts(currentTrigger, [postEl], advertisingState);
                        if (Number.isInteger(Number(pinPost.id))) renderedPostIds.add(Number(pinPost.id));
                    }
                }

                const regularPosts = posts
                    .filter((post) => !(showPinPost && isPinnedPost(post.id, options.pinId)))
                    // スコア順の窓送りで重複することがあるため、描画済みIDは除外する。
                    .filter((post) => {
                        const id = Number(post?.id);
                        if (!Number.isInteger(id)) return true;
                        if (renderedPostIds.has(id)) return false;
                        renderedPostIds.add(id);
                        return true;
                    });

                const renderedPosts = await Promise.all(regularPosts.map((post) => renderPost(post, post.author, {
                    userCache: getAllUsersCache(),
                    metricsPromise,
                    clampHeight: true,
                    hideGroupIndicator: Boolean(options.hideGroupIndicator),
                    groupModerator: Boolean(options.groupModerator),
                })));
                if (!isActivePaginationLoader(container, currentTrigger, options)) {
                    return false;
                }
                insertRenderedPosts(currentTrigger, renderedPosts, advertisingState);
            }

            if (pageNumber === 0 && type === 'timeline') {
                clearRealtimeTimelineUpdate(options.tab);
            }
            getCurrentPagination().page++;
            getCurrentPagination().hasMore = hasMoreItems;
            if (hasMoreItems && isActivePaginationLoader(container, currentTrigger, options)) {
                triggerPreloadNext(
                    getCurrentPagination().page,
                    optimizedPage?.nextCursor ?? null,
                );
            }
            return true;
        } catch (error) {
            if (!isActivePaginationLoader(container, currentTrigger, options)) {
                return false;
            }
            posterror = error;
            const postPrivateMessageKeys = {
                likes: 'profile.likes_private',
                stars: 'profile.stars_private',
            };
            if (isPrivateSectionError(error) && postPrivateMessageKeys[type]) {
                currentTrigger.innerHTML =
                    `<p class="nui-empty-text" style="padding: 2rem; text-align:center;">${t(postPrivateMessageKeys[type])}</p>`;
            } else {
                console.error('ポストの読み込みに失敗:', error);
                currentTrigger.innerText = t('pagination.post_load_failed');
            }
            getCurrentPagination().hasMore = false;
            if (localPostLoadObserver) localPostLoadObserver.disconnect();
            return false;
        } finally {
            setIsLoadingMore(false);
            if (!isActivePaginationLoader(container, currentTrigger, options)) {
                return;
            }

            const finalTrigger = container.querySelector('.load-more-trigger');
            if (!finalTrigger) return;

            if (!posterror) {
                const emptyMessages = {
                    timeline: t('pagination.empty_timeline'),
                    profile_posts: t('pagination.empty_profile_posts'),
                    replies: t('pagination.empty_replies'),
                    search: t('pagination.empty_search'),
                    likes: t('pagination.empty_likes'),
                    stars: t('pagination.empty_stars'),
                    group_posts: t('pagination.empty_group_posts'),
                };
                const emptyMessageKey =
                    options.subType === 'replies_only' ? 'replies' : type;

                if (!getCurrentPagination().hasMore) {
                    finalTrigger.innerText =
                        container.querySelectorAll('.post').length === 0
                            ? emptyMessages[emptyMessageKey] || ''
                            : t('pagination.all_posts_loaded');
                    if (localPostLoadObserver) localPostLoadObserver.disconnect();
                } else {
                    if (finalTrigger.innerHTML.includes('spinner')) {
                        finalTrigger.innerHTML = '';
                    }
                    requestAnimationFrame(checkAndTriggerNextIfVisible);
                }
            }
        }
    };

    localPostLoadObserver = createViewportObserver(
        (entries) => {
            if (
                entries[0].isIntersecting &&
                isActivePaginationLoader(container, trigger, options) &&
                !getIsLoadingMore()
            ) {
                void loadMore();
            }
        },
        { rootMargin: '300px' },
    );
    localPostLoadObserver.observe(trigger);

    await loadMore({ cachedOnly: Boolean(options.cachedOnly) });

    // スクロール位置が保存されており、かつキャッシュが存在する場合、
    // 目標のスクロール位置を十分にカバーできる高さになるまでキャッシュから連続ロードする
    const targetScrollY = getSavedScrollTargetY();
    if (postPageCache?.pages && targetScrollY > 0) {
        const MAX_AUTO_RESTORE_PAGES = 30;
        let iteration = 0;
        while (
            iteration < MAX_AUTO_RESTORE_PAGES &&
            getCurrentPagination().hasMore &&
            isActivePaginationLoader(container, trigger, options)
        ) {
            const nextPageNum = getCurrentPagination().page;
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
            getCurrentPagination().hasMore &&
            isActivePaginationLoader(container, trigger, options) &&
            postPageCache.pages.has(getCurrentPagination().page)
        ) {
            await loadMore({ cachedOnly: true });
        }

        // キャッシュ復元完了直後に即座にスクロール位置を適用
        scrollWindowTo(targetScrollY);
    }

    return {
        loadMore,
        disconnect: () => localPostLoadObserver?.disconnect(),
    };
}

