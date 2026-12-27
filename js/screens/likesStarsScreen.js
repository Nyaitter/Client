import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { getCurrentUser } from '../state.js';
import { getAuxiliaryPostPageCache } from '../modules/auxiliaryCaches.js';
import { loadOwnReactionPosts } from '../modules/pagination.js';
import { showLoading, escapeHTML } from '../utils/helpers.js';

import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { closeScopedListSearch, loadScopedList } from '../modules/scopedListSearch.js';
import { mountBookmarkFolders } from '../modules/bookmarkFolders.js';

export async function showLikesScreen(showScreenFn = null) {
    return showReactionList('likes', DOM.likesContent, 'like', showScreenFn);
}

export async function showStarsScreen(showScreenFn = null) {
    return showReactionList('stars', DOM.starsContent, 'star', showScreenFn);
}

async function showReactionList(type, content, field, showScreenFn) {
    const user = getCurrentUser();
    const title = escapeHTML(t(`nav.${type}`));
    const search = escapeHTML(t('nav.search_placeholder'));
    DOM.pageHeaderMain.innerHTML = `<div class="header-with-action-button">
        <h2 id="page-title" class="nui-heading">${title}</h2>
        ${user ? `<button type="button" class="scoped-list-header-search-button scoped-list-search-toggle" aria-label="${search}" title="${search}">${ICONS.explore}</button>` : ''}
    </div>`;
    const trigger = DOM.pageHeaderMain.querySelector('.scoped-list-header-search-button');
    trigger?.firstElementChild?.setAttribute('aria-hidden', 'true');
    showScreenCompat(`${type}-screen`, showScreenFn);

    clearContent(content);
    if (!user) {
        renderLoggedOut(content);
        showLoading(false);
        return;
    }

    const context = getActiveScreenContext();
    const ids = user[field] || [];
    const saved = window.history.state?.__nyaitterReactionListSearch;
    const matchesSavedScope = saved?.type === type && saved?.userId === user.id;
    await loadScopedList(content, loadOwnReactionPosts, type, {
        isCurrent: () => getCurrentUser()?.id === user.id,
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
    if (type === 'stars' && !context?.signal.aborted) {
        await mountBookmarkFolders(content, {
            isCurrent: () => getCurrentUser()?.id === user.id && !context?.signal.aborted,
            reloadAll: async () => {},
        });
    }
    if (!context?.signal.aborted) showLoading(false);
}

export function renderLoggedOut(content) {
    if (content) {
        content.innerHTML = `<p class="list-empty-message nui-empty-text">${t('common.login_required')}</p>`;
    }
}

export function clearContent(content) {
    closeScopedListSearch(content);
    content?.replaceChildren();
}
