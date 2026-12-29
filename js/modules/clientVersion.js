import { t } from './i18n.js';

const RELOAD_DELAY_MS = 400;
const PAGE_SIZE = 20;
const VERSIONS_PATH = './client-versions.json';
const VERSION_LIST_TIMEOUT_MS = 12000;
const GIT_COMMIT_PATTERN = /^[0-9a-f]{40}$/;
let bound = false;
let boundToggle = null;
let boundCheckButton = null;
let boundVersionTabs = null;
let versionTab = 'main';
let loadInFlight = null;
let switching = false;
let listView = null;

const ALWAYS_LATEST_KEY = 'nyaitter-always-latest';
const CURRENT_VERSION_KEY = 'nyaitter-current-version';
const VERSION_RECORD_CACHE = 'nyaitter-version-record';
const VERSION_RECORD_KEY = 'https://version.record/selected';

function getClientSource() {
    return String(globalThis.NyaitterClientConfig?.clientNap || '').trim().toLowerCase();
}

// 使用中の版の控え。Cache Storage 側の記録が消えても版を特定できるよう、
// こちらにも残す。
function readCurrentVersionMirror() {
    try {
        return window.localStorage.getItem(CURRENT_VERSION_KEY) || '';
    } catch (_) {
        return '';
    }
}

function writeCurrentVersionMirror(versionId) {
    try {
        if (versionId) window.localStorage.setItem(CURRENT_VERSION_KEY, String(versionId));
    } catch (_) {}
}

function readAlwaysLatest() {
    try {
        return window.localStorage.getItem(ALWAYS_LATEST_KEY) !== '0';
    } catch (_) {
        return true;
    }
}

function writeAlwaysLatest(enabled) {
    try {
        window.localStorage.setItem(ALWAYS_LATEST_KEY, enabled ? '1' : '0');
    } catch (_) {}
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

// Service Worker が配信版を決める記録。有効化した版と記録がずれると、
// 切り替えたはずの版と違う版が配信され続けるため、有効化と同時に書く。
async function writeVersionRecord(commit) {
    if (!commit || typeof caches === 'undefined') return;
    try {
        const recordCache = await caches.open(VERSION_RECORD_CACHE);
        await recordCache.put(VERSION_RECORD_KEY, new Response(String(commit), {
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }));
    } catch (_) {}
}

async function readVersionRecord() {
    if (typeof caches === 'undefined') return '';
    try {
        const recordCache = await caches.open(VERSION_RECORD_CACHE);
        const record = await recordCache.match(VERSION_RECORD_KEY);
        return record ? (await record.text()).trim() : '';
    } catch (_) {
        return '';
    }
}

// 切り替え後の版だけを残し、他の版のキャッシュを片付ける。
async function activateVersion(commit) {
    if (typeof caches === 'undefined') return;
    const source = getClientSource();
    if (!source) return;
    const keep = `client-version:${source}:${commit}`;
    try {
        for (const key of await caches.keys()) {
            if ((key.startsWith('client-version:') || key.startsWith('nap-page:')) && key !== keep) {
                await caches.delete(key);
            }
        }
    } catch (_) {}
}

// 版のキャッシュがブラウザの都合で消されにくくする。
async function requestPersistentStorage() {
    try {
        if (typeof navigator === 'undefined' || !navigator.storage) return;
        if (typeof navigator.storage.persisted === 'function' && await navigator.storage.persisted()) return;
        if (typeof navigator.storage.persist === 'function') await navigator.storage.persist();
    } catch (_) {}
}

// 起動中のビルド。index.html が読み込むモジュールの置き場所で見分ける。
function runningDist() {
    const source = document.getElementById('boot-module')?.getAttribute('src') || '';
    return source.match(/(dist\/[0-9a-f]{16})\//)?.[1] || '';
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
        && typeof entry.dist === 'string');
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
        await writeVersionRecord(entry.commit);
        writeCurrentVersionMirror(entry.commit);
        await activateVersion(entry.commit);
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
    if (versionTab === 'main') return entries.filter((entry) => entry.branch === 'main');
    return [...entries];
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
    listView.rendered = 0;
    list.textContent = '';
    list.scrollTop = 0;
    if (!listView.ordered.length) {
        showListMessage(list, 'settings.client.empty');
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
    const recorded = await readVersionRecord();
    const mirrored = readCurrentVersionMirror();
    const dist = runningDist();
    const currentEntry = entries.find((entry) => entry.commit === recorded)
        || entries.find((entry) => entry.commit === mirrored)
        || entries.find((entry) => entry.dist === dist)
        || null;
    if (recorded) writeCurrentVersionMirror(recorded);
    listView = {
        list,
        entries,
        ordered: [],
        latestEntry: entries[0],
        currentEntry,
        supported,
        rendered: 0,
    };
    syncVersionTabButtons();
    refreshVersionList();
    if (!list.dataset.autoloadBound) {
        list.dataset.autoloadBound = '1';
        list.addEventListener('scroll', fillVersionList, { passive: true });
    }
    fillVersionList();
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
                    <button type="button" class="tab-button nui-tab active is-active" data-client-version-tab="main" role="tab" aria-selected="true">${t('settings.client.tab.main')}</button>
                    <button type="button" class="tab-button nui-tab" data-client-version-tab="all" role="tab" aria-selected="false">${t('settings.client.tab.all')}</button>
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
        alwaysLatestToggle.checked = readAlwaysLatest();
        alwaysLatestToggle.addEventListener('change', () => {
            writeAlwaysLatest(alwaysLatestToggle.checked);
        });
    }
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
