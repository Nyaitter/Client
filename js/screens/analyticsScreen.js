import { getLanguage, t } from '../modules/i18n.js';
import { collectionButton, element, openCollectionScreen } from './collectionView.js';

const metrics = {
    posts: 'analytics.posts',
    impressions: 'analytics.impressions',
    likes: 'analytics.likes',
    reposts: 'analytics.reposts',
    replies: 'analytics.replies',
    bookmarks: 'analytics.bookmarks',
    engagements: 'analytics.engagements',
    engagement_rate: 'analytics.engagement_rate',
    followers: 'analytics.followers',
    follower_change: 'analytics.follower_change',
};

function formatMetrics(data, keys = Object.keys(metrics)) {
    const list = element('dl', null, 'collection-metrics');
    const number = new Intl.NumberFormat(getLanguage());
    const percent = new Intl.NumberFormat(getLanguage(), { style: 'percent', maximumFractionDigits: 2 });
    for (const key of keys) {
        if (data[key] == null) continue;
        const format = key === 'engagement_rate' ? percent : number;
        list.append(element('dt', t(metrics[key])), element('dd', format.format(data[key])));
    }
    return list;
}

export async function showAnalyticsScreen(_, showScreenFn) {
    const view = openCollectionScreen('analytics', t('nav.analytics'), showScreenFn);
    if (!view) return;
    const { actions, status, body, isCurrent } = view;
    const { analytics, posts } = globalThis.NyaitterClientInstance;
    const period = element('select', null, 'nui-input');
    period.setAttribute('aria-label', t('analytics.period'));
    for (const days of [28, 7]) {
        const option = element('option', t('analytics.days', { days }));
        option.value = days;
        period.append(option);
    }
    const retry = collectionButton(t('common.retry'));
    retry.hidden = true;
    actions.append(period, retry);

    let request = 0;
    async function load() {
        const revision = ++request;
        const isLatest = () => isCurrent() && revision === request;
        retry.hidden = true;
        status.textContent = t('common.loading');
        body.replaceChildren();
        try {
            const data = await analytics.overview({ days: Number(period.value) });
            if (!isLatest()) return;
            const trend = element('div', null, 'nui-list');
            const dates = new Intl.DateTimeFormat(getLanguage(), { dateStyle: 'medium', timeZone: 'UTC' });
            for (const day of [...data.daily].reverse()) {
                const entry = element('details', null, 'nui-list-item');
                entry.append(element('summary', dates.format(new Date(day.date))), formatMetrics(day));
                trend.append(entry);
            }
            if (!data.daily.length) trend.append(element('p', t('analytics.empty'), 'nui-empty-text'));

            const top = element('div', null, 'nui-list');
            const ids = data.top_posts.map(post => post.post_id);
            if (!ids.length) top.append(element('p', t('analytics.empty_posts'), 'nui-empty-text'));
            body.append(formatMetrics(data.totals), element('h3', t('analytics.daily')), trend,
                element('h3', t('analytics.top_posts')), top);
            status.textContent = '';
            if (!ids.length) return;

            for (const post of data.top_posts) {
                const entry = element('div', null, 'nui-list-item');
                const link = element('a', t('settings.trustfactors.view_post'));
                link.href = '#post/' + post.post_id;
                entry.append(link, formatMetrics(post, ['impressions', 'likes', 'reposts', 'replies', 'engagements']));
                top.append(entry);
            }
            const page = await posts.getPage({ mode: 'ids', ids, limit: ids.length });
            if (!isLatest()) return;
            const content = new Map(page.posts.map(post => [String(post.id), post.content?.trim()]));
            [...top.children].forEach((entry, index) => {
                const snippet = content.get(String(ids[index]));
                if (!snippet) return;
                const characters = [...snippet];
                entry.firstElementChild.textContent = characters.slice(0, 140).join('') + (characters.length > 140 ? '…' : '');
            });
        } catch (error) {
            console.error(error);
            if (!isLatest()) return;
            status.textContent = t('common.action_failed');
            retry.hidden = false;
        }
    }

    period.addEventListener('change', load);
    retry.addEventListener('click', load);
    await load();
}
