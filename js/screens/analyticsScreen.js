import { showLoadingStatus } from '../utils/loadingIndicator.js';
import { postTextWithoutUrlAttachments } from '../utils/urlAttachment.js';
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

function formatValue(key, value, number, percent) {
    return key === 'engagement_rate' ? percent.format(value) : number.format(value);
}

function formatMetrics(data, { number, percent }, keys = Object.keys(metrics)) {
    const list = element('dl', null, 'collection-metrics');
    for (const key of keys) {
        if (data[key] == null) continue;
        list.append(element('dt', t(metrics[key])), element('dd', formatValue(key, data[key], number, percent)));
    }
    return list;
}

function summaryStrip(totals, number) {
    const strip = element('div', null, 'analytics-summary');
    for (const key of ['impressions', 'engagements', 'followers', 'posts']) {
        if (totals[key] == null) continue;
        const item = element('div', null, 'analytics-summary-item');
        item.append(element('span', t(metrics[key]), 'analytics-summary-label'));
        item.append(element('strong', number.format(totals[key]), 'analytics-summary-value'));
        strip.append(item);
    }
    return strip;
}

function trendChart(daily, number) {
    const chart = element('div', null, 'analytics-chart');
    const frame = element('div', null, 'analytics-chart-frame');
    const scale = element('div', null, 'analytics-chart-scale');
    const plot = element('div', null, 'analytics-chart-plot');
    const peak = Math.max(1, ...daily.map((day) => Number(day.impressions) || 0));
    const magnitude = 10 ** Math.floor(Math.log10(peak));
    const normalized = peak / magnitude;
    const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
    const max = nice * magnitude;
    const ticks = [max, max / 2, 0];
    for (const tick of ticks) scale.append(element('span', number.format(tick)));
    for (const day of daily) {
        const bar = element('span', null, 'analytics-chart-bar');
        const value = Number(day.impressions) || 0;
        bar.style.setProperty('--bar', String(Math.max(0.04, value / max)));
        bar.title = `${day.date} ${value}`;
        plot.append(bar);
    }
    frame.append(scale, plot);
    const axis = element('div', null, 'analytics-chart-axis');
    const short = new Intl.DateTimeFormat(getLanguage(), { month: 'numeric', day: 'numeric', timeZone: 'UTC' });
    if (daily.length) {
        axis.append(element('span', short.format(new Date(daily[0].date))));
        axis.append(element('span', short.format(new Date(daily.at(-1).date))));
    }
    chart.append(frame, axis);
    return chart;
}

export async function showAnalyticsScreen(_, showScreenFn) {
    const view = openCollectionScreen('analytics', t('nav.analytics'), showScreenFn);
    if (!view) return;
    const { actions, status, body, isCurrent } = view;
    const { analytics, posts } = globalThis.NyaitterClientInstance;
    const period = element('select', null, 'nui-input analytics-period-select');
    period.setAttribute('aria-label', t('analytics.period'));
    const pills = element('div', null, 'analytics-period');
    pills.setAttribute('role', 'group');
    pills.setAttribute('aria-label', t('analytics.period'));
    for (const days of [7, 28]) {
        const option = element('option', t('analytics.days', { days }));
        option.value = days;
        period.append(option);
        const pill = element('button', t('analytics.days', { days }), 'analytics-period-pill');
        pill.type = 'button';
        pill.dataset.days = String(days);
        pill.addEventListener('click', () => {
            if (period.value === String(days)) return;
            period.value = String(days);
            period.dispatchEvent(new Event('change'));
        });
        pills.append(pill);
    }
    period.value = '28';
    const retry = collectionButton(t('common.retry'));
    retry.hidden = true;
    actions.append(pills, period, retry);
    period.hidden = true;

    function syncPills() {
        for (const pill of pills.querySelectorAll('.analytics-period-pill')) {
            const active = pill.dataset.days === period.value;
            pill.classList.toggle('is-active', active);
            pill.setAttribute('aria-pressed', String(active));
        }
    }

    let request = 0;
    async function load() {
        const revision = ++request;
        const isLatest = () => isCurrent() && revision === request;
        retry.hidden = true;
        syncPills();
        showLoadingStatus(status);
        body.replaceChildren();
        try {
            const data = await analytics.overview({ days: Number(period.value) });
            if (!isLatest()) return;
            const language = getLanguage();
            const formats = {
                number: new Intl.NumberFormat(language),
                percent: new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 2 }),
            };
            const trend = element('details', null, 'analytics-daily');
            trend.append(element('summary', t('ranking.history_values')));
            const dates = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' });
            for (const day of [...data.daily].reverse()) {
                const entry = element('div', null, 'analytics-daily-item');
                entry.append(element('h4', dates.format(new Date(day.date))), formatMetrics(day, formats));
                trend.append(entry);
            }
            if (!data.daily.length) trend.append(element('p', t('analytics.empty'), 'nui-empty-text'));

            const top = element('div', null, 'analytics-top');
            const ids = data.top_posts.map(post => post.post_id);
            if (!ids.length) top.append(element('p', t('analytics.empty_posts'), 'nui-empty-text'));
            body.append(
                summaryStrip(data.totals, formats.number),
                element('h3', t('analytics.daily'), 'collection-section-title'),
                trendChart(data.daily, formats.number),
                trend,
                element('h3', t('analytics.top_posts'), 'collection-section-title'),
                top,
                formatMetrics(data.totals, formats, ['likes', 'reposts', 'replies', 'bookmarks', 'engagement_rate', 'follower_change']),
            );
            status.textContent = '';
            if (!ids.length) return;

            for (const post of data.top_posts) {
                const entry = element('div', null, 'collection-row analytics-top-row');
                const link = element('a', t('settings.trustfactors.view_post'), 'collection-row-title');
                link.href = '#post/' + post.post_id;
                entry.append(link, formatMetrics(post, formats, ['impressions', 'likes', 'reposts', 'replies', 'engagements']));
                top.append(entry);
            }
            const page = await posts.getPage({ mode: 'ids', ids, limit: ids.length });
            if (!isLatest()) return;
            const content = new Map(page.posts.map(post => [String(post.id), postTextWithoutUrlAttachments(post.content).trim()]));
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
