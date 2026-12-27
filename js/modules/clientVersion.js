import { t } from './i18n.js';
import { showAppConfirm } from '../utils/helpers.js';
import { createNapPage, ensurePersistentStorage } from '../../vendor/nap/client/nap-page.js';

const RELOAD_DELAY_MS = 400;
const PAGE_SIZE = 20;
const VERSION_LIST_TIMEOUT_MS = 12000;
let bound = false;
let boundToggle = null;
let boundCheckButton = null;
let boundVersionTabs = null;
let versionTab = 'stable';
let loadInFlight = null;
let napPage = null;
let switching = false;
let listView = null;

const ALWAYS_LATEST_KEY = 'nyaitter-always-latest';
const CURRENT_VERSION_KEY = 'nyaitter-current-version';
const SELECTED_VERSION_CODE_KEY = 'nyaitter-current-version-code';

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

// 切り替えで選ばれた版のコード。版IDが同じ版が複数あるとき、
// 使用中を実際に選ばれた版へ付けるために使う。
function readSelectedVersionCode() {
    try {
        return window.localStorage.getItem(SELECTED_VERSION_CODE_KEY) || '';
    } catch (_) {
        return '';
    }
}

function writeSelectedVersionCode(code) {
    try {
        if (code) window.localStorage.setItem(SELECTED_VERSION_CODE_KEY, String(code));
        else window.localStorage.removeItem(SELECTED_VERSION_CODE_KEY);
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

function getNapPage() {
    if (napPage) return napPage;
    const source = String(globalThis.NyaitterClientConfig?.clientNap || '').trim();
    if (!source) return null;
    napPage = createNapPage({ source });
    void ensurePersistentStorage();
    return napPage;
}

const VERSION_RECORD_CACHE = 'nyaitter-version-record';
const VERSION_RECORD_KEY = 'https://version.record/selected';

// Service Worker が配信版を決める記録。有効化した版と記録がずれると、
// 切り替えたはずの版と違う版が配信され続けるため、有効化と同時に書く。
async function recordCurrentVersionId(versionId) {
    if (!versionId || typeof caches === 'undefined') return;
    try {
        const recordCache = await caches.open(VERSION_RECORD_CACHE);
        await recordCache.put(VERSION_RECORD_KEY, new Response(String(versionId), {
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }));
    } catch (_) {}
}

async function getCurrentVersionCandidates() {
    const page = getNapPage();
    if (!page || typeof caches === 'undefined') return [];
    const candidates = [];
    try {
        const recordCache = await caches.open(VERSION_RECORD_CACHE);
        const record = await recordCache.match(VERSION_RECORD_KEY);
        if (record) {
            const recorded = (await record.text()).trim();
            if (recorded) candidates.push(recorded);
        }
    } catch (_) {}
    let stored = [];
    try {
        const prefix = page.cacheName('');
        const keys = await caches.keys();
        for (const key of keys) {
            if (!key.startsWith(prefix)) continue;
            const id = key.slice(prefix.length);
            if (id) stored.push(id);
        }
    } catch (_) {}
    // 控えは、保存済みの中にある版を指すときだけ列挙より前に置く。
    const mirrored = readCurrentVersionMirror();
    if (mirrored && !candidates.includes(mirrored) && (stored.includes(mirrored) || !stored.length)) {
        candidates.push(mirrored);
    }
    for (const id of stored) {
        if (!candidates.includes(id)) candidates.push(id);
    }
    return candidates;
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

function buildVersionRow({ versionId, versionCode, title, sub, label, latest, deprecated, description, date, current, disabled, onSelect }) {
    const item = document.createElement('li');
    item.className = 'settings-client-version-row nui-list-item' + (current ? ' settings-client-version-row--current' : '');
    item.setAttribute('data-nui', 'list-item');
    if (current) item.setAttribute('aria-current', 'true');
    item.dataset.versionId = versionId || '';
    item.dataset.versionCode = versionCode || '';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'settings-client-version-select';
    button.disabled = !!disabled;
    const body = document.createElement('span');
    body.className = 'settings-client-version-body';
    const main = document.createElement('span');
    main.className = 'settings-client-version-main';
    const titleElement = document.createElement('span');
    titleElement.className = 'settings-client-version-code';
    titleElement.textContent = title;
    main.appendChild(titleElement);
    if (sub && sub !== title) {
        const subElement = document.createElement('span');
        subElement.className = 'settings-client-version-id';
        subElement.textContent = sub;
        main.appendChild(subElement);
    }
    body.appendChild(main);
    if (description) {
        const descriptionElement = document.createElement('span');
        descriptionElement.className = 'settings-client-version-description';
        descriptionElement.textContent = description;
        body.appendChild(descriptionElement);
    }
    button.appendChild(body);
    const side = document.createElement('span');
    side.className = 'settings-client-version-side';
    if (label) {
        const chip = document.createElement('span');
        chip.className = 'settings-client-version-label';
        chip.textContent = label;
        side.appendChild(chip);
    }
    if (deprecated) {
        const chip = document.createElement('span');
        chip.className = 'settings-client-version-label settings-client-version-label--deprecated';
        chip.textContent = t('settings.client.deprecated');
        side.appendChild(chip);
    }
    if (latest) {
        const chip = document.createElement('span');
        chip.className = 'settings-client-version-label settings-client-version-label--latest';
        chip.textContent = t('settings.client.latest_version');
        side.appendChild(chip);
    }
    if (date && date.replace(/\D/g, '') !== String(title || '').replace(/\D/g, '')) {
        const dateElement = document.createElement('span');
        dateElement.className = 'settings-client-version-date';
        dateElement.textContent = date;
        side.appendChild(dateElement);
    }
    if (current) {
        const marker = document.createElement('span');
        marker.className = 'settings-client-version-current';
        marker.textContent = t('settings.client.in_use');
        side.appendChild(marker);
    } else if (!disabled) {
        const action = document.createElement('span');
        action.className = 'settings-client-version-action';
        action.setAttribute('aria-hidden', 'true');
        side.appendChild(action);
    }
    button.appendChild(side);
    if (onSelect) button.addEventListener('click', onSelect);
    item.appendChild(button);
    return item;
}

async function selectVersion(entry) {
    if (entry.deprecated && !(await showAppConfirm(t('settings.client.deprecated_confirm')))) return;
    await switchToVersion(entry);
}

async function switchToVersion(entry) {
    if (switching || !entry) return;
    switching = true;
    const page = getNapPage();
    const list = document.getElementById('settings-client-versions');
    if (list) {
        list.querySelectorAll('button').forEach((button) => { button.disabled = true; });
    }
    let row = null;
    if (list) {
        const rows = [...list.children];
        row = rows.find((item) => item.dataset.versionId === entry.id && item.dataset.versionCode === (entry.code || ''))
            || rows.find((item) => item.dataset.versionId === entry.id)
            || null;
    }
    try {
        setStatus(t('settings.client.downloading'));
        if (row) {
            row.classList.add('settings-client-version-row--downloading');
            row.style.setProperty('--version-progress', '0%');
        }
        const ref = entry.tag ? `${entry.id}-${entry.tag}` : entry.id;
        const PHASE_COUNT = 3;
        let phaseIndex = 0;
        const setOverallProgress = (fraction) => {
            if (!row) return;
            const clamped = Math.min(1, Math.max(0, fraction || 0));
            const percent = Math.min(100, Math.round(((phaseIndex + clamped) / PHASE_COUNT) * 100));
            row.style.setProperty('--version-progress', `${percent}%`);
        };
        let lastSizeLabel = '';
        const version = await page.fetchVersion(ref, {
            onProgress: (progress) => {
                if (progress.phase === 'unpack') {
                    phaseIndex = 1;
                    setStatus(t('settings.client.unpacking'));
                    setOverallProgress(progress.total ? progress.fetched / progress.total : 0);
                    return;
                }
                phaseIndex = 0;
                if (progress.bytesTotal) {
                    const label = `${(progress.bytes / 1048576).toFixed(1)} MB / ${(progress.bytesTotal / 1048576).toFixed(1)} MB`;
                    if (label !== lastSizeLabel) {
                        lastSizeLabel = label;
                        setStatus(t('settings.client.downloading_size', { size: label }));
                    }
                    setOverallProgress(progress.bytes / progress.bytesTotal);
                } else if (progress.bytes) {
                    const label = `${(progress.bytes / 1048576).toFixed(1)} MB`;
                    if (label !== lastSizeLabel) {
                        lastSizeLabel = label;
                        setStatus(t('settings.client.downloading_size', { size: label }));
                    }
                } else if (progress.total) {
                    setStatus(t('settings.client.downloading'));
                    setOverallProgress((progress.fetched + progress.cached) / progress.total);
                }
            },
        });
        phaseIndex = 2;
        setStatus(t('settings.client.saving'));
        await page.store(version, {
            onProgress: ({ done, total }) => {
                if (total) setOverallProgress(done / total);
            },
        });
        if (row) row.style.setProperty('--version-progress', '100%');
        await page.activate(version.versionId);
        await recordCurrentVersionId(version.versionId);
        writeCurrentVersionMirror(version.versionId);
        writeSelectedVersionCode(entry.code || '');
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
    if (versionTab === 'stable') return entries.filter((entry) => !entry.tag && !entry.deprecated);
    if (versionTab === 'unstable') return entries.filter((entry) => !!entry.tag && !entry.deprecated);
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
            versionId: entry.id,
            versionCode: entry.code || '',
            title: entry.code || entry.source?.slice(0, 7) || entry.id.slice(0, 12),
            sub: entry.code || entry.source ? entry.id.slice(0, 12) : '',
            label: entry.tag || '',
            latest: entry === latestEntry,
            deprecated: !!entry.deprecated,
            description: entry.description || '',
            date: formatDate(entry.at),
            current: isCurrent,
            disabled: !supported || switching || isCurrent,
            onSelect: () => void selectVersion(entry),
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

// 使用中の版は1件だけに定める。版IDが同じ版が複数あるときは、
// 切り替えで選ばれたコードの版を優先し、無ければ正式版を採る。
function pickCurrentEntry(entries, currentId) {
    if (!currentId) return null;
    const same = entries.filter((entry) => entry.id === currentId);
    if (!same.length) return null;
    const code = readSelectedVersionCode();
    return same.find((entry) => code && entry.code === code) || same.find((entry) => !entry.tag) || same[0];
}

async function runLoad(list, { announce = false } = {}) {
    listView = null;
    if (announce) setStatus('');
    const page = getNapPage();
    if (!page) {
        showListMessage(list, 'settings.client.no_source');
        return;
    }
    const signal = AbortSignal.timeout(VERSION_LIST_TIMEOUT_MS);
    showListMessage(list, 'settings.client.checking', true);
    let entries = [];
    try {
        entries = await page.versions({ fresh: announce, signal });
    } catch (_) {
        showListMessage(list, 'settings.client.offline');
        return;
    }
    const supported = await isClientUpdateSupported();
    const bootPath = document.getElementById('boot-module')?.getAttribute('src')?.replace(/^\.\//, '');
    const [runningId, cachedCandidates] = await Promise.all([
        page.runningVersion(bootPath, signal),
        getCurrentVersionCandidates(),
    ]);
    const candidates = runningId ? [runningId, ...cachedCandidates] : cachedCandidates;
    const pickCurrent = () => candidates.find((id) => entries.some((entry) => entry.id === id)) || '';
    let currentId = pickCurrent();
    if (!announce && entries.length && !currentId && candidates.length && !signal.aborted) {
        try {
            entries = await page.versions({ fresh: true, signal });
        } catch (_) {}
        currentId = pickCurrent() || candidates[0];
    }
    currentId ||= candidates[0];
    if (currentId) writeCurrentVersionMirror(currentId);
    const formal = entries.filter((entry) => !entry.tag && !entry.deprecated);
    const latestEntry = formal.length ? formal[formal.length - 1] : null;
    const currentEntry = pickCurrentEntry(entries, currentId);
    await Promise.all([...new Set([latestEntry, currentEntry].filter(Boolean))].map(async (entry) => {
        const summary = await page.gitSummary(entry);
        if (summary) entry.description = summary;
    }));
    if (!list.isConnected) return;
    listView = {
        list,
        entries: [...entries].reverse(),
        ordered: [],
        latestEntry,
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
                    <button type="button" class="tab-button nui-tab active is-active" data-client-version-tab="stable" role="tab" aria-selected="true">${t('settings.client.tab.stable')}</button>
                    <button type="button" class="tab-button nui-tab" data-client-version-tab="unstable" role="tab" aria-selected="false">${t('settings.client.tab.unstable')}</button>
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
