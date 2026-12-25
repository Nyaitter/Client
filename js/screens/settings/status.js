import { t } from '../../modules/i18n.js';

export const TRUST_COLORS = {
    Trusted: '#6416ff',
    Reliable: '#80b3ff',
    Credible: '#c2ffb3',
    Neutral: '#cccccc',
    Nuisance: '#d97706',
    Banned: '#660000',
    Unknown: '#808080',
};

export function bindSettingsStatus(root, context) {
    const group = root.querySelector('[data-settings-panel="status"]');
    if (!group) return () => {};
    const previousRoot = group.querySelector('.settings-status-root');
    if (previousRoot) previousRoot.remove();
    const statusRoot = document.createElement('div');
    statusRoot.className = 'settings-status-root';
    statusRoot.innerHTML = `
        <p class="settings-help-text nui-help-text" role="status" aria-live="polite" id="settings-status-message"></p>
        <section class="settings-status-category" id="settings-status-panel-trust"></section>`;
    group.prepend(statusRoot);

    const panel = statusRoot.querySelector('.settings-status-category');
    const message = statusRoot.querySelector('#settings-status-message');
    const controller = new AbortController();
    context?.addCleanup(() => controller.abort());
    let loaded = false;
    let pending = false;

    const rankColor = (item) => TRUST_COLORS[String(item?.rank ?? item)] || TRUST_COLORS.Unknown;

    const renderDetails = (detail, status) => {
        const selectedLabel = document.createElement('p');
        selectedLabel.className = 'settings-help-text nui-help-text';
        selectedLabel.textContent = t('status.selected_rank');
        const rank = document.createElement('h4');
        rank.className = 'settings-status-rank';
        rank.style.color = rankColor(status);
        rank.textContent = status.label;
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
        detail.replaceChildren(selectedLabel, rank, description, section);
    };

    const render = (status) => {
        const blocks = [];
        const current = document.createElement('p');
        current.className = 'settings-status-current';
        current.textContent = t('status.current_rank', { label: status.label });
        blocks.push(current);
        if (typeof status.estimatedAge === 'number') {
            const age = document.createElement('p');
            age.className = 'settings-status-estimated-age';
            age.textContent = t('status.estimated_age', { age: status.estimatedAge });
            blocks.push(age);
        }
        const rankList = document.createElement('div');
        rankList.className = 'settings-status-list';
        const heading = document.createElement('h4');
        heading.textContent = t('status.rank_list');
        const list = document.createElement('ul');
        list.className = 'settings-status-ranks';
        rankList.append(heading, list);
        const detail = document.createElement('div');
        detail.id = 'settings-status-detail-trust';
        detail.className = 'settings-status-card';
        detail.setAttribute('role', 'region');
        detail.setAttribute('aria-label', t('status.selected_detail_label'));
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
            const indicator = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            indicator.setAttribute('class', 'settings-status-indicator');
            indicator.setAttribute('viewBox', '0 0 16 16');
            indicator.setAttribute('aria-hidden', 'true');
            indicator.setAttribute('focusable', 'false');
            indicator.style.color = rankColor(item);
            const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            circle.setAttribute('cx', '8');
            circle.setAttribute('cy', '8');
            circle.setAttribute('r', '5.5');
            circle.setAttribute('fill', isCurrent ? 'currentColor' : 'none');
            circle.setAttribute('stroke', 'currentColor');
            circle.setAttribute('stroke-width', '2.5');
            indicator.append(circle);
            const label = document.createElement('span');
            label.textContent = item.label;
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
        const factorsLink = document.createElement('a');
        factorsLink.className = 'settings-status-factors-link nui-button-secondary';
        factorsLink.href = '#settings/status/factors';
        factorsLink.textContent = t('settings.trustfactors.entry');
        blocks.push(rankList, detail, factorsLink);
        panel.replaceChildren(...blocks);
    };

    const validRank = (status) => status &&
        typeof status.rank === 'string' &&
        typeof status.label === 'string' && typeof status.description === 'string' &&
        ['benefits', 'restrictions'].every(field => Array.isArray(status[field]) && status[field].every(item => typeof item === 'string'));

    const load = async () => {
        if (loaded || pending || controller.signal.aborted) return;
        pending = true;
        group.setAttribute('aria-busy', 'true');
        message.hidden = false;
        message.textContent = t('status.loading');
        try {
            const data = await globalThis.NyaitterClientInstance.users.getStatus({ signal: controller.signal });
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
        } finally {
            pending = false;
            group.setAttribute('aria-busy', 'false');
        }
    };
    return load;
}
