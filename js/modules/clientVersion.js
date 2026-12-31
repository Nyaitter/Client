import { t } from './i18n.js';
import { readAlwaysLatest, writeAlwaysLatest, readAlwaysLatestBranch, writeAlwaysLatestBranch, runningDist, selectManualVersion, readVersionRecord, latestForBranch, entryBranches, checkForLatest } from '../../client-version-policy.js';

const RELOAD_DELAY_MS = 400;
const PAGE_SIZE = 20;
const VERSIONS_PATH = './client-versions.json';
const VERSION_LIST_TIMEOUT_MS = 12000;
const GIT_COMMIT_PATTERN = /^[0-9a-f]{40}$/;
const VERSION_TABS = Object.freeze(['main', 'beta', 'dev']);
let bound = false;
let boundToggle = null;
let boundCheckButton = null;
let boundVersionTabs = null;
let versionTab = 'main';
let loadInFlight = null;
let switching = false;
let listView = null;

function getClientSource() {
    return String(globalThis.NyaitterClientConfig?.clientNap || '').trim().toLowerCase();
}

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

function normalizeVersions(data) {
    const list = Array.isArray(data?.versions) ? data.versions : [];
    return list.filter((entry) => entry
        && typeof entry.commit === 'string' && GIT_COMMIT_PATTERN.test(entry.commit)
        && typeof entry.date === 'string'
        && typeof entry.branch === 'string'
        && typeof entry.message === 'string'
        && typeof entry.dist === 'string'
        && (entry.branches === undefined
            || (Array.isArray(entry.branches) && entry.branches.every((branch) => typeof branch === 'string'))));
}

async function fetchVersions({ fresh = false, signal } = {}) {
    const url = fresh ? `${VERSIONS_PATH}?t=${Date.now()}` : VERSIONS_PATH;
    const response = await fetch(url, { cache: fresh ? 'no-store' : 'no-cache', signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return normalizeVersions(await response.json());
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
        await requestPersistentStorage();
        await selectManualVersion(entry.commit);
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

async function runLoad(list, { announce = false } = {}) {
    listView = null;
    if (announce) setStatus('');
    if (!getClientSource()) {
        showListMessage(list, 'settings.client.no_source');
        return;
    }
    const signal = AbortSignal.timeout(VERSION_LIST_TIMEOUT_MS);
    showListMessage(list, 'settings.client.checking', true);
    let entries = [];
    try {
        entries = await fetchVersions({ fresh: announce, signal });
    } catch (_) {
        showListMessage(list, 'settings.client.offline');
        return;
    }
    if (!list.isConnected) return;
    if (!entries.length) {
        showListMessage(list, 'settings.client.empty');
        return;
    }
    const supported = await isClientUpdateSupported();
    const recorded = await readVersionRecord().catch(() => '');
    const dist = runningDist();
    const currentEntry = entries.find(entry => entry.dist === dist && entry.commit === recorded)
        || entries.find(entry => entry.dist === dist) || null;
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
    if (supported && readAlwaysLatest()) void checkForLatest(entries);
    if (!supported) {
        setStatus(t('settings.client.unsupported'));
    } else if (announce) {
        setStatus('');
    }
}

function loadClientVersionList(options) {
    const list = document.getElementById('settings-client-versions');
    if (!list) return;
    if (loadInFlight?.list === list) return loadInFlight.promise;
    const promise = runLoad(list, options).finally(() => {
        if (loadInFlight?.promise === promise) loadInFlight = null;
    });
    loadInFlight = { list, promise };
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
                <input type="checkbox" id="settings-client-always-latest" role="switch">
                <span class="settings-toggle-track" aria-hidden="true"></span>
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
            refreshVersionList();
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
                    const current = listView?.currentEntry || (await fetchVersions({fresh:true})).find(entry => entry.dist === runningDist());
                    if (!current) throw new Error('Current version unavailable');
                    await selectManualVersion(current.commit);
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
