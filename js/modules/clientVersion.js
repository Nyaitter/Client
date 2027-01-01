import { t } from './i18n.js';
import { toggleTrack } from '../utils/uiControls.js';
import { readAlwaysLatest, writeAlwaysLatest, readAlwaysLatestBranch, writeAlwaysLatestBranch, runningDist, runningVersionCommit, selectManualVersion, readVersionRecord, latestForBranch, entryBranches, checkForLatest, getClientSource, fetchGitVersions, resolveGitVersion } from '../../client-version-policy.js';

const RELOAD_DELAY_MS = 400;
const PAGE_SIZE = 20;
const GIT_COMMIT_PATTERN = /^[0-9a-f]{40}$/;
const VERSION_TABS = Object.freeze(['main', 'beta', 'dev']);
let bound = false;
let boundToggle = null;
let boundCheckButton = null;
let boundVersionTabs = null;
let versionTab = 'main';
let loadInFlight = null;
let loadSerial = 0;
let switching = false;
let listView = null;

function serviceWorkerApiAvailable() {
    return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && !!navigator.serviceWorker;
}

async function isClientUpdateSupported() {
    if (!serviceWorkerApiAvailable()) return false;
    if (navigator.serviceWorker.controller) return true;
    try {
        return !!(await navigator.serviceWorker.getRegistration());
    } catch (_) {
        return false;
    }
}

// 版のキャッシュがブラウザの都合で消されにくくする。
async function requestPersistentStorage() {
    try {
        if (typeof navigator === 'undefined' || !navigator.storage) return;
        if (typeof navigator.storage.persisted === 'function' && await navigator.storage.persisted()) return;
        if (typeof navigator.storage.persist === 'function') await navigator.storage.persist();
    } catch (_) {}
}

function setStatus(text) {
    const element = document.getElementById('settings-client-status');
    if (element) element.textContent = text || '';
}

function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

function buildVersionRow({ entry, latest, current, disabled, onSelect }) {
    const item = document.createElement('li');
    item.className = 'settings-client-version-row nui-list-item' + (current ? ' settings-client-version-row--current' : '');
    item.setAttribute('data-nui', 'list-item');
    if (current) item.setAttribute('aria-current', 'true');
    item.dataset.commit = entry.commit;
    item.dataset.dist = entry.dist || '';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'settings-client-version-select';
    button.disabled = !!disabled;
    const body = document.createElement('span');
    body.className = 'settings-client-version-body';
    const top = document.createElement('span');
    top.className = 'settings-client-version-top';
    const code = document.createElement('span');
    code.className = 'settings-client-version-code';
    code.textContent = entry.short || entry.commit.slice(0, 7);
    top.appendChild(code);
    if (latest) {
        const badge = document.createElement('span');
        badge.className = 'settings-client-version-label settings-client-version-label--latest';
        badge.textContent = t('settings.client.latest_version');
        top.appendChild(badge);
    }
    if (current) {
        const marker = document.createElement('span');
        marker.className = 'settings-client-version-current';
        marker.textContent = t('settings.client.in_use');
        top.appendChild(marker);
    }
    const date = formatDate(entry.date);
    if (date) {
        const dateElement = document.createElement('span');
        dateElement.className = 'settings-client-version-date';
        dateElement.textContent = date;
        top.appendChild(dateElement);
    }
    if (!current && !disabled) {
        const action = document.createElement('span');
        action.className = 'settings-client-version-action';
        action.setAttribute('aria-hidden', 'true');
        top.appendChild(action);
    }
    body.appendChild(top);
    if (entry.message) {
        const description = document.createElement('span');
        description.className = 'settings-client-version-description';
        description.textContent = entry.message;
        body.appendChild(description);
    }
    button.appendChild(body);
    if (onSelect) button.addEventListener('click', onSelect);
    item.appendChild(button);
    return item;
}

async function switchToVersion(entry) {
    if (switching || !entry || !GIT_COMMIT_PATTERN.test(entry.commit || '')) return;
    switching = true;
    const list = document.getElementById('settings-client-versions');
    list?.querySelectorAll('button').forEach((button) => { button.disabled = true; });
    try {
        setStatus('');
        const resolved = await resolveGitVersion(entry);
        await requestPersistentStorage();
        await selectManualVersion(entry.commit, resolved.source);
        syncAlwaysLatestToggle();
        try {
            const registration = await navigator.serviceWorker?.getRegistration();
            if (registration?.update) {
                await Promise.race([
                    registration.update().catch(() => null),
                    new Promise((resolve) => window.setTimeout(resolve, 2000)),
                ]);
            }
        } catch (_) {}
        setStatus(t('settings.client.switched'));
        window.setTimeout(() => window.location.reload(), RELOAD_DELAY_MS);
    } catch (_) {
        switching = false;
        setStatus(t('settings.client.switch_failed'));
        void loadClientVersionList();
    }
}

function versionTabEntries(entries) {
    return entries.filter((entry) => entryBranches(entry).includes(versionTab));
}

function syncAlwaysLatestToggle() {
    if (!boundToggle) return;
    boundToggle.checked = readAlwaysLatest() && readAlwaysLatestBranch() === versionTab;
}

function syncVersionTabButtons() {
    document.querySelectorAll('[data-client-version-tab]').forEach((button) => {
        const active = button.dataset.clientVersionTab === versionTab;
        button.classList.toggle('active', active);
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
}

function refreshVersionList() {
    const list = document.getElementById('settings-client-versions');
    if (!list || listView?.list !== list) return;
    listView.ordered = versionTabEntries(listView.entries);
    listView.latestEntry = latestForBranch(listView.entries, versionTab) || null;
    listView.rendered = 0;
    list.textContent = '';
    list.scrollTop = 0;
    if (!listView.ordered.length) {
        showListMessage(list, versionTab === 'main' ? 'settings.client.empty' : 'settings.client.branch_empty');
        return;
    }
    appendVersionRows();
    const currentIndex = listView.ordered.findIndex((entry) => entry === listView.currentEntry);
    while (currentIndex >= listView.rendered) appendVersionRows();
    fillVersionList();
}

function showListMessage(list, key, loading = false) {
    const item = document.createElement('li');
    item.className = 'settings-client-version-message nui-empty-text';
    const message = document.createElement('span');
    message.setAttribute('role', 'status');
    message.textContent = t(key);
    if (loading) {
        const spinner = document.createElement('span');
        spinner.className = 'spinner';
        spinner.setAttribute('aria-hidden', 'true');
        item.appendChild(spinner);
    }
    item.appendChild(message);
    list.replaceChildren(item);
}

function appendVersionRows() {
    const list = document.getElementById('settings-client-versions');
    if (!list || !listView) return;
    const { ordered, latestEntry, currentEntry, supported } = listView;
    const start = listView.rendered;
    const end = Math.min(start + PAGE_SIZE, ordered.length);
    for (let i = start; i < end; i++) {
        const entry = ordered[i];
        const isCurrent = entry === currentEntry;
        list.appendChild(buildVersionRow({
            entry,
            latest: entry === latestEntry,
            current: isCurrent,
            disabled: !supported || switching || isCurrent,
            onSelect: () => void switchToVersion(entry),
        }));
    }
    listView.rendered = end;
}

// 最下部近くまで表示されたら、次の分を自動で読み込む。
function fillVersionList() {
    const list = document.getElementById('settings-client-versions');
    if (!list || listView?.list !== list || !list.clientHeight) return;
    let guard = 0;
    while (
        listView.rendered < listView.ordered.length &&
        list.scrollHeight - list.scrollTop - list.clientHeight < 80 &&
        guard++ < 100
    ) {
        appendVersionRows();
    }
}

async function runLoad(list, branch, serial, { announce = false } = {}) {
    listView = null;
    if (announce) setStatus('');
    if (!getClientSource()) {
        showListMessage(list, 'settings.client.no_source');
        return;
    }
    showListMessage(list, 'settings.client.checking', true);
    let entries = [];
    try {
        entries = await fetchGitVersions(branch, { fresh: announce });
    } catch (_) {
        if (serial !== loadSerial || versionTab !== branch || !list.isConnected) return;
        showListMessage(list, 'settings.client.offline');
        return;
    }
    if (!list.isConnected || serial !== loadSerial || versionTab !== branch) return;
    if (!entries.length) {
        showListMessage(list, branch === 'main' ? 'settings.client.empty' : 'settings.client.branch_empty');
        return;
    }
    const supported = await isClientUpdateSupported();
    const recorded = await readVersionRecord().catch(() => '');
    const dist = runningDist();
    const running = runningVersionCommit();
    let currentEntry = running ? entries.find(entry => entry.commit === running) : null;
    if (!running && recorded) {
        const candidate = entries.find(entry => entry.commit === recorded);
        const resolved = candidate && await resolveGitVersion(candidate).catch(() => null);
        if (resolved?.dist === dist) currentEntry = candidate;
    }
    if (!running && !currentEntry && branch === 'main' && entries[0]) {
        const candidate = await resolveGitVersion(entries[0]).catch(() => null);
        if (candidate?.dist === dist) currentEntry = entries[0];
    }
    if (!list.isConnected || serial !== loadSerial || versionTab !== branch) return;
    listView = {
        list,
        entries,
        ordered: [],
        latestEntry: null,
        currentEntry,
        supported,
        rendered: 0,
    };
    syncVersionTabButtons();
    syncAlwaysLatestToggle();
    refreshVersionList();
    if (!list.dataset.autoloadBound) {
        list.dataset.autoloadBound = '1';
        list.addEventListener('scroll', fillVersionList, { passive: true });
    }
    fillVersionList();
    if (supported && readAlwaysLatest() && readAlwaysLatestBranch() === branch) void checkForLatest(entries);
    if (!supported) {
        setStatus(t('settings.client.unsupported'));
    } else if (announce) {
        setStatus('');
    }
}

function loadClientVersionList(options) {
    const list = document.getElementById('settings-client-versions');
    if (!list) return;
    const branch = versionTab;
    if (loadInFlight?.list === list && loadInFlight.branch === branch) return loadInFlight.promise;
    const promise = runLoad(list, branch, ++loadSerial, options).finally(() => {
        if (loadInFlight?.promise === promise) loadInFlight = null;
    });
    loadInFlight = { list, branch, promise };
    return promise;
}

export function clientVersionPanel() {
    return `
        <section class="nui-section settings-client-option">
            <label class="settings-switch-row nui-toggle">
                <span class="settings-switch-copy nui-toggle-label">
                    <span class="settings-client-option-title">${t('settings.client.always_latest')}</span>
                    <span class="settings-help-text nui-help-text">${t('settings.client.description')}</span>
                </span>
                <input type="checkbox" class="nui-toggle-input" id="settings-client-always-latest" role="switch">
                ${toggleTrack}
            </label>
        </section>
        <section class="nui-section settings-client" aria-labelledby="settings-client-title">
            <h4 class="nui-section-title" id="settings-client-title">${t('settings.client.versions')}</h4>
            <div class="settings-client-versions-panel">
                <div class="settings-client-tabs nui-tabs" role="tablist" data-nui="tabs">
                    ${VERSION_TABS.map((branch, index) => `<button type="button" class="tab-button nui-tab${index === 0 ? ' active is-active' : ''}" data-client-version-tab="${branch}" role="tab" aria-selected="${index === 0 ? 'true' : 'false'}">${t(`settings.client.tab.${branch}`)}</button>`).join('')}
                </div>
                <ul id="settings-client-versions" class="settings-client-version-list nui-list nui-list--flush"></ul>
            </div>
            <div class="settings-client-footer">
                <p id="settings-client-status" class="settings-client-status settings-help-text nui-help-text" role="status" aria-live="polite"></p>
                <div class="settings-client-actions">
                    <button type="button" id="settings-client-check" class="settings-secondary-button nui-button-secondary">${t('settings.client.check_update')}</button>
                </div>
            </div>
        </section>`;
}

export function bindClientSettings() {
    const versionTabs = document.querySelector('.settings-client-tabs');
    if (versionTabs && versionTabs !== boundVersionTabs) {
        boundVersionTabs = versionTabs;
        syncVersionTabButtons();
        versionTabs.addEventListener('click', (event) => {
            const button = event.target instanceof Element
                ? event.target.closest('[data-client-version-tab]')
                : null;
            if (!button || button.dataset.clientVersionTab === versionTab) return;
            versionTab = button.dataset.clientVersionTab;
            syncVersionTabButtons();
            syncAlwaysLatestToggle();
            void loadClientVersionList();
        });
    }
    const checkButton = document.getElementById('settings-client-check');
    if (checkButton && checkButton !== boundCheckButton) {
        boundCheckButton = checkButton;
        checkButton.addEventListener('click', () => {
            void loadClientVersionList({ announce: true });
        });
    }
    const alwaysLatestToggle = document.getElementById('settings-client-always-latest');
    if (alwaysLatestToggle && alwaysLatestToggle !== boundToggle) {
        boundToggle = alwaysLatestToggle;
        alwaysLatestToggle.addEventListener('change', async () => {
            const enabled = alwaysLatestToggle.checked;
            const previousEnabled = readAlwaysLatest();
            const previousBranch = readAlwaysLatestBranch();
            alwaysLatestToggle.disabled = true;
            try {
                if (enabled) {
                    writeAlwaysLatestBranch(versionTab);
                    writeAlwaysLatest(true);
                    await checkForLatest(undefined, {explicit:true});
                } else {
                    writeAlwaysLatest(false);
                    const recorded = await readVersionRecord();
                    if (GIT_COMMIT_PATTERN.test(recorded)) {
                        await selectManualVersion(recorded);
                    } else {
                        const [head] = await fetchGitVersions('main', {fresh:true});
                        const current = await resolveGitVersion(head);
                        if (current.dist !== runningDist()) throw new Error('Current version unavailable');
                        await selectManualVersion(current.commit, current.source);
                    }
                }
            } catch {
                writeAlwaysLatest(previousEnabled);
                writeAlwaysLatestBranch(previousBranch);
                setStatus(t('settings.client.switch_failed'));
            } finally {
                alwaysLatestToggle.disabled = false;
                syncAlwaysLatestToggle();
            }
        });
    }
    syncAlwaysLatestToggle();
    if (!bound) {
        bound = true;
        navigator.serviceWorker?.addEventListener('controllerchange', () => {
            void loadClientVersionList();
        });
    }
}

export async function loadClientSettings() {
    bindClientSettings();
    await globalThis.NyaitterClientConfig?.ready;
    await loadClientVersionList();
}
