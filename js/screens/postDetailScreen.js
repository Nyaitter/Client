import { isPlainRepost } from '../utils/postIdentity.js';
import { isUserId } from '../utils/userIds.js';
import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';

import { getAllUsersCache, getCurrentUser, getReplyingTo, setReplyingTo } from '../state.js';
import {
    getPostDetailCacheKey,
    getPostActivityCacheKey,
    deleteScreenDataCache,
    screenDataCaches,
} from '../modules/cache.js';
import { getScreenDataCache, setScreenDataCache } from '../modules/auxiliaryCaches.js';
import { findCachedPost } from '../modules/cacheIndex.js';
import {
    renderPost,
    ensureMentionedUsersCached,
    finalizePostSizes,
    createPostFormHTML,
    attachPostFormListeners,
    setPostingGroup,
    updatePostLockButton,
    updatePostToolsOverflow,
    setActionCountAnimated,
    preloadPostAttachments,
} from '../modules/posts.js';
import { getMarkdownEditorValue, autoResizeMarkdownEditor } from '../modules/markdownEditorShim.js';
import {
    getScrollRouteKey,
    getSavedScrollPositions,
    scrollWindowTo,
    claimInitialScrollPosition,
    clearSavedScrollPosition,
    isHistoryTraversalNavigation,
} from '../modules/scroll.js';
import { getLayoutTop } from '../modules/scrollAnchor.js';
import { createViewportObserver } from '../utils/viewport.js';
import { positionElementRelativeToAnchor } from '../utils/anchorPosition.js';
import { setUserAvatarSource } from '../utils/userAvatar.js';
import { showLoading, escapeHTML } from '../utils/helpers.js';
import { showScreenCompat, onScreenCleanup } from '../screenManager.js';
import '../iconsExtra.js';

// リアルタイムの返信イベントは、表示中の詳細画面のクロージャへ渡す。
let activePostReplyHandler = null;
// 詳細から詳細への遷移では前回の描画処理が残るため、世代で打ち切る。
let detailGeneration = 0;
export function handleRealtimePostReply(event) {
    if (activePostReplyHandler) activePostReplyHandler(event);
}

export async function showPostDetail(postId, options = {}, maybeShowScreenFn = null) {
    preloadPostAttachments();
    const normalizedPostId = Number(postId);
    if (!Number.isInteger(normalizedPostId) || normalizedPostId <= 0) {
        throw new Error(t('activity.invalid_post_id'));
    }

    let showScreenFn = maybeShowScreenFn;
    let forceRefresh = false;
    if (typeof options === 'function') {
        showScreenFn = options;
    } else if (options && typeof options === 'object') {
        forceRefresh = Boolean(options.forceRefresh);
    }

    const postDetailCacheKey = getPostDetailCacheKey(normalizedPostId);
    DOM.pageHeaderMain.innerHTML = `
        <div class="header-with-back-button">
            <button type="button" class="header-back-btn" data-action="history-back" aria-label="${escapeHTML(t('common.back'))}">${ICONS.back}</button>
            <h2 id="page-title">${t('composer.submit')}</h2>
        </div>`;

    const contentDiv = DOM.postDetailContent;
    // 詳細から詳細への遷移では、注目ポストを出すまで前画面をそのまま見せる。
    const keepPreviousDetail = document.body.dataset.activeScreen === 'post-detail-screen'
        && Boolean(contentDiv.querySelector('.post-detail-main'));
    const context = showScreenCompat('post-detail-screen', showScreenFn);

    const generation = ++detailGeneration;
    const viewerId = getCurrentUser()?.id;
    const client = globalThis.NyaitterClientInstance;
    const detailHash = window.location.hash;
    const signal = context?.signal;
    const isCurrent = () => generation === detailGeneration && !signal?.aborted
        && getCurrentUser()?.id === viewerId && globalThis.NyaitterClientInstance === client
        && window.location.hash === detailHash && document.body.dataset.activeScreen === 'post-detail-screen';
    const detailGet = (kind, query, requestSignal = signal) =>
        client.request('GET', `/posts/${normalizedPostId}/${kind}`, { query, signal: requestSignal });
    // 注目ポストを入れる容器。親ツリーと返信はこの中へ後から差し込む。
    const staging = document.createElement('div');
    staging.dataset.detailStaging = '';
    if (!keepPreviousDetail) {
        contentDiv.innerHTML = '';
        contentDiv.classList.remove('has-ancestors');
    }
    let swapped = false;
    // 読み込み表示は、出すものが何もなく本当に待つ場合だけ出す。
    let spinnerTimer = null;
    if (!keepPreviousDetail) {
        spinnerTimer = setTimeout(() => {
            spinnerTimer = null;
            if (!isCurrent() || swapped) return;
            const spinner = document.createElement('div');
            spinner.className = 'spinner';
            contentDiv.appendChild(spinner);
            context?.present?.();
        }, 300);
    }
    const clearSpinnerTimer = () => {
        if (spinnerTimer) {
            clearTimeout(spinnerTimer);
            spinnerTimer = null;
        }
    };

    // 保存位置を使うのは戻る・進むで戻ってきたときだけ。新規に開くときは
    // 前回の位置を持ち越さず、注目ポストが画面上部に付く位置から始める。
    const detailRouteKey = getScrollRouteKey();
    const isReturnToDetail = isHistoryTraversalNavigation();
    if (!isReturnToDetail) {
        clearSavedScrollPosition(detailRouteKey);
    }
    const savedDetailY = isReturnToDetail
        ? Number(getSavedScrollPositions().get(detailRouteKey))
        : 0;
    const hasSavedScroll = Number.isFinite(savedDetailY) && savedDetailY > 0;
    const restoreTargetY = hasSavedScroll ? savedDetailY : 0;
    const headerOffset = () => {
        const headerEl = DOM.pageHeader;
        return headerEl ? headerEl.getBoundingClientRect().height : 60;
    };
    const scrollMainPostToTop = (mainPostEl) => {
        if (!mainPostEl || hasSavedScroll) return;
        scrollWindowTo(Math.max(0, getLayoutTop(mainPostEl) - headerOffset()));
        claimInitialScrollPosition(detailRouteKey);
    };

    // 返信一覧の初期並びは関連順。一覧の先頭ページはスレッド取得に含めてもらう。
    const INITIAL_REPLY_ORDER = 'related';
    const LIST_PER_PAGE = 20;

    try {
        // 引用数の取得はスレッド取得と並行して始め、ヘッダー判定までに間に合わせる。
        // サマリーが手元にあれば取得せずに使う。
        const activitySummaryCacheKey = `${getPostActivityCacheKey(normalizedPostId)}_summary`;
        const cachedActivitySummary = forceRefresh ? null : getScreenDataCache(activitySummaryCacheKey);
        const activitySummaryPromise = cachedActivitySummary
            ? Promise.resolve(cachedActivitySummary)
            : detailGet('activity').catch(() => null);

        let threadPayload = forceRefresh ? null : getScreenDataCache(postDetailCacheKey);
        let threadError = null;
        let threadPromise = null;
        if (!threadPayload) {
            threadPromise = detailGet('thread', {
                limit: 50, offset: 0, order: INITIAL_REPLY_ORDER, list_limit: LIST_PER_PAGE,
            })
                .then((payload) => {
                    if (payload && isCurrent()) setScreenDataCache(postDetailCacheKey, payload);
                    return payload;
                })
                .catch((error) => {
                    threadError = error;
                    return null;
                });
            // 詳細閲覧の記録は、本文を返さないトラッキングリクエストで送る。
            void globalThis.NyaitterClientInstance.posts.trackDetailView?.(normalizedPostId)?.catch(() => {});
        }

        let listCacheEpoch = 0;
        const replyHeadKey = `${postDetailCacheKey}:list:replies:${INITIAL_REPLY_ORDER}:start`;
        const relatedHeadKey = `${postDetailCacheKey}:list:related:start`;
        const normalizePage = (payload, field) => ({
            posts: Array.isArray(payload?.[field]) ? payload[field] : [],
            hasMore: Boolean(payload?.has_more),
            nextCursor: typeof payload?.next_cursor === 'string' && payload.next_cursor ? payload.next_cursor : null,
        });
        const cachePage = (key, page, epoch) => {
            if (isCurrent() && epoch === listCacheEpoch) setScreenDataCache(key, page);
            return page;
        };
        const startHead = (key, fetch) => {
            const epoch = listCacheEpoch;
            const cached = !forceRefresh && getScreenDataCache(key);
            return (cached ? Promise.resolve(cached) : Promise.resolve().then(fetch)
                .then(page => cachePage(key, page, epoch)))
                .then(page => ({ ok: true, page }), error => ({ ok: false, error }));
        };
        let firstRepliesPromise = startHead(replyHeadKey, async () => {
            const payload = threadPayload || await threadPromise;
            if (!isCurrent() || threadError || !payload?.post) throw threadError || new DOMException('Aborted', 'AbortError');
            if (payload.list_page?.order === INITIAL_REPLY_ORDER && Array.isArray(payload.list_page.posts)) {
                return normalizePage(payload.list_page, 'posts');
            }
            return normalizePage(await detailGet('replies', { limit: LIST_PER_PAGE, offset: 0, order: INITIAL_REPLY_ORDER }), 'replies');
        });
        let firstRelatedPromise = startHead(relatedHeadKey, async () => normalizePage(
            await detailGet('related', { limit: LIST_PER_PAGE, offset: 0 }), 'posts'));
        const readHead = async (promise) => {
            const outcome = await promise;
            if (!outcome.ok) throw outcome.error;
            return outcome.page;
        };

        // 一覧で保持しているポストがあれば、スレッド取得を待たずに本体を出す。
        let mainPost = threadPayload?.post || null;
        let provisional = false;
        if (!mainPost && threadPromise && !forceRefresh) {
            const heldPost = findCachedPost(normalizedPostId);
            if (heldPost) {
                mainPost = heldPost;
                provisional = true;
            }
        }
        if (!mainPost && threadPromise) {
            threadPayload = await threadPromise;
            if (!isCurrent()) return;
            mainPost = threadPayload?.post || null;
        }
        if (threadError || !mainPost) {
            throw threadError || new Error(t('postdetail.fetch_failed'));
        }

        if (isPlainRepost(mainPost)) {
            window.location.replace(`#post/${mainPost.repost_to}`);
            return;
        }


        // ── 注目ポストを先に出す ───────────────────────
        let ancestorsList = Array.isArray(threadPayload?.ancestors) ? [...threadPayload.ancestors] : [];
        if (ancestorsList.length === 0 && mainPost.reply_to_post) {
            let current = mainPost.reply_to_post;
            while (current) {
                ancestorsList.unshift(current);
                current = current.reply_to_post;
            }
        }
        const hasParent = ancestorsList.length > 0
            || Number(mainPost.reply_id ?? mainPost.reply_to) > 0;
        const mainPostEl = await renderPost(mainPost, mainPost.author, {
            userCache: getAllUsersCache(),
            isDirectReply: hasParent,
            detailTimestamp: true,
            fullArticle: true,
        });
        if (!isCurrent()) return;
        if (mainPostEl) {
            mainPostEl.classList.add('post-detail-main');
            staging.appendChild(mainPostEl);
        }
        clearSpinnerTimer();
        contentDiv.classList.toggle('has-ancestors', hasParent);
        contentDiv.replaceChildren(staging);
        swapped = true;
        if (mainPostEl) finalizePostSizes(mainPostEl);
        scrollMainPostToTop(mainPostEl);
        context?.present?.();

        // ── 親ポストツリーは後から差し込む ──────────────
        const renderAncestors = async (list) => {
            if (!Array.isArray(list) || list.length === 0) return null;
            const container = document.createElement('div');
            container.className = 'parent-posts-tree';
            await ensureMentionedUsersCached(list.map((ancestorPost) => ancestorPost?.content));
            const ancestorEls = await Promise.all(list.map((ancestorPost, i) => renderPost(
                ancestorPost,
                ancestorPost.author || ancestorPost.user || null,
                {
                    mentionsCached: true,
                    userCache: getAllUsersCache(),
                    // 直前のポストが返信先なら、線でつながりが分かるのでラベルは出さない。
                    isDirectReply: i > 0,
                },
            )));
            ancestorEls.forEach((ancestorEl, i) => {
                if (!ancestorEl) return;
                ancestorEl.classList.add('thread-line-down');
                if (i > 0) ancestorEl.classList.add('thread-line-up');
                const itemContainer = document.createElement('div');
                itemContainer.className = 'parent-post-container';
                itemContainer.appendChild(ancestorEl);
                container.appendChild(itemContainer);
            });
            finalizePostSizes(container);
            return container;
        };

        // 保持データで先に出した場合は、スレッド取得の完了を待ってから親を差し込む。
        // 本体は保持データのまま使い、以降の更新は Realtime の購読に任せる。
        if (provisional) {
            const realPayload = await threadPromise;
            if (!isCurrent()) return;
            if (threadError || !realPayload?.post) {
                throw threadError || new Error(t('postdetail.fetch_failed'));
            }
            threadPayload = realPayload;
            ancestorsList = Array.isArray(realPayload.ancestors) ? [...realPayload.ancestors] : [];
        }
        void (async () => {
            if (ancestorsList.length > 0 && mainPostEl) {
                const ancestorsContainerEl = await renderAncestors(ancestorsList);
                if (!isCurrent()) return;
                if (ancestorsContainerEl) {
                    // 親を差し込んでも注目ポストの画面位置が跳ねないよう、
                    // 増えた高さの分だけスクロールを進める。
                    const mainTopBefore = getLayoutTop(mainPostEl);
                    staging.insertBefore(ancestorsContainerEl, mainPostEl);
                    finalizePostSizes(ancestorsContainerEl);
                    mainPostEl.classList.add('thread-line-up');
                    mainPostEl.querySelector(':scope > .post-main > .replying-to')?.remove();
                    const mainTopAfter = getLayoutTop(mainPostEl);
                    const delta = mainTopAfter - mainTopBefore;
                    if (Math.abs(delta) > 0.5) {
                        scrollWindowTo(Math.max(0, window.scrollY + delta));
                    }
                    if (!hasSavedScroll) claimInitialScrollPosition(detailRouteKey);
                }
            }
        })().catch(error => { if (isCurrent()) console.warn(error); });

        // ── 返信の並び替えメニュー（関連／最新／好評） ─────────────────────
        const tabBar = document.createElement('div');
        tabBar.className = 'post-detail-tab-bar';
        const MODE_DEFS = [
            { key: 'related', label: t('postdetail.tab_related') },
            { key: 'latest', label: t('postdetail.tab_latest') },
            { key: 'popular', label: t('postdetail.tab_popular') },
        ];
        let activeMode = INITIAL_REPLY_ORDER;
        const modeButton = document.createElement('button');
        modeButton.type = 'button';
        modeButton.className = 'nui-button-secondary post-detail-mode-button';
        modeButton.setAttribute('aria-haspopup', 'menu');
        modeButton.setAttribute('aria-expanded', 'false');
        const modeButtonLabel = document.createElement('span');
        modeButtonLabel.textContent = MODE_DEFS[0].label;
        const modeButtonIcon = document.createElement('span');
        modeButtonIcon.className = 'post-detail-mode-button-icon';
        modeButtonIcon.setAttribute('aria-hidden', 'true');
        modeButtonIcon.innerHTML = ICONS.chevron_down;
        modeButton.appendChild(modeButtonLabel);
        modeButton.appendChild(modeButtonIcon);
        let modeMenu = null;
        const closeModeMenu = () => {
            modeMenu?.remove();
            modeMenu = null;
            modeButton.setAttribute('aria-expanded', 'false');
        };
        const openModeMenu = () => {
            closeModeMenu();
            modeMenu = document.createElement('div');
            modeMenu.className = 'group-timeline-mode-menu post-detail-mode-menu';
            modeMenu.setAttribute('role', 'menu');
            modeMenu.innerHTML = MODE_DEFS.map((def) => `<button type="button" role="menuitem" class="${def.key === activeMode ? 'active' : ''}" data-mode="${def.key}"><span class="menu-item-label">${def.label}</span></button>`).join('');
            document.body.appendChild(modeMenu);
            positionElementRelativeToAnchor(modeMenu, modeButton, { placement: 'bottom-start', gap: 6 });
            modeButton.setAttribute('aria-expanded', 'true');
            modeMenu.querySelectorAll('[data-mode]').forEach((item) => item.addEventListener('click', () => {
                const nextMode = item.dataset.mode;
                closeModeMenu();
                if (nextMode !== activeMode) {
                    void switchMode(nextMode);
                }
            }));
            setTimeout(() => document.addEventListener('click', closeModeMenu, { once: true }), 0);
        };
        modeButton.addEventListener('click', () => {
            if (modeMenu) closeModeMenu();
            else openModeMenu();
        });
        onScreenCleanup(closeModeMenu);
        const quotesButton = document.createElement('button');
        quotesButton.type = 'button';
        quotesButton.className = 'nui-button-secondary post-detail-quotes-button';
        quotesButton.textContent = t('postdetail.show_quotes');
        quotesButton.addEventListener('click', () => {
            window.location.hash = `#post/${normalizedPostId}/activity/quotes`;
        });
        tabBar.appendChild(modeButton);
        tabBar.appendChild(quotesButton);
        staging.appendChild(tabBar);

        // ヘッダーは、並び替えが意味を持つ返信数があり、引用があるときだけ出す。
        // 引用数が分かるまでは引用ボタンとヘッダー行を出さない。
        let detailReplyCount = Number(mainPost?.reply_count);
        if (!Number.isFinite(detailReplyCount) || detailReplyCount < 0) detailReplyCount = 0;
        let detailQuoteCount = null;
        let quoteCountPending = true;
        const updateTabBarVisibility = () => {
            const showModeButton = detailReplyCount > 1;
            const showQuotesButton = !quoteCountPending && (detailQuoteCount === null || detailQuoteCount > 0);
            modeButton.classList.toggle('hidden', !showModeButton);
            quotesButton.classList.toggle('hidden', !showQuotesButton);
            tabBar.classList.toggle('hidden', !showModeButton && !showQuotesButton);
        };
        const syncTabBarReplyCount = () => {
            if (!listState.repliesHasMore) {
                detailReplyCount = listState.replyIds.size;
            } else if (listState.replyIds.size > detailReplyCount) {
                detailReplyCount = listState.replyIds.size;
            }
            updateTabBarVisibility();
        };
        updateTabBarVisibility();
        const applyActivitySummary = (summary) => {
            const quotes = Number(summary?.counts?.quotes);
            if (!Number.isFinite(quotes)) return;
            detailQuoteCount = Math.max(0, quotes);
            updateTabBarVisibility();
        };
        activitySummaryPromise.then((summary) => {
            if (!isCurrent()) return;
            if (summary) {
                setScreenDataCache(activitySummaryCacheKey, summary);
                applyActivitySummary(summary);
            }
            // 取得できなかったときは引用ボタンを出したままにする。
            quoteCountPending = false;
            updateTabBarVisibility();
        });

        // ── 返信ツリーの索引（スレッドの全返信から子孫を引けるようにする） ──
        const threadRepliesById = new Map();
        const threadChildrenByParentId = new Map();
        const branchReplies = [
            ...(Array.isArray(threadPayload?.replies) ? threadPayload.replies : []),
            ...(Array.isArray(threadPayload?.list_page?.posts) ? threadPayload.list_page.posts : []),
        ];
        for (const rawReply of branchReplies) {
            const replyId = Number(rawReply?.id);
            const parentId = Number(rawReply?.reply_id ?? rawReply?.replyTo);
            if (!Number.isInteger(replyId) || replyId <= 0 || !Number.isInteger(parentId)) continue;
            if (threadRepliesById.has(replyId)) continue;
            const normalizedReply = {
                ...rawReply,
                id: replyId,
                reply_id: parentId,
                author: rawReply.author || rawReply.user || null,
            };
            threadRepliesById.set(replyId, normalizedReply);
            if (!threadChildrenByParentId.has(parentId)) {
                threadChildrenByParentId.set(parentId, []);
            }
            threadChildrenByParentId.get(parentId).push(normalizedReply);
        }
        for (const siblings of threadChildrenByParentId.values()) {
            siblings.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        }
        // 描画済みの枝のDOM対応。ライブ差し込みで使う。
        const branchDomByDirectId = new Map();
        const mainPostAuthorId = Number(mainPost?.userId ?? mainPost?.user_id ?? mainPost?.author?.id);
        const replyAuthorId = (reply) => Number(reply?.author?.id ?? reply?.author_id ?? reply?.userId ?? reply?.user_id);

        // 返信への返信は、ポスト主か会話チェーンの参加者によるものだけを枝として集める。
        const collectBranchDescendants = (directReply) => {
            const descendants = [];
            const visited = new Set();
            const walk = (parentId, depth, chainAuthorIds) => {
                for (const child of threadChildrenByParentId.get(Number(parentId)) || []) {
                    if (visited.has(child.id)) continue;
                    const childAuthorId = replyAuthorId(child);
                    const isMainAuthor = Number.isInteger(mainPostAuthorId) && childAuthorId === mainPostAuthorId;
                    const isChainParticipant = Number.isInteger(childAuthorId) && chainAuthorIds.has(childAuthorId);
                    if (!isMainAuthor && !isChainParticipant) continue;
                    visited.add(child.id);
                    descendants.push({ ...child, thread_depth: depth });
                    const nextChainAuthorIds = new Set(chainAuthorIds);
                    if (Number.isInteger(childAuthorId)) {
                        nextChainAuthorIds.add(childAuthorId);
                    }
                    walk(child.id, depth + 1, nextChainAuthorIds);
                }
            };
            const chainAuthorIds = new Set();
            const directAuthorId = replyAuthorId(directReply);
            if (Number.isInteger(directAuthorId)) {
                chainAuthorIds.add(directAuthorId);
            }
            walk(directReply?.id, 1, chainAuthorIds);
            return descendants;
        };

        const listContainer = document.createElement('div');
        listContainer.className = 'nui-list post-list';
        staging.appendChild(listContainer);
        const trigger = document.createElement('div');
        trigger.className = 'load-more-trigger nui-help-text';
        staging.appendChild(trigger);

        const freshListState = () => ({
            repliesCursor: null,
            repliesHasMore: true,
            replyIds: new Set(),
            relatedCursor: null,
            relatedOffset: 0,
            relatedUseOffset: false,
            relatedHasMore: true,
            relatedIds: new Set(),
            relatedHeadingShown: false,
            relatedRestarted: false,
            relatedFailed: false,
        });
        let listState = freshListState();
        let isLoadingList = false;
        let listGeneration = 0;
        let listJob = null;
        let listController = new AbortController();

        // 取得済みのページはキャッシュに残し、画面を開き直しても読み直さない。
        const listPageCacheKey = (kind, position) =>
            kind === 'replies'
                ? `${postDetailCacheKey}:list:replies:${activeMode}:${position ?? 'start'}`
                : `${postDetailCacheKey}:list:related:${position}`;
        const clearListPageCaches = () => {
            listCacheEpoch += 1;
            firstRepliesPromise = firstRelatedPromise = null;
            const prefix = `${postDetailCacheKey}:list:`;
            for (const key of [...screenDataCaches.keys()]) {
                if (key.startsWith(prefix)) deleteScreenDataCache(key);
            }
        };

        async function fetchRepliesPage(cursor) {
            const cacheKey = listPageCacheKey('replies', cursor);
            if (!cursor && activeMode === INITIAL_REPLY_ORDER && firstRepliesPromise) {
                const head = firstRepliesPromise;
                try { return await readHead(head); }
                catch (error) { if (firstRepliesPromise === head) firstRepliesPromise = null; throw error; }
            }
            const epoch = listCacheEpoch;
            if (!forceRefresh) {
                const cachedPage = getScreenDataCache(cacheKey);
                if (cachedPage) return cachedPage;
            }
            const payload = await detailGet('replies', {
                limit: LIST_PER_PAGE, offset: 0, ...(cursor ? { cursor } : {}), order: activeMode,
            }, listController.signal);
            return cachePage(cacheKey, normalizePage(payload, 'replies'), epoch);
        }

        function restartRelatedPages() {
            firstRelatedPromise = null;
            listCacheEpoch += 1;
            // Preserve displayed rows and their IDs; discard the incompatible chain of cached pages.
            const prefix = listPageCacheKey('related', '');
            for (const key of [...screenDataCaches.keys()]) {
                if (key.startsWith(prefix)) deleteScreenDataCache(key);
            }
            listState.relatedCursor = null;
            listState.relatedOffset = 0;
            listState.relatedUseOffset = false;
        }

        async function fetchRelatedPage() {
            const state = listState;
            const generation = listGeneration;
            const useOffset = listState.relatedUseOffset;
            const position = useOffset
                ? listState.relatedOffset
                : (listState.relatedCursor ?? 'start');
            const cacheKey = listPageCacheKey('related', position);
            if (position === 'start' && firstRelatedPromise) return readHead(firstRelatedPromise);
            const epoch = listCacheEpoch;
            if (!forceRefresh) {
                const cachedPage = getScreenDataCache(cacheKey);
                if (cachedPage) return cachedPage;
            }
            let payload;
            try {
                payload = await detailGet('related', {
                    limit: LIST_PER_PAGE,
                    ...(useOffset ? { offset: state.relatedOffset }
                        : (state.relatedCursor ? { cursor: state.relatedCursor } : { offset: 0 })),
                }, listController.signal);
            } catch (error) {
                if (!isCurrent() || generation !== listGeneration || state !== listState || useOffset || !state.relatedCursor
                    || state.relatedRestarted || error?.status !== 400 || error?.data?.code !== 'INVALID_RELATED_CURSOR') throw error;
                state.relatedRestarted = true;
                restartRelatedPages();
                return fetchRelatedPage();
            }
            return cachePage(cacheKey, normalizePage(payload, 'posts'), epoch);
        }

        async function renderListPost(post, isReply, mentionsCached = false) {
            return renderPost(post, post.author || post.user || null, {
                mentionsCached,
                userCache: getAllUsersCache(),
                clampHeight: true,
                ...(isReply ? { isDirectReply: true } : {}),
            });
        }

        async function renderThreadReplyNode(reply, prevDisplayedId = null) {
            const replyDepth = Math.max(0, Number(reply.thread_depth) || 0);
            const postForRender = { ...reply };
            if (replyDepth > 0) {
                const parentReply = threadRepliesById.get(reply.reply_id);
                if (!postForRender.reply_to_post && parentReply) {
                    postForRender.reply_to_post = {
                        ...parentReply,
                        author: parentReply.author || parentReply.user || null,
                    };
                }
                if (!postForRender.reply_to_post && reply.reply_to_user_id) {
                    postForRender.reply_to_post = {
                        author: { id: reply.reply_to_user_id, name: reply.reply_to_user_name },
                    };
                }
            }
            const postEl = await renderPost(postForRender, postForRender.author || null, {
                userCache: getAllUsersCache(),
                clampHeight: true,
                // 直前のポストが返信先なら、線でつながりが分かるのでラベルは出さない。
                isDirectReply: replyDepth === 0 || Number(reply.reply_id) === Number(prevDisplayedId),
            });
            if (!postEl) return null;
            if (replyDepth > 0) {
                postEl.classList.add('thread-line-up');
                const nestedWrapper = document.createElement('div');
                nestedWrapper.className = 'thread-nested-reply';
                nestedWrapper.dataset.replyDepth = String(replyDepth);
                nestedWrapper.appendChild(postEl);
                return nestedWrapper;
            }
            return postEl;
        }

        function createBranchFold(collapsedContainer, onOpen) {
            const showMoreBtn = document.createElement('button');
            showMoreBtn.type = 'button';
            showMoreBtn.className = 'thread-show-more-btn nui-button-secondary';
            showMoreBtn.textContent = t('postdetail.show_more_replies', { count: collapsedContainer.childElementCount });
            showMoreBtn.addEventListener('click', () => {
                collapsedContainer.classList.remove('hidden');
                finalizePostSizes(collapsedContainer);
                showMoreBtn.remove();
                onOpen?.();
            });
            return showMoreBtn;
        }

        // 枝の中の線を引き直す。直接返信から最後の子孫まで、アバター間を縦線でつなぐ。
        function refreshBranchLines(branch, directId) {
            const directEl = listContainer.querySelector(`.post[data-post-id="${directId}"]`);
            const nodes = branch.nodes || [];
            directEl?.classList.toggle('thread-line-down', nodes.length > 0);
            nodes.forEach((node, index) => {
                const postEl = node.firstElementChild || node;
                postEl.classList.toggle('thread-line-down', index < nodes.length - 1 || Boolean(branch.showMoreBtn));
            });
            branch.showMoreBtn?.classList.toggle('thread-line-through', nodes.length > 0);
        }

        // 枝の要素は組み立てだけを行い、差し込みと計測は呼び出し側でまとめる。
        async function buildReplyBranch(directReply, generation) {
            const branch = { firstNode: null, showMoreBtn: null, collapsedContainer: null, nodes: [], generation };
            if (generation === listGeneration) {
                branchDomByDirectId.set(Number(directReply?.id), branch);
            }
            const descendants = collectBranchDescendants(directReply);
            if (descendants.length === 0) return { branch, elements: [] };
            const nodes = await Promise.all(descendants.map((descendant, i) => renderThreadReplyNode(
                descendant,
                i === 0 ? directReply.id : descendants[i - 1].id,
            )));
            const elements = [];
            if (nodes[0]) {
                branch.firstNode = nodes[0];
                branch.nodes.push(nodes[0]);
                elements.push(nodes[0]);
            }
            if (descendants.length === 1) return { branch, elements };
            const collapsedContainer = document.createElement('div');
            collapsedContainer.className = 'thread-collapsed-replies hidden';
            for (const node of nodes.slice(1)) {
                if (!node) continue;
                collapsedContainer.appendChild(node);
                branch.nodes.push(node);
            }
            branch.collapsedContainer = collapsedContainer;
            branch.showMoreBtn = createBranchFold(collapsedContainer, () => {
                branch.showMoreBtn = null;
                refreshBranchLines(branch, Number(directReply.id));
            });
            elements.push(branch.showMoreBtn, collapsedContainer);
            return { branch, elements };
        }

        function updateTriggerText() {
            if (listState.relatedFailed) {
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.className = 'nui-button-secondary';
                retry.textContent = t('common.retry');
                retry.onclick = () => {
                    if (isLoadingList) return;
                    restartRelatedPages();
                    listState.relatedFailed = false;
                    listState.relatedHasMore = true;
                    void loadMoreList();
                };
                trigger.replaceChildren(t('pagination.post_load_failed') + ' ', retry);
            } else if (listState.repliesHasMore || listState.relatedHasMore) {
                trigger.textContent = '';
            } else if (listState.replyIds.size === 0 && listState.relatedIds.size === 0) {
                trigger.textContent = t('pagination.empty_replies');
            } else if (listState.relatedIds.size > 0) {
                trigger.textContent = t('postdetail.all_related_loaded');
            } else if (listState.replyIds.size > 0) {
                trigger.textContent = t('postdetail.all_replies_loaded');
            } else {
                trigger.textContent = '';
            }
        }

        function loadMoreList() {
            if (listJob?.generation === listGeneration) return listJob.promise;
            if (!isCurrent() || (!listState.repliesHasMore && !listState.relatedHasMore)) return Promise.resolve();
            const job = { generation: listGeneration };
            listJob = job;
            job.promise = loadMoreListOnce().finally(() => { if (listJob === job) listJob = null; });
            return job.promise;
        }

        async function loadMoreListOnce() {
            if (!isCurrent() || isLoadingList || (!listState.repliesHasMore && !listState.relatedHasMore)) return;
            const generation = listGeneration;
            isLoadingList = true;
            trigger.innerHTML = '<div class="spinner"></div>';
            try {
                if (listState.repliesHasMore) {
                    const { posts, hasMore, nextCursor } = await fetchRepliesPage(listState.repliesCursor);
                    if (!isCurrent() || generation !== listGeneration) return;
                    const freshPosts = [];
                    for (const post of posts) {
                        const id = Number(post?.id);
                        if (Number.isInteger(id) && id > 0) {
                            if (listState.replyIds.has(id)) continue;
                            listState.replyIds.add(id);
                        }
                        freshPosts.push(post);
                    }
                    listState.repliesCursor = nextCursor ?? null;
                    await ensureMentionedUsersCached(freshPosts.map((post) => post?.content));
                    const rendered = await Promise.all(freshPosts.map(async (post) => ({
                        post,
                        el: await renderListPost(post, true, true),
                        built: await buildReplyBranch(post, generation),
                    })));
                    if (!isCurrent() || generation !== listGeneration) return;
                    const fragment = document.createDocumentFragment();
                    const inserted = [];
                    for (const { el, built } of rendered) {
                        if (el) {
                            fragment.appendChild(el);
                            inserted.push(el);
                        }
                        for (const element of built.elements) {
                            fragment.appendChild(element);
                            inserted.push(element);
                        }
                    }
                    listContainer.appendChild(fragment);
                    finalizePostSizes(inserted);
                    for (const { post, built } of rendered) {
                        if (built.elements.length > 0) refreshBranchLines(built.branch, Number(post.id));
                    }
                    listState.repliesHasMore = hasMore && posts.length > 0;
                } else {
                    const { posts, hasMore, nextCursor } = await fetchRelatedPage();
                    if (!isCurrent() || generation !== listGeneration) return;
                    const freshPosts = [];
                    for (const post of posts) {
                        const id = Number(post?.id);
                        if (Number.isInteger(id) && id > 0) {
                            if (listState.relatedIds.has(id) || listState.replyIds.has(id)) continue;
                            listState.relatedIds.add(id);
                        }
                        freshPosts.push(post);
                    }
                    // 続きのカーソルが返らない古い応答では、取得済みの件数を
                    // 位置として使い、次からは位置指定で取りに行く。
                    if (!listState.relatedUseOffset && hasMore && !nextCursor) {
                        listState.relatedUseOffset = true;
                    }
                    listState.relatedCursor = nextCursor ?? null;
                    listState.relatedOffset += posts.length;
                    await ensureMentionedUsersCached(freshPosts.map((post) => post?.content));
                    const elements = (await Promise.all(
                        freshPosts.map((post) => renderListPost(post, false, true)),
                    )).filter(Boolean);
                    if (!isCurrent() || generation !== listGeneration) return;
                    const fragment = document.createDocumentFragment();
                    if (elements.length > 0 && !listState.relatedHeadingShown) {
                        const heading = document.createElement('h3');
                        heading.className = 'post-detail-related-heading';
                        heading.textContent = t('postdetail.related_heading');
                        fragment.appendChild(heading);
                        listState.relatedHeadingShown = true;
                    }
                    for (const el of elements) fragment.appendChild(el);
                    listContainer.appendChild(fragment);
                    finalizePostSizes(elements);
                    listState.relatedHasMore = hasMore && posts.length > 0;
                }
            } catch (_) {
                if (!isCurrent() || generation !== listGeneration) return;
                if (listState.repliesHasMore) listState.repliesHasMore = false;
                else {
                    listState.relatedHasMore = false;
                    listState.relatedFailed = true;
                }
            } finally {
                if (generation === listGeneration) isLoadingList = false;
            }
            if (!isCurrent() || generation !== listGeneration) return;
            updateTriggerText();
            syncTabBarReplyCount();
            if (swapped && (listState.repliesHasMore || listState.relatedHasMore)) {
                requestAnimationFrame(() => {
                    if (!isCurrent() || generation !== listGeneration || isLoadingList) return;
                    const rect = trigger.getBoundingClientRect();
                    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
                    if (rect.top <= vh + 300 && rect.bottom >= -300) {
                        void loadMoreList();
                    }
                });
            }
        }

        async function switchMode(nextMode) {
            activeMode = nextMode;
            modeButtonLabel.textContent = MODE_DEFS.find((def) => def.key === nextMode)?.label || '';
            listGeneration += 1;
            listController.abort();
            listController = new AbortController();
            isLoadingList = false;
            listState = freshListState();
            branchDomByDirectId.clear();
            listContainer.innerHTML = '';
            trigger.innerHTML = '';
            await loadMoreList();
        }

        const listObserver = createViewportObserver(
            (entries) => {
                if (swapped && entries[0].isIntersecting) {
                    void loadMoreList();
                }
            },
            { rootMargin: '300px' },
        );
        listObserver.observe(trigger);
        onScreenCleanup(() => {
            listGeneration += 1;
            listController.abort();
            listObserver.disconnect();
        });

        // 返信と関連ポストは表示を止めずに後から読み込む。
        // 復元位置がある場合は、届く分まで続けて読み込む。
        void (async () => {
            await loadMoreList();
            while (
                isCurrent()
                && hasSavedScroll
                && (listState.repliesHasMore || listState.relatedHasMore)
                && document.documentElement.scrollHeight < restoreTargetY + window.innerHeight
            ) {
                await loadMoreList();
            }
        })();

        // ── 返信のライブ反映 ─────────────────────────
        // 親ポストを見ている接続にだけ届く post_reply を受けて、返信を一覧へ差し込む。
        const liveReplyInFlight = new Set();
        let liveReplyQueue = Promise.resolve();

        // 差し込みで見ている位置が動かないよう、差し込んだ要素が画面より上に
        // あるときだけ増えた高さの分をスクロールへ足す。
        function insertNodeKeepingScroll(node, insert) {
            const heightBefore = document.documentElement.scrollHeight;
            const scrollYBefore = window.scrollY;
            insert();
            finalizePostSizes(node);
            if (scrollYBefore <= 0) return;
            const addedHeight = document.documentElement.scrollHeight - heightBefore;
            if (addedHeight > 0 && node.getBoundingClientRect().top < 0) {
                window.scrollBy(0, addedHeight);
            }
        }

        // 対象の返信から直接の返信までの経路（直接の返信が先頭）。辿れなければ null。
        function branchPathOf(reply) {
            const path = [reply];
            const seen = new Set([Number(reply?.id)]);
            let current = reply;
            while (Number(current?.reply_id) !== normalizedPostId) {
                const parent = threadRepliesById.get(Number(current?.reply_id));
                if (!parent || seen.has(Number(parent.id))) return null;
                seen.add(Number(parent.id));
                path.unshift(parent);
                current = parent;
            }
            return path;
        }

        // 枝に出せるのはポスト主か会話チェーンの参加者の返信だけ。通常描画と同じ条件。
        function isEligibleBranchPath(path) {
            const chainAuthorIds = new Set();
            const directAuthorId = replyAuthorId(path[0]);
            if (Number.isInteger(directAuthorId)) chainAuthorIds.add(directAuthorId);
            for (let i = 1; i < path.length; i += 1) {
                const authorId = replyAuthorId(path[i]);
                const isMainAuthor = Number.isInteger(mainPostAuthorId) && authorId === mainPostAuthorId;
                if (!isMainAuthor && !chainAuthorIds.has(authorId)) return false;
                if (Number.isInteger(authorId)) chainAuthorIds.add(authorId);
            }
            return true;
        }

        async function insertLiveDirectReply(reply, generation) {
            const el = await renderListPost(reply, true);
            if (!el || generation !== listGeneration) return;
            el.classList.add('post-realtime-enter');
            listState.replyIds.add(reply.id);
            if (activeMode === 'latest') {
                insertNodeKeepingScroll(el, () => listContainer.prepend(el));
            } else {
                // 関連・好評は順位を付け直せないため、表示済みの返信の末尾へ足す。
                insertNodeKeepingScroll(el, () => {
                    const heading = listContainer.querySelector('.post-detail-related-heading');
                    if (heading) heading.before(el);
                    else listContainer.appendChild(el);
                });
            }
            detailReplyCount += 1;
            const built = await buildReplyBranch(reply, generation);
            if (generation === listGeneration) {
                for (const element of built.elements) listContainer.appendChild(element);
                finalizePostSizes(built.elements);
                if (built.elements.length > 0) refreshBranchLines(built.branch, Number(reply.id));
            }
            clearListPageCaches();
        }

        async function insertLiveDescendant(reply, generation) {
            const path = branchPathOf(reply);
            if (!path || path.length < 2 || !isEligibleBranchPath(path)) return;
            const directId = Number(path[0].id);
            const directEl = listContainer.querySelector(`.post[data-post-id="${directId}"]`);
            if (!directEl) return;
            let branch = branchDomByDirectId.get(directId);
            if (!branch || branch.generation !== listGeneration) {
                branch = { firstNode: null, showMoreBtn: null, collapsedContainer: null, nodes: [], generation: listGeneration };
                branchDomByDirectId.set(directId, branch);
            }
            if (!Array.isArray(branch.nodes)) branch.nodes = branch.firstNode ? [branch.firstNode] : [];
            const prevNode = branch.nodes[branch.nodes.length - 1];
            const prevDisplayedId = prevNode
                ? Number(prevNode.firstElementChild?.dataset.postId)
                : directId;
            const node = await renderThreadReplyNode({ ...reply, thread_depth: path.length - 1 }, prevDisplayedId);
            if (!node || generation !== listGeneration) return;
            node.classList.add('post-realtime-enter');
            if (!branch.firstNode) {
                insertNodeKeepingScroll(node, () => directEl.after(node));
                branch.firstNode = node;
                branch.nodes.push(node);
                refreshBranchLines(branch, directId);
                return;
            }
            if (!branch.collapsedContainer) {
                const collapsedContainer = document.createElement('div');
                collapsedContainer.className = 'thread-collapsed-replies hidden';
                collapsedContainer.appendChild(node);
                branch.collapsedContainer = collapsedContainer;
                branch.nodes.push(node);
                branch.showMoreBtn = createBranchFold(collapsedContainer, () => {
                    branch.showMoreBtn = null;
                    refreshBranchLines(branch, directId);
                });
                insertNodeKeepingScroll(branch.showMoreBtn, () => branch.firstNode.after(branch.showMoreBtn));
                branch.showMoreBtn.after(collapsedContainer);
                finalizePostSizes(collapsedContainer);
                refreshBranchLines(branch, directId);
                return;
            }
            branch.collapsedContainer.appendChild(node);
            branch.nodes.push(node);
            finalizePostSizes(node);
            if (branch.showMoreBtn) {
                branch.showMoreBtn.textContent = t('postdetail.show_more_replies', { count: branch.collapsedContainer.childElementCount });
            }
            refreshBranchLines(branch, directId);
        }

        async function insertLiveReply(event) {
            const parentId = Number(event?.post_id);
            const replyId = Number(event?.reply_id);
            const authorId = Number(event?.author_id);
            if (!Number.isInteger(parentId) || parentId <= 0) return;
            if (!Number.isInteger(replyId) || replyId <= 0) return;
            if (liveReplyInFlight.has(replyId)) return;
            if (threadRepliesById.has(replyId) || listState.replyIds.has(replyId)) return;
            if (listContainer.querySelector(`.post[data-post-id="${replyId}"]`)) return;
            // 自分の返信は投稿時の反映に任せ、ブロック中の相手の返信は出さない。
            if (isUserId(authorId)) {
                const viewer = getCurrentUser();
                if (Number(viewer?.id) === authorId) return;
                const blockedIds = Array.isArray(viewer?.block) ? viewer.block.map(Number) : [];
                if (blockedIds.includes(authorId)) return;
            }
            const isDirect = parentId === normalizedPostId;
            if (!isDirect && !threadRepliesById.has(parentId) && !listState.replyIds.has(parentId)) return;
            liveReplyInFlight.add(replyId);
            try {
                let fresh = null;
                try {
                    const data = await globalThis.NyaitterClientInstance.posts.get(String(replyId));
                    fresh = data?.post || data;
                } catch (_) {
                    return;
                }
                if (!fresh || Number(fresh.id) !== replyId) return;
                const freshParentId = Number(fresh.reply_id ?? fresh.replyTo ?? fresh.reply_to);
                if (Number.isInteger(freshParentId) && freshParentId > 0 && freshParentId !== parentId) return;
                const generation = listGeneration;
                const normalized = {
                    ...fresh,
                    id: replyId,
                    reply_id: parentId,
                    author: fresh.author || fresh.user || null,
                };
                // 索引へ先に足す。後から描かれる枝や、続く子孫の差し込みで辿れるようにする。
                threadRepliesById.set(replyId, normalized);
                if (!threadChildrenByParentId.has(parentId)) threadChildrenByParentId.set(parentId, []);
                const siblings = threadChildrenByParentId.get(parentId);
                siblings.push(normalized);
                siblings.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
                const cachedPayload = getScreenDataCache(postDetailCacheKey);
                if (cachedPayload && Array.isArray(cachedPayload.replies)
                    && !cachedPayload.replies.some((entry) => Number(entry?.id) === replyId)) {
                    cachedPayload.replies.push(fresh);
                    setScreenDataCache(postDetailCacheKey, cachedPayload);
                }
                if (isDirect) {
                    await insertLiveDirectReply(normalized, generation);
                } else {
                    await insertLiveDescendant(normalized, generation);
                }
                updateTriggerText();
                syncTabBarReplyCount();
            } finally {
                liveReplyInFlight.delete(replyId);
            }
        }

        const handleLiveReplyEvent = (event) => {
            liveReplyQueue = liveReplyQueue.then(() => insertLiveReply(event)).catch(() => {});
        };
        if (!isCurrent()) return;
        activePostReplyHandler = handleLiveReplyEvent;
        onScreenCleanup(() => {
            if (activePostReplyHandler === handleLiveReplyEvent) activePostReplyHandler = null;
        });

        // ── 詳細画面の返信コンポーザー ─────────────────
        // 初期状態は簡略表示で、押すと投稿フォームと同じコンポーザーへ広がる。
        const currentUser = getCurrentUser();
        if (currentUser) {
            const mainAuthor = mainPost.author || mainPost.user || null;
            const detailReplyTo = {
                id: normalizedPostId,
                name: mainAuthor?.name || '',
                isPrivate: Boolean(mainPost.private || mainPost.lock || mainAuthor?.settings?.lock),
            };

            const collapsedBar = document.createElement('button');
            collapsedBar.type = 'button';
            collapsedBar.className = 'post-detail-reply-collapsed';
            const collapsedIcon = document.createElement('img');
            setUserAvatarSource(collapsedIcon, currentUser);
            collapsedIcon.className = 'user-icon nui-avatar';
            collapsedIcon.alt = '';
            const collapsedLabel = document.createElement('span');
            collapsedLabel.textContent = t('postdetail.reply_prompt');
            collapsedBar.appendChild(collapsedIcon);
            collapsedBar.appendChild(collapsedLabel);

            const replyContainer = document.createElement('div');
            replyContainer.className = 'post-form-container-detail hidden';
            replyContainer.innerHTML = createPostFormHTML(false);
            const replyWrap = document.createElement('div');
            replyWrap.className = 'post-detail-reply-wrap';
            replyWrap.appendChild(collapsedBar);
            replyWrap.appendChild(replyContainer);
            tabBar.before(replyWrap);
            setReplyingTo(detailReplyTo);

            // 簡略表示の文言は、畳んだ時点の下書きを出す。未入力なら定型文に戻す。
            const updateCollapsedLabel = () => {
                const editor = replyContainer.querySelector('#post-content');
                const draft = editor ? getMarkdownEditorValue(editor).trim() : '';
                collapsedLabel.textContent = draft || t('postdetail.reply_prompt');
            };

            // 簡略表示とコンポーザーは同じ枠の中で高さと透明度を変えて行き来し、
            // 別の要素へ差し替わる見え方にしない。
            let composerExpanded = false;
            let morphFinish = null;
            let morphTimer = null;
            const settleMorph = () => {
                if (morphTimer) {
                    clearTimeout(morphTimer);
                    morphTimer = null;
                }
                if (!morphFinish) return;
                const finish = morphFinish;
                morphFinish = null;
                finish();
            };
            const beginMorph = (fromHeight, toHeight, applyTargets, finish) => {
                settleMorph();
                replyWrap.classList.add('is-morphing');
                replyWrap.style.height = `${fromHeight}px`;
                morphFinish = () => {
                    replyWrap.classList.remove('is-morphing');
                    replyWrap.style.height = '';
                    finish();
                };
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        replyWrap.style.height = `${toHeight}px`;
                        applyTargets();
                    });
                });
                morphTimer = setTimeout(settleMorph, 380);
            };
            const barFullHeight = () => collapsedBar.offsetHeight
                + (parseFloat(getComputedStyle(collapsedBar).marginTop) || 0);
            const expandComposer = () => {
                if (composerExpanded) return;
                composerExpanded = true;
                const fromHeight = barFullHeight();
                replyContainer.style.opacity = '0';
                replyContainer.classList.remove('hidden');
                const editor = replyContainer.querySelector('#post-content');
                if (editor) {
                    autoResizeMarkdownEditor(editor);
                    editor.focus();
                }
                // ツール列の段分けを確定させてから高さを測る。
                updatePostToolsOverflow(replyContainer);
                const toHeight = replyContainer.offsetHeight;
                collapsedBar.classList.add('post-detail-reply-morph-out');
                beginMorph(fromHeight, toHeight, () => {
                    collapsedBar.style.opacity = '0';
                    replyContainer.style.opacity = '1';
                }, () => {
                    collapsedBar.classList.add('hidden');
                    collapsedBar.classList.remove('post-detail-reply-morph-out');
                    collapsedBar.style.opacity = '';
                    replyContainer.style.opacity = '';
                });
            };
            const collapseComposer = () => {
                // 送信中のフォーカス外れで先に畳まれている場合も、文言は現在の内容へ合わせる。
                updateCollapsedLabel();
                if (!composerExpanded) return;
                composerExpanded = false;
                const fromHeight = replyContainer.offsetHeight;
                collapsedBar.classList.remove('hidden');
                collapsedBar.classList.add('post-detail-reply-morph-out');
                collapsedBar.style.opacity = '0';
                const toHeight = barFullHeight();
                beginMorph(fromHeight, toHeight, () => {
                    collapsedBar.style.opacity = '1';
                    replyContainer.style.opacity = '0';
                }, () => {
                    replyContainer.classList.add('hidden');
                    collapsedBar.classList.remove('post-detail-reply-morph-out');
                    collapsedBar.style.opacity = '';
                    replyContainer.style.opacity = '';
                });
            };
            collapsedBar.addEventListener('click', expandComposer);
            // フォーカスがコンポーザーの外へ出たら簡略表示へ戻す。入力中のテキストはフォームに残る。
            // モーダル表示中と、ファイル選択などでウィンドウ自体がフォーカスを失った場合は畳まない。
            replyContainer.addEventListener('focusout', () => {
                setTimeout(() => {
                    if (!composerExpanded || !document.hasFocus()) return;
                    const active = document.activeElement;
                    if (active && (replyContainer.contains(active) || active.closest?.('.modal-overlay'))) return;
                    collapseComposer();
                }, 0);
            });

            let pendingReplyText = '';
            let pendingReplyScheduled = false;
            const insertedReplyIds = new Set();
            const insertSubmittedReply = async () => {
                // 投稿はキューで非同期に作成されるため、実体化した返信を最新タブの先頭へ差し込む。
                for (let attempt = 0; attempt < 6; attempt++) {
                    if (attempt > 0) {
                        await new Promise((resolve) => setTimeout(resolve, 800));
                    }
                    let payload = null;
                    try {
                        payload = await globalThis.NyaitterClientInstance.posts.getThread(normalizedPostId);
                    } catch (_) {
                        continue;
                    }
                    const freshRaw = (Array.isArray(payload?.replies) ? payload.replies : []).find((reply) => {
                        const replyId = Number(reply?.id);
                        const parentId = Number(reply?.reply_id ?? reply?.replyTo);
                        if (!Number.isInteger(replyId) || parentId !== normalizedPostId) return false;
                        if (insertedReplyIds.has(replyId)) return false;
                        if (activeMode === 'latest' && listState.replyIds.has(replyId)) return false;
                        const authorId = Number(reply?.author?.id ?? reply?.user_id ?? reply?.userid ?? reply?.author_id);
                        return authorId === Number(currentUser.id) && String(reply?.content ?? '') === pendingReplyText;
                    });
                    if (!freshRaw) continue;
                    insertedReplyIds.add(Number(freshRaw.id));
                    if (activeMode !== 'latest') {
                        await switchMode('latest');
                    }
                    if (!listState.replyIds.has(Number(freshRaw.id))) {
                        const normalized = {
                            ...freshRaw,
                            id: Number(freshRaw.id),
                            author: freshRaw.author || freshRaw.user || null,
                        };
                        const node = await renderListPost(normalized, true);
                        if (node) {
                            listContainer.prepend(node);
                            finalizePostSizes(node);
                            listState.replyIds.add(normalized.id);
                        }
                    }
                    const cachedPayload = getScreenDataCache(postDetailCacheKey);
                    if (cachedPayload && Array.isArray(cachedPayload.replies)) {
                        cachedPayload.replies.push(freshRaw);
                        setScreenDataCache(postDetailCacheKey, cachedPayload);
                    }
                    const countSpan = mainPostEl?.querySelector('.reply-button')?.closest('.post-action')?.querySelector('.post-action-count');
                    const freshReplyCount = Number(payload?.post?.reply_count ?? payload?.post?.replyCount);
                    if (countSpan && Number.isFinite(freshReplyCount) && freshReplyCount >= 0) {
                        setActionCountAnimated(countSpan, Math.trunc(freshReplyCount));
                    }
                    updateTriggerText();
                    syncTabBarReplyCount();
                    return;
                }
                deleteScreenDataCache(postDetailCacheKey);
            };

            // 送信のたびに返信先をこのポストへ戻す（間にモーダルを挟んでもずれないように）。
            replyContainer.querySelector('#post-submit-button')?.addEventListener('click', () => {
                const editor = replyContainer.querySelector('#post-content');
                pendingReplyText = editor ? getMarkdownEditorValue(editor).trim() : '';
                pendingReplyScheduled = Boolean(replyContainer._scheduledAt);
                setReplyingTo(detailReplyTo);
            });

            attachPostFormListeners(replyContainer, async ({ replyTargetId }) => {
                if (replyTargetId !== normalizedPostId) return;
                // 自分の返信が増えるとページの並びが変わるため、取得済みページは破棄する。
                clearListPageCaches();
                if (!pendingReplyScheduled) {
                    await insertSubmittedReply();
                }
                collapseComposer();
            });

            // 返信時の初期状態を投稿モーダルに揃える（投稿先は固定、返信制御は出さない）。
            setPostingGroup(replyContainer, null, { locked: true });
            replyContainer.querySelector('.post-reply-control-button')?.classList.add('hidden');
            if (detailReplyTo.isPrivate) {
                const lockButton = replyContainer.querySelector('.post-lock-button');
                lockButton?.classList.add('active');
                updatePostLockButton(lockButton);
            }
            const replyInfo = replyContainer.querySelector('#reply-info');
            if (replyInfo) {
                replyInfo.innerHTML = `${t('post.replying_to_label')}<strong>@${escapeHTML(detailReplyTo.name)}</strong>`;
                replyInfo.classList.remove('hidden');
            }
            updatePostToolsOverflow(replyContainer);
            const replyEditor = replyContainer.querySelector('#post-content');
            if (replyEditor) autoResizeMarkdownEditor(replyEditor);

            onScreenCleanup(() => {
                if (Number(getReplyingTo()?.id) === normalizedPostId) {
                    setReplyingTo(null);
                }
            });
        }

        finalizePostSizes(contentDiv);
        const replyContainerEl = contentDiv.querySelector('.post-form-container-detail');
        if (replyContainerEl) {
            updatePostToolsOverflow(replyContainerEl);
            const replyEditorEl = replyContainerEl.querySelector('#post-content');
            if (replyEditorEl) autoResizeMarkdownEditor(replyEditorEl);
        }
        if (!hasSavedScroll) claimInitialScrollPosition(detailRouteKey);


    } catch (e) {
        if (!isCurrent()) return;
        console.error('ポスト詳細表示エラー:', e);
        // 注目ポストが出た後の失敗で、表示済みの画面を消さない。
        if (!swapped) {
            contentDiv.innerHTML = `<p class="error-message nui-empty-text">${t('pagination.post_load_failed')}</p>`;
            context?.present?.();
        }
    } finally {
        clearSpinnerTimer();
        if (isCurrent()) showLoading(false);
    }
}
