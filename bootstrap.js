(() => {
    'use strict';
    const lt = (key, params) => globalThis.NyaitterI18n?.t(key, params) ?? String(key || '');

    const config = globalThis.NyaitterClientConfig;
    if (!config) return;

    // 配信ベース配下 (任意のリバースプロキシ接頭辞) でもルート直下の静的アセットを壊さないよう、
    // ページの配信ベース (このスクリプト自身の位置) を基準に相対解決する。
    const pageBaseUrl = new URL('.', document.currentScript?.src || document.baseURI).href;

    // アプリのスタイルシート。index.html には含めず、起動時にここから読み込む。
    // 版のキャッシュが有効なときは Service Worker がその版のものを返す。
    const APP_STYLESHEETS = [
        'css/variables.css',
        'css/core.css',
        'css/components.css',
        'css/timeline.css',
        'css/markdownFeature.css',
        'css/interaction.css',
        'css/social.css',
        'css/callFeature.css',
        'css/settings.css',
        'css/misc.css',
        'css/adaptive.css',
        'css/rankAvatar.css',
    ];

    const RELOAD_GUARD_KEY = 'nyaitter-client-boot-reloaded';
    const RECOVERY_GUARD_KEY = 'nyaitter-composition-recovered';
    const ASSET_CACHE_NAME = 'nyaitter-client';
    const DECLARATION_TIMEOUT_MS = 2000;
    const ALWAYS_LATEST_KEY = 'nyaitter-always-latest';
    const LATEST_FORMAL_KEY = 'nyaitter-latest-formal-version';
    const CURRENT_VERSION_KEY = 'nyaitter-current-version';
    const VERSION_RECORD_CACHE = 'nyaitter-version-record';
    const VERSION_RECORD_KEY = 'https://version.record/current';
    const SW_READY_TIMEOUT_MS = 10000;
    const VERSION_CHECK_TIMEOUT_MS = 4000;
    const NAP_CDN_BASE = 'https://cdn.nyaitter.jp';

    // 時間内に終わらなければ null を返す。保存済みの版で起動する判断に使う。
    function raceWithTimeout(promise, ms) {
        return Promise.race([
            promise,
            new Promise((resolve) => setTimeout(() => resolve(null), ms)),
        ]);
    }

    function parseCompositionPins(data) {
        const pins = {};
        for (const entry of data?.composition || []) {
            if (entry && typeof entry === 'object' && entry.name && entry.version) {
                pins[String(entry.name)] = String(entry.version);
            }
        }
        return pins;
    }

    async function fetchCompositionPins(url) {
        try {
            const response = await fetch(url);
            return response.ok ? parseCompositionPins(await response.json()) : null;
        } catch (_) {
            return null;
        }
    }

    function sameCompositionPins(a, b) {
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
    }

    // 配信された構成が記録された版の構成と食い違うかどうか。
    // 食い違う場合は古いキャッシュが混ざっている。
    let compositionState = null;
    let compositionPinsPromise = null;
    function loadCompositionPins() {
        if (!compositionPinsPromise) {
            compositionPinsPromise = (async () => {
                const versionId = await readRecordedVersionId();
                const source = String(config.clientNap || '').trim().toLowerCase();
                const declarationUrl = versionId && source
                    ? `${NAP_CDN_BASE}/${source}/${versionId}/nap.json`
                    : null;
                const [served, declared] = await Promise.all([
                    fetchCompositionPins(new URL('nap.json', pageBaseUrl).href),
                    declarationUrl
                        ? raceWithTimeout(fetchCompositionPins(declarationUrl), DECLARATION_TIMEOUT_MS)
                        : null,
                ]);
                compositionState = {
                    stale: !!(served && declared && !sameCompositionPins(served, declared)),
                    versionId: versionId || '',
                };
                // 版の構成が取れた場合はそちらを使う。取れない場合は配信された構成で起動する。
                return declared || served || {};
            })();
        }
        return compositionPinsPromise;
    }

    // Service Worker の更新を確認する。新しい sw.js があれば取り込む。
    async function requestServiceWorkerUpdate() {
        if (!('serviceWorker' in navigator)) return;
        try {
            const registration = await raceWithTimeout(
                navigator.serviceWorker.register(new URL('sw.js', pageBaseUrl).href, { scope: pageBaseUrl })
                    .catch(() => null),
                DECLARATION_TIMEOUT_MS,
            );
            if (registration?.update) {
                await raceWithTimeout(registration.update().catch(() => null), DECLARATION_TIMEOUT_MS);
            }
        } catch (_) {}
    }

    // 古いキャッシュが混ざっている場合は、版に依らないキャッシュを捨てて
    // 読み直す。同じ版で繰り返さないよう印を付ける。
    async function recoverStaleComposition() {
        if (!compositionState?.stale) return false;
        if (guardGet(RECOVERY_GUARD_KEY) === compositionState.versionId) return false;
        guardSet(RECOVERY_GUARD_KEY, compositionState.versionId);
        try {
            await caches.delete(ASSET_CACHE_NAME);
        } catch (_) {}
        await requestServiceWorkerUpdate();
        return true;
    }

    async function libraryUrls(name, path) {
        const pins = await loadCompositionPins();
        if (!pins[name]) return [];
        return [`${NAP_CDN_BASE}/${name}/${pins[name]}/${path}`];
    }

    async function loadNyaitterJs() {
        const urls = await libraryUrls('nyaitter/nyaitter.js', 'dist/nyaitter.js');
        for (const url of urls) {
            try {
                await loadScript(url);
            } catch (_) {
                continue;
            }
            if (globalThis.Nyaitter?.NyaitterClient) return;
        }
        throw new Error(lt('bootstrap.no_url'));
    }

    async function importFirst(urls) {
        let lastError = null;
        for (const url of urls) {
            try {
                return await import(url);
            } catch (error) {
                lastError = error;
            }
        }
        throw lastError;
    }

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = resolve;
            script.onerror = () => reject(new Error(lt('bootstrap.load_failed', { src })));
            document.head.appendChild(script);
        });
    }

    // 候補を順に試し、最初に読み込めた URL を返す。
    function loadFirst(urls) {
        let index = 0;
        const attempt = () => {
            if (index >= urls.length) return Promise.reject(new Error(lt('bootstrap.no_url')));
            const url = urls[index++];
            return loadScript(url).then(() => url, attempt);
        };
        return attempt();
    }

    function getNyaitterUiCssUrls(scriptUrls) {
        return scriptUrls.map((url) => url.replace(/\.js(?=$|[?#])/, '.css'));
    }

    function loadStylesheet(url) {
        return new Promise((resolve, reject) => {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = url;
            link.setAttribute('data-nui-styles', '');
            link.onload = () => resolve();
            link.onerror = () => {
                link.remove();
                reject(new Error(lt('bootstrap.load_failed', { src: link.href })));
            };
            document.head.appendChild(link);
        });
    }

    // CSS は実際に読み込めた JS と同じ配布元/版から選ぶ。CSS失敗はアプリ起動を妨げない。
    async function loadNyaitterUi() {
        const scriptUrls = await libraryUrls('nyaitter/nyaitterui', 'dist/nyaitter-ui.js');
        return loadFirst(scriptUrls)
            .then((scriptUrl) => loadStylesheet(getNyaitterUiCssUrls([scriptUrl])[0]))
            .catch((error) => {
                console.warn('[nyaitter-ui]', error.message);
            });
    }

    // CSS失敗はアプリ起動を妨げない。
    async function loadNyarkdownCss() {
        const urls = await libraryUrls('nyaitter/nyarkdown', 'dist/nyarkdown.css');
        if (!urls.length) return;
        return new Promise((resolve) => {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = urls[0];
            link.onload = () => resolve();
            link.onerror = () => {
                link.remove();
                console.warn('[nyarkdown]', lt('bootstrap.load_failed', { src: link.href }));
                resolve();
            };
            document.head.appendChild(link);
        });
    }

    function loadAppStylesheets() {
        for (const path of APP_STYLESHEETS) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = new URL(path, pageBaseUrl).href;
            document.head.appendChild(link);
        }
    }

    function setBootStatus(text) {
        const element = document.getElementById('boot-status');
        if (element) element.textContent = text || '';
    }

    function setBootProgress(fraction) {
        const wrap = document.getElementById('boot-progress');
        const bar = document.getElementById('boot-progress-bar');
        if (!wrap || !bar) return;
        if (fraction == null) {
            wrap.hidden = true;
            return;
        }
        wrap.hidden = false;
        const clamped = Math.min(1, Math.max(0, fraction || 0));
        bar.style.width = `${Math.round(clamped * 100)}%`;
    }

    function guardGet(key) {
        try {
            return window.sessionStorage.getItem(key);
        } catch (_) {
            return null;
        }
    }

    function guardSet(key, value) {
        try {
            window.sessionStorage.setItem(key, value);
        } catch (_) {}
    }

    // 再読み込み後のナビゲーションを Service Worker が受け持てるよう、先に登録して有効化を待つ。
    function registerShellServiceWorker() {
        if (!('serviceWorker' in navigator)) return Promise.resolve(null);
        let pending;
        try {
            pending = navigator.serviceWorker.register(new URL('sw.js', pageBaseUrl).href, { scope: pageBaseUrl });
        } catch (_) {
            return Promise.resolve(null);
        }
        return pending.then((registration) => {
            if (!registration || registration.active) return registration;
            const worker = registration.installing || registration.waiting;
            if (!worker) return registration;
            return new Promise((resolve) => {
                const timer = setTimeout(() => resolve(registration), SW_READY_TIMEOUT_MS);
                worker.addEventListener('statechange', () => {
                    if (worker.state === 'activated') {
                        clearTimeout(timer);
                        resolve(registration);
                    }
                });
            });
        }).catch(() => null);
    }

    // 起動できる版がキャッシュにあるかを確認し、無ければ最新の正式版を取得して格納する。
    // 'fetched' と 'reloading' のときは読み直す。'failed' のときは版を取得できなかった。
    function alwaysUseLatest() {
        try {
            return window.localStorage.getItem(ALWAYS_LATEST_KEY) !== '0';
        } catch (_) {
            return true;
        }
    }

    // 最新の正式版として確認できた版ID。版の確認が時間切れの起動でも、
    // 格納済みのその版を取り残さないために使う。
    function readKnownLatestFormal() {
        try {
            return window.localStorage.getItem(LATEST_FORMAL_KEY) || null;
        } catch (_) {
            return null;
        }
    }

    function rememberLatestFormal(versionId) {
        try {
            if (versionId) window.localStorage.setItem(LATEST_FORMAL_KEY, String(versionId));
        } catch (_) {}
    }

    // 使用中の版の控え。版の記録は Cache Storage にもあるが、そちらが
    // ブラウザの都合で消えても版を特定できるよう、こちらにも残す。
    function rememberCurrentVersion(versionId) {
        try {
            if (versionId) window.localStorage.setItem(CURRENT_VERSION_KEY, String(versionId));
        } catch (_) {}
    }

    // Service Worker が配信版を決める記録。初回取得で有効化した版は、
    // 直後の再読み込みからその版で配信されるよう、ここで記録しておく。
    async function recordServedVersion(versionId) {
        if (!versionId || typeof caches === 'undefined') return;
        try {
            const recordCache = await caches.open(VERSION_RECORD_CACHE);
            await recordCache.put(VERSION_RECORD_KEY, new Response(String(versionId), {
                headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            }));
        } catch (_) {}
    }

    // 配信版の記録。Cache Storage の記録が無ければ、控えで代える。
    async function readRecordedVersionId() {
        if (typeof caches !== 'undefined') {
            try {
                const recordCache = await caches.open(VERSION_RECORD_CACHE);
                const response = await recordCache.match(VERSION_RECORD_KEY);
                if (response) {
                    const value = (await response.text()).trim();
                    if (value) return value;
                }
            } catch (_) {}
        }
        try {
            return window.localStorage.getItem(CURRENT_VERSION_KEY) || null;
        } catch (_) {
            return null;
        }
    }

    // versionId を渡したときはその版を、渡さないときは最新の正式版を
    // 取得して格納し、有効化する。
    async function fetchLatestAndStore(page, versionId = null) {
        const PHASE_COUNT = 3;
        let phaseIndex = 0;
        let lastSizeLabel = '';
        const setOverall = (fraction) => {
            const clamped = Math.min(1, Math.max(0, fraction || 0));
            setBootProgress((phaseIndex + clamped) / PHASE_COUNT);
        };
        const onProgress = (progress) => {
            if (progress.phase === 'unpack') {
                phaseIndex = 1;
                setBootStatus(lt('settings.client.unpacking'));
                setOverall(progress.total ? progress.fetched / progress.total : 0);
                return;
            }
            phaseIndex = 0;
            if (progress.bytesTotal) {
                const label = `${(progress.bytes / 1048576).toFixed(1)} MB / ${(progress.bytesTotal / 1048576).toFixed(1)} MB`;
                if (label !== lastSizeLabel) {
                    lastSizeLabel = label;
                    setBootStatus(lt('settings.client.downloading_size', { size: label }));
                }
                setOverall(progress.bytes / progress.bytesTotal);
            } else if (progress.bytes) {
                const label = `${(progress.bytes / 1048576).toFixed(1)} MB`;
                if (label !== lastSizeLabel) {
                    lastSizeLabel = label;
                    setBootStatus(lt('settings.client.downloading_size', { size: label }));
                }
            } else if (progress.total) {
                setBootStatus(lt('settings.client.downloading'));
                setOverall((progress.fetched + progress.cached) / progress.total);
            }
        };
        try {
            setBootStatus(lt('settings.client.downloading'));
            setBootProgress(0);
            const result = versionId
                ? await page.fetchVersion(versionId, { onProgress })
                : await page.fetchLatest({ onProgress });
            phaseIndex = 2;
            setBootStatus(lt('settings.client.saving'));
            await page.store(result, {
                onProgress: ({ done, total }) => {
                    if (total) setOverall(done / total);
                },
            });
            setBootProgress(1);
            await page.activate(result.versionId);
            await recordServedVersion(result.versionId);
            if (!versionId) rememberLatestFormal(result.versionId);
            rememberCurrentVersion(result.versionId);
            return true;
        } catch (_) {
            setBootStatus('');
            setBootProgress(null);
            return false;
        }
    }

    // 最新の正式版を取得して格納だけしておく。有効化は次回の起動時に行う。
    function storeLatestInBackground(page) {
        void (async () => {
            try {
                const result = await page.fetchLatest();
                await page.store(result);
                rememberLatestFormal(result.versionId);
            } catch (_) {}
        })();
    }

    async function ensureStoredVersion() {
        const source = String(config.clientNap || '').trim();
        if (!source) return 'failed';
        if (typeof caches === 'undefined') return 'failed';
        let page;
        try {
            const mod = await importFirst(await libraryUrls('nyaitter/nap', 'client/nap-page.js'));
            page = mod.createNapPage({ source });
            await mod.ensurePersistentStorage?.();
        } catch (_) {
            return 'failed';
        }
        let stored = [];
        try {
            stored = await page.storedVersions();
        } catch (_) {
            return 'failed';
        }
        if (stored.length) {
            if (alwaysUseLatest()) {
                let latestFormal = null;
                try {
                    latestFormal = await raceWithTimeout(page.latest().catch(() => null), VERSION_CHECK_TIMEOUT_MS);
                } catch (_) {
                    latestFormal = null;
                }
                if (latestFormal) {
                    rememberLatestFormal(latestFormal.id);
                    if (stored.length > 1 && stored.includes(latestFormal.id)) {
                        await page.activate(latestFormal.id);
                        rememberCurrentVersion(latestFormal.id);
                    } else if (!stored.includes(latestFormal.id)) {
                        // 起動は保存済みの版で行い、新しい正式版は裏で格納する。
                        // 格納した版は次回の起動時に有効化される。
                        storeLatestInBackground(page);
                    }
                } else {
                    // 版の確認が時間内に終わらないときも、保存済みの版で起動する。
                    // 確認済みの最新版が格納済みなら、確認を待たずに有効化する。
                    // 既に格納済みの版は、裏で取得し直さない。
                    const knownLatest = readKnownLatestFormal();
                    if (knownLatest && stored.length > 1 && stored.includes(knownLatest)) {
                        await page.activate(knownLatest);
                        rememberCurrentVersion(knownLatest);
                    } else if (!knownLatest || !stored.includes(knownLatest)) {
                        storeLatestInBackground(page);
                    }
                }
            }
            // 格納済みの版があっても、このページが Service Worker に制御されていないと
            // 版からは配信されない。登録して一度だけ読み直す。
            if (!navigator.serviceWorker?.controller && guardGet(RELOAD_GUARD_KEY) !== '1') {
                guardSet(RELOAD_GUARD_KEY, '1');
                await registerShellServiceWorker();
                return 'reloading';
            }
            void requestServiceWorkerUpdate();
            return 'ready';
        }
        await registerShellServiceWorker();
        // 格納済みの版が無くても、配信版の記録が残っていればその版を取り直す。
        // 記録の版は Service Worker が配信する版であり、最新版で置き換えない。
        const recordedId = await readRecordedVersionId();
        if (recordedId && await fetchLatestAndStore(page, recordedId)) return 'fetched';
        if (await fetchLatestAndStore(page)) return 'fetched';
        return 'failed';
    }

    function showBootFailure() {
        setBootProgress(null);
        setBootStatus(lt('error.connection.body'));
        const button = document.getElementById('boot-retry-btn');
        if (button) {
            button.hidden = false;
            button.addEventListener('click', () => window.location.reload(), { once: true });
        }
    }

    // ログインのコールバックやログイン指定で開かれた場合だけ、login.js を先に読み込む。
    // 通常の起動ではログイン画面を開く時点で読み込む。
    function needsLoginScript() {
        const url = new URL(window.location.href);
        const keys = ['oauth', 'state', 'token', 'code', 'provider', 'server_url', 'login', 'device_login', 'error'];
        if (keys.some((key) => url.searchParams.has(key))) return true;
        return url.hash.includes('login-callback')
            || url.hash.includes('token=')
            || url.hash.includes('code=');
    }

    async function startApp() {
        loadAppStylesheets();
        // SDK と依存しない読み込みは並行して始める。
        const uiReady = loadNyaitterUi();
        const nyarkdownCssReady = loadNyarkdownCss();
        if (needsLoginScript()) {
            const loginReady = loadScript('./login.js');
            loginReady.catch(() => {});
        }
        return loadNyaitterJs()
            .then(() => {
                const endpoint = new URL(config.apiEndpoint, window.location.href);
                const client = new globalThis.Nyaitter.NyaitterClient({
                    baseUrl: `${endpoint.origin}${endpoint.pathname.replace(/\/+$/, '')}`,
                });
                globalThis.NyaitterClientInstance = client;
            })
            .then(() => Promise.all([uiReady, nyarkdownCssReady]))
            .then(() => import('./js/main.js'));
    }

    config.ready
        .then(() => Promise.race([
            globalThis.NyaitterI18n?.ready,
            // 言語パックの取得が止まっても起動が止まらないよう、main.js 側と同じ上限で見切る。
            new Promise((resolve) => window.setTimeout(resolve, 3000)),
        ]))
        .then(() => ensureStoredVersion())
        .then(async (mode) => {
            if (mode === 'fetched' || mode === 'reloading') {
                window.location.reload();
                return new Promise(() => {});
            }
            if (await recoverStaleComposition()) {
                window.location.reload();
                return new Promise(() => {});
            }
            if (mode === 'failed') {
                showBootFailure();
                return new Promise(() => {});
            }
            return startApp();
        })
        .catch((error) => {
            window.dispatchEvent(new CustomEvent('nyaitter-bootstrap-error', { detail: error }));
            showBootFailure();
        });
})();
