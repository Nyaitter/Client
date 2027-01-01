const ALWAYS_LATEST_KEY = 'nyaitter-always-latest';
const ALWAYS_LATEST_BRANCH_KEY = 'nyaitter-always-latest-branch';
const CURRENT_VERSION_KEY = 'nyaitter-current-version';
const CURRENT_VERSION_SOURCE_KEY = 'nyaitter-current-version-source';
const MANUAL_RESTORE_ATTEMPT = 'nyaitter-manual-restore-attempt';
const VERSION_RECORD_CACHE = 'nyaitter-version-record';
const VERSION_RECORD_KEY = 'https://version.record/selected';
const VERSION_SOURCE_HEADER = 'X-Nyaitter-Client-Source';
const CLIENT_CDN_BASE = 'https://cdn.nyaitter.jp';
const COMMIT = /^[0-9a-f]{40}$/;
const DIST = /^dist\/[0-9a-f]{16}$/;
const GIT_API = 'https://api.github.com/repos';
const HISTORY_TTL = 60_000;
const HISTORY_LIMIT = 50;
export const VERSION_BRANCHES = Object.freeze(['main', 'beta', 'dev']);
const state = globalThis[Symbol.for('nyaitter.client-version-policy')] ||= { checkInFlight: null, initialized: false, reloading: false, lastCheck: 0 };

const histories = state.histories ||= new Map();
const snapshots = state.snapshots ||= new Map();
const bootstrapSnapshots = state.bootstrapSnapshots ||= new Map();

function normalizeVersionSource(value) {
    const source = String(value || '').trim().toLowerCase();
    return /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(source) && source.split('/').every(part => part !== '.' && part !== '..') ? source : '';
}

export function getClientSource() {
    return normalizeVersionSource(globalThis.NyaitterClientConfig?.clientNap);
}

export function normalizeGitHistory(data, branch) {
    if (!Array.isArray(data)) throw new Error('Invalid Git history');
    const seen = new Set();
    return data.flatMap(item => {
        const commit = item?.sha;
        const date = item?.commit?.committer?.date;
        const message = item?.commit?.message;
        if (!COMMIT.test(commit || '') || !Number.isFinite(Date.parse(date)) ||
            typeof message !== 'string' || seen.has(commit)) return [];
        seen.add(commit);
        return [{ commit, short: commit.slice(0, 7), date, branch, message: message.split('\n')[0] }];
    });
}

export async function fetchGitVersions(branch, { fresh = false } = {}) {
    await globalThis.NyaitterClientConfig?.ready;
    const source = getClientSource();
    if (!source || !VERSION_BRANCHES.includes(branch)) throw new Error('Invalid Git source');
    const key = source + ':' + branch;
    const cached = histories.get(key);
    if (cached?.promise) return cached.promise;
    if (!fresh && cached?.entries && Date.now() - cached.at < HISTORY_TTL) return cached.entries;
    const task = (async () => {
        const url = new URL(GIT_API + '/' + source + '/commits');
        url.searchParams.set('sha', branch);
        url.searchParams.set('per_page', String(HISTORY_LIMIT));
        const resp = await fetch(url, { cache: fresh ? 'no-store' : 'no-cache', credentials: 'omit', signal: AbortSignal.timeout(12_000) });
        if (resp.status === 404 || resp.status === 409 || resp.status === 422) {
            // A missing branch is empty, not an error on an unrelated branch.
            const check = await fetch(GIT_API + '/' + source + '/branches/' + encodeURIComponent(branch),
                { credentials: 'omit', cache: 'no-cache', signal: AbortSignal.timeout(10_000) });
            if (check.status === 404) return [];
        }
        if (!resp.ok) throw new Error('Git history HTTP ' + resp.status);
        const rows = normalizeGitHistory(await resp.json(), branch);
        return rows;
    })();
    histories.set(key, { ...cached, promise: task });
    try {
        const entries = await task;
        histories.set(key, { entries, at: Date.now() });
        return entries;
    } catch (error) {
        histories.delete(key);
        throw error;
    }
}

async function cacheVersionBootstrap(source, commit, snapshot) {
    if (!globalThis.caches) return;
    const registration = await globalThis.navigator?.serviceWorker?.getRegistration?.(document.baseURI);
    const base = registration?.scope || document.baseURI;
    const cache = await caches.open(`client-version:${source}:${commit}`);
    await Promise.all([
        cache.put(new URL('index.html', base).href, new Response(snapshot.html, {
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })),
        cache.put(new URL('manifest.json', base).href, new Response(snapshot.manifestText, {
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
        })),
    ]);
}

export async function resolveGitVersion(entry) {
    if (!COMMIT.test(entry?.commit || '')) throw new Error('Invalid version');
    await globalThis.NyaitterClientConfig?.ready;
    const source = getClientSource();
    if (!source) throw new Error('Invalid Git source');
    const key = source + ':' + entry.commit;
    let task = bootstrapSnapshots.get(key);
    if (!task) {
        task = (async () => {
            const prefix = CLIENT_CDN_BASE + '/' + source + '/' + entry.commit + '/';
            const options = { credentials: 'omit', signal: AbortSignal.timeout(10_000) };
            const [index, config] = await Promise.all([fetch(prefix + 'index.html', options), fetch(prefix + 'manifest.json', options)]);
            if (!index.ok || !config.ok) throw new Error('Version unavailable');
            const [html, manifestText] = await Promise.all([index.text(), config.text()]);
            const dist = html.match(/id="boot-module"\s+src="\.\/(dist\/[0-9a-f]{16})\/startup\.js"/)?.[1];
            const manifest = JSON.parse(manifestText);
            if (!DIST.test(dist || '') || normalizeVersionSource(manifest.client_nap) !== source)
                throw new Error('Incompatible version source');
            const clientConfig = globalThis.NyaitterClientConfig;
            const currentApi = clientConfig?.apiEndpoint;
            const resolveApi = value => {
                // Older pinned config.js versions do not export the helper,
                // but already implement the same prefix-relative rule.
                const text = clientConfig?.resolveManifestApiUrl?.(value) ?? String(value ?? '').trim();
                const relative = text.startsWith('/') && !text.startsWith('//') ? text.replace(/^\/+/, '') : text;
                return new URL(relative, document.baseURI).href.replace(/\/$/, '');
            };
            if (currentApi && (!manifest.api_url || resolveApi(manifest.api_url) !== resolveApi(currentApi)))
                throw new Error('Incompatible version endpoint');
            return { dist, html, manifestText };
        })();
        bootstrapSnapshots.set(key, task);
        const distTask = task.then(snapshot => snapshot.dist);
        distTask.catch(() => {});
        snapshots.set(key, distTask);
    }
    try {
        const snapshot = await task;
        await cacheVersionBootstrap(source, entry.commit, snapshot);
        return { ...entry, dist: snapshot.dist, source };
    } catch (error) {
        if (bootstrapSnapshots.get(key) === task) {
            bootstrapSnapshots.delete(key);
            snapshots.delete(key);
        }
        throw error;
    }
}

function normalizeVersionBranch(branch) {
    return VERSION_BRANCHES.includes(branch) ? branch : 'main';
}

export function readAlwaysLatestBranch() {
    try { return normalizeVersionBranch(localStorage.getItem(ALWAYS_LATEST_BRANCH_KEY) || 'main'); }
    catch { return 'main'; }
}

export function writeAlwaysLatestBranch(branch) {
    localStorage.setItem(ALWAYS_LATEST_BRANCH_KEY, normalizeVersionBranch(branch));
}

export function readAlwaysLatest() {
    try { return localStorage.getItem(ALWAYS_LATEST_KEY) !== '0'; }
    catch { return true; }
}

export function writeAlwaysLatest(enabled) {
    localStorage.setItem(ALWAYS_LATEST_KEY, enabled ? '1' : '0');
}

export function runningDist() {
    return document.getElementById('boot-module')?.getAttribute('src')?.match(/(dist\/[0-9a-f]{16})\//)?.[1] || '';
}

export function runningVersionCommit() {
    const commit = document.getElementById('client-version-bridge')?.dataset?.commit;
    return COMMIT.test(commit || '') ? commit : '';
}

export async function readVersionRecord() {
    const cache = await caches.open(VERSION_RECORD_CACHE);
    return (await (await cache.match(VERSION_RECORD_KEY))?.text())?.trim() || '';
}

function withVersionWrite(operation) {
    // Separate tabs share the same CacheStorage record and local preference.
    return globalThis.navigator?.locks?.request
        ? navigator.locks.request('nyaitter-version-selection', operation) : operation();
}

async function persistVersionRecord(commit, source, cache = null) {
    cache ||= await caches.open(VERSION_RECORD_CACHE);
    await cache.put(VERSION_RECORD_KEY, new Response(commit, { headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        [VERSION_SOURCE_HEADER]: source,
    }}));
}

export function selectManualVersion(commit, validatedSource = '') {
    return withVersionWrite(() => writeManualVersion(commit, validatedSource));
}

async function writeManualVersion(commit, validatedSource) {
    if (!COMMIT.test(commit)) throw new Error('Invalid version');
    const previous = readAlwaysLatest();
    writeAlwaysLatest(false);
    try {
        const cache = await caches.open(VERSION_RECORD_CACHE);
        const previousRecord = await cache.match(VERSION_RECORD_KEY);
        const previousCommit = (await previousRecord?.text())?.trim();
        const source = normalizeVersionSource(validatedSource)
            || (previousCommit === commit && normalizeVersionSource(previousRecord.headers.get(VERSION_SOURCE_HEADER)))
            || getClientSource();
        if (!source) throw new Error('Invalid Git source');
        await persistVersionRecord(commit, source, cache);
        localStorage.setItem(CURRENT_VERSION_KEY, commit);
        localStorage.setItem(CURRENT_VERSION_SOURCE_KEY, source);
        try { sessionStorage.removeItem(MANUAL_RESTORE_ATTEMPT); } catch (_) {}
    } catch (error) {
        writeAlwaysLatest(previous);
        throw error;
    }
}

export function clearSelectedVersion() {
    return withVersionWrite(async () => {
        if (!readAlwaysLatest()) return false;
        const cache = await caches.open(VERSION_RECORD_CACHE);
        await cache.delete(VERSION_RECORD_KEY);
        localStorage.removeItem(CURRENT_VERSION_KEY);
        localStorage.removeItem(CURRENT_VERSION_SOURCE_KEY);
        return true;
    });
}

export function entryBranches(entry) {
    const branches = [];
    const add = (branch) => {
        if (typeof branch === 'string' && branch && !branches.includes(branch)) branches.push(branch);
    };
    if (Array.isArray(entry?.branches)) entry.branches.forEach(add);
    add(entry?.branch);
    return branches;
}

export function latestForBranch(entries, branch) {
    const name = normalizeVersionBranch(branch);
    return (Array.isArray(entries) ? entries : []).find(entry =>
        entryBranches(entry).includes(name) && COMMIT.test(entry.commit));
}

export function latestMain(entries) {
    return latestForBranch(entries, 'main');
}

const protectedRoute = hash => /login|oauth|call|stage/i.test(hash)
    || /^#(?:nyaitter-auth|auth\/|account-recovery\/|link-request(?:\?|$))/i.test(hash);

// Legacy links select a post once. Never consume a callback or mixed query.
export function consumeLegacyPostQuery() {
    if (!location.search || protectedRoute(location.hash)) return;
    const url = new URL(location.href);
    const entries = Array.from(url.searchParams);
    if (entries.length !== 1) return;
    const [key, id] = entries[0];
    if (key !== 'post' || !/^\d+$/.test(id)) return;
    if (!url.hash && /\/posts\/\d+$/i.test(url.pathname)) return;
    url.search = '';
    if (!url.hash) url.hash = 'post/' + id;
    history.replaceState(history.state, '', url);
}

// Both the independent recovery bridge and the lazy app PWA share one
// registration. Keep this module self-contained for older pinned workers.
export function ensureClientServiceWorker(base = document.baseURI) {
    const serviceWorker = globalThis.navigator?.serviceWorker;
    if (!serviceWorker?.register) return Promise.resolve(null);
    if (!state.registrationPromise) {
        const registration = serviceWorker.register(new URL('sw.js', base).href, { scope: new URL('.', base).href })
            .catch(error => {
                if (state.registrationPromise === registration) state.registrationPromise = null;
                console.warn('Service Worker registration failed:', error);
                return null;
            });
        state.registrationPromise = registration;
    }
    return state.registrationPromise;
}

function safeToReload({ manual = false } = {}) {
    if (window !== window.top || document.visibilityState !== 'visible' || navigator.onLine === false) return false;
    if (protectedRoute(location.hash)) return false;
    const legacyPost = /^\?post=[0-9]+$/.test(location.search || '');
    if (location.search && !(manual && legacyPost)) return false;
    if (document.querySelector('.call-panel, .call-floating-bar')) return false;
    const visible = element => !element.closest('.hidden,[hidden],[aria-hidden="true"]') && !!element.getClientRects().length;
    if ([...document.querySelectorAll('[aria-modal="true"],dialog[open]')].some(visible)) return false;
    // 他の設定画面の未保存の変更には干渉しない。
    if (document.body.dataset.activeScreen === 'settings-screen'
        && ![...document.querySelectorAll('#settings-client-always-latest')].some(visible)) return false;
    if ([...document.querySelectorAll('video,audio')].some(media => !media.paused)) return false;
    if (document.activeElement?.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]),textarea,[contenteditable="true"]')) return false;
    return ![...document.querySelectorAll('textarea,[contenteditable="true"],input[type="file"]')].some(el => {
        if (el.files?.length) return true;
        if (el.closest('#settings-screen') && el.matches('textarea')) return el.value !== el.defaultValue;
        return Boolean((el.value ?? el.textContent ?? '').trim());
    });
}

// CacheStorage can be evicted independently of localStorage. Rebuild its
// version record only from the still-selected commit, never from main.
export async function restoreManualVersion() {
    if (state.reloading || readAlwaysLatest() || !runningDist() || navigator.onLine === false) return false;
    if (state.restoreInFlight) return state.restoreInFlight;
    const operation = (async () => {
        try {
            const recorded = await readVersionRecord().catch(() => '');
            const preference = localStorage.getItem(CURRENT_VERSION_KEY) || '';
            const preferenceSource = normalizeVersionSource(localStorage.getItem(CURRENT_VERSION_SOURCE_KEY));
            const commit = COMMIT.test(preference) ? preference : recorded;
            if (!COMMIT.test(commit)) return false;
            if (recorded === commit && runningVersionCommit() === commit) {
                sessionStorage.removeItem(MANUAL_RESTORE_ATTEMPT);
                return false;
            }
            const selected = await resolveGitVersion({commit});
            if (preference === commit && preferenceSource && preferenceSource !== selected.source) return false;
            if (readAlwaysLatest() || (localStorage.getItem(CURRENT_VERSION_KEY) || '') !== preference) return false;
            const restored = await withVersionWrite(async () => {
                if (readAlwaysLatest() || (localStorage.getItem(CURRENT_VERSION_KEY) || '') !== preference
                    || normalizeVersionSource(localStorage.getItem(CURRENT_VERSION_SOURCE_KEY)) !== preferenceSource) return false;
                const latestRecord = await readVersionRecord().catch(() => '');
                if (!preference && latestRecord !== commit) return false;
                if (latestRecord !== commit) {
                    await persistVersionRecord(commit, selected.source);
                    if (preference === commit) localStorage.setItem(CURRENT_VERSION_SOURCE_KEY, selected.source);
                }
                return true;
            });
            if (!restored) return false;
            if (selected.dist === runningDist()) {
                sessionStorage.removeItem(MANUAL_RESTORE_ATTEMPT);
                return false;
            }
            // A default page may have lost its startup module and thus never
            // reached app registration. Restore the exact selection first,
            // then arrange for the worker to claim the page.
            if (!navigator.serviceWorker?.controller) await ensureClientServiceWorker();
            if (readAlwaysLatest() || !navigator.serviceWorker?.controller || !safeToReload({ manual: true })
                || (localStorage.getItem(CURRENT_VERSION_KEY) || '') !== preference
                || await readVersionRecord() !== commit) return false;
            if (sessionStorage.getItem(MANUAL_RESTORE_ATTEMPT) === commit) return false;
            sessionStorage.setItem(MANUAL_RESTORE_ATTEMPT, commit);
            state.reloading = true;
            location.reload();
            return true;
        } catch (_) { return false; }
    })();
    state.restoreInFlight = operation;
    try { return await operation; }
    finally { if (state.restoreInFlight === operation) state.restoreInFlight = null; }
}

export async function checkForLatest(entries, { explicit = false } = {}) {
    if (state.reloading || !readAlwaysLatest() || navigator.onLine === false || !runningDist()) return false;
    if (state.checkInFlight) {
        if (!explicit) return state.checkInFlight;
        await state.checkInFlight;
        if (state.reloading) return true;
        return checkForLatest(entries, {explicit});
    }
    const operation = (async () => {
        try {
            const branch = readAlwaysLatestBranch();
            if (!entries || !entries.some(entry => entryBranches(entry).includes(branch))) {
                if (!explicit && Date.now() - state.lastCheck < 60000) return false;
                state.lastCheck = Date.now();
                entries = await fetchGitVersions(branch, { fresh: explicit });
            }
            const candidate = latestForBranch(entries, branch);
            if (!candidate || !readAlwaysLatest()) return false;
            const latest = await resolveGitVersion(candidate);
            const selected = await readVersionRecord();
            // 確認中に手動選択した場合も変更しない。
            if (!readAlwaysLatest() || readAlwaysLatestBranch() !== branch) return false;
            if (selected && !COMMIT.test(selected)) return false;
            if (latest.dist === runningDist() && (branch === 'main' || selected === latest.commit)) {
                if (branch === 'main' && selected) await clearSelectedVersion();
                return false;
            }
            if (!safeToReload()) return false;
            // 配信元の実際のHTMLが一覧の版と一致してから切り替える。
            if (branch === 'main') {
                const response = await fetch(new URL('index.html?nyaitter_latest_probe=1', document.baseURI), {
                    cache:'no-store', signal:AbortSignal.timeout(10000),
                });
                if (!response.ok || !(await response.text()).includes(latest.dist + '/startup.js')) return false;
            }
            if (!readAlwaysLatest() || readAlwaysLatestBranch() !== branch || !safeToReload()) return false;
            const attempt = JSON.parse(sessionStorage.getItem('nyaitter-auto-update-attempt') || 'null');
            if (attempt?.commit === latest.commit && Date.now() - attempt.at < 60000) return false;
            sessionStorage.setItem('nyaitter-auto-update-attempt', JSON.stringify({commit:latest.commit,dist:latest.dist,at:Date.now()}));
            if (branch === 'main') {
                if (selected && !await clearSelectedVersion()) return false;
            } else {
                await selectManualVersion(latest.commit, latest.source);
                writeAlwaysLatest(true);
                writeAlwaysLatestBranch(branch);
            }
            state.reloading = true;
            location.reload();
            return true;
        } catch { return false; }
    })();
    state.checkInFlight = operation;
    try { return await operation; }
    finally { if (state.checkInFlight === operation) state.checkInFlight = null; }
}

export function startAutomaticVersionChecks() {
    if (state.initialized || !('caches' in globalThis) || window !== window.top) return;
    state.initialized = true;
    const check = () => { if (document.visibilityState === 'visible') void (readAlwaysLatest() ? checkForLatest() : restoreManualVersion()); };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    window.addEventListener('pageshow', check);
    navigator.serviceWorker?.addEventListener('controllerchange', check);
    // 通常のページ遷移では一覧を取り直さない。
    setInterval(check, 5 * 60 * 1000);
    check();
}

// 既に固定版を起動している端末は、SWが共通の更新処理を読み込む。
if (typeof document !== 'undefined' && document.getElementById('client-version-bridge')) {
    if (!document.getElementById('client-version-bridge')?.hasAttribute('data-default')) consumeLegacyPostQuery();
    startAutomaticVersionChecks();
    // 旧版の設定画面からONにした場合も反映する。
    if (!state.bridgeListener) {
        state.bridgeListener = true;
        document.addEventListener('change', event => {
            if (event.target?.id === 'settings-client-always-latest' && event.target.checked)
                setTimeout(() => void checkForLatest(undefined, {explicit:true}), 0);
        });
    }
}
