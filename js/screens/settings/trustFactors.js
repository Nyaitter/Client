import { formatDetailedPostTimestamp } from '../../utils/helpers.js';
import { createIconElement } from '../../icons.js';
import { t } from '../../modules/i18n.js';
import { TRUST_COLORS, trustRankLabel } from './status.js';

const SUMMARY_PATH = '/users/me/reputation/summary';
const FACTORS_PATH = '/users/me/reputation/factors';
const PAGE_LIMIT = 20;

const skeleton = () => `
    <p class="settings-help-text nui-help-text settings-trustfactors-status" role="status" aria-live="polite" data-role="status" hidden></p>
    <div class="settings-trustfactors-content" data-role="content" hidden>
        <div class="settings-trustfactors-summary">
            <div class="settings-trustfactors-score">
                <span class="settings-status-emblem" data-role="emblem"></span>
                <div class="settings-status-heading">
                    <span>${t('settings.trustfactors.current_rank')}</span>
                    <strong class="settings-status-current" data-role="rank"></strong>
                </div>
                <div class="settings-trustfactors-total">
                    <span>${t('settings.trustfactors.score')}</span>
                    <strong class="settings-trustfactors-points" data-role="score"></strong>
                </div>
            </div>
            <div class="settings-trustfactors-bar" data-role="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="${t('settings.trustfactors.progress_label')}">
                <span class="settings-trustfactors-bar-fill" data-role="bar-fill"></span>
            </div>
            <p class="settings-help-text nui-help-text settings-trustfactors-next" data-role="next"></p>
            <p class="settings-trustfactors-risk" data-role="risk" hidden>
                <span class="settings-trustfactors-risk-title">${t('settings.trustfactors.risk')}</span>
                <span class="settings-trustfactors-risk-level" data-role="risk-level"></span>
                <span class="settings-trustfactors-risk-score" data-role="risk-score"></span>
            </p>
        </div>
        <section class="settings-trustfactors-categories" data-role="categories">
            <h4 class="nui-section-title">${t('settings.trustfactors.category_heading')}</h4>
            <ul class="settings-trustfactors-catlist" data-role="catlist"></ul>
        </section>
        <p class="nui-empty-text settings-trustfactors-empty" data-role="summary-empty" hidden>${t('settings.trustfactors.empty')}</p>
        <section class="settings-trustfactors-factors" data-role="factors-section">
            <h4 class="nui-section-title" data-role="list-heading" tabindex="-1">${t('settings.trustfactors.list_heading')}</h4>
            <div class="settings-trustfactors-axis" role="group" aria-label="${t('settings.trustfactors.filter_label')}">
                <button type="button" class="is-active" data-axis="" aria-pressed="true">${t('settings.trustfactors.filter_all')}</button>
                <button type="button" data-axis="trust" aria-pressed="false">${t('settings.trustfactors.filter_trust')}</button>
                <button type="button" data-axis="risk" aria-pressed="false">${t('settings.trustfactors.filter_risk')}</button>
            </div>
            <button type="button" class="settings-trustfactors-active" data-role="active-filter" hidden>
                <span data-role="active-filter-label"></span>
                <span aria-hidden="true">×</span>
            </button>
            <p class="settings-help-text nui-help-text settings-trustfactors-list-status" role="status" aria-live="polite" data-role="list-status" hidden></p>
            <ul class="settings-trustfactors-list" data-role="factor-list"></ul>
            <div class="settings-trustfactors-list-error" data-role="list-error" hidden>
                <p class="settings-help-text nui-help-text">${t('settings.trustfactors.load_failed')}</p>
                <button type="button" class="nui-button-secondary settings-trustfactors-retry" data-role="list-retry">${t('settings.trustfactors.retry')}</button>
            </div>
            <button type="button" class="nui-button-secondary settings-trustfactors-more" data-role="more" hidden>${t('settings.trustfactors.more')}</button>
            <p class="nui-empty-text settings-trustfactors-empty" data-role="list-empty" hidden>${t('settings.trustfactors.no_match')}</p>
        </section>
    </div>
    <div class="settings-trustfactors-error" data-role="summary-error" hidden>
        <p class="settings-help-text nui-help-text">${t('settings.trustfactors.load_failed')}</p>
        <button type="button" class="nui-button-secondary settings-trustfactors-retry" data-role="summary-retry">${t('settings.trustfactors.retry')}</button>
    </div>
`;

function textOr(key, fallback) {
    const value = t(key);
    return value === key ? fallback : value;
}

function formatOne(value) {
    const number = Number(value);
    return Number.isFinite(number) ? (Math.round(number * 10) / 10).toFixed(1) : '0.0';
}

function formatPoints(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '';
    const rounded = Math.round(number * 10) / 10;
    if (rounded > 0) return `+${rounded.toFixed(1)}`;
    if (rounded < 0) return `-${Math.abs(rounded).toFixed(1)}`;
    return '0.0';
}

function postHref(item) {
    if (item?.source?.type === 'post' && item.source.id != null) {
        return `#post/${encodeURIComponent(item.source.id)}`;
    }
    const match = /^\/posts\/(\d+)$/.exec(String(item?.url || ''));
    return match ? `#post/${match[1]}` : null;
}

function validSummary(summary) {
    return Boolean(
        summary && typeof summary === 'object'
        && summary.trust && typeof summary.trust === 'object'
        && typeof summary.trust.rank === 'string'
        && Number.isFinite(Number(summary.trust.score))
        && Array.isArray(summary.categories),
    );
}

export function bindSettingsTrustFactors(root, context) {
    const panel = root.querySelector('[data-settings-panel="status-factors"]');
    if (!panel) return () => {};
    panel.querySelector('.settings-trustfactors-root')?.remove();

    const host = document.createElement('div');
    host.className = 'settings-trustfactors-root';
    host.innerHTML = skeleton();
    panel.prepend(host);

    const role = (name) => host.querySelector(`[data-role="${name}"]`);
    const statusEl = role('status');
    const content = role('content');
    const rankEl = role('rank');
    const icon = createIconElement('badge');
    icon.setAttribute('aria-hidden', 'true');
    role('emblem').append(icon);
    const scoreEl = role('score');
    const bar = role('bar');
    const barFill = role('bar-fill');
    const nextEl = role('next');
    const riskEl = role('risk');
    const riskLevelEl = role('risk-level');
    const riskScoreEl = role('risk-score');
    const categoriesBlock = role('categories');
    const catlist = role('catlist');
    const summaryEmpty = role('summary-empty');
    const factorsSection = role('factors-section');
    const listHeading = role('list-heading');
    const axisButtons = [...host.querySelectorAll('.settings-trustfactors-axis button')];
    const activeFilter = role('active-filter');
    const activeFilterLabel = role('active-filter-label');
    const listStatus = role('list-status');
    const factorList = role('factor-list');
    const listError = role('list-error');
    const listRetry = role('list-retry');
    const more = role('more');
    const listEmpty = role('list-empty');
    const summaryError = role('summary-error');
    const summaryRetry = role('summary-retry');

    const rootController = new AbortController();
    const rootSignal = rootController.signal;
    let summaryController = null;
    let listController = null;

    context?.addCleanup?.(() => {
        rootController.abort();
        summaryController?.abort();
        listController?.abort();
    });

    const state = {
        categories: [],
        categoryAxis: new Map(),
        categoryLabels: new Map(),
        axis: '',
        category: '',
        items: [],
        nextCursor: null,
        hasMore: false,
    };
    let loaded = false;
    let pending = false;
    let listRequestId = 0;

    const categoryLabel = (category, serverLabel = '') => textOr(
        `settings.trustfactors.categories.${category}.label`,
        serverLabel || state.categoryLabels.get(category) || category,
    );

    const categoryDescription = (item) => {
        if (item.visibility !== 'coarse') return '';
        const key = `settings.trustfactors.categories.${item.category}.coarse`;
        const value = t(key);
        return value === key ? '' : value;
    };

    const setStatus = (text) => {
        statusEl.hidden = !text;
        statusEl.textContent = text || '';
    };

    const setListStatus = (text) => {
        listStatus.hidden = !text;
        listStatus.textContent = text || '';
    };

    const syncFilters = () => {
        for (const button of axisButtons) {
            const active = button.dataset.axis === state.axis;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', String(active));
        }
        for (const button of catlist.querySelectorAll('.settings-trustfactors-cat')) {
            const active = Boolean(state.category)
                && button.dataset.category === state.category
                && button.dataset.axis === state.axis;
            button.setAttribute('aria-pressed', String(active));
        }
        activeFilter.hidden = !state.category;
        if (state.category) {
            const label = categoryLabel(state.category);
            activeFilterLabel.textContent = label;
            activeFilter.setAttribute('aria-label', t('settings.trustfactors.clear_category', { label }));
        }
    };

    const buildCategoryRow = (category) => {
        const entry = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'settings-trustfactors-cat';
        button.dataset.axis = category.axis;
        entry.dataset.axis = category.axis;
        button.dataset.category = category.category;
        button.setAttribute('aria-pressed', 'false');

        const label = document.createElement('span');
        label.className = 'settings-trustfactors-cat-label';
        label.textContent = categoryLabel(category.category, category.label);

        const count = document.createElement('span');
        count.className = 'settings-trustfactors-cat-count';
        count.textContent = t('settings.trustfactors.count', { count: Number(category.count) || 0 });

        const points = document.createElement('span');
        points.className = 'settings-trustfactors-cat-points';
        if (Number(category.points) < 0) points.classList.add('is-negative');
        points.textContent = formatPoints(category.points);

        const chevron = document.createElement('span');
        chevron.className = 'settings-trustfactors-chevron';
        chevron.setAttribute('aria-hidden', 'true');
        button.append(label, count, points, chevron);
        entry.append(button);
        return entry;
    };

    const buildFactorItem = (item) => {
        const entry = document.createElement('li');
        entry.className = 'settings-trustfactors-factor';
        entry.dataset.id = String(item.id ?? '');
        entry.dataset.axis = item.axis || '';

        const main = document.createElement('div');
        main.className = 'settings-trustfactors-factor-main';
        const labelText = categoryLabel(item.category, typeof item.label === 'string' ? item.label : '');
        const descriptionText = categoryDescription(item);

        const title = document.createElement('p');
        title.className = 'settings-trustfactors-factor-title';
        title.textContent = labelText;
        main.append(title);

        if (descriptionText && descriptionText !== labelText) {
            const description = document.createElement('p');
            description.className = 'settings-trustfactors-factor-desc';
            description.textContent = descriptionText;
            main.append(description);
        }

        if (typeof item.occurredAt === 'string' && item.occurredAt) {
            const meta = document.createElement('time');
            meta.className = 'settings-trustfactors-factor-meta';
            meta.dateTime = item.occurredAt;
            meta.textContent = formatDetailedPostTimestamp(item.occurredAt);
            main.append(meta);
        }

        const side = document.createElement('div');
        side.className = 'settings-trustfactors-factor-side';
        const effective = Number(item.effective ?? item.points);
        const points = document.createElement('span');
        points.className = 'settings-trustfactors-factor-points';
        if (effective < 0) points.classList.add('is-negative');
        points.textContent = formatPoints(effective);
        side.append(points);

        const href = postHref(item);
        if (href) {
            const link = document.createElement('a');
            link.className = 'settings-trustfactors-factor-link';
            link.href = href;
            link.textContent = t('settings.trustfactors.view_post');
            side.append(link);
        }

        entry.append(main, side);
        return entry;
    };

    const renderSummary = (summary) => {
        const trust = summary.trust;
        const risk = summary.risk && typeof summary.risk === 'object'
            ? summary.risk
            : { score: 0, level: 'notice', label: '' };

        state.categories = summary.categories.filter((category) => (
            category && typeof category === 'object'
            && typeof category.category === 'string'
            && typeof category.axis === 'string'
        ));
        state.categoryAxis = new Map(state.categories.map((category) => [category.category, category.axis]));
        state.categoryLabels = new Map();
        for (const category of state.categories) {
            if (typeof category.label === 'string' && category.label) {
                state.categoryLabels.set(category.category, category.label);
            }
        }

        const score = Number(trust.score);
        const nextAt = Number(trust.nextAt) > 0 ? Number(trust.nextAt) : null;
        const rankColor = TRUST_COLORS[trust.rank] || TRUST_COLORS.Unknown;
        rankEl.textContent = trustRankLabel(trust.rank);
        host.style.setProperty('--trust-rank-color', rankColor);
        scoreEl.textContent = nextAt ? `${formatOne(score)} / ${nextAt}` : formatOne(score);

        const ratio = nextAt ? Math.max(0, Math.min(1, score / nextAt)) : 1;
        barFill.style.width = `${Math.round(ratio * 100)}%`;
        bar.hidden = !(trust.nextRank && nextAt);
        if (!bar.hidden) {
            bar.setAttribute('aria-valuemax', String(nextAt));
            bar.setAttribute('aria-valuenow', String(Math.max(0, Math.min(nextAt, score))));
            bar.setAttribute('aria-valuetext', scoreEl.textContent);
        }

        if (trust.nextRank && nextAt) {
            const remaining = Math.max(0, nextAt - score);
            nextEl.textContent = t('settings.trustfactors.next_rank', {
                rank: trustRankLabel(trust.nextRank),
                remaining: formatOne(remaining),
            });
        } else if (trust.nextRank) {
            nextEl.textContent = t('settings.trustfactors.next_rank_no_target', { rank: trustRankLabel(trust.nextRank) });
        } else {
            nextEl.textContent = t('settings.trustfactors.top_rank');
        }

        const riskScore = Number(risk.score);
        if (Number.isFinite(riskScore) && riskScore > 0) {
            riskEl.hidden = false;
            riskLevelEl.textContent = textOr(
                `settings.trustfactors.risk_level.${risk.level}`,
                typeof risk.label === 'string' && risk.label ? risk.label : String(risk.level || ''),
            );
            riskScoreEl.textContent = formatOne(riskScore);
        } else {
            riskEl.hidden = true;
        }

        catlist.replaceChildren(...state.categories.map(buildCategoryRow));
        syncFilters();
    };

    const renderFactors = () => {
        factorList.replaceChildren(...state.items.map(buildFactorItem));
        listEmpty.hidden = state.items.length > 0;
        listError.hidden = true;
        more.hidden = !(state.hasMore && state.nextCursor);
    };

    const loadFactors = async ({ append }) => {
        if (!append) {
            listController?.abort();
            listController = null;
            state.items = [];
            state.nextCursor = null;
            state.hasMore = false;
        }
        const requestId = ++listRequestId;
        const controller = new AbortController();
        listController = controller;
        const query = { limit: PAGE_LIMIT };
        if (state.axis) query.axis = state.axis;
        if (state.category) query.category = state.category;
        if (append && state.nextCursor) query.cursor = state.nextCursor;

        listError.hidden = true;
        if (append) {
            more.disabled = true;
            more.setAttribute('aria-busy', 'true');
            more.textContent = t('settings.trustfactors.loading');
        } else {
            factorList.replaceChildren();
            listEmpty.hidden = true;
            more.hidden = true;
            setListStatus(t('settings.trustfactors.loading'));
        }

        try {
            const page = await globalThis.NyaitterClientInstance.request('GET', FACTORS_PATH, {
                query,
                signal: controller.signal,
            });
            if (rootSignal.aborted || controller.signal.aborted || requestId !== listRequestId || !host.isConnected) return;
            if (!page || !Array.isArray(page.items)) throw new Error('Invalid reputation factors');
            const incoming = page.items.filter((item) => item && typeof item === 'object');
            if (append) {
                const seen = new Set(state.items.map((item) => String(item.id)));
                state.items = [...state.items, ...incoming.filter((item) => !seen.has(String(item.id)))];
            } else {
                state.items = incoming;
            }
            state.nextCursor = typeof page.nextCursor === 'string' && page.nextCursor ? page.nextCursor : null;
            state.hasMore = Boolean(page.hasMore && state.nextCursor);
            setListStatus('');
            const moreHadFocus = append && document.activeElement === more;
            renderFactors();
            if (moreHadFocus && more.hidden) listHeading.focus();

        } catch (error) {
            if (rootSignal.aborted || controller.signal.aborted || requestId !== listRequestId) return;
            console.error('[settings/trustfactors] 項目の取得に失敗しました', error);
            setListStatus('');
            if (!append) factorList.replaceChildren();
            listEmpty.hidden = true;
            more.hidden = true;
            listError.hidden = false;
        } finally {
            if (listController === controller) listController = null;
            if (requestId === listRequestId) {
                more.disabled = false;
                more.removeAttribute('aria-busy');
                more.textContent = t('settings.trustfactors.more');
            }
        }
    };

    const applyAxis = (axis) => {
        state.axis = axis;
        if (!axis || (state.category && state.categoryAxis.get(state.category) !== axis)) {
            state.category = '';
        }
        syncFilters();
        void loadFactors({ append: false });
    };

    const applyCategory = (button) => {
        const axis = button.dataset.axis || '';
        const category = button.dataset.category || '';
        const togglingOff = state.axis === axis && state.category === category;
        if (togglingOff) {
            state.axis = '';
            state.category = '';
        } else {
            state.axis = axis;
            state.category = category;
        }
        syncFilters();
        void loadFactors({ append: false });
        if (!togglingOff) {
            listHeading.focus({ preventScroll: true });
            listHeading.scrollIntoView({ block: 'start' });
        }
    };

    for (const button of axisButtons) {
        button.addEventListener('click', () => {
            if (button.dataset.axis === state.axis) return;
            applyAxis(button.dataset.axis);
        });
    }
    activeFilter.addEventListener('click', () => {
        state.category = '';
        axisButtons.find((button) => button.dataset.axis === state.axis)?.focus();
        syncFilters();
        void loadFactors({ append: false });
    });
    catlist.addEventListener('click', (event) => {
        const button = event.target.closest('.settings-trustfactors-cat');
        if (button) applyCategory(button);
    });
    more.addEventListener('click', () => {
        if (more.disabled || !state.hasMore || !state.nextCursor) return;
        void loadFactors({ append: true });
    });
    summaryRetry.addEventListener('click', () => {
        void load();
    });
    listRetry.addEventListener('click', () => {
        if (listError.hidden) return;
        void loadFactors({ append: state.items.length > 0 && Boolean(state.nextCursor) });
    });

    async function load() {
        if (pending || loaded || rootSignal.aborted) return;
        pending = true;
        summaryController?.abort();
        const controller = new AbortController();
        summaryController = controller;
        panel.setAttribute('aria-busy', 'true');
        summaryError.hidden = true;
        content.hidden = true;
        setStatus(t('settings.trustfactors.loading'));
        try {
            const summary = await globalThis.NyaitterClientInstance.request('GET', SUMMARY_PATH, {
                signal: controller.signal,
            });
            if (rootSignal.aborted || controller.signal.aborted || !host.isConnected) return;
            if (!validSummary(summary)) throw new Error('Invalid reputation summary');
            renderSummary(summary);
            loaded = true;
            summaryError.hidden = true;
            setStatus('');
            content.hidden = false;
            if (state.categories.length === 0) {
                categoriesBlock.hidden = true;
                factorsSection.hidden = true;
                summaryEmpty.hidden = false;
            } else {
                categoriesBlock.hidden = false;
                factorsSection.hidden = false;
                summaryEmpty.hidden = true;
                void loadFactors({ append: false });
            }
        } catch (error) {
            if (rootSignal.aborted || controller.signal.aborted || !host.isConnected) return;
            console.error('[settings/trustfactors] 内訳の表示に失敗しました', error);
            setStatus('');
            content.hidden = true;
            summaryError.hidden = false;
        } finally {
            if (summaryController === controller) summaryController = null;
            pending = false;
            panel.setAttribute('aria-busy', 'false');
        }
    }

    return load;
}
