import { reloadAfterChunkFailure } from './modules/staleChunkReload.js';
import { ensureNyarkDownReady } from './modules/nyarkdown.js';
import { loadRouteStyles } from './screenRegistry.js';
import { loadStylesheets } from './modules/stylesheets.js';
import { t } from './modules/i18n.js';
import { DOM } from './dom.js';
import {
    getCurrentUser,
    getCurrentTimelineTab,
    getCurrentSearchTab,
    getPostLoadObserver,
    setIsLoadingMore,
} from './state.js';
import {
    applyInterfaceTheme,
    applyColorTheme,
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

import { switchTimelineTab } from './screens/timelineScreen.js';

// Non-timeline screens are loaded on demand (see screenRegistry.js). These
// wrappers keep the pull-to-refresh call sites below unchanged; every call
// site already awaits the result.
const lazyScreen = (importer, exportName) => async (...args) => (await importer())[exportName](...args);
const showExploreScreen = lazyScreen(() => import('./screens/exploreScreen.js'), 'showExploreScreen');
const showSearchResults = lazyScreen(() => import('./screens/searchScreen.js'), 'showSearchResults');
const showNotificationsScreen = lazyScreen(() => import('./screens/notificationsScreen.js'), 'showNotificationsScreen');
const showLikesScreen = lazyScreen(() => import('./screens/likesStarsScreen.js'), 'showLikesScreen');
const showStarsScreen = lazyScreen(() => import('./screens/likesStarsScreen.js'), 'showStarsScreen');
const showPostDetail = lazyScreen(() => import('./screens/postDetailScreen.js'), 'showPostDetail');
const showPostActivityScreen = lazyScreen(() => import('./screens/postActivityScreen.js'), 'showPostActivityScreen');
const showDmScreen = lazyScreen(() => import('./screens/dmScreen.js'), 'showDmScreen');
const refreshActiveProfileTab = lazyScreen(() => import('./screens/profileScreen.js'), 'refreshActiveProfileTab');
const showAdminReportsScreen = lazyScreen(() => import('./screens/adminScreen.js'), 'showAdminReportsScreen');
const showAdminReportDetailScreen = lazyScreen(() => import('./screens/adminScreen.js'), 'showAdminReportDetailScreen');
const showAdminLogsScreen = lazyScreen(() => import('./screens/adminScreen.js'), 'showAdminLogsScreen');
import { showLoading, showLoginGuidance as showLoginGuidanceToast } from './utils/helpers.js';
import { resolveRoute, findRouteDefinition } from './routeTable.js';
import { activateScreen, getActiveScreenContext } from './screenManager.js';
import { renderRoute } from './screenRegistry.js';
import { incrementRouterGeneration } from './modules/pagination.js';

let routerGeneration = 0;
let scrollRestoreVersion = 0;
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
        await switchTimelineTab(getCurrentTimelineTab(), {
            forceRefresh: true,
            resetScroll: true,
        });
        return;
    }
    if (context?.type === 'profile') {
        await refreshActiveProfileTab(context);
        return;
    }
    if (context?.type === 'notifications') {
        await showNotificationsScreen(showScreen);
        return;
    }
    if (context?.type === 'post-activity') {
        await showPostActivityScreen(context.postId, context.tab || 'quotes', { forceRefresh: true, resetScroll: true }, showScreen);
        return;
    }
    if (context?.type === 'post-detail') {
        await showPostDetail(context.postId, { forceRefresh: true }, showScreen);
        return;
    }
    if (context?.type === 'dm') {
        const activeDmIdMatch = (window.location.hash || '').match(/^#dm\/(.+)$/);
        await showDmScreen(activeDmIdMatch ? decodeURIComponent(activeDmIdMatch[1]) : null, showScreen);
        return;
    }
    if (context?.type === 'explore') {
        await showExploreScreen(showScreen);
        return;
    }
    if (context?.type === 'group') {
        if (getActiveScreenContext()?.screenId !== 'groups-screen') return;
        const route = resolveRoute(window.location.hash, getCurrentUser());
        if (route?.name === 'groups' || route?.name === 'group-detail') {
            await renderRoute(route, showScreen);
        }
        return;
    }
    if (context?.type === 'likes') {
        await showLikesScreen(showScreen);
        return;
    }
    if (context?.type === 'stars') {
        await showStarsScreen(showScreen);
        return;
    }
    if (context?.type === 'search') {
        await showSearchResults(context.query, getCurrentSearchTab() || 'posts', showScreen, context);
        return;
    }
    if (context?.type === 'admin-reports') {
        if (context.reportId) {
            await showAdminReportDetailScreen(context.reportId, showScreen);
        } else {
            await showAdminReportsScreen(showScreen);
        }
        return;
    }
    if (context?.type === 'admin-logs') {
        await showAdminLogsScreen(showScreen);
        return;
    }
}

// 行き先で画面の動きを分ける。戻る・進むは back、詳細への潜り込みは
// ズーム、ドック等の並列の行き先はフェードで入る。詳細からの戻りは
// screenManager が起点を覚えていればズームの逆にする。
// 設定の項目の切替は、設定画面が開いていて左右に分かれる幅のときだけ
// 画面の動きなし。右の表示だけが切り替わる。
function transitionForHash(hash) {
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
    setupTimelinePullToRefresh(refreshPullToRefreshContext);
    updatePullToRefreshAvailability();
    // 画面シェルを表示できた時点で、一覧データの取得完了を待たずに解除する。
    showLoading(false);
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
    if (document.body.dataset.activeScreen) {
        await loadStylesheets('navigationMotion').catch(console.error);
        if (generation !== routerGeneration) return;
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
    // 進行中の古い復元処理を無効化する。
    scrollRestoreVersion += 1;
    let routeKey = getScrollRouteKey();
    setIsLoadingMore(false);

    applyInterfaceTheme(getCurrentUser()?.settings?.theme || 'light');
    applyColorTheme(getCurrentUser()?.settings || {});

    // プロフィールのサブタブコンテナを削除する。
    const existingSubTabs = document.getElementById('profile-sub-tabs-container');
    if (existingSubTabs) existingSubTabs.remove();

    await updateNavAndSidebars();
    // hashchangeと明示的なrouter()呼び出しが重なった場合、古いルーターは
    // 新しい遷移のDOMやスクロール状態に触れない。
    if (generation !== routerGeneration || document.documentElement.dataset.guestAccess !== 'ready') return;

    if (document.documentElement.dataset.offlineSession === 'true') {
        await renderRoute({ name: 'main' }, (screenId) => {
            if (generation === routerGeneration) return showScreen(screenId, { restart: true });
        });
        return;
    }

    // Check pathname or query for direct post links (/posts/123 or ?post=123)
    let hash = window.location.hash || '#';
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

    routeKey = getScrollRouteKey(hash);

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
            return showScreen(screenId, { restart: true, transition: transitionForHash(hash) });
        };
        const target = route || { name: 'main' };
        await Promise.all([
            loadRouteStyles(target.name),
            target.name !== 'main' && ensureNyarkDownReady(),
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
        if (generation !== routerGeneration) return;
        // 復元キーは描画後の状態で確定させる（タイムラインのタブは描画中に
        // 決まるため、遷移開始時点のキーでは別のタブの位置を復元しうる）。
        // メニューで行き来しても、行き先のスクロール位置は残す。戻ったときに
        // 前の位置へ戻る。タブの切替では、タブ側が自分の位置を消す。
        restoreScrollPosition(getScrollRouteKey(hash));
        // 戻る・進むでは、画面の切替の後片付け（絶対配置や変形の解除）で
        // 高さが変わった瞬間にブラウザがスクロール位置を丸めることがある。
        // 動きが終わったころに一度だけ合わせ直す。
        if (isTraversalNavigation) {
            window.setTimeout(() => {
                if (generation !== routerGeneration) return;
                restoreScrollPosition(getScrollRouteKey());
            }, 420);
        }
    }
}
