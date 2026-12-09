import { SETTINGS_GROUP_DETAILS, SETTINGS_CATEGORIES, SETTINGS_CATEGORY_DETAILS, getSettingsGroupFromHash, getSettingsCategoryOfGroup } from './config.js';
import { t } from '../../modules/i18n.js';
import { ICONS } from '../../icons.js';
import { getNetworkUsage, subscribeNetworkUsage, resetNetworkUsage } from '../../modules/networkUsage.js';
import { isDataSaverEnabled } from '../../modules/theme.js';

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
    for (const key of ['overview', 'account', 'status', 'editor', 'filters', 'presence', 'verification', 'dm', 'login', 'sessions', 'usage', 'datasaver', ...SETTINGS_CATEGORIES.map(category => category.key)]) {
        const section = document.createElement('section');
        section.className = 'settings-group-panel';
        section.dataset.settingsPanel = key;
        section.hidden = true;
        form.append(section);
    }
    const move = (selector, group) => {
        const node = form.querySelector(selector);
        if (node) panel(group).append(node);
    };
    move('.settings-presence', 'presence');
    move('.settings-verification-application', 'verification');
    move('.settings-rank-display', 'status');
    const displayRanksNode = form.querySelector('#settings-display-ranks');
    if (displayRanksNode) panel('status').append(displayRanksNode);
    move('.settings-dm-privacy', 'dm');
    move('.settings-login-security', 'login');
    move('.settings-auth-providers', 'login');
    move('.settings-device-login', 'login');
    move('.settings-sessions', 'sessions');
    move('.settings-blocked-ips', 'sessions');
    move('.settings-danger-zone', 'account');
    move('.settings-ng-words', 'filters');
    move('.settings-community-notes', 'filters');
    move('.settings-data-saver', 'datasaver');
    const usage = document.createElement('section');
    usage.className = 'settings-network-usage nui-section';
    usage.dataset.nui = 'section';
    usage.innerHTML = `<h4 class="nui-section-title">${t('settings.usage.title')}</h4>
        <p class="settings-help-text nui-help-text">${t('usage.today_month')}</p>
        <div class="settings-usage-totals"><div class="nui-stat"><span>${t('settings.usage.today')}</span><strong data-usage="today"></strong></div><div class="nui-stat"><span>${t('settings.usage.month')}</span><strong data-usage="month"></strong></div></div>
        <dl class="settings-usage-breakdown"><div><dt>${t('settings.usage.received')}</dt><dd data-usage="httpReceived"></dd></div><div><dt>${t('settings.usage.sent')}</dt><dd data-usage="httpSent"></dd></div><div><dt>${t('settings.usage.realtime_received')}</dt><dd data-usage="realtimeReceived"></dd></div><div><dt>${t('settings.usage.realtime_sent')}</dt><dd data-usage="realtimeSent"></dd></div></dl>
        <p data-usage="coverage" class="settings-help-text nui-help-text" role="status"></p>
        <p class="settings-help-text nui-help-text">${t('usage.method_note')}</p>
        <button type="button" class="settings-secondary-button nui-button-secondary" id="settings-reset-network-usage" ${isDataSaverEnabled() ? 'disabled aria-disabled="true" style="opacity:0.5;cursor:not-allowed;"' : ''}>${t('settings.usage.reset')}</button>`;
    panel('usage').append(usage);
    const dangerZone = form.querySelector('.settings-danger-zone');
    if (dangerZone) {
        const advanced = document.createElement('details');
        advanced.className = 'settings-danger-details';
        const summary = document.createElement('summary');
        summary.textContent = t('settings.danger.summary');
        advanced.append(summary);
        for (const section of dangerZone.querySelectorAll('.settings-account-identity, .settings-account-delete')) advanced.append(section);
        dangerZone.append(advanced);
    }

    // Move complete label/control/help groups so all existing IDs and handlers survive.
    for (const id of ['setting-content-editor', 'setting-post-timestamp-format', 'setting-large-post-display', 'setting-post-action-layout']) {
        const control = form.querySelector(`#${id}`);
        if (!control) continue;
        const label = form.querySelector(`label[for="${id}"]`);
        const help = control.nextElementSibling?.matches('.settings-help-text') ? control.nextElementSibling : null;
        if (label) panel('editor').append(label);
        panel('editor').append(control);
        if (help) panel('editor').append(help);
    }
    const timestamp = form.querySelector('#setting-post-timestamp-format');
    const dateLabels = [t('settings.timestamp.elapsed'), t('settings.timestamp.elapsed_detailed'), t('settings.timestamp.datetime24'), t('settings.timestamp.datetime12')];
    Array.from(timestamp?.options || []).forEach((option, index) => { option.textContent = dateLabels[index]; });
    const editor = form.querySelector('#setting-content-editor');
    if (editor) {
        editor.querySelector('[value="textarea"]').textContent = t('settings.content_editor.simple');
        editor.querySelector('[value="nyaitter"]').textContent = t('settings.content_editor.nyaitter_full');
        const help = editor.nextElementSibling;
        if (help?.matches('.settings-help-text')) help.textContent = t('settings.content_editor.help_redesign');
    }
    const rowFor = (key, icon, details) => {
        const link = document.createElement('a');
        link.href = `#settings/${key}`;
        link.className = 'settings-menu-row';
        link.dataset.settingsDestination = key;
        link.innerHTML = `<span class="settings-category-icon nui-icon" aria-hidden="true">${ICONS[icon] || ''}</span><span class="settings-menu-row-title"></span><span class="settings-menu-row-chevron" aria-hidden="true">${ICONS.chevron_down}</span>`;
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
        header.className = 'settings-menu-category-button';
        header.setAttribute('aria-expanded', 'false');
        header.innerHTML = `<span class="settings-category-icon nui-icon" aria-hidden="true">${ICONS[category.icon] || ''}</span><span class="settings-menu-category-title"></span><span class="settings-menu-chevron" aria-hidden="true">${ICONS.chevron_down}</span>`;
        header.querySelector('.settings-menu-category-title').textContent = details.title;
        header.addEventListener('click', () => setSettingsMenuSection(section, header.getAttribute('aria-expanded') !== 'true'));
        section.append(header);
        const groups = document.createElement('div');
        groups.className = 'settings-menu-groups';
        groups.hidden = true;
        for (const [key, icon] of category.groups) {
            const link = document.createElement('a');
            link.href = `#settings/${key}`;
            link.className = 'settings-group-button nui-nav-item';
            link.dataset.settingsGroup = key;
            link.dataset.nui = 'nav-item';
            link.innerHTML = `<span class="settings-category-icon nui-icon" aria-hidden="true">${ICONS[icon] || ICONS.settings || ''}</span><span></span>`;
            link.lastElementChild.textContent = SETTINGS_GROUP_DETAILS[key].title;
            groups.append(link);
        }
        section.append(groups);
        nav.append(section);
        const categoryRows = document.createElement('div');
        categoryRows.className = 'settings-menu-list';
        for (const [key, icon] of category.groups) categoryRows.append(rowFor(key, icon, SETTINGS_GROUP_DETAILS[key]));
        panel(category.key).append(categoryRows);
    }
    const status = document.createElement('div');
    status.className = 'settings-save-bar nui-row';
    status.innerHTML = `<span id="settings-save-status" role="status" aria-live="polite">${t('settings.autosave')}</span><button type="button" id="settings-save-retry" class="settings-secondary-button nui-button-secondary" hidden>${t('settings.save_retry')}</button>`;
    form.querySelector('.settings-detail-heading').append(status);
    const overview = panel('overview');
    const rows = document.createElement('div');
    rows.className = 'settings-menu-list';
    for (const category of SETTINGS_CATEGORIES) rows.append(rowFor(category.key, category.icon, SETTINGS_CATEGORY_DETAILS[category.key]));
    overview.append(rows);
    for (const section of form.querySelectorAll('.settings-group-panel')) {
        for (const label of Array.from(section.children).filter(node => node.matches('label[for]'))) {
            const control = form.querySelector(`#${label.htmlFor}`);
            if (!control || control.parentElement !== section) continue;
            const help = control.nextElementSibling?.matches('.settings-help-text') ? control.nextElementSibling : null;
            const row = document.createElement('div');
            row.className = 'settings-field-card nui-field';
            row.dataset.nui = 'field';
            label.before(row);
            row.append(label, control);
            if (help) row.append(help);
        }
    }
    for (const label of form.querySelectorAll('label')) {
        const input = label.querySelector('input[type="checkbox"]');
        if (!input) continue;
        label.classList.add('settings-switch-row', 'nui-toggle');
        const text = document.createElement('span');
        text.className = 'settings-switch-copy nui-toggle-label';
        for (const node of Array.from(label.childNodes)) if (node !== input) text.append(node);
        const track = document.createElement('span');
        track.className = 'settings-toggle-track';
        track.setAttribute('aria-hidden', 'true');
        label.append(text, input, track);
        input.setAttribute('role', 'switch');
    }
}

export function bindSettingsDiscovery(root, selectGroup, requestSave) {
    const search = root.querySelector('#settings-search-input');
    const results = root.querySelector('#settings-search-results');
    const navigate = (group, targetId = null) => {
        selectGroup(group);
        const targetHash = `#settings/${group}`;
        if (window.location.hash !== targetHash) {
            // トップと大分類からは履歴を積み、戻る操作でたどった階層へ戻れるようにする。
            // 中分類どうしの移動では履歴を増やさない。
            const from = getSettingsGroupFromHash();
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
            target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            if (!target.matches('input, select, textarea, button, a')) target.setAttribute('tabindex', '-1');
            target.focus({ preventScroll: true });
        }
    };
    root.addEventListener('click', event => {
        const link = event.target.closest('[data-settings-group], [data-settings-destination]');
        if (!link) return;
        event.preventDefault();
        navigate(link.dataset.settingsGroup || link.dataset.settingsDestination, link.dataset.settingsTarget);
    });
    search.addEventListener('input', () => {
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
            for (const label of panel.querySelectorAll('label[for]')) {
                const control = root.querySelector(`#${label.htmlFor}`);
                candidates.push({ title: label.textContent.trim(), text: `${control?.textContent || ''} ${label.parentElement.textContent}`, target: label.htmlFor });
            }
            if (!candidates.some(item => `${item.title} ${item.text}`.normalize('NFKC').toLowerCase().includes(query)) &&
                !panel.textContent.normalize('NFKC').toLowerCase().includes(query)) continue;
            const matches = candidates.filter(item => `${item.title} ${item.text}`.normalize('NFKC').toLowerCase().includes(query));
            for (const item of (matches.length ? matches : [candidates[0]]).slice(0, 3)) {
                const link = document.createElement('a');
                link.href = `#settings/${group}`;
                link.className = 'nui-link';
                link.dataset.settingsDestination = group;
                if (item.target) link.dataset.settingsTarget = item.target;
                link.textContent = `${item.title} · ${details.title}`;
                results.append(link);
                count += 1;
            }
        }
        if (!count) results.textContent = t('usage.no_matching_settings');
    });
    root.querySelector('#settings-save-retry').addEventListener('click', () => requestSave());
}

export function showSettingsSaveStatus(form, state) {
    const status = form?.querySelector('#settings-save-status');
    if (!status) return;
    status.dataset.state = state;
    status.textContent = ({ saving: t('settings.client.saving'), saved: t('group.saved_status'), error: t('usage.save_failed_retry') })[state];
    form.querySelector('#settings-save-retry').hidden = state !== 'error';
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
