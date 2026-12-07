import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';

import { escapeHTML, showLoading } from '../utils/helpers.js';
import { showScreenCompat } from '../screenManager.js';
import { setupTabbedListView } from '../modules/tabbedView.js';
import {
    getPostActivityCacheKey,
    getScreenDataCache,
    setScreenDataCache,
} from '../modules/cache.js';

export async function showPostActivityScreen(postId, initialTab = 'quotes', options = {}, maybeShowScreenFn = null) {
    const normalizedPostId = Number(postId);
    if (!Number.isInteger(normalizedPostId) || normalizedPostId <= 0) {
        throw new Error(t('activity.invalid_post_id'));
    }

    let showScreenFn = maybeShowScreenFn;
    let forceRefresh = false;
    let resetScroll = false;
    if (typeof options === 'function') {
        showScreenFn = options;
    } else if (options && typeof options === 'object') {
        forceRefresh = Boolean(options.forceRefresh);
        resetScroll = Boolean(options.resetScroll);
        if (typeof options.showScreenFn === 'function') {
            showScreenFn = options.showScreenFn;
        }
    }

    DOM.pageHeaderMain.innerHTML = `
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back">${ICONS.back}</button>
            <h2 id="page-title">${t('activity.title')}</h2>
        </div>`;

    showScreenCompat('post-activity-screen', showScreenFn);

    const contentDiv = DOM.postActivityContent;
    const baseCacheKey = getPostActivityCacheKey(normalizedPostId);

    // 画面進入時は要素を一度消してローディングを表示
    if (!forceRefresh) {
        contentDiv.innerHTML = '<div class="spinner" style="margin: 3rem auto;"></div>';
    }

    const fetchTabItems = async (fetcher, cacheKey, shouldForce = false) => {
        let cached = shouldForce ? null : getScreenDataCache(cacheKey);
        if (cached) return cached;
        const data = await fetcher();
        if (!data) {
            throw new Error(t('activity.fetch_failed'));
        }
        setScreenDataCache(cacheKey, data);
        return data;
    };

    try {
        // メタデータおよび初期状態の取得
        const summaryData = await fetchTabItems(
            () => globalThis.NyaitterClientInstance.posts.getActivity(normalizedPostId),
            `${baseCacheKey}_summary`,
            forceRefresh,
        );
        const isAuthor = Boolean(summaryData.is_author);

        let summaryDiv = contentDiv.querySelector('.post-activity-impressions');
        let tabsDiv = contentDiv.querySelector('.post-activity-tabs');
        if (!summaryDiv || !tabsDiv) {
            contentDiv.innerHTML = '';
            summaryDiv = document.createElement('div');
            summaryDiv.className = 'post-activity-impressions';
            tabsDiv = document.createElement('div');
            tabsDiv.className = 'post-activity-tabs';
            contentDiv.append(summaryDiv, tabsDiv);
        }
        const impressions = summaryData.impressions || {};
        const impressionItems = [
            [t('activity.reach'), Number(impressions.view) || 0],
            [t('activity.reaction_users'), Number(impressions.reaction) || 0],
            [t('activity.detail_view_users'), Number(impressions.detail) || 0],
            [t('activity.impressions'), Number(impressions.raw) || 0],
        ];
        summaryDiv.innerHTML = `
            <div class="post-activity-impressions-main">
                <span class="post-activity-impressions-value">${Math.round(Number(impressions.average) || 0)}</span>
                <span class="post-activity-impressions-label">${escapeHTML(t('activity.average_engagement'))}</span>
            </div>
            <div class="post-activity-impressions-breakdown">
                ${impressionItems.map(([label, value]) => `
                    <div class="post-activity-impressions-item">
                        <span class="post-activity-impressions-value">${value}</span>
                        <span class="post-activity-impressions-label">${escapeHTML(label)}</span>
                    </div>`).join('')}
            </div>`;

        const tabs = [
            {
                key: 'quotes',
                label: t('advsearch.kind_quote'),
                count: summaryData.counts?.quotes ?? (Array.isArray(summaryData.quotes) ? summaryData.quotes.length : undefined),
                type: 'posts',
                emptyText: t('activity.empty_quotes'),
                fetch: async (shouldForce) => {
                    const d = await fetchTabItems(
                        () => globalThis.NyaitterClientInstance.posts.getQuotes(normalizedPostId),
                        `${baseCacheKey}_quotes`,
                        shouldForce,
                    );
                    return Array.isArray(d.quotes) ? d.quotes : [];
                },
            },
            {
                key: 'reposts',
                label: t('post.repost'),
                count: summaryData.counts?.reposts ?? (Array.isArray(summaryData.reposts) ? summaryData.reposts.length : undefined),
                type: 'users',
                emptyText: t('activity.empty_reposts'),
                fetch: async (shouldForce) => {
                    const d = await fetchTabItems(
                        () => globalThis.NyaitterClientInstance.posts.getReposts(normalizedPostId),
                        `${baseCacheKey}_reposts`,
                        shouldForce,
                    );
                    return Array.isArray(d.reposts) ? d.reposts : [];
                },
            },
        ];

        if (isAuthor) {
            tabs.push({
                key: 'likes',
                label: t('nav.likes'),
                count: summaryData.counts?.likes ?? (Array.isArray(summaryData.likes) ? summaryData.likes.length : undefined),
                type: 'users',
                emptyText: t('activity.empty_likes'),
                fetch: async (shouldForce) => {
                    const d = await fetchTabItems(
                        () => globalThis.NyaitterClientInstance.posts.getLikes(normalizedPostId),
                        `${baseCacheKey}_likes`,
                        shouldForce,
                    );
                    return Array.isArray(d.likes) ? d.likes : [];
                },
            });
        }

        let targetTab = initialTab || 'quotes';
        if (!isAuthor && targetTab === 'likes') {
            targetTab = 'quotes';
        }
        if (targetTab === 'stars') {
            targetTab = 'quotes';
        }

        await setupTabbedListView(tabsDiv, {
            routeHash: `#post/${normalizedPostId}/activity`,
            cacheKey: baseCacheKey,
            initialTab: targetTab,
            forceRefresh,
            resetScroll,
            tabs,
            onRefresh: async (activeTab) => {
                await showPostActivityScreen(normalizedPostId, activeTab, { forceRefresh: true, resetScroll: true }, showScreenFn);
            },
        });
    } catch (err) {
        console.error('[postActivityScreen] error:', err);
        contentDiv.innerHTML = `<div class="tab-empty-state nui-empty-text" style="padding: 3rem 1rem; text-align: center; color: var(--secondary-text-color);"><p>${escapeHTML(err?.message || t('activity.load_failed'))}</p></div>`;
    } finally {
        showLoading(false);
    }
}
