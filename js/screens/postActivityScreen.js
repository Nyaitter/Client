import { t, getLanguage } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { engagementRatePercent, formatEngagementRate } from '../utils/engagementRate.js';

import { escapeHTML, showLoading } from '../utils/helpers.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { setupTabbedListView } from '../modules/tabbedView.js';
import {
    getPostActivityCacheKey,
} from '../modules/cache.js';
import { getScreenDataCache, setScreenDataCache } from '../modules/auxiliaryCaches.js';

// 開いている画面のポストと表示要素。閉じたら更新しない。
let activeActivityPostId = null;
let activeActivitySummary = null;
let activeActivityTabs = null;
let activeActivityCacheKey = null;
let activityRealtimeModulePromise = null;
let activityLoadGeneration = 0;

function loadActivityRealtimeModule() {
    if (!activityRealtimeModulePromise) {
        activityRealtimeModulePromise = import('../modules/realtime.js');
    }
    return activityRealtimeModulePromise;
}

function setActiveActivityPost(postId) {
    const previous = activeActivityPostId;
    activeActivityPostId = postId;
    if (previous != null && previous !== postId) {
        void loadActivityRealtimeModule()
            .then((module) => module.unpinPostSubscription?.(previous))
            .catch(() => {});
    }
    if (postId != null) {
        void loadActivityRealtimeModule()
            .then((module) => module.pinPostSubscription?.(postId))
            .catch(() => {});
    }
}

window.addEventListener('hashchange', () => {
    if (activeActivityPostId == null) return;
    if ((window.location.hash || '').startsWith(`#post/${activeActivityPostId}/activity`)) return;
    setActiveActivityPost(null);
});

export function applyRealtimePostMetricsToActivity(event) {
    const postId = Number(event?.post_id);
    if (!Number.isInteger(postId) || postId <= 0 || postId !== activeActivityPostId) return;
    const screen = document.getElementById('post-activity-screen');
    if (!screen || screen.classList.contains('hidden')) {
        setActiveActivityPost(null);
        return;
    }
    const summaryDiv = activeActivitySummary;
    const tabsDiv = activeActivityTabs;
    if (!summaryDiv?.isConnected || !tabsDiv?.isConnected) return;

    const mainValue = summaryDiv.querySelector('.post-activity-impressions-main .post-activity-impressions-value');
    if (event.impression_count !== undefined && mainValue) {
        const average = Number(event.impression_count);
        if (Number.isFinite(average)) mainValue.textContent = String(Math.round(Math.max(0, average)));
    }
    const breakdownValues = summaryDiv.querySelectorAll('.post-activity-impressions-item .post-activity-impressions-value');
    const breakdown = [event.impression_view_count, event.impression_reaction_count, event.impression_detail_count, event.impression_raw_count];
    breakdown.forEach((value, index) => {
        if (value === undefined || !breakdownValues[index]) return;
        const count = Number(value);
        if (Number.isFinite(count)) breakdownValues[index].textContent = String(Math.max(0, Math.trunc(count)));
    });
    if (breakdown.slice(0, 3).some(value => value !== undefined)) {
        const rateValue = summaryDiv.querySelector('[data-engagement-rate]');
        if (rateValue) {
            const [reach, reaction, detail] = Array.from(breakdownValues, node => Number(node.textContent));
            rateValue.textContent = formatEngagementRate(engagementRatePercent(reach, reaction, detail), getLanguage());
        }
    }
    const setTabCount = (key, count) => {
        if (count === undefined || count === null) return;
        const button = tabsDiv.querySelector(`[data-tab="${key}"]`);
        if (!button) return;
        const label = key === 'quotes' ? t('advsearch.kind_quote') : key === 'reposts' ? t('post.repost') : t('nav.likes');
        button.textContent = `${label} (${count})`;
    };
    setTabCount('quotes', event.quote_count);
    setTabCount('reposts', event.repost_count);
    setTabCount('likes', event.like_count);

    // 開き直したときに古い数値が出ないよう、画面のキャッシュも揃える。
    const cached = activeActivityCacheKey ? getScreenDataCache(`${activeActivityCacheKey}_summary`) : null;
    if (cached) {
        if (event.impression_count !== undefined) {
            cached.impressions = { ...(cached.impressions || {}), average: Number(event.impression_count) };
        }
        const breakdownKeys = ['view', 'reaction', 'detail', 'raw'];
        breakdown.forEach((value, index) => {
            if (value === undefined) return;
            cached.impressions = { ...(cached.impressions || {}), [breakdownKeys[index]]: Number(value) };
        });
        const counts = { ...(cached.counts || {}) };
        if (event.repost_count !== undefined) counts.reposts = event.repost_count;
        if (event.quote_count !== undefined) counts.quotes = event.quote_count;
        if (event.like_count !== undefined) counts.likes = event.like_count;
        cached.counts = counts;
    }
}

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
    const generation = ++activityLoadGeneration;
    const hash = window.location.hash;
    const signal = getActiveScreenContext()?.signal;
    const isCurrent = () => generation === activityLoadGeneration && !signal?.aborted
        && window.location.hash === hash && getPostActivityCacheKey(normalizedPostId) === baseCacheKey;

    // 画面進入時は要素を一度消してローディングを表示
    if (!forceRefresh || activeActivityPostId !== normalizedPostId || activeActivityCacheKey !== baseCacheKey) {
        contentDiv.innerHTML = '<div class="spinner" style="margin: 3rem auto;"></div>';
    }

    const fetchTabItems = async (fetcher, cacheKey, shouldForce = false, canCache = null) => {
        let cached = shouldForce ? null : getScreenDataCache(cacheKey);
        if (cached) return cached;
        const data = await fetcher();
        if (!data) {
            throw new Error(t('activity.fetch_failed'));
        }
        if (!canCache || canCache()) setScreenDataCache(cacheKey, data);
        return data;
    };

    const ACTIVITY_PAGE_SIZE = 50;
    const fetchActivityPage = async (kind, offset, shouldForce = false) => {
        const data = await fetchTabItems(
            () => {
                const posts = globalThis.NyaitterClientInstance.posts;
                const page = { limit: ACTIVITY_PAGE_SIZE, offset };
                if (kind === 'quotes') return posts.getQuotes(normalizedPostId, page);
                if (kind === 'reposts') return posts.getReposts(normalizedPostId, page);
                return posts.getLikes(normalizedPostId, page);
            },
            `${baseCacheKey}_${kind}_p${offset}`,
            shouldForce,
        );
        const items = Array.isArray(data?.[kind]) ? data[kind] : [];
        return { items, hasMore: items.length >= ACTIVITY_PAGE_SIZE };
    };

    try {
        // メタデータおよび初期状態の取得
        const summaryData = await fetchTabItems(
            () => globalThis.NyaitterClientInstance.posts.getActivity(normalizedPostId),
            `${baseCacheKey}_summary`,
            forceRefresh,
            isCurrent,
        );
        if (!isCurrent()) return;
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
                <div class="post-activity-impressions-item">
                    <span class="post-activity-impressions-value" data-engagement-rate>${escapeHTML(formatEngagementRate(engagementRatePercent(impressions.view, impressions.reaction, impressions.detail), getLanguage()))}</span>
                    <span class="post-activity-impressions-label">${escapeHTML(t('activity.average_engagement_rate'))}</span>
                </div>
            </div>`;
        setActiveActivityPost(normalizedPostId);
        activeActivitySummary = summaryDiv;
        activeActivityTabs = tabsDiv;
        activeActivityCacheKey = baseCacheKey;

        const tabs = [
            {
                key: 'quotes',
                label: t('advsearch.kind_quote'),
                count: summaryData.counts?.quotes ?? (Array.isArray(summaryData.quotes) ? summaryData.quotes.length : undefined),
                type: 'posts',
                emptyText: t('activity.empty_quotes'),
                fetchPage: (offset, shouldForce) => fetchActivityPage('quotes', offset, shouldForce),
            },
            {
                key: 'reposts',
                label: t('post.repost'),
                count: summaryData.counts?.reposts ?? (Array.isArray(summaryData.reposts) ? summaryData.reposts.length : undefined),
                type: 'users',
                emptyText: t('activity.empty_reposts'),
                fetchPage: (offset, shouldForce) => fetchActivityPage('reposts', offset, shouldForce),
            },
        ];

        if (isAuthor) {
            tabs.push({
                key: 'likes',
                label: t('nav.likes'),
                count: summaryData.counts?.likes ?? (Array.isArray(summaryData.likes) ? summaryData.likes.length : undefined),
                type: 'users',
                emptyText: t('activity.empty_likes'),
                fetchPage: (offset, shouldForce) => fetchActivityPage('likes', offset, shouldForce),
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
        if (!isCurrent()) return;
        setActiveActivityPost(null);
        console.error('[postActivityScreen] error:', err);
        contentDiv.innerHTML = `<div class="tab-empty-state nui-empty-text" style="padding: 3rem 1rem; text-align: center; color: var(--secondary-text-color);"><p>${escapeHTML(err?.message || t('activity.load_failed'))}</p></div>`;
    } finally {
        if (isCurrent()) showLoading(false);
    }
}
