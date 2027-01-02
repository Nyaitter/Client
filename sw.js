const STATIC_ASSET_PATTERN = /\.(?:html|css|js|mjs|json|webmanifest|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf)$/i;
importScripts('./config.js');
importScripts('./dm-key-code-store.js');
try { importScripts('./vendor/nyaitter.js/dist/nyaitter.js'); } catch (_) {}

const { apiUrl } = self.NyaitterClientConfig;
// configReady解決前は未設定。fetchハンドラはnullを許容する。
let apiEndpointPath = null;
let userFileEndpointPath = null;
const configReady = self.NyaitterClientConfig.ready.then(() => {
  apiEndpointPath = getSameOriginEndpointPath(apiUrl('/'));
  userFileEndpointPath = getSameOriginEndpointPath(self.NyaitterClientConfig.userFileEndpoint || '');
});

const CLIENT_CDN_BASE = 'https://cdn.nyaitter.jp';
const GIT_VERSION_PATTERN = /^[0-9a-f]{40}$/;

/* boot surface:generated */
const BOOT_SURFACE = {"style":"/* Critical bootstrap/recovery surface: inlined into both index and SW offline navigation. */\n:root {\n    color-scheme: light;\n    --boot-surface: var(--l-main-bg-color, #fff);\n    --boot-text: var(--l-text-color, #0f1419);\n    --boot-muted: var(--l-secondary-text-color, #536471);\n    --boot-border: var(--l-border-color, #eff3f4);\n    --boot-spin-track: var(--l-spin, rgba(0,0,0,.1));\n    --boot-accent: var(--primary-color, #ff9900);\n    --boot-font: var(--nui-font, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);\n}\n:root[data-theme=\"dark\"] {\n    color-scheme: dark;\n    --boot-surface: var(--d-main-bg-color, #1c1d21);\n    --boot-text: var(--d-text-color, #fff);\n    --boot-muted: var(--d-secondary-text-color, #8b98a5);\n    --boot-border: var(--d-border-color, #2f363d);\n    --boot-spin-track: var(--d-spin, rgba(255,255,255,.1));\n}\n@media (prefers-color-scheme: dark) {\n    :root:not([data-theme]) {\n        color-scheme: dark;\n        --boot-surface: var(--d-main-bg-color, #1c1d21);\n        --boot-text: var(--d-text-color, #fff);\n        --boot-muted: var(--d-secondary-text-color, #8b98a5);\n        --boot-border: var(--d-border-color, #2f363d);\n        --boot-spin-track: var(--d-spin, rgba(255,255,255,.1));\n    }\n}\nhtml:root[data-boot-shell-missing] #app-root,\nhtml:root[data-guest-access]:not([data-guest-access=\"ready\"]) #app-root > .app-container {\n    display: none !important;\n}\nbody.boot-offline { margin: 0; background: var(--boot-surface); }\n#loading-overlay, .boot-offline > main {\n    box-sizing: border-box;\n    position: fixed; inset: 0;\n    padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));\n    background: var(--boot-surface);\n    color: var(--boot-text);\n    display: flex; flex-direction: column; gap: 12.8px;\n    justify-content: center; align-items: center;\n    overflow: auto; text-align: center; font: 1rem var(--boot-font);\n    z-index: 99999;\n}\n.boot-offline h1 { font-size: 1.15rem; margin: 0; overflow-wrap: anywhere; }\n.boot-status { font-size: .9rem; color: var(--boot-text); overflow-wrap: anywhere; }\n#loading-overlay .boot-status:empty { display: none; }\n#loading-overlay.hidden { display: none !important; }\n#loading-overlay .spinner {\n    box-sizing: border-box;\n    border: 3.2px solid var(--boot-spin-track); border-left-color: var(--boot-accent);\n    width: 35.2px; height: 35.2px; border-radius: 50%;\n    animation: boot-spin 1s ease infinite; flex: none;\n}\n@keyframes boot-spin { to { transform: rotate(360deg); } }\n#loading-overlay[data-failed] :is(.spinner,.boot-wait-link) { display: none; }\n.boot-wait-link { visibility: hidden; animation: boot-wait 0s 15s forwards; }\n@keyframes boot-wait { to { visibility: visible; } }\n:is(#loading-overlay, .boot-offline, #mainjs-error-dialog) :is(.boot-retry,.boot-wait-link) {\n    box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;\n    min-height: 44px; max-width: 100%; padding: .6rem 1.2rem; border-radius: 9999px;\n    background: var(--boot-accent, #ff9900); color: #fff; border: 1px solid transparent;\n    cursor: pointer; font: 700 .9rem var(--boot-font);\n    text-decoration: none; text-align: center; overflow-wrap: anywhere;\n}\n:is(#loading-overlay, .boot-offline, #mainjs-error-dialog) :is(.boot-wait-link,.boot-retry.nui-button-secondary) {\n    background: transparent; color: var(--boot-text); border-color: var(--boot-muted);\n}\n:is(#loading-overlay,.boot-offline,#mainjs-error-dialog,#boot-error-toast) :is(button,a):focus-visible,\n#boot-error-toast:focus-visible {\n    outline: 2px solid var(--boot-accent); outline-offset: 3px;\n}\n:is(#loading-overlay, .boot-offline, #mainjs-error-dialog) :is(.boot-retry,.boot-wait-link):is(:hover,:active) {\n    box-shadow: inset 0 0 0 999px rgb(127 127 127 / 10%);\n}\n:is(#loading-overlay,#mainjs-error-dialog) [hidden], #boot-error-toast[hidden] { display: none !important; }\n#boot-error-toast {\n    position: fixed; inset: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) auto auto;\n    z-index: 100000; max-width: calc(100vw - 24px); min-height: 44px;\n    padding: 12px; border-radius: 12.8px; border: 1px solid var(--nui-danger, #d62455);\n    background: var(--boot-surface); color: var(--boot-text); cursor: pointer; font: inherit;\n}\nhtml:root .nyaitter-toast.is-error { border-color: var(--nui-danger, #d62455); }\n.nyaitter-toast.is-error .nyaitter-toast-bar-fill { background: var(--nui-danger, #d62455); }\n#mainjs-error-dialog:not([open]) { display: none; }\n#mainjs-error-dialog {\n    box-sizing: border-box; width: min(460px, calc(100% - 24px)); max-height: calc(100vh - 24px); max-height: calc(100dvh - 24px);\n    padding: 20px; border: 1px solid var(--boot-border); border-radius: 12.8px;\n    background: var(--boot-surface); color: var(--boot-text); overflow: auto;\n    font: 1rem var(--boot-font);\n}\n#mainjs-error-dialog::backdrop { background: rgb(0 0 0 / 42%); backdrop-filter: blur(5px); }\n#mainjs-error-dialog header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n#mainjs-error-dialog h2 { margin: 0; font-size: 1.15rem; }\n#mainjs-error-close {\n    flex: none; border: 0; background: transparent; color: inherit; width: 44px; height: 44px; cursor: pointer;\n    border-radius: 9999px;\n}\n#mainjs-error-close svg { width: 20px; height: 20px; }\n#mainjs-error-text { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 28vh; max-height: 28dvh; overflow-y: auto; font-size: .8rem; }\n#mainjs-error-dialog footer { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }\n@media (prefers-reduced-motion: reduce) {\n    #loading-overlay .spinner { animation: none; }\n}","script":"<script>// Recover only the previously chosen, non-sensitive accent (including offline startup).\ntry {\n    const accent = localStorage.getItem('nyaitter-boot-accent');\n    if (/^#[0-9a-f]{6}$/i.test(accent)) document.documentElement.style.setProperty('--primary-color', accent);\n} catch {}\ndocument.addEventListener('click', event => {\n    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;\n    if (event.target.closest('a[data-boot-reload]')) {\n        event.preventDefault();\n        location.reload();\n    }\n});</script>","hash":"sha256-Tc16zVmsse/BiQdAWb+nN/4fCYAtMZ0UqsSjljk5Tng="};
/* boot surface:end */

async function readBootTheme() {
  try {
    const cache = await caches.open('nyaitter-boot-theme');
    const theme = await (await cache.match('https://version.record/theme'))?.text();
    return theme === 'light' || theme === 'dark' ? theme : '';
  } catch (_) { return ''; }
}

function bootThemeAttributes(theme) {
  return theme ? ` data-theme="${theme}" data-nui-theme="${theme}"` : '';
}

async function themeNavigation(response, bridge = '') {
  const theme = await readBootTheme();
  if (!theme && !bridge) return response;
  const html = await response.text();
  let body = html;
  if (bridge) {
    const existing = /<script\s+id="client-version-bridge"[^>]*><\/script>/i;
    body = existing.test(body) ? body.replace(existing, bridge) : body.replace(/<head(?:\s[^>]*)?>/i, '$&' + bridge);
  }
  if (theme) body = body.replace(/<html\b[^>]*>/i, tag => tag.replace(/\sdata-(?:nui-)?theme="[^"]*"/g, '').replace(/>$/, bootThemeAttributes(theme) + '>'));
  const headers = new Headers(response.headers);
  for(const key of ['Content-Length','Content-Encoding','ETag']) headers.delete(key);
  return new Response(body, {status:response.status, headers});
}
async function unavailableNavigation() {
  return networkUnavailable(true, await readBootTheme());
}
function networkUnavailable(navigation = false, theme = '') {
  const japanese = /^ja(?:-|$)/i.test(self.navigator?.language || '');
  const title = japanese ? '接続できませんでした' : 'Network unavailable';
  const retry = japanese ? '再試行' : 'Retry';
  return new Response(navigation
    ? `<!doctype html><html lang="${japanese ? 'ja' : 'en'}"${bootThemeAttributes(theme)}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nyaitter</title>${BOOT_SURFACE.script}<style>${BOOT_SURFACE.style}</style></head><body class="boot-offline"><main><h1>${title}</h1><a class="boot-retry" href="" data-boot-reload>${retry}</a></main></body></html>`
    : 'Network unavailable', {
    status: 503,
    headers: {
      'Content-Type': `${navigation ? 'text/html' : 'text/plain'}; charset=utf-8`,
       'Cache-Control': 'no-store',
      ...(navigation ? {'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src '${BOOT_SURFACE.hash}'; base-uri 'none'; form-action 'none'`} : {}),
    },
  });
}

async function importNyaitterJs() {
  importScripts('./vendor/nyaitter.js/dist/nyaitter.js');
}

// configReady 解決後に Nyaitter.js SDK を importScripts で読み込み、
// NyaitterClient を遅延生成して使い回す。既に読み込み済みなら再ロードしない。
let sdkClientPromise;
function getSdkClient() {
  if (!sdkClientPromise) {
    sdkClientPromise = (async () => {
      await configReady;
      if (!globalThis.Nyaitter?.NyaitterClient) {
        await importNyaitterJs();
      }
      const NyaitterClient = globalThis.Nyaitter?.NyaitterClient;
      if (!NyaitterClient) throw new Error('Nyaitter.js SDK の読み込みに失敗しました。');
      // 解決済みの API エンドポイントから SDK の baseUrl を組み立てる。
      const endpoint = new URL(self.NyaitterClientConfig.apiEndpoint, self.location.href);
      const baseUrl = `${endpoint.origin}${endpoint.pathname.replace(/\/+$/, '')}`;
      return new NyaitterClient({ baseUrl });
    })();
    // 失敗した Promise を握り続けず、次回の呼び出しで再試行できるようにする。
    sdkClientPromise.catch(() => {
      sdkClientPromise = null;
    });
  }
  return sdkClientPromise;
}

const CACHE_NAME = 'nyaitter-client-static-v1';
const HASHED_ASSET = /\.[a-f0-9]{16}\./i;
const REVALIDATE_INTERVAL = 30_000;
let cachePromise;
const pendingFetches = new Map();
const revalidatedAt = new Map();

function openAssetCache() {
  if (!cachePromise) {
    cachePromise = caches.open(CACHE_NAME).catch(() => {
      cachePromise = null;
      return null;
    });
  }
  return cachePromise;
}

async function matchAsset(key) {
  const cache = await openAssetCache();
  return cache?.match(key).catch(() => null);
}

function fetchAsset(request, cacheKey, event, cache = 'default') {
  const key = request.url;
  let pending = pendingFetches.get(key);
  const shared = Boolean(pending);
  if (!shared) {
    const fetchPromise = request.mode === 'navigate'
      ? fetch(request.url, { cache, credentials: 'same-origin' }).catch(() => fetch(request))
      : (cache === 'default' ? fetch(request) : fetch(request, { cache }));
    pending = fetchPromise.then((response) => {
      if (isCacheableStaticResponse(response)) {
        const copy = response.clone();
        // Cache storage errors must not discard a successful network response.
        event.waitUntil(openAssetCache().then((cache) => cache?.put(cacheKey, copy)).catch(() => {}));
        if (revalidatedAt.size >= 256) revalidatedAt.delete(revalidatedAt.keys().next().value);
        revalidatedAt.set(key, Date.now());
      }
      return response;
    }).finally(() => pendingFetches.delete(key));
    pendingFetches.set(key, pending);
  }
  // 最初の呼び出し元が本文を読む前に、同時リクエスト用のコピーを作る。
  return pending.then(response => shared ? response.clone() : response);
}

function getSameOriginEndpointPath(value) {
  try {
    const url = new URL(value, self.location.origin);
    if (url.origin !== self.location.origin) return null;
    const path = url.pathname.replace(/\/+$/, '');
    return path || '/';
  } catch (_) {
    return null;
  }
}

function matchesEndpointPath(url, endpointPath) {
  if (!endpointPath || endpointPath === '/') return false;
  return url.pathname === endpointPath || url.pathname.startsWith(`${endpointPath}/`);
}

// 配信ベース配下 (任意のリバースプロキシ接頭辞) でもパス接頭辞を保つよう、APP_SHELL は
// ルート直下絶対パスではなく SW スクリプト (self.location) 基準の相対で解決する。
const APP_SHELL = [new URL('index.html', self.location.href).href];
// ナビゲーション要求のキャッシュキーも APP_SHELL の index.html と一致させる。
const INDEX_CACHE_KEY = new URL('index.html', self.location.href).href;

function base64UrlToUint8Array(base64Url) {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from(rawData, (character) => character.charCodeAt(0));
}

function getSafeNotificationUrl(value) {
  try {
    const url = new URL(value || '#notifications', self.location.origin);
    return url.origin === self.location.origin ? url.href : new URL('#notifications', self.location.origin).href;
  } catch (_) {
    return new URL('#notifications', self.location.origin).href;
  }
}

function getPushFallbackIconUrl() {
  return new URL('icons/default-avatar.svg', self.registration.scope || self.location.href).href;
}

function getPushBadgeUrl() {
  return new URL('pwa-icon-192.png', self.registration.scope || self.location.href).href;
}

function getSafePushIconUrl(value) {
  try {
    const url = new URL(value || getPushFallbackIconUrl(), self.location.origin);
    const isHttp = url.protocol === 'http:' || url.protocol === 'https:';
    const isSafeHttp = url.protocol === 'https:' || url.origin === self.location.origin;
    return isHttp && isSafeHttp ? url.href : getPushFallbackIconUrl();
  } catch (_) {
    return getPushFallbackIconUrl();
  }
}

async function resolvePushIconUrl(value) {
  const iconUrl = getSafePushIconUrl(value);
  const fallbackUrl = getPushFallbackIconUrl();
  if (iconUrl === fallbackUrl) return iconUrl;
  // 送信者のアイコンが同一オリジンなら、読み込めることを確かめてから使う。
  // 読み込めないときは既定のアイコンに倒し、OS 既定の表示にしない。
  // 別オリジンのときは読み込み確認が CORS に左右されるため、そのまま使う。
  if (new URL(iconUrl).origin !== self.location.origin) return iconUrl;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(iconUrl, { signal: controller.signal });
      if (response.ok) return iconUrl;
    } finally {
      clearTimeout(timer);
    }
  } catch (_) {}
  return fallbackUrl;
}

function parsePushIdentifier(value, minimum) {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    String(value).trim() === ''
  )
    return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= minimum ? parsed : null;
}

function getPushOpenUrl(value, userId, notificationId) {
  const url = new URL(getSafeNotificationUrl(value));
  const parsedUserId = parsePushIdentifier(userId, 0);
  const parsedNotificationId = parsePushIdentifier(notificationId, 1);
  if (parsedUserId !== null && parsedNotificationId !== null) {
    // URLはアプリ起動後ただちにHistory APIで消去される一時的な引き継ぎ情報。
    url.searchParams.set('push_user_id', String(parsedUserId));
    url.searchParams.set('push_notification_id', String(parsedNotificationId));
  }
  return url.href;
}

function isCacheableStaticResponse(response) {
  if (!response || !response.ok || response.type !== 'basic') return false;
  const cacheControl = response.headers.get('Cache-Control') || '';
  return !/\bno-store\b/i.test(cacheControl) && !response.headers.has('Set-Cookie');
}

async function cacheAppShell() {
  const cache = await openAssetCache();
  if (!cache) return;
  await Promise.allSettled(APP_SHELL.map(async (path) => {
    const response = await fetch(path, { cache: 'reload' });
    if (isCacheableStaticResponse(response)) await cache.put(path, response);
  }));
}

const pendingStartupAssets = new Map();

async function cacheStartupAsset(cache, href) {
  if (await cache.match(href)) return;
  const response = await fetch(href, { cache: 'force-cache' });
  if (isCacheableStaticResponse(response)) await cache.put(href, response);
}

async function cacheStartupAssets(assets) {
  const scope = self.registration.scope;
  const cache = await openAssetCache();
  if (!cache) return;
  await configReady;
  await Promise.allSettled(assets.map(async (asset) => {
    const url = new URL(asset);
    const versionEntry = url.pathname === new URL('client-version-entry.js', scope).pathname
      && /^\?v=[a-f0-9]{16}$/.test(url.search);
    if (!url.href.startsWith(scope) || (url.search && !versionEntry) || !STATIC_ASSET_PATTERN.test(url.pathname)
      || /\/(?:emoji\/|sw\.js$)/.test(url.pathname)
      || matchesEndpointPath(url, apiEndpointPath) || matchesEndpointPath(url, userFileEndpointPath)) return;
    const href = url.href;
    let pending = pendingStartupAssets.get(href);
    if (!pending) {
      pending = cacheStartupAsset(cache, href).finally(() => pendingStartupAssets.delete(href));
      pendingStartupAssets.set(href, pending);
    }
    return pending;
  }));
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  const port = event.ports && event.ports[0];
  if (data.type === 'nyaitter:dm-derived-key' && data.key
    && Number.isInteger(Number(data.userId)) && Number.isInteger(Number(data.version))) {
    event.waitUntil((async () => {
      try {
        await self.NyaitterDmKeyCodeStore?.saveDerivedKey(data.userId, data.version, data.key);
      } catch (_) {}
    })());
  }
  if (data.type === 'nyaitter:cache-startup' && Array.isArray(data.assets)) {
    event.waitUntil(cacheStartupAssets(data.assets).then(() => port?.postMessage({ ok: true })));
  }
  if (data.type === 'nyaitter:client-update') {
    event.waitUntil((async () => {
      let ok = true;
      try {
        await cacheAppShell();
        await self.skipWaiting();
      } catch (_) {
        ok = false;
      }
      port?.postMessage({ ok });
    })());
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(cacheAppShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => (key === 'nyaitter-client' || key.startsWith('nyaitter-client-')) && key !== CACHE_NAME)
        .map((key) => caches.delete(key))))
      .catch(() => {})
      .then(() => self.clients.claim()),
  );
});

// 実際に配信した版 (コミット) の記録。版キャッシュの列挙順に頼らず、今の版を特定するために使う。
const VERSION_RECORD_CACHE = 'nyaitter-version-record';
const VERSION_RECORD_KEY = 'https://version.record/selected';
const VERSION_SOURCE_HEADER = 'X-Nyaitter-Client-Source';

function isVersionCommit(value) {
  return GIT_VERSION_PATTERN.test(String(value || ''));
}

function normalizeVersionSource(value) {
  const source = String(value || '').trim().toLowerCase();
  return /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(source) && source.split('/').every(part => part !== '.' && part !== '..') ? source : '';
}

async function readRecordedVersion() {
  try {
    const cache = await caches.open(VERSION_RECORD_CACHE);
    const response = await cache.match(VERSION_RECORD_KEY);
    if (!response) return null;
    const versionId = (await response.text()).trim();
    return isVersionCommit(versionId)
      ? { versionId, source: normalizeVersionSource(response.headers?.get(VERSION_SOURCE_HEADER)) }
      : null;
  } catch (_) {
    return null;
  }
}

// ページごとに、起動した版を固定する。版の切り替えは開いているページへ
// 波及させない。遅延読み込みが新版から来ると、読み込み済みの旧版の
// モジュールと組み合わさって壊れるため。
const CLIENT_PINS_KEY = 'https://version.record/clients';
const CLIENT_PIN_SOURCES_HEADER = 'X-Nyaitter-Client-Pin-Sources';
let clientPinsPromise = null;
let pinSavePromise = Promise.resolve();

function loadClientPins() {
  if (!clientPinsPromise) {
    clientPinsPromise = (async () => {
      try {
        const cache = await caches.open(VERSION_RECORD_CACHE);
        const stored = await cache.match(CLIENT_PINS_KEY);
        if (stored) {
          const parsed = await stored.json().catch(() => null);
          let sources = {};
          try { sources = JSON.parse(stored.headers.get(CLIENT_PIN_SOURCES_HEADER) || '{}') || {}; } catch (_) {}
          if (parsed && typeof parsed === 'object') return new Map(Object.entries(parsed)
            .filter(([, versionId]) => isVersionCommit(versionId))
            .map(([id, versionId]) => [id, { versionId, source: normalizeVersionSource(sources[id]) }]));
        }
      } catch (_) {}
      return new Map();
    })();
  }
  return clientPinsPromise;
}

async function saveClientPins(pins, keepId) {
  try {
    if (pins.size > 32 && self.clients?.matchAll) {
      const alive = new Set((await self.clients.matchAll({ type: 'window' })).map((c) => c.id));
      for (const id of [...pins.keys()]) {
        if (id !== keepId && !alive.has(id)) pins.delete(id);
      }
    }
    const cache = await caches.open(VERSION_RECORD_CACHE);
    const records = [...pins];
    await cache.put(CLIENT_PINS_KEY, new Response(JSON.stringify(Object.fromEntries(records.map(([id, pin]) => [id, pin.versionId]))), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        [CLIENT_PIN_SOURCES_HEADER]: JSON.stringify(Object.fromEntries(records.map(([id, pin]) => [id, pin.source]))),
      },
    }));
  } catch (_) {}
}

async function pinClientVersion(clientId, versionId, source) {
  if (!clientId || !isVersionCommit(versionId)) return;
  const pins = await loadClientPins();
  const existing = pins.get(clientId);
  if (existing?.versionId === versionId && existing.source === source) return;
  pins.set(clientId, { versionId, source });
  pinSavePromise = pinSavePromise.then(() => saveClientPins(pins, clientId));
  await pinSavePromise;
}

async function pinnedVersionFor(clientId) {
  if (!clientId) return null;
  return (await loadClientPins()).get(clientId) || null;
}

const VERSION_FILE_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
};

function versionFileType(filePath) {
  const dot = filePath.lastIndexOf('.');
  const ext = dot >= 0 ? filePath.slice(dot).toLowerCase() : '';
  return VERSION_FILE_TYPES[ext] || 'application/octet-stream';
}

const pendingVersionFiles = new Map();
const legacyVersionSources = new Map();
const pendingVersionSources = new Map();
let configWait;

function waitForVersionConfig() {
  if (!configWait) {
    let timer;
    configWait = Promise.race([
      self.NyaitterClientConfig.ready,
      new Promise(resolve => { timer = setTimeout(resolve, 10000); }),
    ]).finally(() => { clearTimeout(timer); configWait = null; });
  }
  return configWait;
}

async function resolveVersionSource(versionId, recordedSource) {
  const source = normalizeVersionSource(recordedSource);
  if (source) return source;
  if (legacyVersionSources.has(versionId)) return legacyVersionSources.get(versionId);
  let pending = pendingVersionSources.get(versionId);
  if (!pending) {
    pending = (async () => {
      const prefix = 'client-version:';
      const suffix = ':' + versionId;
      const names = await caches.keys().catch(() => []);
      const candidates = new Set(names.flatMap(name => {
        if (!name.startsWith(prefix) || !name.endsWith(suffix)) return [];
        const cachedSource = normalizeVersionSource(name.slice(prefix.length, -suffix.length));
        return cachedSource ? [cachedSource] : [];
      }));
      if (candidates.size === 1) return [...candidates][0];
      const configured = normalizeVersionSource(self.NyaitterClientConfig?.clientNap);
      if (configured) return configured;
      await waitForVersionConfig();
      return normalizeVersionSource(self.NyaitterClientConfig?.clientNap);
    })().finally(() => pendingVersionSources.delete(versionId));
    pendingVersionSources.set(versionId, pending);
  }
  const resolved = await pending;
  if (resolved) {
    if (legacyVersionSources.size >= 64) legacyVersionSources.delete(legacyVersionSources.keys().next().value);
    legacyVersionSources.set(versionId, resolved);
  }
  return resolved;
}

async function readVersionFile(source, versionId, relative) {
  const cache = await caches.open(`client-version:${source}:${versionId}`).catch(() => null);
  const stored = await cache?.match(relative).catch(() => null);
  if (stored) return stored;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`${CLIENT_CDN_BASE}/${source}/${versionId}/${relative}`, {
      credentials: 'omit', signal: controller.signal,
    });
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    const filled = new Response(bytes, { headers: { 'Content-Type': versionFileType(relative) } });
    await cache?.put(relative, filled.clone()).catch(() => {});
    return filled;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// 選ばれた版 (コミット) のファイルを返す。版キャッシュにあればそこから、
// 無ければ CDN のコミット固定パスから取得して版キャッシュへ残す。
async function matchVersionResponse(url, isNavigate, versionId, recordedSource = '') {
  try {
    if (!isVersionCommit(versionId)) return null;
    const scopePath = new URL(self.registration.scope).pathname;
    let relative = url.pathname.startsWith(scopePath) ? url.pathname.slice(scopePath.length) : '';
    if (isNavigate || relative === '') relative = 'index.html';
    const source = await resolveVersionSource(versionId, recordedSource);
    if (!source) return null;
    const key = JSON.stringify([source, versionId, relative]);
    let pending = pendingVersionFiles.get(key);
    const shared = Boolean(pending);
    if (!shared) {
      pending = readVersionFile(source, versionId, relative)
        .finally(() => pendingVersionFiles.delete(key));
      pendingVersionFiles.set(key, pending);
    }
    const response = await pending;
    if (!response) return null;
    return { response: shared ? response.clone() : response, versionId, source };
  } catch (_) {
    return null;
  }
}

// クライアントIDを失った遅延読み込みは、HTMLが参照したビルドだけから復元する。
const pendingDistSources = new Map();
function findVersionForDist(dist) {
  if (!pendingDistSources.has(dist)) {
    const find = (async () => {
      const selected = await readRecordedVersion();
      const source = selected ? await resolveVersionSource(selected.versionId, selected.source)
        : normalizeVersionSource(self.NyaitterClientConfig?.clientNap);
      if (!source) return null;
      const matches = async (versionId, allowNetwork) => {
        const cache = await caches.open(`client-version:${source}:${versionId}`).catch(() => null);
        let index = await cache?.match('index.html').catch(() => null);
        if (!index && allowNetwork) index = await readVersionFile(source, versionId, 'index.html');
        if (!index) return false;
        return (await index.text()).match(/id="boot-module"\s+src="\.\/(dist\/[0-9a-f]{16})\/startup\.js"/)?.[1] === dist;
      };
      if (selected && await matches(selected.versionId, false)) return {source, versionId:selected.versionId};
      const prefix = `client-version:${source}:`;
      const names = (await caches.keys().catch(() => [])).filter(name => name.startsWith(prefix)).slice(-32).reverse();
      for (const name of names) {
        const versionId = name.slice(prefix.length);
        if (isVersionCommit(versionId) && versionId !== selected?.versionId && await matches(versionId, false)) {
          return {source, versionId};
        }
      }
      if (selected && await matches(selected.versionId, true)) return {source, versionId:selected.versionId};
      return null;
    })().catch(() => null).finally(() => pendingDistSources.delete(dist));
    pendingDistSources.set(dist, find);
  }
  return pendingDistSources.get(dist);
}
async function recoverDistAsset(url) {
  const scopePath = new URL(self.registration.scope).pathname;
  const relative = url.pathname.startsWith(scopePath) ? url.pathname.slice(scopePath.length) : '';
  const dist = /^(dist\/[0-9a-f]{16})\//.exec(relative)?.[1];
  if (!dist) return null;
  const pin = await findVersionForDist(dist);
  if (!pin) return null;
  return (await matchVersionResponse(url, false, pin.versionId, pin.source))?.response || networkUnavailable();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    /\/uploads\/(?:file|preview|download)\/?$/.test(url.pathname) ||
    /\/uploads\/attachments\//.test(url.pathname) ||
    matchesEndpointPath(url, apiEndpointPath) ||
    matchesEndpointPath(url, userFileEndpointPath)
  ) {
    return;
  }

  const isStaticAsset = STATIC_ASSET_PATTERN.test(url.pathname);
  const scopePath = new URL(self.registration.scope).pathname;
  const relativePath = url.pathname.startsWith(scopePath) ? url.pathname.slice(scopePath.length) : '';
  if (relativePath === 'client-version-entry.js' && /^\?v=[a-f0-9]{16}$/.test(url.search)) {
    event.respondWith(matchAsset(request).then(cached => cached || fetchAsset(request, request, event, 'no-cache')
      .catch(() => networkUnavailable())));
    return;
  }
  if (['client-version-policy.js', 'client-version-entry.js'].includes(relativePath) || (relativePath === 'index.html' && url.searchParams.get('nyaitter_latest_probe') === '1')) {
    event.respondWith(fetch(request, {cache:'no-store'}).catch(() => networkUnavailable()));
    return;
  }
  if (request.mode === 'navigate' || isStaticAsset) {
    const cacheKey = request.mode === 'navigate' ? INDEX_CACHE_KEY : request;
    const isNavigate = request.mode === 'navigate';
    let versionId = '';
    event.respondWith(
      (async () => {
        if (relativePath === 'sw.js') return null;
        const pin = isNavigate ? await readRecordedVersion() : await pinnedVersionFor(event.clientId);
        versionId = pin?.versionId || '';
        return versionId ? matchVersionResponse(url, isNavigate, versionId, pin.source) : null;
      })().then(async (versionResult) => {
        if (versionResult) {
          if (isNavigate && event.resultingClientId && versionResult.versionId) {
            await pinClientVersion(event.resultingClientId, versionResult.versionId, versionResult.source);
          }
          if (isNavigate) {
            const bridge = `<script id="client-version-bridge" data-commit="${versionResult.versionId}" type="module" src="./client-version-policy.js"></script>`;
            return themeNavigation(versionResult.response, bridge);
          }
          return versionResult.response;
        }
        // 記録された版があるとき、コードと設定はその版のものだけを返す。
        // 版の外のキャッシュや配信元で補うと、別版のコードが混ざる。
        const isCodeAsset = request.mode === 'navigate'
          || /\.(?:html|css|js|mjs|json|webmanifest)$/i.test(url.pathname);
        if (isCodeAsset && versionId) {
          return isNavigate ? unavailableNavigation() : networkUnavailable();
        }
        if (relativePath === 'sw.js') return fetch(request, { cache: 'no-cache' });
        if (isNavigate || /\.(?:html|webmanifest)$/i.test(relativePath) || relativePath === 'manifest.json' || /^langs\/[^/]+\.json$/.test(relativePath)) {
          const response = await fetchAsset(request, cacheKey, event, 'no-cache').catch(() => null);
          if (response && response.status < 500) return response;
          const cached = await matchAsset(cacheKey);
          return isNavigate ? (cached ? themeNavigation(cached) : unavailableNavigation()) : cached || response || networkUnavailable();
        }
        const cached = await matchAsset(cacheKey);
        if (cached) {
          if (!HASHED_ASSET.test(relativePath)
            && Date.now() - (revalidatedAt.get(request.url) || 0) >= REVALIDATE_INTERVAL) {
            event.waitUntil(fetchAsset(request, cacheKey, event).catch(() => {}));
          }
          return cached;
        }
        const response = await fetchAsset(request, cacheKey, event).catch(() => null);
        if ((!response || response.status === 404) && !versionId) {
          const recovered = await recoverDistAsset(url);
          if (recovered) return recovered;
        }
        return response || networkUnavailable();
      }),
    );
  }
});

// 暗号化メッセージの通知本文は、端末に置いたキーコードでここで復号する。
// 素材の取得は証明済みセッションでないと通らないため、未証明やロック中は
// 復号に進まず到着文言のままになる。
function dmPushBytes(base64url) {
  const base64 = String(base64url).replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function dmPushApi(path) {
  await configReady;
  const response = await fetch(apiUrl(path), {
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`dm push api ${response.status}`);
  return response.json();
}

async function dmPushOpen(key, bytes) {
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12) },
    key,
    bytes.slice(12),
  );
}

// 通知の DM 本文は、版の合う導出鍵が残っているときだけ復号する。
// 6桁のコード自体は Service Worker には置かない。
async function decryptDmPushBody(payload) {
  const envelope = payload?.dm_e2e;
  const userId = Number(payload?.user_id);
  if (!envelope || envelope.v !== 2 || !Number.isInteger(userId) || userId < 0
    || envelope.dm_id == null || !Number.isInteger(envelope.kv)) {
    return null;
  }
  const store = self.NyaitterDmKeyCodeStore;
  if (!store || !crypto?.subtle) return null;

  const material = await dmPushApi('/dm/keys/material');
  if (!material?.configured || !material.proved || material.locked
    || Number(material.user_id) !== userId
    || !material.wrapped_private_key) {
    return null;
  }
  const version = Number(material.version || 0);
  const wrapKey = await store.readDerivedKey(userId, version).catch(() => null);
  if (!wrapKey) return null;

  let conversationKey = await store.readConversationKey(
    userId, version, envelope.dm_id, envelope.kv,
  ).catch(() => null);
  if (!conversationKey) {
    const pkcs8 = await dmPushOpen(wrapKey, dmPushBytes(material.wrapped_private_key));
    const privateKey = await crypto.subtle.importKey(
      'pkcs8',
      pkcs8,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveKey'],
    );
    const entry = await dmPushApi(
      `/dm/${encodeURIComponent(String(envelope.dm_id))}/keys/${encodeURIComponent(String(envelope.kv))}`,
    );
    const wrapperPublicKey = await crypto.subtle.importKey(
      'spki',
      dmPushBytes(entry.wrapper_public_key),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    const entryWrapKey = await crypto.subtle.deriveKey(
      { name: 'ECDH', public: wrapperPublicKey },
      privateKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    );
    const rawKey = await dmPushOpen(entryWrapKey, dmPushBytes(entry.wrapped_key));
    conversationKey = await crypto.subtle.importKey(
      'raw',
      rawKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    );
    await store.saveConversationKey(
      userId, version, envelope.dm_id, envelope.kv, conversationKey,
    ).catch(() => {});
  }

  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: dmPushBytes(envelope.iv) },
    conversationKey,
    dmPushBytes(envelope.data),
  );
  const text = new TextDecoder().decode(plaintext).replace(/\s+/g, ' ').trim();
  return text || null;
}

// 通知の宛先と現アカウントが違うものは表示しない。宛先が無ければ落とす。
async function pushRecipientMatches(payload) {
  const userId = Number(payload?.user_id);
  if (!Number.isInteger(userId) || userId <= 0) {
    await self.NyaitterDmKeyCodeStore?.recordDroppedPush({ reason: 'missing-user-id', userId: null }).catch(() => {});
    console.warn('push dropped: no recipient');
    return false;
  }
  let current;
  try {
    current = await self.NyaitterDmKeyCodeStore?.getCurrentUserId();
  } catch (_) {
    current = undefined;
  }
  if (current === null) {
    await self.NyaitterDmKeyCodeStore?.recordDroppedPush({ reason: 'signed-out', userId }).catch(() => {});
    console.warn('push dropped: signed out');
    return false;
  }
  if (current !== undefined && Number(current) !== userId) {
    await self.NyaitterDmKeyCodeStore?.recordDroppedPush({ reason: 'other-account', userId }).catch(() => {});
    console.warn('push dropped: other account');
    return false;
  }
  return true;
}

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = { body: event.data ? event.data.text() : '' };
  }

  event.waitUntil((async () => {
    if (!(await pushRecipientMatches(payload))) return;
    const title = String(payload.title || 'Nyaitter').slice(0, 80);
    const iconUrl = await resolvePushIconUrl(payload.icon);
    let body = String(payload.body || '');
    const postSource = payload.target_post?.content;
    const attachmentMode = '[attach=@url-v1 /]\n';
    if (typeof postSource === 'string' && postSource.startsWith(attachmentMode)) {
      // The push payload contains a prefix of the post, which can end within a token.
      const visible = postSource.slice(attachmentMode.length)
        .split(/(?:^|\n)\[attach=@url[+-]/, 1)[0].trim();
      body = visible.length > 60 ? visible.slice(0, 60) + '…' : visible;
    }
    if (payload.dm_e2e) {
      const decrypted = await Promise.race([
        decryptDmPushBody(payload).catch(() => null),
        new Promise((resolve) => { setTimeout(() => resolve(null), 10000); }),
      ]);
      if (decrypted) body = decrypted;
    }
    const options = {
      body: body.slice(0, 240),
      icon: iconUrl,
      badge: getPushBadgeUrl(),
      tag: String(payload.tag || 'nyaitter-notification').slice(0, 64),
      renotify: false,
      data: {
        url: getSafeNotificationUrl(payload.url),
        userId: payload.user_id || null,
        notificationId: payload.notification_id || null,
      },
    };

    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notificationId = parsePushIdentifier(event.notification.data?.notificationId, 1);
  const targetUrl = getPushOpenUrl(
    event.notification.data?.url,
    event.notification.data?.userId,
    notificationId,
  );

  // ウィンドウを開く処理は SDK の読み込みに依存させず、先に行う。
  // 開いているタブは前面化して画面だけ切り替える。再読み込みを挟むと
  // 起動が遅くなり、前面化にも失敗しやすい。
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const sameOrigin = windows.filter((client) => {
      try {
        return new URL(client.url).origin === self.location.origin;
      } catch (_) {
        return false;
      }
    });
    const existing = sameOrigin.find((client) => client.focused)
      || sameOrigin.find((client) => client.visibilityState === 'visible')
      || sameOrigin[0];
    if (existing) {
      try {
        existing.postMessage({ type: 'nyaitter:notification-open', url: targetUrl });
        await existing.focus();
        return;
      } catch (_) {
        // 見えているタブなら遷移は届いている。前面化できないときだけ新しく開く。
        if (existing.visibilityState === 'visible') return;
      }
    }
    return clients.openWindow(targetUrl);
  })());

  // 通知クリック時に自動でその通知を既読(clicked)にする。記録は並行に流し、起動を待たせない。
  if (notificationId) {
    event.waitUntil((async () => {
      try {
        const client = await getSdkClient();
        await client.notifications.markAsClicked(notificationId);
      } catch (_) {
        // オフラインまたはエラー時はアプリ起動側の処理へフォールバック
      }
    })());
  }
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const client = await getSdkClient();
      let subscription = event.newSubscription;
      if (!subscription) {
        const config = await client.push.getConfig();
        if (!config.enabled || !config.vapid_public_key) return;
        subscription = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToUint8Array(config.vapid_public_key),
        });
      }

      await client.push.subscribe({ subscription });
    } catch (_) {
      // A later settings-page visit will reconcile the subscription if this background update fails.
    }
  })());
});
