import { DOM } from '../dom.js';
import { t, getLanguage } from '../modules/i18n.js';
import { ICONS } from '../icons.js';
import { getCurrentUser } from '../state.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { showLoading } from '../utils/helpers.js';

const PRIMARY_METRICS = ['impressions', 'engagements', 'followers', 'posts'];
const SECONDARY_METRICS = [
    'likes', 'reposts', 'replies', 'bookmarks', 'engagement_rate', 'follower_change',
];

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

function formatMetric(key, value) {
    if (value == null || Number.isNaN(Number(value))) return '—';
    const locale = getLanguage() || document.documentElement.lang || 'ja';
    if (key === 'engagement_rate') {
        return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(Number(value));
    }
    return Number(value).toLocaleString(locale);
}

function formatDayLabel(value) {
    const raw = String(value || '');
    const match = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${Number(match[2])}/${Number(match[3])}`;
    return raw;
}

export async function showAnalyticsScreen(_, showScreenFn) {
    const title = el('h2', 'nui-heading', t('nav.analytics'));
    title.id = 'page-title';
    DOM.pageHeaderMain.replaceChildren(title);
    showScreenCompat('analytics-screen', showScreenFn);
    const screen = document.getElementById('analytics-screen');
    const context = getActiveScreenContext();
    const userId = getCurrentUser()?.id;
    const isCurrent = () => !context?.signal.aborted && getCurrentUser()?.id === userId;
    const root = el('div', 'lg-screen');
    const status = el('p', 'lg-status');
    status.setAttribute('role', 'status');
    const toolbar = el('div', 'lg-toolbar');
    toolbar.setAttribute('role', 'group');
    toolbar.setAttribute('aria-label', t('analytics.period'));
    let days = 28;
    const body = el('div', 'lg-screen');
    body.style.padding = '0';
    root.append(toolbar, status, body);
    screen.replaceChildren(root);
    showLoading(false);

    const paintPeriod = () => {
        toolbar.replaceChildren();
        for (const value of [7, 28]) {
            const pill = el('button', 'lg-pill' + (days === value ? ' is-active' : ''), t('analytics.days', { days: value }));
            pill.type = 'button';
            pill.addEventListener('click', () => {
                days = value;
                paintPeriod();
                void load();
            });
            toolbar.append(pill);
        }
    };

    const load = async () => {
        status.textContent = t('common.loading');
        body.replaceChildren();
        try {
            const data = await globalThis.NyaitterClientInstance.analytics.overview({ days });
            if (!isCurrent()) return;
            const totals = data?.totals || data || {};
            const layout = el('div', 'lg-analytics-layout');
            const main = el('div', 'lg-list-stack');
            const side = el('div', 'lg-list-stack');

            const primary = el('div', 'lg-stat-grid');
            let hasMetric = false;
            for (const key of PRIMARY_METRICS) {
                if (!Object.hasOwn(totals, key)) continue;
                hasMetric = true;
                const card = el('div', 'lg-stat-card is-primary');
                card.append(el('div', 'lg-stat-label', t('analytics.' + key)), el('div', 'lg-stat-value', formatMetric(key, totals[key])));
                primary.append(card);
            }
            if (primary.childElementCount) main.append(primary);

            const daily = Array.isArray(data?.daily) ? data.daily : [];
            const trend = el('div', 'lg-glass-card lg-trend-card');
            trend.append(el('div', 'lg-section-title', t('analytics.daily')));
            if (!daily.length) {
                const empty = el('div', 'lg-empty');
                empty.append(el('p', null, t('analytics.empty')));
                trend.append(empty);
            } else {
                const values = daily.map((day) => Number(day.engagements ?? day.impressions ?? day.posts ?? 0));
                const max = Math.max(1, ...values);
                const bars = el('div', 'lg-trend-bars');
                daily.forEach((day, index) => {
                    const bar = el('div', 'lg-trend-bar');
                    bar.style.height = `${Math.max(8, (values[index] / max) * 100)}%`;
                    bar.title = `${day.date || ''} ${formatMetric('engagements', values[index])}`;
                    bars.append(bar);
                });
                const labels = el('div', 'lg-trend-labels');
                labels.append(el('span', null, formatDayLabel(daily[0]?.date)), el('span', null, formatDayLabel(daily.at(-1)?.date)));
                trend.append(bars, labels);
            }
            main.append(trend);

            const secondary = el('div', 'lg-metric-group');
            secondary.append(el('div', 'lg-section-title', t('analytics.details')));
            const rows = el('div', 'lg-metric-rows');
            for (const key of SECONDARY_METRICS) {
                if (!Object.hasOwn(totals, key)) continue;
                hasMetric = true;
                const row = el('div', 'lg-metric-row');
                row.append(el('span', 'lg-stat-label', t('analytics.' + key)), el('span', null, formatMetric(key, totals[key])));
                rows.append(row);
            }
            if (rows.childElementCount) {
                secondary.append(rows);
                side.append(secondary);
            }

            const top = Array.isArray(data?.top_posts) ? data.top_posts : [];
            side.append(el('h3', 'lg-section-title', t('analytics.top_posts')));
            if (!top.length) {
                const empty = el('div', 'lg-empty');
                const mark = el('div', 'lg-empty-icon');
                mark.innerHTML = ICONS.analytics;
                empty.append(mark, el('p', null, t('analytics.empty_posts')));
                side.append(empty);
            } else {
                const ids = top.map((post) => post.post_id).filter(Boolean);
                let hydrated = [];
                if (ids.length) {
                    const page = await globalThis.NyaitterClientInstance.posts.getPage({
                        mode: 'ids',
                        ids: ids.join(','),
                    }).catch(() => null);
                    hydrated = Array.isArray(page?.posts) ? page.posts : [];
                }
                const byId = new Map(hydrated.map((post) => [Number(post.id), post]));
                for (const post of top) {
                    const full = byId.get(Number(post.post_id));
                    const card = el('a', 'lg-glass-card lg-top-post');
                    card.href = '#post/' + post.post_id;
                    const author = full?.author?.name || full?.author?.handle_id;
                    card.append(el('div', 'lg-list-card-title', full?.content || author || ('#' + post.post_id)));
                    if (author && full?.content) {
                        card.append(el('div', 'lg-list-card-meta', author));
                    }
                    const metrics = el('div', 'lg-top-post-metrics');
                    for (const key of ['impressions', 'likes', 'reposts', 'replies', 'engagements']) {
                        if (post[key] == null) continue;
                        metrics.append(el('span', null, `${t('analytics.' + key)} ${formatMetric(key, post[key])}`));
                    }
                    card.append(metrics);
                    side.append(card);
                }
            }

            layout.append(main, side);
            body.append(layout);
            if (!hasMetric && !daily.length && !top.length) {
                const empty = el('div', 'lg-empty');
                const mark = el('div', 'lg-empty-icon');
                mark.innerHTML = ICONS.analytics;
                empty.append(mark, el('p', null, t('analytics.empty')));
                body.append(empty);
            }
            status.textContent = '';
        } catch (error) {
            if (isCurrent()) status.textContent = error?.message || t('common.action_failed');
        }
    };

    paintPeriod();
    await load();
}
