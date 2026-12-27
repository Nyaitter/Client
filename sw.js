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

const NAP_CDN_BASE = 'https://cdn.nyaitter.jp';

let nyaitterJsPinPromise = null;

// 対象版の宣言だけを取得する。版に依らない場所のものは読まない。
async function fetchDeclaration(source, versionId) {
  const response = await fetch(`${NAP_CDN_BASE}/${source}/${versionId}/nap.json`).catch(() => null);
  return response && response.ok ? response : null;
}

function networkUnavailable() {
  return new Response('Network unavailable', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

// SDK の固定は、記録された版の nap.json からだけ読む。版に依らない
// 場所の nap.json を読むと、別版の固定が混ざり得る。
async function loadDeclaration() {
  try {
    await Promise.race([
      self.NyaitterClientConfig?.ready,
      new Promise((resolve) => setTimeout(resolve, 1000)),
    ]);
    const source = String(self.NyaitterClientConfig?.clientNap || '').trim().toLowerCase();
    const recorded = await readRecordedVersionId();
    if (!recorded) return null;
    const keys = await caches.keys();
    const exactName = source ? `nap-page:${source}:${recorded}` : '';
    const cacheName = keys.includes(exactName)
      ? exactName
      : keys.find((key) => key.startsWith('nap-page:') && key.endsWith(`:${recorded}`));
    if (cacheName) {
      const cache = await caches.open(cacheName);
      const stored = await cache.match('nap.json');
      if (stored) return stored.json().catch(() => null);
    }
    if (!source) return null;
    const response = await fetchDeclaration(source, recorded);
    return response ? response.json().catch(() => null) : null;
  } catch (_) {
    return null;
  }
}

function loadNyaitterJsPin() {
  if (!nyaitterJsPinPromise) {
    nyaitterJsPinPromise = loadDeclaration()
      .then((data) => {
        const entry = (data?.composition || []).find(
          (item) => item && typeof item === 'object' && item.name === 'nyaitter/nyaitter.js' && item.version,
        );
        return entry ? String(entry.version) : '';
      })
      .catch(() => '');
  }
  return nyaitterJsPinPromise;
}

async function importNyaitterJs() {
  try {
    importScripts('./vendor/nyaitter.js/dist/nyaitter.js');
    if (globalThis.Nyaitter?.NyaitterClient) return;
  } catch (_) {}
  const pin = await loadNyaitterJsPin();
  if (pin) importScripts(`${NAP_CDN_BASE}/nyaitter/nyaitter.js/${pin}/dist/nyaitter.js`);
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

function fetchAsset(request, cacheKey, event, cache = 'default') {
  const key = request.url;
  let pending = pendingFetches.get(key);
  if (!pending) {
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
  return pending.then((response) => response.clone());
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

async function cacheStartupAssets(assets) {
  const scope = self.registration.scope;
  const cache = await openAssetCache();
  if (!cache) return;
  await configReady;
  await Promise.allSettled(assets.map(async (asset) => {
    const url = new URL(asset);
    if (!url.href.startsWith(scope) || url.search || !STATIC_ASSET_PATTERN.test(url.pathname)
      || /\/(?:emoji\/|nap_modules\/|nap\.json$|sw\.js$)/.test(url.pathname)
      || matchesEndpointPath(url, apiEndpointPath) || matchesEndpointPath(url, userFileEndpointPath)
      || await cache.match(url.href)) return;
    const response = await fetch(url.href, { cache: 'force-cache' });
    if (isCacheableStaticResponse(response)) await cache.put(url.href, response);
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

// 切り替え中の版があれば、その版のキャッシュから返す。
const MEMBER_PATH_PATTERN = /^nap_modules\/([a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*)\/(.+)$/;

// 実際に配信した版の記録。版キャッシュの列挙順に頼らず、今の版を特定するために使う。
const VERSION_RECORD_CACHE = 'nyaitter-version-record';
const VERSION_RECORD_KEY = 'https://version.record/selected';

async function readRecordedVersionId() {
  try {
    const cache = await caches.open(VERSION_RECORD_CACHE);
    const response = await cache.match(VERSION_RECORD_KEY);
    if (!response) return '';
    return (await response.text()).trim();
  } catch (_) {
    return '';
  }
}

async function recordVersionId(versionId) {
  try {
    const cache = await caches.open(VERSION_RECORD_CACHE);
    await cache.put(VERSION_RECORD_KEY, new Response(versionId, {
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    }));
  } catch (_) {}
}

// ページごとに、起動した版を固定する。版の切り替えは開いているページへ
// 波及させない。遅延読み込みが新版から来ると、読み込み済みの旧版の
// モジュールと組み合わさって壊れるため。
const CLIENT_PINS_KEY = 'https://version.record/clients';
let clientPinsPromise = null;

function loadClientPins() {
  if (!clientPinsPromise) {
    clientPinsPromise = (async () => {
      try {
        const cache = await caches.open(VERSION_RECORD_CACHE);
        const stored = await cache.match(CLIENT_PINS_KEY);
        if (stored) {
          const parsed = await stored.json().catch(() => null);
          if (parsed && typeof parsed === 'object') return new Map(Object.entries(parsed));
        }
      } catch (_) {}
      return new Map();
    })();
  }
  return clientPinsPromise;
}

async function saveClientPins(pins) {
  try {
    if (pins.size > 32 && self.clients?.matchAll) {
      const alive = new Set((await self.clients.matchAll({ type: 'window' })).map((c) => c.id));
      for (const id of [...pins.keys()]) {
        if (!alive.has(id)) pins.delete(id);
      }
    }
    const cache = await caches.open(VERSION_RECORD_CACHE);
    await cache.put(CLIENT_PINS_KEY, new Response(JSON.stringify(Object.fromEntries(pins)), {
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }));
  } catch (_) {}
}

async function pinClientVersion(clientId, versionId) {
  if (!clientId || !versionId) return;
  const pins = await loadClientPins();
  if (pins.get(clientId) === versionId) return;
  pins.set(clientId, versionId);
  await saveClientPins(pins);
}

async function pinnedVersionFor(clientId) {
  if (!clientId) return '';
  const pins = await loadClientPins();
  return pins.get(clientId) || '';
}

// 対象版のファイルを CDN から取得して対象版のキャッシュへ入れる。
// 版マニフェストのハッシュと照合し、合わないものは入れない。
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

// 版マニフェストからファイルのハッシュを引く。キャッシュに無ければ
// CDN から取得してキャッシュへ残す。
async function resolveVersionFileHash(cache, source, versionId, relative) {
  const storedManifest = await cache.match('version-manifest.json');
  if (storedManifest) {
    try {
      const hash = (await storedManifest.json())?.files?.[relative] || null;
      if (hash) return hash;
    } catch (_) {}
  }
  const manifestResponse = await fetch(`${NAP_CDN_BASE}/${source}/${versionId}/version-manifest.json`);
  if (!manifestResponse || !manifestResponse.ok) return null;
  const manifestText = await manifestResponse.text();
  let manifest = null;
  try {
    manifest = JSON.parse(manifestText);
  } catch (_) {
    return null;
  }
  const hash = manifest?.files?.[relative] || null;
  if (hash) {
    await cache.put('version-manifest.json', new Response(manifestText, {
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }));
  }
  return hash;
}

async function fetchVersionFile(source, versionId, cacheName, relative) {
  try {
    const cache = await caches.open(cacheName);
    const expected = await resolveVersionFileHash(cache, source, versionId, relative);
    if (!expected) return null;
    const response = await fetch(`${NAP_CDN_BASE}/${source}/${versionId}/${relative}`);
    if (!response || !response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const actual = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (actual !== expected) return null;
    const filled = new Response(bytes, { headers: { 'Content-Type': versionFileType(relative) } });
    await cache.put(relative, filled.clone());
    return filled;
  } catch (_) {
    return null;
  }
}

const verifiedVersionFiles = new Set();

// 格納済みのコードと翻訳データは、配信前にマニフェストのハッシュと照合する。
// 合わないものは配信せず、呼び出し側の取り直しに委ねる。
// 照合済みのファイルは、この SW の間は再照合しない。
async function matchStoredVersionFile(cache, cacheName, source, versionId, relative) {
  const response = (await cache.match(relative)) || null;
  if (!response) return null;
  if (!/\.(?:js|json)$/i.test(relative) || relative === 'version-manifest.json') return response;
  const memoKey = `${cacheName}/${relative}`;
  if (verifiedVersionFiles.has(memoKey)) return response;
  let expected = null;
  try {
    expected = await resolveVersionFileHash(cache, source, versionId, relative);
  } catch (_) {}
  if (!expected) return response;
  try {
    const bytes = new Uint8Array(await response.clone().arrayBuffer());
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const actual = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (actual !== expected) return null;
  } catch (_) {
    return response;
  }
  verifiedVersionFiles.add(memoKey);
  return response;
}

async function matchNapVersionResponse(url, isNavigate, pinnedId = '') {
  try {
    const keys = await caches.keys();
    const scopePath = new URL(self.registration.scope).pathname;
    let relative = url.pathname.startsWith(scopePath) ? url.pathname.slice(scopePath.length) : '';
    if (isNavigate || relative === '') relative = 'index.html';
    const member = MEMBER_PATH_PATTERN.exec(relative);
    let source = '';
    try {
      // 設定の解決が遅い回線で終わらなくても、キャッシュから返せる応答を止めない。
      await Promise.race([
        self.NyaitterClientConfig?.ready,
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
      source = String(self.NyaitterClientConfig?.clientNap || '').trim().toLowerCase();
    } catch (_) {}
    const recorded = await readRecordedVersionId();
    // 配信対象は、記録された版か、有効化済みの版が1つだけ残っている場合のその版。
    // それ以外で別版のキャッシュは配信せず、記録も書き換えない。
    // ページに固定された版があるときは、その版だけが対象になる。
    let targetName = null;
    let targetId = '';
    if (pinnedId && !isNavigate) {
      targetId = pinnedId;
      if (source) {
        targetName = `nap-page:${source}:${pinnedId}`;
      } else {
        targetName = keys.find((key) => key.startsWith('nap-page:') && key.endsWith(`:${pinnedId}`)) || null;
        if (!targetName) return null;
      }
    }
    if (!targetName && recorded && source) {
      const exactName = `nap-page:${source}:${recorded}`;
      if (keys.includes(exactName)) {
        targetName = exactName;
        targetId = recorded;
      }
    }
    if (!targetName && recorded) {
      const found = keys.find((key) => key.startsWith('nap-page:') && key.endsWith(`:${recorded}`));
      if (found) {
        targetName = found;
        targetId = recorded;
      }
    }
    if (!targetName) {
      const prefix = source ? `nap-page:${source}:` : 'nap-page:';
      const candidates = keys.filter((key) => key.startsWith(prefix));
      if (recorded && source) {
        // 記録された版が正。ただし、格納が完了した版が1つだけ残っている
        // 場合は、版の切り替えで有効化された直後の状態とみてその版へ追従する。
        // それ以外は別版へ移らず、記録の版のキャッシュを作り直して CDN から補う。
        let followed = null;
        if (candidates.length === 1) {
          try {
            const candidateCache = await caches.open(candidates[0]);
            if (await candidateCache.match('__nap_meta__')) followed = candidates[0];
          } catch (_) {}
        }
        if (followed) {
          targetName = followed;
          targetId = targetName.slice(targetName.lastIndexOf(':') + 1);
        } else {
          targetName = `nap-page:${source}:${recorded}`;
          targetId = recorded;
        }
      } else if (candidates.length === 1 && (!recorded || !source)) {
        // 記録が無いときか配信元を特定できないときに限り、
        // 残っている唯一の版を現在の版として扱う。
        targetName = candidates[0];
        targetId = targetName.slice(targetName.lastIndexOf(':') + 1);
      }
    }
    if (!targetName) return null;
    const cache = await caches.open(targetName);
    // nap.json は版のファイルとして格納される。格納に無い古い版では、
    // 対象版のものを CDN から取得して版キャッシュへ入れる。
    // 版に依らないキャッシュからは決して返さない。
    if (relative === 'nap.json') {
      const stored = await cache.match('nap.json');
      if (stored) return { response: stored, versionId: targetId };
      const versionSource = source || targetName.slice('nap-page:'.length, targetName.length - targetId.length - 1);
      if (!versionSource || !targetId) return null;
      const declaration = await fetchDeclaration(versionSource, targetId);
      if (!declaration) return null;
      const filled = new Response(await declaration.text(), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
      await cache.put('nap.json', filled.clone());
      if (!pinnedId && targetId !== recorded) await recordVersionId(targetId);
      return { response: filled, versionId: targetId };
    }
    const response = await matchStoredVersionFile(cache, targetName, source, targetId, relative);
    if (response) {
      if (!pinnedId && targetId && targetId !== recorded) await recordVersionId(targetId);
      return { response, versionId: targetId };
    }
    // 版に埋め込まれていない外部の構成員だけ、構成員自身の版キャッシュから返す。
    // 埋め込み済みの構成員は上の対象版キャッシュが正であり、こちらへは来ない。
    if (member) {
      const memberCacheName = keys.find((key) => key.startsWith(`nap-page:${member[1]}:`));
      if (memberCacheName) {
        const memberCache = await caches.open(memberCacheName);
        const memberResponse = await memberCache.match(member[2]);
        if (memberResponse) return { response: memberResponse, versionId: targetId };
      }
    }
    // 対象版のキャッシュに無いファイルは、対象版のものを CDN から取得して補う。
    if (!source || !targetId) return null;
    const filled = await fetchVersionFile(source, targetId, targetName, relative);
    if (!filled) return null;
    if (!pinnedId && targetId !== recorded) await recordVersionId(targetId);
    return { response: filled, versionId: targetId };
  } catch (_) {
    return null;
  }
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
  // 構成員のファイルは拡張子によらず版キャッシュから返す。
  const scopePath = new URL(self.registration.scope).pathname;
  const relativePath = url.pathname.startsWith(scopePath) ? url.pathname.slice(scopePath.length) : '';
  const isMemberAsset = MEMBER_PATH_PATTERN.test(relativePath);
  if (request.mode === 'navigate' || isStaticAsset || isMemberAsset) {
    const cacheKey = request.mode === 'navigate' ? INDEX_CACHE_KEY : request;
    const isNavigate = request.mode === 'navigate';
    let versionId = '';
    event.respondWith(
      (async () => {
        if (relativePath === 'sw.js') return null;
        versionId = isNavigate ? await readRecordedVersionId() : await pinnedVersionFor(event.clientId);
        return versionId ? matchNapVersionResponse(url, isNavigate, versionId) : null;
      })().then(async (napResult) => {
        if (napResult) {
          if (isNavigate && event.resultingClientId && napResult.versionId) {
            event.waitUntil(pinClientVersion(event.resultingClientId, napResult.versionId));
          }
          return napResult.response;
        }
        // 記録された版があるとき、コードと設定はその版のものだけを返す。
        // 版の外のキャッシュや配信元で補うと、別版のコードが混ざる。
        const isCodeAsset = request.mode === 'navigate' || isMemberAsset
          || /\.(?:html|css|js|mjs|json|webmanifest)$/i.test(url.pathname);
        if (isCodeAsset && versionId) {
          return networkUnavailable();
        }
        // nap.json は版ごとの構成固定なので、版に依らないキャッシュでは扱わない。
        if (relativePath === 'nap.json') {
          return fetch(request).catch(() =>
            networkUnavailable());
        }
        if (relativePath === 'sw.js') return fetch(request, { cache: 'no-cache' });
        const cache = await openAssetCache();
        const cached = await cache?.match(cacheKey).catch(() => null);
        if (isNavigate || /\.(?:html|webmanifest)$/i.test(relativePath) || relativePath === 'manifest.json' || /^langs\/[^/]+\.json$/.test(relativePath)) {
          try {
            // ナビゲーションへの応答は元の Request のまま取得する。
            const response = await fetchAsset(request, cacheKey, event, 'no-cache');
            return response.status >= 500 && cached ? cached : response;
          } catch (_) {
            return cached || networkUnavailable();
          }
        }
        if (cached) {
          if (!HASHED_ASSET.test(relativePath)
            && Date.now() - (revalidatedAt.get(request.url) || 0) >= REVALIDATE_INTERVAL) {
            event.waitUntil(fetchAsset(request, cacheKey, event).catch(() => {}));
          }
          return cached;
        }
        return fetchAsset(request, cacheKey, event).catch(() => networkUnavailable());
      }),
    );
    return;
  }

  // APIや任意のGETリクエストをキャッシュしない。静的アセット以外は通常のネットワーク要求として処理する。
  // apiEndpoint が / の場合でも、動的レスポンスをService Workerのキャッシュへ混入させない。
  return;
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
