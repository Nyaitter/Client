import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';

import { getAllUsersCache, getCurrentUser, getReplyingTo, setReplyingTo } from '../state.js';
import {
    getPostDetailCacheKey,
    getScreenDataCache,
    setScreenDataCache,
    deleteScreenDataCache,
} from '../modules/cache.js';
import {
    renderPost,
    finalizePostSizes,
    createPostFormHTML,
    attachPostFormListeners,
    setPostingGroup,
    updatePostLockButton,
    updatePostToolsOverflow,
    setActionCount,
    getActionCount,
} from '../modules/posts.js';
import { getMarkdownEditorValue, autoResizeMarkdownEditor } from '../modules/editor.js';
import { getScrollRouteKey, getSavedScrollPositions, scrollWindowTo } from '../modules/scroll.js';
import { createViewportObserver } from '../utils/viewport.js';
import { showLoading, escapeHTML, getUserIconUrl } from '../utils/helpers.js';
import { showScreenCompat, onScreenCleanup } from '../screenManager.js';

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

        // ── 一覧タブ（関連／最新／好評） ─────────────────────
        const tabBar = document.createElement('div');
        tabBar.className = 'post-detail-tab-bar';
        const tabsEl = document.createElement('div');
        tabsEl.className = 'nui-tabs post-detail-tabs';
        tabsEl.setAttribute('role', 'tablist');
        tabsEl.dataset.nui = 'tabs';
        let activeTab = 'related';
        const tabButtons = new Map();
        for (const def of [
            { key: 'related', label: t('postdetail.tab_related') },
            { key: 'latest', label: t('postdetail.tab_latest') },
            { key: 'popular', label: t('postdetail.tab_popular') },
        ]) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'nui-tab' + (def.key === activeTab ? ' active is-active' : '');
            btn.setAttribute('role', 'tab');
            btn.setAttribute('aria-selected', def.key === activeTab ? 'true' : 'false');
            btn.textContent = def.label;
            btn.addEventListener('click', () => {
                void switchTab(def.key);
            });
            tabsEl.appendChild(btn);
            tabButtons.set(def.key, btn);
        }
        const quotesButton = document.createElement('button');
        quotesButton.type = 'button';
        quotesButton.className = 'nui-button-secondary post-detail-quotes-button';
        quotesButton.textContent = t('postdetail.show_quotes');
        quotesButton.addEventListener('click', () => {
            window.location.hash = `#post/${normalizedPostId}/activity/quotes`;
        });
        tabBar.appendChild(tabsEl);
        tabBar.appendChild(quotesButton);
        contentDiv.appendChild(tabBar);

        const listContainer = document.createElement('div');
        listContainer.className = 'nui-list';
        contentDiv.appendChild(listContainer);
        const trigger = document.createElement('div');
        trigger.className = 'load-more-trigger nui-help-text';
        contentDiv.appendChild(trigger);

        const LIST_PER_PAGE = 20;
        const freshTabState = () => ({ offset: 0, hasMore: true, renderedIds: new Set() });
        const tabStates = {
            related: freshTabState(),
            latest: freshTabState(),
            popular: freshTabState(),
        };
        let isLoadingList = false;
        let listGeneration = 0;

        async function fetchTabPage(tab, offset) {
            if (tab === 'related') {
                const payload = await globalThis.NyaitterClientInstance.posts.getRelated(normalizedPostId, {
                    limit: LIST_PER_PAGE,
                    offset,
                });
                return {
                    posts: Array.isArray(payload?.posts) ? payload.posts : [],
                    hasMore: Boolean(payload?.has_more),
                };
            }
            const payload = await globalThis.NyaitterClientInstance.posts.getReplies(normalizedPostId, {
                limit: LIST_PER_PAGE,
                offset,
                order: tab === 'popular' ? 'popular' : 'latest',
            });
            return {
                posts: Array.isArray(payload?.replies) ? payload.replies : [],
                hasMore: Boolean(payload?.has_more),
            };
        }

        async function renderListPost(tab, post) {
            const isReply = tab !== 'related';
            return renderPost(post, post.author || post.user || null, {
                userCache: getAllUsersCache(),
                metricsPromise,
                ...(isReply ? { isDirectReply: true, clampHeight: true } : {}),
            });
        }

        function updateTriggerText() {
            const state = tabStates[activeTab];
            if (state.hasMore) {
                trigger.textContent = '';
            } else if (activeTab === 'related') {
                trigger.textContent = state.renderedIds.size > 0 ? '' : t('postdetail.related_empty');
            } else {
                trigger.textContent = state.renderedIds.size > 0
                    ? t('postdetail.all_replies_loaded')
                    : t('pagination.empty_replies');
            }
        }

        async function loadMoreList() {
            const state = tabStates[activeTab];
            if (isLoadingList || !state.hasMore) return;
            const generation = listGeneration;
            const tab = activeTab;
            isLoadingList = true;
            trigger.innerHTML = '<div class="spinner"></div>';
            try {
                const { posts, hasMore } = await fetchTabPage(tab, state.offset);
                for (const post of posts) {
                    if (generation !== listGeneration) return;
                    const id = Number(post?.id);
                    if (Number.isInteger(id) && id > 0) {
                        if (state.renderedIds.has(id)) {
                            state.offset += 1;
                            continue;
                        }
                        state.renderedIds.add(id);
                    }
                    const el = await renderListPost(tab, post);
                    if (el) {
                        listContainer.appendChild(el);
                        finalizePostSizes(el);
                    }
                    state.offset += 1;
                }
                if (generation !== listGeneration) return;
                state.hasMore = hasMore && posts.length > 0;
            } catch (_) {
                if (generation !== listGeneration) return;
                state.hasMore = false;
            } finally {
                if (generation === listGeneration) isLoadingList = false;
            }
            updateTriggerText();
            if (state.hasMore) {
                requestAnimationFrame(() => {
                    if (generation !== listGeneration || isLoadingList || !tabStates[tab].hasMore) return;
                    const rect = trigger.getBoundingClientRect();
                    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
                    if (rect.top <= vh + 300 && rect.bottom >= -300) {
                        void loadMoreList();
                    }
                });
            }
        }

        async function switchTab(nextTab) {
            activeTab = nextTab;
            listGeneration += 1;
            isLoadingList = false;
            for (const [key, btn] of tabButtons) {
                const isActive = key === nextTab;
                btn.classList.toggle('active', isActive);
                btn.classList.toggle('is-active', isActive);
                btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
            }
            tabStates[nextTab] = freshTabState();
            listContainer.innerHTML = '';
            trigger.innerHTML = '';
            await loadMoreList();
        }

        const listObserver = createViewportObserver(
            (entries) => {
                if (entries[0].isIntersecting) {
                    void loadMoreList();
                }
            },
            { rootMargin: '300px' },
        );
        listObserver.observe(trigger);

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
            collapsedIcon.src = getUserIconUrl(currentUser);
            collapsedIcon.className = 'user-icon nui-avatar';
            collapsedIcon.alt = '';
            const collapsedLabel = document.createElement('span');
            collapsedLabel.textContent = t('postdetail.reply_prompt');
            collapsedBar.appendChild(collapsedIcon);
            collapsedBar.appendChild(collapsedLabel);
            tabBar.before(collapsedBar);

            const replyContainer = document.createElement('div');
            replyContainer.className = 'post-form-container-detail hidden';
            replyContainer.innerHTML = createPostFormHTML(false);
            tabBar.before(replyContainer);
            setReplyingTo(detailReplyTo);

            const expandComposer = () => {
                collapsedBar.classList.add('hidden');
                replyContainer.classList.remove('hidden');
                const editor = replyContainer.querySelector('#post-content');
                if (editor) {
                    autoResizeMarkdownEditor(editor);
                    editor.focus();
                }
            };
            const collapseComposer = () => {
                replyContainer.classList.add('hidden');
                collapsedBar.classList.remove('hidden');
            };
            collapsedBar.addEventListener('click', expandComposer);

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
                        if (insertedReplyIds.has(replyId) || tabStates.latest.renderedIds.has(replyId)) return false;
                        const authorId = Number(reply?.author?.id ?? reply?.user_id ?? reply?.userid ?? reply?.author_id);
                        return authorId === Number(currentUser.id) && String(reply?.content ?? '') === pendingReplyText;
                    });
                    if (!freshRaw) continue;
                    insertedReplyIds.add(Number(freshRaw.id));
                    if (activeTab !== 'latest') {
                        await switchTab('latest');
                    }
                    if (!tabStates.latest.renderedIds.has(Number(freshRaw.id))) {
                        const normalized = {
                            ...freshRaw,
                            id: Number(freshRaw.id),
                            author: freshRaw.author || freshRaw.user || null,
                        };
                        const node = await renderListPost('latest', normalized);
                        if (node) {
                            listContainer.prepend(node);
                            finalizePostSizes(node);
                            tabStates.latest.renderedIds.add(normalized.id);
                            tabStates.latest.offset += 1;
                        }
                    }
                    const cachedPayload = getScreenDataCache(postDetailCacheKey);
                    if (cachedPayload && Array.isArray(cachedPayload.replies)) {
                        cachedPayload.replies.push(freshRaw);
                        setScreenDataCache(postDetailCacheKey, cachedPayload);
                    }
                    const countSpan = mainPostEl?.querySelector('.reply-button span');
                    if (countSpan) {
                        const current = getActionCount(countSpan);
                        if (Number.isInteger(current)) {
                            setActionCount(countSpan, current + 1);
                        }
                    }
                    updateTriggerText();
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

        const savedDetailPosition =
            getSavedScrollPositions().get(getScrollRouteKey());
        const savedDetailY = Number(savedDetailPosition);
        const hasSavedScroll = Number.isFinite(savedDetailY) && savedDetailY > 0;
        const restoreTargetY = hasSavedScroll ? savedDetailY : 0;

        await loadMoreList();
        while (
            tabStates[activeTab].hasMore &&
            document.documentElement.scrollHeight < restoreTargetY + window.innerHeight
        ) {
            await loadMoreList();
        }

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
