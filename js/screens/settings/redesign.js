import { SETTINGS_GROUP_DETAILS, getSettingsGroupFromHash } from './config.js';
import { t } from '../../modules/i18n.js';
import { ICONS } from '../../icons.js';
import { getNetworkUsage, subscribeNetworkUsage, resetNetworkUsage } from '../../modules/networkUsage.js';
import { isDataSaverEnabled } from '../../modules/theme.js';

const NAVIGATION = [
    ['settings.nav.about_you', [['overview', 'settings'], ['profile', 'profile'], ['account', 'profile'], ['privacy', 'lock'], ['status', 'status']]],
    ['settings.nav.experience', [['ui', 'stars'], ['editor', 'post'], ['home', 'home_outline'], ['menu', 'more'], ['filters', 'search'], ['notifications', 'notifications'], ['connection', 'explore']]],
    ['settings.nav.manage', [['storage', 'post'], ['apps', 'globe'], ['imposter', 'profile'], ['api', 'post'], ['resources', 'globe'], ['client', 'client']]],
];

export function rebuildSettings(root) {
    root.classList.add('settings-redesigned');
    const form = root.querySelector('#settings-form');
    const panel = key => form.querySelector(`[data-settings-panel="${key}"]`);
    for (const key of ['overview', 'account', 'status', 'editor', 'filters', 'connection']) {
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
    for (const selector of ['.settings-login-security', '.settings-auth-providers', '.settings-sessions', '.settings-blocked-ips', '.settings-danger-zone']) move(selector, 'account');
    move('.settings-verification-application', 'profile');
    move('.settings-ng-words', 'filters');
    move('.settings-community-notes', 'filters');
    const displayRanksNode = form.querySelector('#settings-display-ranks');
    const rankDisplayNode = form.querySelector('.settings-rank-display');
    if (displayRanksNode) {
        if (rankDisplayNode) rankDisplayNode.after(displayRanksNode);
        else panel('ui').append(displayRanksNode);
    }
    move('.settings-data-saver', 'connection');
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
    panel('connection').prepend(usage);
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
    for (const id of ['setting-content-editor', 'setting-post-timestamp-format', 'setting-large-post-display']) {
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
    const nav = root.querySelector('.settings-group-list');
    nav.innerHTML = '';
    const search = document.createElement('div');
    search.className = 'settings-search nui-field';
    search.innerHTML = `<label for="settings-search-input">${t('settings.search.label')}</label><input id="settings-search-input" class="nui-input" type="search" placeholder="${t('settings.search.placeholder')}" autocomplete="off"><div id="settings-search-results" role="region" aria-label="${t('settings.search.results')}" hidden></div>`;
    nav.append(search);
    const mobileCategory = document.createElement('select');
    mobileCategory.id = 'settings-mobile-category';
    mobileCategory.className = 'settings-mobile-category nui-input';
    mobileCategory.setAttribute('aria-label', t('settings.category'));
    nav.append(mobileCategory);
    for (const [title, entries] of NAVIGATION) {
        const section = document.createElement('div');
        section.className = 'settings-navigation-section';
        const heading = document.createElement('p');
        heading.className = 'settings-navigation-label nui-help-text';
        heading.textContent = t(title);
        section.append(heading);
        const optionGroup = document.createElement('optgroup');
        optionGroup.label = t(title);
        mobileCategory.append(optionGroup);
        for (const [key, icon] of entries) {
            const link = document.createElement('a');
            link.href = `#settings/${key}`;
            link.className = 'settings-group-button nui-nav-item';
            link.dataset.settingsGroup = key;
            link.dataset.nui = 'nav-item';
            link.innerHTML = `<span class="settings-category-icon nui-icon" aria-hidden="true">${ICONS[icon] || ICONS.settings || ''}</span><span></span>`;
            link.lastElementChild.textContent = key === 'overview' ? t('settings.top') : SETTINGS_GROUP_DETAILS[key].title;
            const option = document.createElement('option');
            option.value = key;
            option.textContent = link.lastElementChild.textContent;
            optionGroup.append(option);
            section.append(link);
        }
        nav.append(section);
    }
    const status = document.createElement('div');
    status.className = 'settings-save-bar nui-row';
    status.innerHTML = `<span id="settings-save-status" role="status" aria-live="polite">${t('settings.autosave')}</span><button type="button" id="settings-save-retry" class="settings-secondary-button nui-button-secondary" hidden>${t('settings.save_retry')}</button>`;
    form.querySelector('.settings-detail-heading').append(status);
    const overview = panel('overview');
    const cards = document.createElement('div');
    cards.className = 'settings-overview-grid';
    for (const [, entries] of NAVIGATION) for (const [key, icon] of entries) {
        if (key === 'overview') continue;
        const details = SETTINGS_GROUP_DETAILS[key];
        const link = document.createElement('a');
        link.href = `#settings/${key}`;
        link.className = 'settings-overview-card nui-card is-interactive';
        link.dataset.settingsDestination = key;
        link.dataset.nui = 'card';
        link.innerHTML = `<span class="settings-category-icon nui-icon" aria-hidden="true">${ICONS[icon] || ''}</span><strong></strong><span class="settings-card-description"></span><span class="settings-card-arrow" aria-hidden="true">↗</span>`;
        link.querySelector('strong').textContent = details.title;
        link.querySelector('.settings-card-description').textContent = details.description;
        cards.append(link);
    }
    overview.append(cards);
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
            // 概要から子画面へ入るときだけ履歴を積み、戻る操作で概要へ戻れるようにする。
            // 子画面どうしの移動では履歴を増やさない。
            if (getSettingsGroupFromHash() === 'overview') {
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
            if (group === 'overview') continue;
            const details = SETTINGS_GROUP_DETAILS[group];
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
    root.querySelector('#settings-mobile-category').addEventListener('change', event => navigate(event.target.value));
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
    const total = value => value.httpReceived + value.httpSent + value.realtimeReceived + value.realtimeSent;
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
