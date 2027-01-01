import { reloadAfterChunkFailure } from './modules/staleChunkReload.js';
import { ensureNyarkDownReady } from './modules/nyarkdown.js';
import { loadRouteStyles, renderRoute, refreshScreen } from './screenRegistry.js';
import { t } from './modules/i18n.js';
import { DOM } from './dom.js';
import { getCurrentUser, getCurrentTimelineTab, getPostLoadObserver, setIsLoadingMore } from './state.js';
import {
    applyInterfaceTheme,
    setupTimelinePullToRefresh,
    updatePullToRefreshAvailability,
} from './modules/theme.js';
import { updateNavAndSidebars } from './modules/sidebar.js';
import {
    getScrollRouteKey,
    beginScrollRouteTransition,
    restoreScrollPosition,
    isHistoryTraversalNavigation,
} from './modules/scroll.js';
import { invalidateScreenCachesForRoute } from './modules/cache.js';
// プッシュ通知からの起動でだけ必要なため、引き継ぎパラメータがあるときだけ読み込む。
const handlePendingPushNotificationOpen = async () => {
    const params = new URLSearchParams(window.location.search);
    if (
        !params.has('push_notification_id') &&
        !params.has('push_user_id') &&
        !params.has('push_open_type') &&
        !params.has('push_open_target')
    ) {
        return false;
    }
    return (await import('./modules/pwa.js')).handlePendingPushNotificationOpen();
};

import { switchTimelineTab, refreshTimeline } from './screens/timelineScreen.js';

import { showLoading, showLoginGuidance as showLoginGuidanceToast } from './utils/helpers.js';
import { resolveRoute, findRouteDefinition } from './routeTable.js';
import { activateScreen, getActiveScreenContext } from './screenManager.js';
import { incrementRouterGeneration } from './modules/pagination.js';
import { subscribeToChanges } from './modules/realtimeClient.js';
import { warmDockGestures, bindDockGestureInput } from './modules/dockGestureInput.js';

let routerGeneration = 0;
let loginGuidanceHash = null;
let lastRoutedHash = null;
let finishRouteSync = null;

function trackRouteSync(hash) {
    const navigation = hash !== lastRoutedHash || Boolean(finishRouteSync);
    lastRoutedHash = hash;
    finishRouteSync?.();
    if (!navigation || !getActiveScreenContext()) return null;

    const status = document.getElementById('route-sync-status');
    const label = status?.firstElementChild;
    if (!label) return null;
    const timer = setTimeout(() => {
        if (document.documentElement.dataset.guestAccess !== 'ready'
            || DOM.loadingOverlay?.getAttribute('aria-hidden') === 'false'
            || (location.hash || '#') !== hash) return;
        label.textContent = t('common.loading');
        status.dataset.loading = '';
    }, 180);
    return () => {
        clearTimeout(timer);
        label.textContent = '';
        delete status.dataset.loading;
    };
}

async function showLoginGuidance(hash) {
    if (loginGuidanceHash === hash) return;
    loginGuidanceHash = hash;
    await showLoginGuidanceToast();
}

async function refreshPullToRefreshContext(context) {
    if (context?.type === 'dynamic' && typeof context.handler === 'function') {
        await context.handler(context);
        return;
    }
    if (context?.type === 'timeline') {
        await refreshTimeline({ tab: getCurrentTimelineTab() });
        return;
    }
    if (context) await refreshScreen(context, showScreen);
}

// 行き先で画面の動きを分ける。戻る・進むは back、詳細への潜り込みは
// ズーム、ドック等の並列の行き先はフェードで入る。詳細からの戻りは
// screenManager が起点を覚えていればズームの逆にする。
// 設定の項目の切替と、左右に分かれて表示しているメッセージ画面での
// スレッド切替は画面の動きなし。右の表示だけが切り替わる。
function transitionForHash(hash) {
    // メッセージ画面を左右に分けて表示しているときは、スレッドを
    // 切り替えても画面全体（左の一覧を含む）は動かさない。
    if (
        document.body.dataset.activeScreen === 'dm-screen' &&
        (hash === '#dm' || hash.startsWith('#dm/')) &&
        !window.matchMedia('(max-width: 900px)').matches
    ) {
        return 'settings-group';
    }
    if (isHistoryTraversalNavigation()) return 'back';
    if (/^#(post|dm)\//.test(hash)) return 'zoom';
    if (/^#settings\//.test(hash)) {
        if (
            document.body.dataset.activeScreen === 'settings-screen' &&
            window.matchMedia('(min-width: 609px)').matches
        ) {
            return 'settings-group';
        }
        return 'zoom';
    }
    if (/^#groups\//.test(hash)) return 'zoom';
    if (/^#admin\/reports\//.test(hash)) return 'zoom';
    if (/^#profile\//.test(hash)) {
        const id = hash.slice('#profile/'.length).split('/')[0];
        const me = getCurrentUser();
        if (!me || String(me.id) !== id) return 'zoom';
    }
    return 'peer';
}

export function showScreen(screenId, { restart = false, transition = 'peer' } = {}) {
    const context = activateScreen(screenId, { restart, transition });
    bindDockGestureInput();
    setupTimelinePullToRefresh(refreshPullToRefreshContext);
    updatePullToRefreshAvailability();
    // 画面シェルを表示できた時点で、一覧データの取得完了を待たずに解除する。
    showLoading(false);
    // リアルタイム接続やドック操作など、初期表示に不要な処理は描画後に始める。
    const user = getCurrentUser();
    if (user && document.documentElement.dataset.offlineSession !== 'true') {
        window.requestAnimationFrame(() => {
            window.setTimeout(() => {
                const current = getCurrentUser();
                if (!current || document.documentElement.dataset.offlineSession === 'true') return;
                subscribeToChanges();
                void warmDockGestures().catch(console.error);
            }, 0);
        });
    }
    return context;
}

export async function router() {
    // Do not fetch or render even a deep link until the session/guest policy has settled.
    if (document.documentElement.dataset.guestAccess !== 'ready') return;
    if (document.documentElement.dataset.offlineSession !== 'true') {
        await handlePendingPushNotificationOpen();
    }
    if (document.documentElement.dataset.guestAccess !== 'ready') return;
    const generation = ++routerGeneration;
    if (location.search && new URLSearchParams(location.search).has('post')) {
        const { consumeLegacyPostQuery } = await import('../client-version-policy.js');
        if (generation !== routerGeneration || document.documentElement.dataset.guestAccess !== 'ready') return;
        consumeLegacyPostQuery();
    }
    const finishSync = trackRouteSync(location.hash || '#');
    finishRouteSync = finishSync;
    try {
        await navigateRoute(generation);
    } finally {
        if (generation === routerGeneration) {
            finishSync?.();
            finishRouteSync = null;
        }
    }
}

async function navigateRoute(generation) {
    if (location.hash === '#messages') history.replaceState(history.state, '', '#dm');
    incrementRouterGeneration();
    beginScrollRouteTransition();
    const navigationEntry = window.history.state?.__nyaitterNavSeq;
    setIsLoadingMore(false);

    applyInterfaceTheme(getCurrentUser()?.settings?.theme || 'light');

    // プロフィールのサブタブコンテナを削除する。
    const existingSubTabs = document.getElementById('profile-sub-tabs-container');
    if (existingSubTabs) existingSubTabs.remove();

    await updateNavAndSidebars();
    // hashchangeと明示的なrouter()呼び出しが重なった場合、古いルーターは
    // 新しい遷移のDOMやスクロール状態に触れない。
    if (generation !== routerGeneration || document.documentElement.dataset.guestAccess !== 'ready') return;

    if (document.documentElement.dataset.offlineSession === 'true') {
        await ensureNyarkDownReady().catch(() => {});
        await renderRoute({ name: 'main' }, (screenId) => {
            if (generation === routerGeneration) return showScreen(screenId, { restart: true });
        });
        return;
    }

    // Check pathname or query for direct post links (/posts/123 or ?post=123)
    const hash = window.location.hash || '#';
    // 配信ベース (document.baseURI のディレクトリ) を pathname から差し引いてから
    // 判定する。サブパス / リバースプロキシ配下でも直接リンク・リロードが成立する。
    // 特定のパス形状の判定はせず、標準の相対解決のみを使う。
    const basePath = new URL('.', document.baseURI).pathname.replace(/\/+$/, '');
    const routePath =
        basePath && window.location.pathname.startsWith(`${basePath}/`)
            ? window.location.pathname.slice(basePath.length)
            : window.location.pathname;
    const postPathMatch = routePath.match(/^(?:\/@[^/]+)?\/posts\/(\d+)$/i);
    if ((!hash || hash === '#') && postPathMatch) {
        window.location.hash = `#post/${postPathMatch[1]}`;
        return;
    }
    const searchParams = new URLSearchParams(window.location.search);
    if ((!hash || hash === '#') && searchParams.has('post')) {
        window.location.hash = `#post/${searchParams.get('post')}`;
        return;
    }

    // 戻る・進むで戻ったときだけ移動先のキャッシュとスクロール位置を
    // 保持し、それ以外の画面移動では読み直させる。
    const isTraversalNavigation = isHistoryTraversalNavigation();
    if (!isTraversalNavigation) {
        invalidateScreenCachesForRoute(hash);
    }

    if (getPostLoadObserver()) {
        getPostLoadObserver().disconnect();
    }

    document.body.classList.toggle(
        'notocoloremoji',
        getCurrentUser()?.settings?.emoji === 'notocoloremoji',
    );

    try {
        const route = resolveRoute(hash, getCurrentUser());
        const blockedRoute = !route && !getCurrentUser() ? findRouteDefinition(hash) : null;
        if (blockedRoute?.requiresAuth) {
            await showLoginGuidance(hash);
        } else {
            loginGuidanceHash = null;
        }
        const routeShowScreen = (screenId) => {
            if (generation !== routerGeneration) return;
            // 左右に分かれる幅のメッセージ画面では、スレッドを切り替えても
            // 画面を再起動せず、左の一覧のマウントと状態をそのまま保つ。
            const keepDmSplit = screenId === 'dm-screen'
                && document.body.dataset.activeScreen === 'dm-screen'
                && !window.matchMedia('(max-width: 900px)').matches;
            return showScreen(screenId, { restart: !keepDmSplit, transition: transitionForHash(hash) });
        };
        const target = route || { name: 'main' };
        await Promise.all([
            loadRouteStyles(target.name),
            (target.name !== 'main' || Boolean(getCurrentUser())) && ensureNyarkDownReady(),
        ]);
        if (generation !== routerGeneration) return;
        await renderRoute(target, routeShowScreen);
    } catch (error) {
        if (generation !== routerGeneration) return;
        if (reloadAfterChunkFailure(error)) return;
        console.error('Routing error:', error);
        DOM.pageHeaderMain.innerHTML = `<h2>${t('router.error_title')}</h2>`;
        showScreen('main-screen');
        DOM.timeline.innerHTML = `<p class="error-message">${t('router.load_error')}</p>`;
    } finally {
        if (generation !== routerGeneration || window.history.state?.__nyaitterNavSeq !== navigationEntry) return;
        // 復元キーは描画後の状態で確定させる（タイムラインのタブは描画中に
        // 決まるため、遷移開始時点のキーでは別のタブの位置を復元しうる）。
        // ハンドルから ID に正規化されたプロフィールも描画済み URL で復元する。
        const scrollKey = getScrollRouteKey((location.hash || '#').startsWith('#profile/') ? location.hash : hash);
        const context = getActiveScreenContext();
        if (context?.earlyTimelineScrollKey === scrollKey) return;
        restoreScrollPosition(scrollKey, context?.present);
        // 戻る・進むでは、画面の切替の後片付け（絶対配置や変形の解除）で
        // 高さが変わった瞬間にブラウザがスクロール位置を丸めることがある。
        // 動きが終わったころに一度だけ合わせ直す。
        if (isTraversalNavigation) {
            window.setTimeout(() => {
                if (generation !== routerGeneration || getScrollRouteKey() !== scrollKey) return;
                restoreScrollPosition(scrollKey);
            }, 420);
        }
    }
}
