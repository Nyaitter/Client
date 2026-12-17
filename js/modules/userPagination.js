import { t } from './i18n.js';
import {
    getCurrentUser,
    setCurrentPagination,
} from '../state.js';
import {
    cacheUser,
    savePostPageCache,
    isCurrentUserProfile,
    userIdListIncludes,
} from './cache.js';
import { handleFollowToggle } from './posts.js';
import { getSavedScrollTargetY } from './scroll.js';
import { isDataSaverEnabled } from './theme.js';
import { getEmoji } from './format.js';
import { rankAvatarAttributes } from './rankAvatarIntegration.js';
import {
    escapeHTML,
    getUserDisplayId,
    getUserIconUrl,
    updateFollowButtonState,
} from '../utils/helpers.js';
import { getGroupBadgesHtml } from '../utils/deferredHelpers.js';
import {
    bindPaginationOptionsToRoute,
    createPaginationControls,
    isPrivateSectionError,
    privateSectionNoticeHtml,
} from './pagination.js';

async function fetchUserPageData(type, options, pageNumber, pageSize, cursor) {
    const from = pageNumber * pageSize;
    const api = globalThis.NyaitterClientInstance.users;
    if (type === 'follows' && !options.userId) {
        const ids = (options.ids || []).slice(from, from + pageSize);
        if (!ids.length) return { users: [], hasMore: false };
        const data = await api.getBatch(ids, { signal: options.signal });
        const users = Array.isArray(data?.users) ? data.users : [];
        for (const user of users) {
            if (user && Number.isInteger(Number(user.id))) cacheUser(user);
        }
        return { users, hasMore: from + pageSize < options.ids.length };
    }

    if (type === 'search') {
        const filterText = String(options.filters || '');
        const entries = filterText.split(',').map((entry) => entry.trim());
        const nameFilter = entries.find((entry) => entry.startsWith('name.ilike.'));
        const idFilter = entries.find((entry) => entry.startsWith('id.eq.'));
        const searchQuery = nameFilter
            ? nameFilter.replace(/.*ilike\.%|%.*/g, '')
            : idFilter
              ? `#${idFilter.replace('id.eq.', '')}`
              : '';
        const result = await api.search({
            query: searchQuery,
            limit: pageSize + 1,
            offset: from,
        });
        const rows = Array.isArray(result?.users) ? result.users : [];
        const users = rows.slice(0, pageSize);
        if (typeof options.sortResults === 'function') users.sort(options.sortResults);
        return { users, hasMore: rows.length > pageSize };
    }

    const params = { limit: pageSize, offset: cursor ? 0 : from, cursor };
    const request = { signal: options.signal };
    let result;
    if (type === 'follows') result = await api.getFollowing(options.userId, params, request);
    else if (type === 'followers') result = await api.getFollowers(options.userId, params, request);
    else if (type === 'friends') result = await api.getFriends(options.userId, params, request);
    const rows = result?.[type === 'follows' ? 'following' : type];
    const users = Array.isArray(rows) ? rows : [];
    return {
        users,
        hasMore: result?.has_more ?? users.length >= pageSize,
        nextCursor: result?.next_cursor || null,
    };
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
        <img ${rankAvatarAttributes(u)} src="${getUserIconUrl(u)}" style="width:38.4px; height:38.4px; border-radius:50%; object-fit:cover;" alt="${escapeHTML(u.name || '')}'s icon">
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
    if (!container.isConnected || !options.isCurrent()) return;
    const userPageCache = options.pageCache || { pages: new Map() };
    const preloadPromises = new Map();
    const requestedPageSize = Number(options.pageSize) || 20;
    const pageSize = isDataSaverEnabled()
        ? Math.min(requestedPageSize, 10)
        : requestedPageSize;
    const pagination = setCurrentPagination({ page: 0, hasMore: true, type, options });
    const { trigger, isActive, loadMore, showLoadError, disconnect } =
        createPaginationControls(container, pagination, loadPage);
    let nextCursor = null;

    const triggerPreloadNext = (nextPage) => {
        if (userPageCache.pages.has(nextPage) || preloadPromises.has(nextPage)) return;
        const promise = fetchUserPageData(type, options, nextPage, pageSize, nextCursor)
            .then((result) => {
                if (isActive()) savePostPageCache(userPageCache, nextPage, result);
                return result;
            })
            .catch(() => null)
            .finally(() => {
                preloadPromises.delete(nextPage);
            });
        preloadPromises.set(nextPage, promise);
    };

    async function loadPage(cachedOnly) {
        const pageNumber = pagination.page;
        let result = userPageCache.pages.get(pageNumber);
        if (!result && preloadPromises.has(pageNumber)) {
            result = await preloadPromises.get(pageNumber);
            if (!isActive()) return false;
        }
        if (!result) {
            if (cachedOnly) return false;
            try {
                result = await fetchUserPageData(type, options, pageNumber, pageSize, nextCursor);
            } catch (error) {
                if (!isActive()) return false;
                const userPrivateMessageKeys = {
                    follows: 'profile.following_private',
                    followers: 'profile.followers_private',
                    friends: 'profile.friends_private',
                };
                if (isPrivateSectionError(error) && userPrivateMessageKeys[type]) {
                    pagination.hasMore = false;
                    container.innerHTML = privateSectionNoticeHtml(userPrivateMessageKeys[type]);
                } else {
                    console.error(`${type}のユーザー読み込みに失敗:`, error);
                    showLoadError(error, 'profile.load_failed_short');
                }
                return false;
            }
            if (!isActive()) return false;
            savePostPageCache(userPageCache, pageNumber, result);
        }

        const users = Array.isArray(result.users) ? result.users : [];
        try {
            trigger.before(...users.map(renderUserCard));
        } catch (error) {
            console.error(`${type}のユーザー表示に失敗:`, error);
            trigger.textContent = t('profile.load_failed_short');
            pagination.hasMore = false;
            return false;
        }
        // 先読みでは進めず、表示したページの続きから取得する。
        const hasNextCursor = result.nextCursor && result.nextCursor !== nextCursor;
        nextCursor = result.nextCursor ?? null;
        pagination.page++;
        pagination.hasMore = Boolean(result.hasMore && (users.length || hasNextCursor));
        if (pagination.hasMore) {
            triggerPreloadNext(pagination.page);
        } else {
            const emptyMessages = {
                follows: 'pagination.empty_follows',
                followers: 'pagination.empty_followers',
                friends: 'pagination.empty_friends',
                search: 'pagination.empty_user_search',
            };
            trigger.textContent = container.querySelector('.profile-card')
                ? t('pagination.all_users_loaded')
                : t(emptyMessages[type]);
        }
        return true;
    }

    const loadedFirstPage = await loadMore();

    const targetScrollY = getSavedScrollTargetY();
    if (loadedFirstPage && isActive() && targetScrollY > 0) {
        const MAX_AUTO_RESTORE_PAGES = 30;
        let iteration = 0;
        while (
            iteration < MAX_AUTO_RESTORE_PAGES &&
            pagination.hasMore &&
            isActive()
        ) {
            const nextPageNum = pagination.page;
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
            pagination.hasMore &&
            isActive() &&
            userPageCache.pages.has(pagination.page)
        ) {
            await loadMore({ cachedOnly: true });
        }
    }

    return { loadMore, isActive, disconnect };
}
