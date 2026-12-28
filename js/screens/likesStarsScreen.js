import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { getCurrentUser } from '../state.js';
import { getAuxiliaryPostPageCache } from '../modules/auxiliaryCaches.js';
import { loadOwnReactionPosts } from '../modules/pagination.js';
import { showLoading, escapeHTML } from '../utils/helpers.js';

import { showScreenCompat } from '../screenManager.js';
import { mountBookmarkFolders } from './bookmarkFolders.js';
import { closeScopedListSearch, loadScopedList } from '../modules/scopedListSearch.js';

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
        ${user ? `<button type="button" class="scoped-list-header-search-button scoped-list-search-toggle" aria-label="${search}" title="${search}">${ICONS.explore}</button>` : ''}
    </div>`;
    const trigger = DOM.pageHeaderMain.querySelector('.scoped-list-header-search-button');
    trigger?.firstElementChild?.setAttribute('aria-hidden', 'true');
    clearContent(content);
    if (!user) {
        renderLoggedOut(content);
        showLoading(false);
        return;
    }

    const ids = user[field] || [];
    const saved = window.history.state?.__nyaitterReactionListSearch;
    const matchesSavedScope = saved?.type === type && saved?.userId === user.id;
    const list = type === 'stars' ? document.createElement('div') : content;
    const isCurrent = () => list.isConnected && !context.signal.aborted && getCurrentUser()?.id === user.id;
    let decoratePost;
    if (type === 'stars') {
        list.className = 'bookmark-all';
        content.append(list);
        decoratePost = mountBookmarkFolders(content, list, trigger, isCurrent, context.signal);
    }
    await loadScopedList(list, loadOwnReactionPosts, type, {
        decoratePost,
        isCurrent,
        signal: context?.signal,
        ids,
        pageCache: getAuxiliaryPostPageCache(`${user.id}:${type}:${ids.join(',')}`),
    }, {
        trigger,
        initialState: matchesSavedScope ? saved : null,
        saveState(state) {
            if (context?.signal.aborted || getCurrentUser()?.id !== user.id) return;
            try {
                const entry = { ...window.history.state };
                if (state) entry.__nyaitterReactionListSearch = { ...state, userId: user.id, type };
                else delete entry.__nyaitterReactionListSearch;
                window.history.replaceState(entry, '');
            } catch {
                // 履歴を保存できなくても検索は続ける。
            }
        },
    });
    if (!context?.signal.aborted) showLoading(false);
}

export function renderLoggedOut(content) {
    if (content) {
        content.innerHTML = `<p class="list-empty-message nui-empty-text">${t('common.login_required')}</p>`;
    }
}

export function clearContent(content) {
    closeScopedListSearch(content);
    if (content === DOM.starsContent) closeScopedListSearch(content.querySelector(':scope > .bookmark-all'));
    content?.replaceChildren();
}
