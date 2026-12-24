import { DOM } from '../dom.js';
import { t, getLanguage } from '../modules/i18n.js';
import { initTabGroup, scrollTabIntoCenter } from '../modules/tabSwipe.js';
import { getCurrentUser } from '../state.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';
import { escapeHTML, getUserDisplayId } from '../utils/helpers.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import { formatEngagementRate } from '../utils/engagementRate.js';
import { bindRankingHistory, formatRankingScore } from './rankingHistory.js';

const scopes = { users: 'notifview.filter_users', posts: 'ranking.posts' };
const metrics = {
    users: { followers: 'profile.followers_label', posts: 'ranking.posts', likes: 'nav.likes', impressions: 'activity.impressions', aneus: 'activity.average_engagement', aneus_rate: 'activity.average_engagement_rate' },
    posts: { likes: 'nav.likes', replies: 'notifview.type_reply', impressions: 'activity.impressions', aneus: 'activity.average_engagement', aneus_rate: 'activity.average_engagement_rate' },
};
const text = key => escapeHTML(t(key));
const dash = '—';

function renderTabs(items, selected, group) {
    return Object.entries(items).map(([key, label]) => {
        const active = key === selected;
        return `<button type="button" id="ranking-${group}-${key}" class="nui-tab${active ? ' active is-active' : ''}" role="tab" data-tab="${key}" aria-controls="ranking-results" aria-selected="${active}" tabindex="${active ? 0 : -1}">${text(label)}</button>`;
    }).join('');
}

function entryLink(entry, posts, rank = '', score = '') {
    const { user, post } = entry;
    const id = posts ? post?.id : user?.id;
    if (id == null || !/^\d+$/.test(String(id)) || !user) return '';
    const handle = getUserDisplayId(user);
    const name = user.name || user.scid || handle;
    const excerpt = posts ? post.content?.trim() || `#${id}` : handle;
    // The snapshot already contains the avatar reference, including null when unset.
    const avatar = userAvatarAttributes(user.icon_data ? user : { ...user, icon_available: false });
    return `<a class="ranking-entry nui-list-item" href="#${posts ? 'post' : 'profile'}/${id}">
        ${rank}<img class="ranking-avatar" ${avatar} alt="" loading="lazy">
        <span class="ranking-identity nui-list-copy"><b class="nui-list-title" dir="auto">${escapeHTML(name)}</b>
        <span class="nui-list-meta" dir="auto">${escapeHTML(excerpt)}</span></span>${score}</a>`;
}

function ensureRankingStyles() {
    const existing = document.getElementById('ranking-styles');
    if (existing) return existing;
    const link = document.createElement('link');
    link.id = 'ranking-styles';
    link.rel = 'stylesheet';
    link.href = new URL('../../css/ranking.css', import.meta.url).href;
    document.head.append(link);
    return link;
}

export async function showRankingScreen(showScreenFn) {
    if (location.hash !== '#ranking') return;
    const styles = ensureRankingStyles();
    DOM.pageHeaderMain.innerHTML = `<h2 id="page-title" class="nui-heading">${text('nav.ranking')}</h2>`;
    showScreenCompat('ranking-screen', showScreenFn);
    const screen = document.getElementById('ranking-screen');
    const context = getActiveScreenContext();
    const userId = getCurrentUser()?.id;
    const saved = history.state?.ranking;
    let scope = saved?.userId === userId && Object.hasOwn(scopes, saved.scope) ? saved.scope : 'users';
    let metric = saved?.userId === userId && Object.hasOwn(metrics[scope], saved.metric) ? saved.metric : Object.keys(metrics[scope])[0];
    screen.innerHTML = `<div id="ranking-scopes" class="ranking-tabs nui-tabs" data-nui="tabs" role="tablist" aria-label="${text('nav.ranking')}"></div>
        <div id="ranking-metrics" class="ranking-tabs nui-tabs" data-nui="tabs" role="tablist" aria-label="${text('ranking.score')}"></div>
        <section id="ranking-results" role="tabpanel" aria-live="polite"></section>`;
    const scopeBar = screen.querySelector('#ranking-scopes');
    const metricBar = screen.querySelector('#ranking-metrics');
    const results = screen.querySelector('#ranking-results');
    const locale = getLanguage();
    const number = new Intl.NumberFormat(locale === 'emoji' ? 'ja' : locale);
    const value = n => Number.isSafeInteger(n) && n >= 0 ? number.format(n) : dash;
    const score = n => metric === 'aneus_rate' ? formatEngagementRate(n, locale) : formatRankingScore(number, n);
    let pending;
    const current = () => !context?.signal.aborted && location.hash === '#ranking' && getCurrentUser()?.id === userId && results.isConnected;

    function render(data, signal) {
        const posts = scope === 'posts';
        const { me, top } = data;
        results.innerHTML = `<section class="ranking-own"><h3>${text('ranking.mine')}</h3>
            <button type="button" class="ranking-own-values" aria-controls="ranking-history" aria-expanded="false">
            <span><small>${text('ranking.rank')}</small><strong>${value(me?.rank)}</strong></span>
            <span><small>${text('ranking.score')}</small><strong>${score(me?.score)}</strong></span></button>
            <div id="ranking-history" hidden></div>
            ${me ? entryLink(me, posts) : ''}</section>
            ${top.length ? `<ol class="ranking-leaders nui-list">${top.slice(0, 10).map(entry => `<li>${entryLink(entry, posts,
                `<b class="ranking-position" aria-label="${text('ranking.rank')}: ${value(entry.rank)}">${value(entry.rank)}</b>`,
                `<b class="ranking-score" aria-label="${text('ranking.score')}: ${score(entry.score)}">${score(entry.score)}</b>`)}
                </li>`).join('')}</ol>`
                : `<p class="list-empty-message nui-empty-text">${text(posts ? 'tabbed.empty_posts' : 'tabbed.empty_users')}</p>`}`;
        bindRankingHistory(results.querySelector('.ranking-own-values'), results.querySelector('#ranking-history'), data, signal);
    }

    async function load() {
        pending?.abort();
        pending = new AbortController();
        const { signal } = pending;
        results.setAttribute('aria-labelledby', `ranking-metric-${metric}`);
        results.setAttribute('aria-busy', 'true');
        results.innerHTML = `<p class="ranking-status nui-empty-text" role="status">${text('common.loading')}</p>`;
        try {
            const data = await globalThis.NyaitterClientInstance.request('GET', `/ranking/daily/${scope}/${metric}`, { signal });
            if (signal.aborted || !current()) return;
            if (data?.scope !== scope || data.metric !== metric || !Array.isArray(data.top)) throw new Error('Invalid ranking');
            render(data, signal);
        } catch (error) {
            if (signal.aborted || !current()) return;
            const notReady = error?.data?.code === 'RANKING_NOT_READY' || error?.code === 'RANKING_NOT_READY';
            results.innerHTML = `<div class="ranking-status"><p role="status">${text(notReady ? 'ranking.not_ready' : 'profile.load_failed_short')}</p>
                <button type="button" class="nui-button-secondary">${text('common.retry')}</button></div>`;
            results.querySelector('button').addEventListener('click', load, { once: true });
        } finally {
            if (!signal.aborted && current()) results.removeAttribute('aria-busy');
        }
    }

    scopeBar.innerHTML = renderTabs(scopes, scope, 'scope');
    metricBar.innerHTML = renderTabs(metrics[scope], metric, 'metric');
    function bind(bar, isScope) {
        return initTabGroup({
            container: bar, tabSelector: '[data-tab]', enableSwipe: !isScope,
            groupId: isScope ? 'ranking-scopes' : 'ranking-metrics',
            onTabChange(key, selected) {
                if (key === (isScope ? scope : metric)) return;
                if (isScope) {
                    scope = key;
                    metric = Object.keys(metrics[key])[0];
                    metricBar.innerHTML = renderTabs(metrics[scope], metric, 'metric');
                } else metric = key;
                bar.querySelectorAll('[role=tab]').forEach(button => {
                    button.classList.toggle('is-active', button === selected);
                    button.tabIndex = button === selected ? 0 : -1;
                });
                history.replaceState({ ...history.state, ranking: { userId, scope, metric } }, '');
                return load();
            },
        });
    }
    const controllers = [bind(scopeBar, true), bind(metricBar, false)];
    if (saved?.scope === scope && saved.metric === metric && saved.userId === userId) {
        const selected = metricBar.querySelector('[aria-selected="true"]');
        const revealRestoredMetric = () => {
            if (!current() || !selected.isConnected || selected.getAttribute('aria-selected') !== 'true') return;
            const tab = selected.getBoundingClientRect();
            const bar = metricBar.getBoundingClientRect();
            if (tab.left < bar.left - 1 || tab.right > bar.right + 1) scrollTabIntoCenter(selected);
        };
        if (styles.sheet) revealRestoredMetric();
        else styles.addEventListener('load', revealRestoredMetric, { once: true, signal: context?.signal });
    }
    context?.addCleanup(() => {
        pending?.abort();
        controllers.forEach(controller => controller.destroy());
        results.replaceChildren();
    });
    document.addEventListener('current-user-change', () => {
        if (getCurrentUser()?.id !== userId) {
            pending?.abort();
            results.replaceChildren();
        }
    }, { signal: context?.signal });
    return load();
}
