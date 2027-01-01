import { SETTINGS_GROUP_DETAILS, SETTINGS_CATEGORIES, SETTINGS_CATEGORY_DETAILS, getSettingsGroupFromHash, getSettingsCategoryOfGroup } from './config.js';
import { t } from '../../modules/i18n.js';
import { ICONS } from '../../icons.js';
import { getNetworkUsage, subscribeNetworkUsage, resetNetworkUsage } from '../../modules/networkUsage.js';
import { isDataSaverEnabled } from '../../modules/theme.js';
import { playScreenZoom } from '../../screenManager.js';
import { attachSwitch } from '../../utils/uiSwitch.js';
import '../../iconsExtra.js';

function setSettingsMenuSection(section, open) {
    const groups = section.querySelector('.settings-menu-groups');
    if (groups) groups.hidden = !open;
    const header = section.querySelector('.settings-menu-category-button');
    if (header) header.setAttribute('aria-expanded', String(open));
    section.classList.toggle('is-open', open);
}

export function syncSettingsMenu(root, group) {
    const category = getSettingsCategoryOfGroup(group);
    if (!category) return;
    const section = root.querySelector(`.settings-menu-section[data-settings-category="${category.key}"]`);
    if (section) setSettingsMenuSection(section, true);
}

export function rebuildSettings(root) {
    root.classList.add('settings-redesigned');
    const form = root.querySelector('#settings-form');
    const panel = key => form.querySelector(`[data-settings-panel="${key}"]`);
    for (const key of ['overview', 'status-factors', ...SETTINGS_CATEGORIES.map(category => category.key)]) {
        const section = document.createElement('section');
        section.className = 'settings-group-panel';
        section.dataset.settingsPanel = key;
        section.hidden = true;
        form.append(section);
    }
    const usage = document.createElement('section');
    usage.className = 'settings-network-usage nui-section';
    usage.dataset.nui = 'section';
    usage.innerHTML = `<h4 class="nui-section-title">${t('settings.usage.title')}</h4>
        <div class="settings-usage-totals"><div class="nui-stat"><span>${t('settings.usage.today')}</span><strong data-usage="today"></strong></div><div class="nui-stat"><span>${t('settings.usage.month')}</span><strong data-usage="month"></strong></div></div>
        <dl class="settings-usage-breakdown"><div><dt>${t('settings.usage.received')}</dt><dd data-usage="httpReceived"></dd></div><div><dt>${t('settings.usage.sent')}</dt><dd data-usage="httpSent"></dd></div><div><dt>${t('settings.usage.realtime_received')}</dt><dd data-usage="realtimeReceived"></dd></div><div><dt>${t('settings.usage.realtime_sent')}</dt><dd data-usage="realtimeSent"></dd></div></dl>
        <p data-usage="coverage" class="settings-help-text nui-help-text" role="status"></p>
        <p class="settings-help-text nui-help-text">${t('usage.method_note')}</p>
        <button type="button" class="nui-button-secondary" id="settings-reset-network-usage" ${isDataSaverEnabled() ? 'disabled' : ''}>${t('settings.usage.reset')}</button>`;
    panel('usage').prepend(usage);
    const rowFor = (key, icon, details, sidebar = false) => {
        const link = document.createElement('a');
        link.href = `#settings/${key}`;
        link.className = sidebar ? 'settings-group-button nui-nav-item' : 'settings-menu-row nui-list-link';
        link.dataset[sidebar ? 'settingsGroup' : 'settingsDestination'] = key;
        link.innerHTML = `<span class="settings-category-icon nui-icon" aria-hidden="true">${ICONS[icon] || ICONS.settings}</span><span class="settings-menu-row-title"></span>`;
        if (!sidebar) link.insertAdjacentHTML('beforeend', `<span class="settings-menu-row-chevron" aria-hidden="true">${ICONS.chevron_down}</span>`);
        link.querySelector('.settings-menu-row-title').textContent = details.title;
        return link;
    };
    const nav = root.querySelector('.settings-group-list');
    nav.innerHTML = '';
    const search = document.createElement('div');
    search.className = 'settings-search nui-field';
    search.innerHTML = `<label for="settings-search-input">${t('settings.search.label')}</label><input id="settings-search-input" class="nui-input" type="search" placeholder="${t('settings.search.placeholder')}" autocomplete="off"><div id="settings-search-results" role="region" aria-label="${t('settings.search.results')}" hidden></div>`;
    nav.append(search);
    for (const category of SETTINGS_CATEGORIES) {
        const details = SETTINGS_CATEGORY_DETAILS[category.key];
        const section = document.createElement('div');
        section.className = 'settings-menu-section';
        section.dataset.settingsCategory = category.key;
        const header = document.createElement('button');
        header.type = 'button';
        header.className = 'settings-menu-category-button nui-nav-item';
        header.setAttribute('aria-expanded', 'false');
        header.innerHTML = `<span class="settings-category-icon nui-icon" aria-hidden="true">${ICONS[category.icon] || ''}</span><span class="settings-menu-category-title"></span><span class="settings-menu-chevron" aria-hidden="true">${ICONS.chevron_down}</span>`;
        header.querySelector('.settings-menu-category-title').textContent = details.title;
        header.addEventListener('click', () => setSettingsMenuSection(section, header.getAttribute('aria-expanded') !== 'true'));
        section.append(header);
        const groups = document.createElement('div');
        groups.className = 'settings-menu-groups';
        groups.id = `settings-nav-${category.key}`;
        header.setAttribute('aria-controls', groups.id);
        groups.hidden = true;
        const categoryRows = document.createElement('div');
        categoryRows.className = 'settings-menu-list nui-section';
        for (const [key, icon] of category.groups) {
            groups.append(rowFor(key, icon, SETTINGS_GROUP_DETAILS[key], true));
            categoryRows.append(rowFor(key, icon, SETTINGS_GROUP_DETAILS[key]));
        }
        section.append(groups);
        nav.append(section);
        panel(category.key).append(categoryRows);
    }
    const overview = panel('overview');
    const rows = document.createElement('div');
    rows.className = 'settings-menu-list nui-section';
    for (const category of SETTINGS_CATEGORIES) rows.append(rowFor(category.key, category.icon, SETTINGS_CATEGORY_DETAILS[category.key]));
    overview.append(rows);
    for (const section of form.querySelectorAll('.settings-group-panel')) {
        for (const label of Array.from(section.children).filter(node => node.matches('label[for]'))) {
            const control = form.querySelector(`#${label.htmlFor}`);
            if (!control || control.parentElement !== section) continue;
            const help = control.nextElementSibling?.matches('.settings-help-text') ? control.nextElementSibling : null;
            const row = document.createElement('div');
            row.className = 'nui-field';
            label.before(row);
            row.append(label, control);
            if (help) {
                help.id ||= `${control.id}-hint`;
                control.setAttribute('aria-describedby', help.id);
                row.append(help);
            }
        }
    }
    for (const label of form.querySelectorAll('label')) {
        const input = label.querySelector('input[type="checkbox"]');
        if (!input || label.querySelector('.nui-toggle-track')) continue;
        label.classList.add('settings-switch-row');
        const text = document.createElement('span');
        text.className = 'settings-switch-copy nui-toggle-label';
        for (const node of Array.from(label.childNodes)) if (node !== input) text.append(node);
        label.append(text);
        attachSwitch(label, input);
    }
}

export function bindSettingsDiscovery(root, selectGroup, signal) {
    const search = root.querySelector('#settings-search-input');
    const results = root.querySelector('#settings-search-results');
    const navigate = (group, targetId = null, originRect = null) => {
        const from = getSettingsGroupFromHash();
        selectGroup(group);
        // 項目を開くときは、押した項目を起点にズームで入る。戻るときの
        // ズームと同じ向きにする。
        if (from !== group) playScreenZoom('settings-screen', originRect);
        const targetHash = group === 'status-factors' ? '#settings/status/factors' : `#settings/${group}`;
        if (window.location.hash !== targetHash) {
            // トップと大分類からは履歴を積み、戻る操作でたどった階層へ戻れるようにする。
            // 中分類どうしの移動では履歴を増やさない。
            if (from === 'overview' || SETTINGS_CATEGORY_DETAILS[from]) {
                history.pushState(history.state, '', targetHash);
            } else {
                history.replaceState(history.state, '', targetHash);
            }
        }
        results.hidden = true;
        let target = targetId ? root.querySelector(`#${targetId}`) : root.querySelector('#settings-group-title');
        if (target?.closest('#settings-custom-colors[hidden]')) target = root.querySelector('#setting-color-theme');
        if (target) {
            if (targetId) (target.closest('label') || target).scrollIntoView({ block: 'nearest' });
            else root.querySelector('#settings-form').scrollTop = 0;
            if (!target.matches('input, select, textarea, button, a')) target.setAttribute('tabindex', '-1');
            target.focus({ preventScroll: true });
        }
    };
    root.addEventListener('click', event => {
        const link = event.target.closest('[data-settings-group], [data-settings-destination]');
        // 画面全体にも表示中の分類を載せる。その属性はメニューのリンクではない。
        if (!link || link === root) return;
        event.preventDefault();
        navigate(link.dataset.settingsGroup || link.dataset.settingsDestination, link.dataset.settingsTarget, link.getBoundingClientRect());
    }, signal ? { signal } : undefined);
    const renderResults = () => {
        const query = search.value.trim().normalize('NFKC').toLowerCase();
        results.replaceChildren();
        results.hidden = !query;
        if (!query) return;
        let count = 0;
        for (const panel of root.querySelectorAll('.settings-group-panel')) {
            const group = panel.dataset.settingsPanel;
            const details = SETTINGS_GROUP_DETAILS[group];
            if (!details || group === 'overview') continue;
            const candidates = [{ title: details.title, text: details.description, target: null }];
            for (const element of panel.querySelectorAll('label, button[data-settings-search]')) {
                const control = element.control || element;
                if (!control.id) continue;
                const title = (element.querySelector('[data-settings-search-title]') || element).textContent.trim();
                candidates.push({ title, text: `${element.textContent} ${control.textContent}`, target: control.id });
            }
            const matches = candidates.filter(item => `${item.title} ${item.text}`.normalize('NFKC').toLowerCase().includes(query));
            if (!matches.length && !panel.textContent.normalize('NFKC').toLowerCase().includes(query)) continue;
            for (const item of (matches.length ? matches : [candidates[0]]).slice(0, 3)) {
                const link = document.createElement('a');
                link.href = group === 'status-factors' ? '#settings/status/factors' : `#settings/${group}`;
                link.className = 'nui-nav-item';
                link.dataset.settingsDestination = group;
                if (item.target) link.dataset.settingsTarget = item.target;
                link.textContent = item.title === details.title ? item.title : `${item.title} · ${details.title}`;
                results.append(link);
                count += 1;
            }
        }
        if (!count) results.textContent = t('usage.no_matching_settings');
    };
    const listenerOptions = signal ? { signal } : undefined;
    const discovery = search.closest('.settings-search');
    discovery.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !results.hidden) {
            event.preventDefault();
            search.focus({ preventScroll: true });
            results.hidden = true;
        } else if (event.key === 'ArrowDown' && event.target === search && !results.hidden && results.firstElementChild) {
            event.preventDefault();
            results.firstElementChild.focus();
        }
    }, listenerOptions);
    discovery.addEventListener('focusout', event => {
        if (event.relatedTarget && !discovery.contains(event.relatedTarget)) results.hidden = true;
    }, listenerOptions);
    search.addEventListener('input', renderResults, listenerOptions);
    search.addEventListener('focus', renderResults, listenerOptions);
    search.addEventListener('click', () => {
        if (results.hidden && search.value.trim()) renderResults();
    }, listenerOptions);
}

export function bindSettingsNetworkUsage(root) {
    const format = value => {
        if (value < 1024) return `${Math.round(value)} B`;
        if (value < 1048576) return `${(value / 1024).toFixed(1)} KB`;
        if (value < 1073741824) return `${(value / 1048576).toFixed(1)} MB`;
        return `${(value / 1073741824).toFixed(2)} GB`;
    };
    const total = value => value.httpReceived + value.httpSent + value.realtimeReceived + value.httpSent;
    const update = () => {
        const { today, month } = getNetworkUsage();
        root.querySelector('[data-usage="today"]').textContent = format(total(today));
        root.querySelector('[data-usage="month"]').textContent = format(total(month));
        for (const key of ['httpReceived', 'httpSent', 'realtimeReceived', 'realtimeSent']) root.querySelector(`[data-usage="${key}"]`).textContent = format(month[key]);
        root.querySelector('[data-usage="coverage"]').textContent = t('usage.coverage', { cached: month.cached, unmeasured: month.unmeasured });
    };
    root.querySelector('#settings-reset-network-usage').addEventListener('click', resetNetworkUsage);
    return subscribeNetworkUsage(update);
}

// The four sortable lists share the buttons; event delegation remains with the list that owns its order.
export function reorderButtons(className, attribute = 'data-action') {
    return ['up', 'down'].map((direction, index) => {
        const label = t('settings.menu.' + direction);
        return `<button type="button" class="${className} nui-button-secondary" ${attribute}="move-${direction}" title="${label}" aria-label="${label}">${index ? '↓' : '↑'}</button>`;
    }).join('');
}
