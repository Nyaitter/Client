import { t } from './i18n.js';
import {
    getCurrentUser,
    getIsLoadingMore,
    setIsLoadingMore,
    getCurrentPagination,
    setCurrentPagination,
} from '../state.js';
import {
    cacheUser,
    savePostPageCache,
    isCurrentUserProfile,
    userIdListIncludes,
} from './cache.js';
import { handleFollowToggle } from './posts.js';
import { updateFollowButtonState } from './postActions.js';
import { getSavedScrollTargetY } from './scroll.js';
import { createViewportObserver } from '../utils/viewport.js';
import { isDataSaverEnabled } from './theme.js';
import { getEmoji } from './format.js';
import { rankAvatarAttributes } from './rankAvatarIntegration.js';
import {
    escapeHTML,
    getUserDisplayId,
    getUserIconUrl,
} from '../utils/helpers.js';
import { getGroupBadgesHtml } from '../utils/deferredHelpers.js';
import {
    bindPaginationOptionsToRoute,
    isActivePaginationLoader,
    isPrivateSectionError,
    privateSectionNoticeHtml,
} from './pagination.js';

async function fetchUserPageData(type, options, pageNumber, pageSize) {
    const from = pageNumber * pageSize;
    const to = from + pageSize - 1 + (type === 'search' ? 1 : 0);

    let users = [];
    let error = null;
    let hasMoreForPage = true;

    if (type === 'follows') {
        if (options.userId) {
            let result = null;
            try {
                result = await globalThis.NyaitterClientInstance.users.getFollowing(
                    options.userId,
                    {
                        limit: pageSize,
                        offset: options.nextCursor ? 0 : from,
                        cursor: options.nextCursor || null,
                    },
                    { signal: options.signal },
                );
            } catch (e) {
                error = e;
            }
            users = Array.isArray(result?.following)
                ? result.following
                : [];
            options.nextCursor = result?.next_cursor || null;
            hasMoreForPage = result?.has_more ?? users.length >= pageSize;
        } else {
            const idsToFetch = (options.ids || []).slice(from, to + 1);
            if (idsToFetch.length > 0) {
                try {
                    const data = await globalThis.NyaitterClientInstance.users.getBatch(idsToFetch, { signal: options.signal });
                    const fetched = Array.isArray(data?.users) ? data.users : [];
                    for (const u of fetched) {
                        if (u && Number.isInteger(Number(u.id))) cacheUser(u);
                    }
                    users = fetched;
                } catch (e) {
                    error = e;
                    users = null;
                }
            }
        }
    } else if (type === 'followers') {
        let result = null;
        try {
            result = await globalThis.NyaitterClientInstance.users.getFollowers(
                options.userId,
                {
                    limit: pageSize,
                    offset: options.nextCursor ? 0 : from,
                    cursor: options.nextCursor || null,
                },
                { signal: options.signal },
            );
        } catch (e) {
            error = e;
        }
        users = Array.isArray(result?.followers)
            ? result.followers
            : [];
        options.nextCursor = result?.next_cursor || null;
        hasMoreForPage = result?.has_more ?? users.length >= pageSize;
    } else if (type === 'friends') {
        let result = null;
        try {
            result = await globalThis.NyaitterClientInstance.users.getFriends(
                options.userId,
                {
                    limit: pageSize,
                    offset: options.nextCursor ? 0 : from,
                    cursor: options.nextCursor || null,
                },
                { signal: options.signal },
            );
        } catch (e) {
            error = e;
        }
        users = Array.isArray(result?.friends)
            ? result.friends
            : [];
        options.nextCursor = result?.next_cursor || null;
        hasMoreForPage = result?.has_more ?? users.length >= pageSize;
    } else if (type === 'search') {
        const filterText = String(options.filters || '');
        const entries = filterText.split(',').map((entry) => entry.trim());
        const nameFilter = entries.find((entry) => entry.startsWith('name.ilike.'));
        const idFilter = entries.find((entry) => entry.startsWith('id.eq.'));
        const searchQuery = nameFilter
            ? nameFilter.replace(/.*ilike\.%|%.*/g, '')
            : idFilter
              ? `#${idFilter.replace('id.eq.', '')}`
              : '';
        let result = null;
        try {
            result = await globalThis.NyaitterClientInstance.users.search({
                query: searchQuery,
                limit: to - from + 1,
                offset: from,
            });
        } catch (e) {
            error = e;
        }
        users = Array.isArray(result?.users) ? result.users : [];
        hasMoreForPage = users.length > pageSize;
        users = users.slice(0, pageSize);
        if (typeof options.sortResults === 'function') {
            users.sort(options.sortResults);
        }
    }
    if (type !== 'search') {
        hasMoreForPage = users.length >= pageSize;
    }
    if (error) throw error;
    return { users, hasMore: hasMoreForPage };
}

export function renderUserCard(u) {
    const userCard = document.createElement('div');
    userCard.className = 'profile-card widget-item';

    const userId = u.id || u.user_id;
    const userLink = document.createElement('a');
    userLink.href = `#profile/${userId}`;
    userLink.className = 'profile-link';
    userLink.style.cssText =
        'display:flex; align-items:center; gap:0.8rem; text-decoration:none; color:inherit;';

    const badgeHTML = (u.admin
        ? ` <img src="icons/admin.png" class="admin-badge" title="NyaitterTeam">`
        : u.verify
          ? ` <img src="icons/verify.png" class="verify-badge" title="${t('settings.verification.verified')}">`
          : '') + getGroupBadgesHtml(u, { maxCount: Infinity });

    const bioText = u.me || u.bio || '';

    userLink.innerHTML = `
        <img ${rankAvatarAttributes(u)} src="${getUserIconUrl(u)}" style="width:48px; height:48px; border-radius:50%; object-fit:cover;" alt="${escapeHTML(u.name || '')}'s icon">
        <div>
            <span style="display:flex; align-items:center; gap:0.25rem; min-width:0;">
                <span class="name" style="font-weight:700; flex:0 1 auto; min-width:0;">${getEmoji(escapeHTML(u.name || t('pagination.unknown')))}</span>
                <span style="display:inline-flex; align-items:center; flex:0 0 auto;">${badgeHTML}</span>
            </span>
            <span class="user-id-row">
                <span class="id" style="color:var(--secondary-text-color); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHTML(getUserDisplayId(u))}</span>
                <span class="user-relation-label" hidden></span>
            </span>
            ${bioText ? `<p class="me" style="margin:0.2rem 0 0; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">${getEmoji(escapeHTML(bioText))}</p>` : ''}
        </div>`;

    userCard.appendChild(userLink);

    const currentUser = getCurrentUser();
    const relationLabel = userLink.querySelector('.user-relation-label');
    const updateRelationLabel = () => {
        if (!relationLabel) return;
        const followsViewer = u.follows_viewer === true;
        const isFollowing = Boolean(currentUser) && userIdListIncludes(currentUser.follow, userId);
        if (followsViewer && isFollowing) {
            relationLabel.textContent = t('profile.relation_friend');
            relationLabel.hidden = false;
        } else if (followsViewer) {
            relationLabel.textContent = t('profile.relation_follower');
            relationLabel.hidden = false;
        } else {
            relationLabel.hidden = true;
        }
    };
    updateRelationLabel();

    if (currentUser && !isCurrentUserProfile(u)) {
        const followButton = document.createElement('button');
        followButton.type = 'button';
        followButton.classList.add('profile-follow-button', 'user-card-follow-button');
        updateFollowButtonState(followButton, userIdListIncludes(currentUser.follow, userId));
        followButton.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();
            await handleFollowToggle(userId, followButton);
            updateRelationLabel();
        });
        userCard.appendChild(followButton);
    }

    return userCard;
}

export async function loadUsersWithPagination(container, type, options = {}) {
    options = bindPaginationOptionsToRoute(options);
    const userPageCache = options.pageCache || { pages: new Map() };
    const preloadPromises = new Map();
    const requestedPageSize = Number(options.pageSize) || 20;
    const pageSize = isDataSaverEnabled()
        ? Math.min(requestedPageSize, 10)
        : requestedPageSize;
    setCurrentPagination({ page: 0, hasMore: true, type, options });

    let trigger = container.querySelector('.load-more-trigger');
    if (trigger) trigger.remove();

    trigger = document.createElement('div');
    trigger.className = 'load-more-trigger';
    container.appendChild(trigger);

    const triggerPreloadNext = (nextPage) => {
        if (!getCurrentPagination().hasMore) return;
        if (userPageCache.pages.has(nextPage) || preloadPromises.has(nextPage)) return;

        const promise = fetchUserPageData(type, options, nextPage, pageSize)
            .then((result) => {
                if (result) {
                    savePostPageCache(userPageCache, nextPage, result);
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
        if (
            !isActivePaginationLoader(container, trigger, options) ||
            getIsLoadingMore() ||
            !getCurrentPagination().hasMore
        )
            return false;
        setIsLoadingMore(true);
        trigger.innerHTML = '<div class="spinner"></div>';

        let users = [];
        let error = null;
        let hasMoreForPage = true;
        const pageNumber = getCurrentPagination().page;
        let cachedPage = userPageCache?.pages.get(pageNumber);
        if (!cachedPage && preloadPromises.has(pageNumber)) {
            cachedPage = await preloadPromises.get(pageNumber);
        }

        try {
            if (cachedPage) {
                users = Array.isArray(cachedPage.users) ? cachedPage.users : [];
                hasMoreForPage = Boolean(cachedPage.hasMore);
            } else {
                if (cachedOnly) {
                    if (isActivePaginationLoader(container, trigger, options)) {
                        trigger.innerHTML = '';
                    }
                    return false;
                }
                try {
                    const result = await fetchUserPageData(type, options, pageNumber, pageSize);
                    users = result.users;
                    hasMoreForPage = result.hasMore;
                    if (userPageCache) {
                        savePostPageCache(userPageCache, pageNumber, {
                            users,
                            hasMore: hasMoreForPage,
                        });
                    }
                } catch (err) {
                    error = err;
                }
            }

            if (!isActivePaginationLoader(container, trigger, options)) return false;

            if (error) {
                const userPrivateMessageKeys = {
                    follows: 'profile.following_private',
                    followers: 'profile.followers_private',
                    friends: 'profile.friends_private',
                };
                if (isPrivateSectionError(error) && userPrivateMessageKeys[type]) {
                    getCurrentPagination().hasMore = false;
                    userObserver.disconnect();
                    container.innerHTML = privateSectionNoticeHtml(userPrivateMessageKeys[type]);
                } else {
                    console.error(`${type}のユーザー読み込みに失敗:`, error);
                    trigger.innerHTML = t('profile.load_failed_short');
                }
            } else {
                if (users && users.length > 0) {
                    users.forEach((u) => container.insertBefore(renderUserCard(u), trigger));
                    getCurrentPagination().page++;
                    if (!hasMoreForPage) {
                        getCurrentPagination().hasMore = false;
                    } else if (isActivePaginationLoader(container, trigger, options)) {
                        triggerPreloadNext(getCurrentPagination().page);
                    }
                } else {
                    getCurrentPagination().hasMore = false;
                }

                if (!getCurrentPagination().hasMore) {
                    const emptyMessages = {
                        follows: t('pagination.empty_follows'),
                        followers: t('pagination.empty_followers'),
                        friends: t('pagination.empty_friends'),
                        search: t('pagination.empty_user_search'),
                    };
                    trigger.innerHTML =
                        container.querySelectorAll('.profile-card').length === 0
                            ? emptyMessages[type] || ''
                            : t('pagination.all_users_loaded');
                } else {
                    trigger.innerHTML = '';
                    requestAnimationFrame(checkAndTriggerNextIfVisible);
                }
            }
            return !error;
        } finally {
            setIsLoadingMore(false);
        }
    };

    const userObserver = createViewportObserver(
        (entries) => {
            if (
                entries[0].isIntersecting &&
                isActivePaginationLoader(container, trigger, options) &&
                !getIsLoadingMore()
            ) {
                loadMore();
            }
        },
        { rootMargin: '300px' },
    );
    userObserver.observe(trigger);

    await loadMore();

    const targetScrollY = getSavedScrollTargetY();
    if (userPageCache?.pages && targetScrollY > 0) {
        const MAX_AUTO_RESTORE_PAGES = 30;
        let iteration = 0;
        while (
            iteration < MAX_AUTO_RESTORE_PAGES &&
            getCurrentPagination().hasMore &&
            isActivePaginationLoader(container, trigger, options)
        ) {
            const nextPageNum = getCurrentPagination().page;
            if (!userPageCache.pages.has(nextPageNum)) {
                break;
            }
            const currentDocHeight = document.documentElement.scrollHeight || 0;
            const viewportHeight = window.innerHeight || 0;
            if (currentDocHeight >= targetScrollY + viewportHeight * 0.5) {
                break;
            }
            const loaded = await loadMore({ cachedOnly: true });
            if (!loaded) break;
            iteration += 1;
        }

        // スクロール位置までページを読みだした後、追加で1ページを読み込む
        if (
            getCurrentPagination().hasMore &&
            isActivePaginationLoader(container, trigger, options)
        ) {
            await loadMore({ cachedOnly: true });
        }
    }

    return {
        loadMore,
        disconnect: () => userObserver?.disconnect(),
    };
}
