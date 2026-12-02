import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';

import { getAllUsersCache, getCurrentUser } from '../state.js';
import {
    getPostDetailCacheKey,
    getScreenDataCache,
    setScreenDataCache,
    deleteScreenDataCache,
    updateCachedPost,
} from '../modules/cache.js';
import { renderPost, finalizePostSizes } from '../modules/posts.js';
import { getScrollRouteKey, getSavedScrollPositions, scrollWindowTo } from '../modules/scroll.js';
import { createViewportObserver } from '../utils/viewport.js';
import { showLoading, showAppAlert, showToast, escapeHTML } from '../utils/helpers.js';
import { showScreenCompat } from '../screenManager.js';

export async function showPostDetail(postId, options = {}, maybeShowScreenFn = null) {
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
            <button class="header-back-btn" data-action="history-back">${ICONS.back}</button>
            <h2 id="page-title">${t('composer.submit')}</h2>
        </div>`;

    showScreenCompat('post-detail-screen', showScreenFn);

    const contentDiv = DOM.postDetailContent;
    contentDiv.innerHTML = '<div class="spinner"></div>';

    try {
        let threadPayload = forceRefresh ? null : getScreenDataCache(postDetailCacheKey);
        let threadError = null;
        if (!threadPayload) {
            try {
                threadPayload = await globalThis.NyaitterClientInstance.posts.getThread(normalizedPostId);
            } catch (error) {
                threadError = error;
            }
            if (!threadError && threadPayload) {
                setScreenDataCache(postDetailCacheKey, threadPayload);
            }
        }
        const mainPost = threadPayload?.post || null;
        const allRepliesRaw = Array.isArray(threadPayload?.replies)
            ? threadPayload.replies
            : [];
        if (threadError || !mainPost) {
            throw threadError || new Error(t('postdetail.fetch_failed'));
        }

        if (mainPost.repost_to && !mainPost.content) {
            window.location.replace(`#post/${mainPost.repost_to}`);
            return;
        }

        const metricsPromise = Promise.resolve();
        contentDiv.innerHTML = '';

        // ── 祖先の解決とツリー描画 (無条件で表示) ──────────
        let ancestorsList = Array.isArray(threadPayload?.ancestors) ? [...threadPayload.ancestors] : [];
        if (ancestorsList.length === 0 && mainPost.reply_to_post) {
            let current = mainPost.reply_to_post;
            while (current) {
                ancestorsList.unshift(current);
                current = current.reply_to_post;
            }
        }

        let immediateParentEl = null;
        if (ancestorsList.length > 0) {
            const ancestorsContainer = document.createElement('div');
            ancestorsContainer.className = 'parent-posts-tree';

            for (let i = 0; i < ancestorsList.length; i++) {
                const ancestorPost = ancestorsList[i];
                const author = ancestorPost.author || ancestorPost.user || null;
                const ancestorEl = await renderPost(ancestorPost, author, {
                    userCache: getAllUsersCache(),
                    metricsPromise,
                    isThreadAncestor: true,
                });
                if (ancestorEl) {
                    const itemContainer = document.createElement('div');
                    itemContainer.className = 'parent-post-container';
                    itemContainer.appendChild(ancestorEl);
                    ancestorsContainer.appendChild(itemContainer);

                    // 対象ポストの直前の親を記録
                    if (i === ancestorsList.length - 1) {
                        immediateParentEl = itemContainer;
                    }
                }
            }
            contentDiv.appendChild(ancestorsContainer);
            finalizePostSizes(ancestorsContainer);
        }

        // ── メインポストの描画 ───────────────────────
        const mainPostEl = await renderPost(mainPost, mainPost.author, {
            userCache: getAllUsersCache(),
            metricsPromise,
            isMainPost: true,
        });
        if (mainPostEl) {
            if (ancestorsList.length > 0) {
                mainPostEl.classList.add('main-post-reply-focus');
            }
            contentDiv.appendChild(mainPostEl);
            finalizePostSizes(mainPostEl);
        }

        // ── 返信セクション ─────────────────────────────────────────────
        const repliesHeader = document.createElement('h3');
        repliesHeader.className = 'nui-section-title';
        repliesHeader.textContent = t('dm.reply_button');
        repliesHeader.style.cssText =
            'padding: 1rem; border-top: 1px solid var(--border-color); border-bottom: 1px solid var(--border-color); margin-top: 1rem; margin-bottom: 0; font-size: 1.2rem;';
        contentDiv.appendChild(repliesHeader);

        const rootPostId = normalizedPostId;
        const normalizedReplies = allRepliesRaw
            .map((reply) => {
                const replyId = Number(reply?.id);
                const parentId = Number(reply?.reply_id ?? reply?.replyTo);
                if (!Number.isInteger(replyId) || !Number.isInteger(parentId)) {
                    return null;
                }
                return {
                    ...reply,
                    id: replyId,
                    reply_id: parentId,
                    author: reply.author || reply.user || null,
                };
            })
            .filter(Boolean);

        const repliesByParentId = new Map();
        normalizedReplies.forEach((reply) => {
            const parentId = reply.reply_id;
            if (!repliesByParentId.has(parentId)) {
                repliesByParentId.set(parentId, []);
            }
            repliesByParentId.get(parentId).push(reply);
        });

        for (const replies of repliesByParentId.values()) {
            replies.sort((a, b) => {
                const aTime = new Date(a.created_at).getTime();
                const bTime = new Date(b.created_at).getTime();
                return aTime - bTime;
            });
        }

        const repliesById = new Map(
            normalizedReplies.map((reply) => [reply.id, reply]),
        );
        const mainPostAuthorId = Number(mainPost?.userId ?? mainPost?.user_id ?? mainPost?.author?.id);

        // ── 返信ブランチの構築 ─────────────────
        const visitedReplyIds = new Set();
        const collectDescendants = (parentId, depth, chainAuthorIds, resultList) => {
            const children = repliesByParentId.get(Number(parentId)) || [];
            for (const child of children) {
                if (visitedReplyIds.has(child.id)) continue;

                const childAuthorId = Number(child.author?.id ?? child.author_id ?? child.userId ?? child.user_id);

                // 返信への返信は、返信者がポスト主または会話チェーン参加者の場合にのみ表示
                if (depth >= 1) {
                    const isMainAuthor = Number.isInteger(mainPostAuthorId) && childAuthorId === mainPostAuthorId;
                    const isChainParticipant = Number.isInteger(childAuthorId) && chainAuthorIds.has(childAuthorId);

                    if (!isMainAuthor && !isChainParticipant) {
                        continue;
                    }
                }

                visitedReplyIds.add(child.id);
                resultList.push({ ...child, thread_depth: depth });

                const nextChainAuthorIds = new Set(chainAuthorIds);
                if (Number.isInteger(childAuthorId)) {
                    nextChainAuthorIds.add(childAuthorId);
                }
                collectDescendants(child.id, depth + 1, nextChainAuthorIds, resultList);
            }
        };

        const directChildren = repliesByParentId.get(rootPostId) || [];
        const replyBranches = [];

        for (const directReply of directChildren) {
            if (visitedReplyIds.has(directReply.id)) continue;
            visitedReplyIds.add(directReply.id);

            const directAuthorId = Number(directReply.author?.id ?? directReply.author_id ?? directReply.userId ?? directReply.user_id);
            const branchDescendants = [];
            const chainAuthorIds = new Set();
            if (Number.isInteger(directAuthorId)) {
                chainAuthorIds.add(directAuthorId);
            }

            collectDescendants(directReply.id, 1, chainAuthorIds, branchDescendants);

            replyBranches.push({
                directReply: { ...directReply, thread_depth: 0 },
                descendants: branchDescendants,
            });
        }

        const repliesContainer = document.createElement('div');
        repliesContainer.className = 'nui-list';
        contentDiv.appendChild(repliesContainer);
        const trigger = document.createElement('div');
        trigger.className = 'load-more-trigger nui-help-text';
        contentDiv.appendChild(trigger);

        let pagination = { page: 0, hasMore: replyBranches.length > 0 };
        const BRANCHES_PER_PAGE = 5;
        let isLoadingReplies = false;

        async function createReplyNode(reply) {
            const replyDepth = Math.max(0, Number(reply.thread_depth) || 0);
            const postForRender = { ...reply };

            const authorForRender = reply.author || {
                id: reply.author_id,
                name: reply.author_name,
                scid: reply.author_scid,
                icon_data: reply.author_icon_data,
                admin: reply.author_admin,
                verify: reply.author_verify,
            };

            if (replyDepth > 0) {
                const parentReply = repliesById.get(reply.reply_id);
                if (!postForRender.reply_to_post && parentReply) {
                    postForRender.reply_to_post = {
                        ...parentReply,
                        author: parentReply.author || parentReply.user || null,
                    };
                }
                if (!postForRender.reply_to_post && reply.reply_to_user_id) {
                    postForRender.reply_to_post = {
                        author: {
                            id: reply.reply_to_user_id,
                            name: reply.reply_to_user_name,
                        },
                    };
                }
            }

            const isDirectReply = replyDepth === 0;
            const postEl = await renderPost(postForRender, authorForRender, {
                userCache: getAllUsersCache(),
                isDirectReply,
                metricsPromise,
                clampHeight: true,
            });

            if (!postEl) return null;

            if (replyDepth > 0) {
                const nestedWrapper = document.createElement('div');
                nestedWrapper.className = 'thread-nested-reply';
                // 1段インデントした後はさらに階層が深くなってもインデントしない (1段分固定)
                nestedWrapper.style.setProperty('--reply-indent', '2rem');
                nestedWrapper.dataset.replyDepth = String(replyDepth);
                nestedWrapper.appendChild(postEl);
                return nestedWrapper;
            }
            return postEl;
        }

        // ── 詳細画面の返信フォーム ─────────────────
        const currentUser = getCurrentUser();
        if (currentUser) {
            const replyForm = document.createElement('div');
            replyForm.className = 'post-detail-reply-form';
            replyForm.innerHTML = `
                <textarea class="post-detail-reply-input" rows="2" placeholder="${escapeHTML(t('postdetail.reply_placeholder'))}"></textarea>
                <div class="post-detail-reply-actions">
                    <button type="button" class="nui-button" data-nui="button">${t('dm.reply_button')}</button>
                </div>`;
            repliesHeader.after(replyForm);
            const replyInput = replyForm.querySelector('.post-detail-reply-input');
            const replySubmitButton = replyForm.querySelector('.post-detail-reply-actions button');
            let detailReplySubmitting = false;
            let detailReplyComposing = false;

            const submitDetailReply = async () => {
                if (detailReplySubmitting) return;
                const text = replyInput.value.trim();
                if (!text) return;
                detailReplySubmitting = true;
                replySubmitButton.disabled = true;
                try {
                    await globalThis.NyaitterClientInstance.posts.create({
                        content: text,
                        replyToId: normalizedPostId,
                        attachments: [],
                    });
                    replyInput.value = '';
                    updateCachedPost(normalizedPostId, (p) => {
                        const currentCount = Number(p.reply_count ?? p.replyCount) || 0;
                        p.reply_count = currentCount + 1;
                        p.replyCount = currentCount + 1;
                    });
                    // 投稿はキューで非同期に作成されるため、実体化した返信を先頭へ差し込む。
                    let inserted = false;
                    for (let attempt = 0; attempt < 6 && !inserted; attempt++) {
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
                            if (repliesById.has(replyId)) return false;
                            const authorId = Number(reply?.author?.id ?? reply?.user_id ?? reply?.userid ?? reply?.author_id);
                            return authorId === Number(currentUser.id) && String(reply?.content ?? '') === text;
                        });
                        if (!freshRaw) continue;
                        const normalized = {
                            ...freshRaw,
                            id: Number(freshRaw.id),
                            reply_id: normalizedPostId,
                            author: freshRaw.author || freshRaw.user || null,
                        };
                        repliesById.set(normalized.id, normalized);
                        if (!repliesByParentId.has(normalizedPostId)) {
                            repliesByParentId.set(normalizedPostId, []);
                        }
                        repliesByParentId.get(normalizedPostId).push(normalized);
                        const node = await createReplyNode({ ...normalized, thread_depth: 0 });
                        if (node) {
                            const branchContainer = document.createElement('div');
                            branchContainer.className = 'thread-branch-container';
                            branchContainer.appendChild(node);
                            repliesContainer.prepend(branchContainer);
                            finalizePostSizes(branchContainer);
                        }
                        const cachedPayload = getScreenDataCache(postDetailCacheKey);
                        if (cachedPayload) {
                            if (Array.isArray(cachedPayload.replies)) {
                                cachedPayload.replies.push(freshRaw);
                            }
                            if (cachedPayload.post) {
                                const nextCount = (Number(cachedPayload.post.reply_count ?? cachedPayload.post.replyCount) || 0) + 1;
                                cachedPayload.post.reply_count = nextCount;
                                cachedPayload.post.replyCount = nextCount;
                            }
                            setScreenDataCache(postDetailCacheKey, cachedPayload);
                        }
                        const countSpan = mainPostEl?.querySelector('.reply-button span');
                        if (countSpan) {
                            const current = Number.parseInt(countSpan.textContent, 10);
                            if (Number.isInteger(current)) {
                                countSpan.textContent = String(current + 1);
                            }
                        }
                        if (!pagination.hasMore && trigger.textContent === t('pagination.empty_replies')) {
                            trigger.textContent = t('postdetail.all_replies_loaded');
                        }
                        inserted = true;
                    }
                    if (!inserted) {
                        deleteScreenDataCache(postDetailCacheKey);
                        showToast(t('post.posted'));
                    }
                } catch (e) {
                    console.error('返信の送信に失敗しました:', e);
                    showAppAlert(t('post.post_failed', { message: e.message || t('post.unknown_error') }));
                } finally {
                    detailReplySubmitting = false;
                    replySubmitButton.disabled = false;
                }
            };

            replyInput.addEventListener('compositionstart', () => { detailReplyComposing = true; });
            replyInput.addEventListener('compositionend', () => { detailReplyComposing = false; });
            replyInput.addEventListener('keydown', (event) => {
                if (event.ctrlKey && event.key === 'Enter' && !detailReplyComposing && !event.isComposing) {
                    event.preventDefault();
                    void submitDetailReply();
                }
            });
            replySubmitButton.addEventListener('click', () => void submitDetailReply());
        }

        const loadMoreReplies = async () => {
            if (isLoadingReplies || !pagination.hasMore) return;
            isLoadingReplies = true;
            trigger.innerHTML = '<div class="spinner"></div>';

            const from = pagination.page * BRANCHES_PER_PAGE;
            const to = from + BRANCHES_PER_PAGE;
            const branchesToRender = replyBranches.slice(from, to);

            for (const branch of branchesToRender) {
                const branchContainer = document.createElement('div');
                branchContainer.className = 'thread-branch-container';

                // 1. 直下の子ポストをレンダリング
                const directNode = await createReplyNode(branch.directReply);
                if (directNode) {
                    branchContainer.appendChild(directNode);
                }

                // 2. 孫ポスト群のレンダリング
                const descendants = branch.descendants || [];
                if (descendants.length === 1) {
                    // 孫ポストが1件のみの場合はそのまま表示
                    const childNode = await createReplyNode(descendants[0]);
                    if (childNode) branchContainer.appendChild(childNode);
                } else if (descendants.length >= 2) {
                    // 孫ポストが2件以上続く場合: 1件目を表示し、2件目以降を折りたたんで「続きを表示」ボタンを設置
                    const firstChildNode = await createReplyNode(descendants[0]);
                    if (firstChildNode) branchContainer.appendChild(firstChildNode);

                    const remainingDescendants = descendants.slice(1);
                    const collapsedContainer = document.createElement('div');
                    collapsedContainer.className = 'thread-collapsed-replies hidden';

                    for (const remainingReply of remainingDescendants) {
                        const remNode = await createReplyNode(remainingReply);
                        if (remNode) collapsedContainer.appendChild(remNode);
                    }

                    const showMoreBtn = document.createElement('button');
                    showMoreBtn.type = 'button';
                    showMoreBtn.className = 'thread-show-more-btn nui-button-secondary';
                    showMoreBtn.textContent = t('postdetail.show_more_replies', { count: remainingDescendants.length });

                    showMoreBtn.addEventListener('click', () => {
                        collapsedContainer.classList.remove('hidden');
                        showMoreBtn.remove();
                    });

                    branchContainer.appendChild(showMoreBtn);
                    branchContainer.appendChild(collapsedContainer);
                }

                repliesContainer.appendChild(branchContainer);
                finalizePostSizes(branchContainer);
            }

            pagination.page++;
            if (pagination.page * BRANCHES_PER_PAGE >= replyBranches.length) {
                pagination.hasMore = false;
            }

            if (!pagination.hasMore) {
                trigger.textContent = repliesContainer.hasChildNodes()
                    ? t('postdetail.all_replies_loaded')
                    : t('pagination.empty_replies');
                if (repliesLoadObserver) repliesLoadObserver.disconnect();
            } else {
                trigger.innerHTML = '';
                requestAnimationFrame(() => {
                    if (!pagination.hasMore || isLoadingReplies) return;
                    const rect = trigger.getBoundingClientRect();
                    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
                    if (rect.top <= vh + 300 && rect.bottom >= -300) {
                        void loadMoreReplies();
                    }
                });
            }
            isLoadingReplies = false;
        };

        const repliesLoadObserver = createViewportObserver(
            (entries) => {
                if (entries[0].isIntersecting) {
                    void loadMoreReplies();
                }
            },
            { rootMargin: '300px' },
        );

        const savedDetailPosition =
            getSavedScrollPositions().get(getScrollRouteKey());
        const savedDetailY = Number(savedDetailPosition);
        const hasSavedScroll = Number.isFinite(savedDetailY) && savedDetailY > 0;
        const restoreTargetY = hasSavedScroll ? savedDetailY : 0;

        if (pagination.hasMore) {
            await loadMoreReplies();
            while (
                pagination.hasMore &&
                document.documentElement.scrollHeight < restoreTargetY + window.innerHeight
            ) {
                await loadMoreReplies();
            }
        } else {
            trigger.textContent = t('pagination.empty_replies');
        }

        if (pagination.hasMore) repliesLoadObserver.observe(trigger);

        // ── スクロール位置の初期設定 ─────────────────────────────────────
        // 過去のスクロール復元位置がない場合、返信の親の頭が画面上側に来るように位置を合わせる
        if (!hasSavedScroll && immediateParentEl) {
            requestAnimationFrame(() => {
                const headerEl = DOM.pageHeader;
                const headerOffset = headerEl ? headerEl.offsetHeight : 60;
                const rect = immediateParentEl.getBoundingClientRect();
                const targetTop = window.scrollY + rect.top - headerOffset;
                if (targetTop > 0) {
                    scrollWindowTo(Math.max(0, targetTop));
                }
            });
        }
    } catch (e) {
        console.error('ポスト詳細表示エラー:', e);
        contentDiv.innerHTML = `<p class="error-message nui-empty-text">${t('pagination.post_load_failed')}</p>`;
    } finally {
        showLoading(false);
    }
}
