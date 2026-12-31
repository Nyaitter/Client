const ALWAYS_LATEST_KEY = 'nyaitter-always-latest';
const ALWAYS_LATEST_BRANCH_KEY = 'nyaitter-always-latest-branch';
const CURRENT_VERSION_KEY = 'nyaitter-current-version';
const VERSION_RECORD_CACHE = 'nyaitter-version-record';
const VERSION_RECORD_KEY = 'https://version.record/selected';
const CLIENT_CDN_BASE = 'https://cdn.nyaitter.jp';
const COMMIT = /^[0-9a-f]{40}$/;
const DIST = /^dist\/[0-9a-f]{16}$/;
export const VERSION_BRANCHES = Object.freeze(['main', 'beta', 'dev']);
const state = globalThis[Symbol.for('nyaitter.client-version-policy')] ||= { checkInFlight: null, initialized: false, reloading: false, lastCheck: 0 };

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

export async function readVersionRecord() {
    const cache = await caches.open(VERSION_RECORD_CACHE);
    return (await (await cache.match(VERSION_RECORD_KEY))?.text())?.trim() || '';
}

export async function selectManualVersion(commit) {
    if (!COMMIT.test(commit)) throw new Error('Invalid version');
    const previous = readAlwaysLatest();
    writeAlwaysLatest(false);
    try {
        const cache = await caches.open(VERSION_RECORD_CACHE);
        await cache.put(VERSION_RECORD_KEY, new Response(commit, {headers:{'Content-Type':'text/plain; charset=utf-8'}}));
        localStorage.setItem(CURRENT_VERSION_KEY, commit);
    } catch (error) {
        writeAlwaysLatest(previous);
        throw error;
    }
}

export async function clearSelectedVersion() {
    const cache = await caches.open(VERSION_RECORD_CACHE);
    await cache.delete(VERSION_RECORD_KEY);
    localStorage.removeItem(CURRENT_VERSION_KEY);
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
        entryBranches(entry).includes(name) && COMMIT.test(entry.commit) && DIST.test(entry.dist));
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

function safeToReload() {
    if (window !== window.top || document.visibilityState !== 'visible' || navigator.onLine === false) return false;
    if (location.search || protectedRoute(location.hash)) return false;
    if (document.querySelector('.call-panel, .call-floating-bar')) return false;
    const visible = element => !element.closest('.hidden,[hidden],[aria-hidden="true"]') && !!element.getClientRects().length;
    if ([...document.querySelectorAll('[aria-modal="true"]')].some(visible)) return false;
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

export async function checkForLatest(entries, { explicit = false } = {}) {
    if (state.reloading || !readAlwaysLatest() || navigator.onLine === false || !runningDist()) return false;
    if (state.checkInFlight) return state.checkInFlight;
    const operation = (async () => {
        try {
            const branch = readAlwaysLatestBranch();
            if (!entries) {
                if (!explicit && Date.now() - state.lastCheck < 60000) return false;
                state.lastCheck = Date.now();
                const response = await fetch(new URL('client-versions.json', document.baseURI), {
                    cache:'no-store', signal:AbortSignal.timeout(10000),
                });
                if (!response.ok) return false;
                entries = (await response.json()).versions;
            }
            const latest = latestForBranch(entries, branch);
            if (!latest || !readAlwaysLatest()) return false;
            const selected = await readVersionRecord();
            // 確認中に手動選択した場合も変更しない。
            if (!readAlwaysLatest() || readAlwaysLatestBranch() !== branch) return false;
            if (selected && !COMMIT.test(selected)) return false;
            if (latest.dist === runningDist()) {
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
            } else {
                // main 以外は配信元の index.html を差し替えないので、版のファイルが CDN にあることを確かめる。
                const source = String(globalThis.NyaitterClientConfig?.clientNap || '').trim().toLowerCase();
                if (!source) return false;
                const response = await fetch(`${CLIENT_CDN_BASE}/${source}/${latest.commit}/index.html`, {
                    cache:'no-store', signal:AbortSignal.timeout(10000),
                });
                if (!response.ok || !(await response.text()).includes(latest.dist + '/startup.js')) return false;
            }
            if (!readAlwaysLatest() || readAlwaysLatestBranch() !== branch || !safeToReload()) return false;
            const attempt = JSON.parse(sessionStorage.getItem('nyaitter-auto-update-attempt') || 'null');
            if (attempt?.dist === latest.dist && Date.now() - attempt.at < 60000) return false;
            sessionStorage.setItem('nyaitter-auto-update-attempt', JSON.stringify({dist:latest.dist,at:Date.now()}));
            if (branch === 'main') {
                if (selected) await clearSelectedVersion();
            } else {
                await selectManualVersion(latest.commit);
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
    const check = () => { if (document.visibilityState === 'visible') void checkForLatest(); };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    window.addEventListener('pageshow', check);
    // 通常のページ遷移では一覧を取り直さない。
    setInterval(check, 5 * 60 * 1000);
    check();
}

// 既に固定版を起動している端末は、SWが共通の更新処理を読み込む。
if (typeof document !== 'undefined' && document.getElementById('client-version-bridge')) {
    consumeLegacyPostQuery();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startAutomaticVersionChecks, {once:true});
    else startAutomaticVersionChecks();
    // 旧版の設定画面からONにした場合も反映する。
    document.addEventListener('change', event => {
        if (event.target?.id === 'settings-client-always-latest' && event.target.checked)
            setTimeout(() => void checkForLatest(undefined, {explicit:true}), 0);
    });
}
