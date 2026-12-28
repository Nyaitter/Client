import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { getCurrentUser } from '../state.js';
import { getAuxiliaryPostPageCache } from '../modules/auxiliaryCaches.js';
import { loadPostsWithPagination } from '../modules/pagination.js';
import { openPostSearch } from '../utils/postSearchOptions.js';
import { showLoading, escapeHTML } from '../utils/helpers.js';

import { showScreenCompat } from '../screenManager.js';
import { mountBookmarkFolders } from './bookmarkFolders.js';

export async function showLikesScreen(showScreenFn = null) {
    return showReactionList('likes', DOM.likesContent, 'like', showScreenFn);
}

export async function showStarsScreen(showScreenFn = null) {
    return showReactionList('stars', DOM.starsContent, 'star', showScreenFn);
}

async function showReactionList(type, content, field, showScreenFn) {
    const user = getCurrentUser();
    const context = showScreenCompat(`${type}-screen`, showScreenFn);
    if (!context) return;
    const title = escapeHTML(t(`nav.${type}`));
    const search = escapeHTML(t('nav.search_placeholder'));
    DOM.pageHeaderMain.innerHTML = `<div class="header-with-action-button">
        <h2 id="page-title" class="nui-heading">${title}</h2>
        ${user ? `<button type="button" class="reaction-search-button" aria-label="${search}" title="${search}">${ICONS.explore}</button>` : ''}
    </div>`;
    const trigger = DOM.pageHeaderMain.querySelector('.reaction-search-button');
    content.replaceChildren();
    if (!user) {
        renderLoggedOut(content);
        showLoading(false);
        return;
    }

    trigger.onclick = () => openPostSearch('', { liked: type === 'likes', bookmarked: type === 'stars' });
    const ids = user[field] || [];
    const list = type === 'stars' ? document.createElement('div') : content;
    const isCurrent = () => list.isConnected && !context.signal.aborted && getCurrentUser()?.id === user.id;
    let decoratePost;
    if (type === 'stars') {
        list.className = 'bookmark-all';
        content.append(list);
        decoratePost = mountBookmarkFolders(content, list, isCurrent, context.signal);
    }
    await loadPostsWithPagination(list, type, {
        decoratePost,
        isCurrent,
        signal: context?.signal,
        ids,
        pageCache: getAuxiliaryPostPageCache(`${user.id}:${type}:${ids.join(',')}`),
    });
    if (!context?.signal.aborted) showLoading(false);
}

function renderLoggedOut(content) {
    if (content) {
        content.innerHTML = `<p class="list-empty-message nui-empty-text">${t('common.login_required')}</p>`;
    }
}
