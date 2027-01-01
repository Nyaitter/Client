import { t } from '../../modules/i18n.js';
import { showLoadingStatus } from '../../utils/loadingIndicator.js';
import { ICONS } from '../../icons.js';
import '../../iconsExtra.js';

export const TRUST_COLORS = {
    Trusted: '#6416ff',
    Reliable: '#80b3ff',
    Credible: '#c2ffb3',
    Neutral: '#cccccc',
    Nuisance: '#d97706',
    Banned: '#660000',
    Unknown: '#808080',
};

export function trustRankLabel(rank, fallback = '') {
    const name = String(rank || '');
    if (!name) return fallback;
    const key = `status.rank.${name}`;
    const label = t(key);
    return label === key ? (fallback || name) : label;
}

export function bindSettingsStatus(root, context, fetchStatus = signal => globalThis.NyaitterClientInstance.users.getStatus({ signal })) {
    const group = root.querySelector('[data-settings-panel="status"]');
    if (!group) return () => {};
    const previousRoot = group.querySelector('.settings-status-root');
    if (previousRoot) previousRoot.remove();
    const statusRoot = document.createElement('div');
    statusRoot.className = 'settings-status-root';
    statusRoot.innerHTML = `
        <p class="settings-help-text nui-help-text" role="status" aria-live="polite" id="settings-status-message"></p>
        <button type="button" class="nui-button-secondary settings-status-retry" hidden></button>
        <div class="settings-status-category" id="settings-status-panel-trust"></div>`;
    group.prepend(statusRoot);

    const panel = statusRoot.querySelector('.settings-status-category');
    const message = statusRoot.querySelector('#settings-status-message');
    const retry = statusRoot.querySelector('.settings-status-retry');
    retry.textContent = t('settings.trustfactors.retry');
    const controller = new AbortController();
    context?.addCleanup(() => controller.abort());
    let loaded = false;
    let pending = false;

    const rankColor = (item) => TRUST_COLORS[String(item?.rank ?? item)] || TRUST_COLORS.Unknown;

    const renderDetails = (detail, status) => {
        const rank = document.createElement('h4');
        rank.className = 'settings-status-rank';
        rank.textContent = trustRankLabel(status.rank, status.label);
        detail.style.setProperty('--trust-rank-color', rankColor(status));
        const description = document.createElement('p');
        description.className = 'settings-help-text nui-help-text';
        description.textContent = status.description;
        const section = document.createElement('div');
        section.className = 'settings-status-details';
        const heading = document.createElement('h5');
        heading.textContent = t('status.situation');
        const list = document.createElement('ul');
        const items = [...(status.benefits || []), ...(status.restrictions || [])];
        for (const text of items.length ? items : [t('status.none')]) {
            const item = document.createElement('li');
            item.textContent = text;
            list.append(item);
        }
        section.append(heading, list);
        detail.replaceChildren(rank, description, section);
    };

    const render = (status) => {
        const hero = document.createElement('div');
        hero.className = 'settings-status-hero';
        hero.style.setProperty('--trust-rank-color', rankColor(status));
        const headingGroup = document.createElement('div');
        headingGroup.className = 'settings-status-heading';
        const currentLabel = document.createElement('span');
        currentLabel.textContent = t('settings.trustfactors.current_rank');
        const current = document.createElement('p');
        current.className = 'settings-status-current';
        current.textContent = trustRankLabel(status.rank, status.label);
        headingGroup.append(currentLabel, current);
        if (typeof status.estimatedAge === 'number') {
            const age = document.createElement('p');
            age.className = 'settings-status-estimated-age';
            age.textContent = t('status.estimated_age', { age: status.estimatedAge });
            headingGroup.append(age);
        }
        const factorsLink = document.createElement('a');
        factorsLink.className = 'settings-status-factors-link settings-menu-row';
        factorsLink.href = '#settings/status/factors';
        const factorsTitle = document.createElement('span');
        factorsTitle.className = 'settings-menu-row-title';
        factorsTitle.textContent = t('settings.trustfactors.entry');
        const factorsChevron = document.createElement('span');
        factorsChevron.className = 'settings-menu-row-chevron';
        factorsChevron.setAttribute('aria-hidden', 'true');
        factorsChevron.innerHTML = ICONS.chevron_down;
        factorsLink.append(factorsTitle, factorsChevron);
        hero.append(headingGroup, factorsLink);

        const rankList = document.createElement('div');
        rankList.className = 'settings-status-list';
        const heading = document.createElement('h4');
        heading.className = 'nui-section-title';
        heading.textContent = t('status.rank_list');
        const list = document.createElement('ul');
        list.className = 'settings-status-ranks';
        const comparison = document.createElement('div');
        comparison.className = 'settings-status-comparison';
        const detail = document.createElement('div');
        detail.id = 'settings-status-detail-trust';
        detail.className = 'settings-status-card';
        detail.setAttribute('aria-live', 'polite');
        const ranks = Array.isArray(status.ranks) && status.ranks.length ? status.ranks : [status];
        const buttons = [];
        for (const item of ranks) {
            const isCurrent = item.rank === status.rank;
            const entry = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'settings-status-rank-button';
            button.setAttribute('aria-controls', detail.id);
            button.setAttribute('aria-pressed', String(isCurrent));
            const indicator = document.createElement('span');
            indicator.className = 'settings-status-indicator';
            indicator.setAttribute('aria-hidden', 'true');
            indicator.style.setProperty('--trust-rank-color', rankColor(item));
            const label = document.createElement('span');
            label.textContent = trustRankLabel(item.rank, item.label);
            button.append(indicator, label);
            if (isCurrent) {
                const badge = document.createElement('span');
                badge.className = 'settings-status-current-badge';
                badge.textContent = t('status.current_badge');
                button.append(badge);
            }
            button.addEventListener('click', () => {
                for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
                renderDetails(detail, item);
            });
            buttons.push(button);
            entry.append(button);
            list.append(entry);
        }
        renderDetails(detail, ranks.find(item => item.rank === status.rank) || status);
        comparison.append(list, detail);
        rankList.append(heading, comparison);
        panel.replaceChildren(hero, rankList);
    };

    const validRank = (status) => status &&
        typeof status.rank === 'string' &&
        typeof status.label === 'string' && typeof status.description === 'string' &&
        ['benefits', 'restrictions'].every(field => Array.isArray(status[field]) && status[field].every(item => typeof item === 'string'));

    const load = async () => {
        if (loaded || pending || controller.signal.aborted) return;
        pending = true;
        retry.hidden = true;
        group.setAttribute('aria-busy', 'true');
        message.hidden = false;
        showLoadingStatus(message, true, t('status.loading'));
        try {
            const data = await fetchStatus(controller.signal);
            if (controller.signal.aborted || !group.isConnected) return;
            const status = data?.trust;
            if (!validRank(status) || (status.ranks !== undefined &&
                (!Array.isArray(status.ranks) || !status.ranks.every(item => validRank(item)) ||
                !status.ranks.some(item => item.rank === status.rank) ||
                new Set(status.ranks.map(item => item.rank)).size !== status.ranks.length))) {
                throw new Error('Invalid status response');
            }
            render({ ...status, ranks: status.ranks ?? [status], estimatedAge: typeof data?.estimated_age === 'number' ? data.estimated_age : null });
            loaded = true;
            message.textContent = '';
            message.hidden = true;
        } catch (error) {
            if (controller.signal.aborted || !group.isConnected) return;
            console.error('[settings/status] ステータスの表示に失敗しました', error);
            message.textContent = t('status.load_failed');
            retry.hidden = false;
        } finally {
            pending = false;
            group.setAttribute('aria-busy', 'false');
        }
    };
    retry.addEventListener('click', load);
    return load;
}
