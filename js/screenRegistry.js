import { isUserId } from './utils/userIds.js';
import { getActiveScreenContext } from './screenManager.js';
import { getCurrentUser, getCurrentSearchTab } from './state.js';
import { resolveRoute } from './routeTable.js';
import { loadStylesheet } from './modules/stylesheets.js';
import { showMainScreen } from './screens/timelineScreen.js';
import { getSearchHistoryTab, isHistoryTraversalNavigation } from './modules/scroll.js';

const lazyScreen = (importer, exportName) => async (...args) => (await importer())[exportName](...args);

const showStagesScreen = lazyScreen(() => import('./modules/mcs/stage/stageScreen.js'), 'showStagesScreen');
const showCallScreen = lazyScreen(() => import('./screens/callScreen.js'), 'showCallScreen');
const showExploreScreen = lazyScreen(() => import('./screens/exploreScreen.js'), 'showExploreScreen');
const showSearchResults = lazyScreen(() => import('./screens/searchScreen.js'), 'showSearchResults');
const showNotificationsScreen = lazyScreen(() => import('./screens/notificationsScreen.js'), 'showNotificationsScreen');
const showLikesScreen = lazyScreen(() => import('./screens/likesStarsScreen.js'), 'showLikesScreen');
const showRankingScreen = lazyScreen(() => import('./screens/rankingScreen.js'), 'showRankingScreen');
const showHubScreen = lazyScreen(() => import('./screens/hubScreen.js'), 'showHubScreen');
const showStarsScreen = lazyScreen(() => import('./screens/likesStarsScreen.js'), 'showStarsScreen');
const showPostDetail = lazyScreen(() => import('./screens/postDetailScreen.js'), 'showPostDetail');
const showPostActivityScreen = lazyScreen(() => import('./screens/postActivityScreen.js'), 'showPostActivityScreen');
const showDmScreen = lazyScreen(() => import('./modules/mcs/message/screen.js'), 'showMessageScreen');
const showProfileScreen = lazyScreen(() => import('./screens/profileScreen.js'), 'showProfileScreen');
const showGroupsScreen = lazyScreen(() => import('./screens/groupScreen.js'), 'showGroupsScreen');
const showGroupDetailScreen = lazyScreen(() => import('./screens/groupScreen.js'), 'showGroupDetailScreen');
const showAdminReportsScreen = lazyScreen(() => import('./screens/adminScreen.js'), 'showAdminReportsScreen');
const showAdminReportDetailScreen = lazyScreen(() => import('./screens/adminScreen.js'), 'showAdminReportDetailScreen');
const showAdminLogsScreen = lazyScreen(() => import('./screens/adminScreen.js'), 'showAdminLogsScreen');
const showRuleScreen = lazyScreen(() => import('./screens/ruleScreen.js'), 'showRuleScreen');
const showNyaitterAuthScreen = lazyScreen(() => import('./screens/nyaitterAuthScreen.js'), 'showNyaitterAuthScreen');
const showLinkRequestScreen = lazyScreen(() => import('./screens/nyaitterAuthScreen.js'), 'showLinkRequestScreen');
const showDocsPortalScreen = lazyScreen(() => import('./screens/docsPortalScreen.js'), 'showDocsPortalScreen');
const showDocsApiScreen = lazyScreen(() => import('./screens/docsApiScreen.js'), 'showDocsApiScreen');
const showClientVersionsScreen = lazyScreen(() => import('./screens/clientVersionsScreen.js'), 'showClientVersionsScreen');
const showDocDetailScreen = lazyScreen(() => import('./screens/docDetailScreen.js'), 'showDocDetailScreen');

const showListsScreen = lazyScreen(() => import('./screens/listsScreen.js'), 'showListsScreen');
const showAnalyticsScreen = lazyScreen(() => import('./screens/analyticsScreen.js'), 'showAnalyticsScreen');

const screenHandlers = {
    lists: showListsScreen,
    analytics: showAnalyticsScreen,
    stages: (_, showScreenFn) => showStagesScreen(null, showScreenFn),
    stage: (params, showScreenFn) => showStagesScreen(params.stageId, showScreenFn),
    'call-dm': (params, showScreenFn) => showCallScreen('dm', params.dmId, showScreenFn),
    'call-stage': (params, showScreenFn) => showCallScreen('stage', params.stageId, showScreenFn),
    main: (_, showScreenFn) => showMainScreen(showScreenFn),
    'post-activity': (params, showScreenFn) => showPostActivityScreen(params.postId, params.tab, showScreenFn),
    'post-detail': (params, showScreenFn) => {
        if (params.postId) return showPostDetail(params.postId, showScreenFn);
        if (params.rawId && /^\d+$/.test(params.rawId)) return showPostDetail(params.rawId, showScreenFn);
        window.location.hash = '#';
        return undefined;
    },
    profile: async (params, showScreenFn) => {
        let userId = params.userId;
        if ((userId === null || userId === undefined) && params.handle) {
            const hash = window.location.hash;
            const entry = window.history.state?.__nyaitterNavSeq;
            const viewerId = getCurrentUser()?.id;
            const data = await globalThis.NyaitterClientInstance.users
                .get(`@${params.handle}`)
                .catch(() => null);
            if (window.location.hash !== hash || window.history.state?.__nyaitterNavSeq !== entry
                || getCurrentUser()?.id !== viewerId) return;
            userId = Number(data?.user?.id);
            if (isUserId(userId)) {
                const subpage = params.subpage && params.subpage !== 'posts' ? `/${params.subpage}` : '';
                window.history.replaceState(window.history.state, '', `#profile/${userId}${subpage}`);
            }
        }
        if (!isUserId(userId)) {
            window.location.hash = '#';
            return undefined;
        }
        return showProfileScreen(Number(userId), params.subpage, showScreenFn);
    },
    search: (params, showScreenFn) => showSearchResults(params.query, getSearchHistoryTab(), showScreenFn, params, {
        restoreHistory: isHistoryTraversalNavigation(),
    }),
    'admin-report-detail': (params, showScreenFn) => showAdminReportDetailScreen(params.reportId, showScreenFn),
    'admin-reports': (_, showScreenFn) => showAdminReportsScreen(showScreenFn),
    'admin-logs': (_, showScreenFn) => showAdminLogsScreen(showScreenFn),
    groups: (_, showScreenFn) => showGroupsScreen(showScreenFn),
    'group-detail': (params, showScreenFn) => {
        if (!params.groupId) {
            window.location.hash = '#groups';
            return undefined;
        }
        return showGroupDetailScreen(params.groupId, params.section, showScreenFn, params.manageTab || null);
    },
    dm: (params, showScreenFn) => showDmScreen(params.dmId, showScreenFn),
    'debug-versions': (_, showScreenFn) => showClientVersionsScreen(showScreenFn),
    settings: async (params, showScreenFn) => {
        const { showSettingsScreen } = await import('./screens/settingsScreen.js');
        return showSettingsScreen(params.hash, showScreenFn);
    },
    explore: (_, showScreenFn) => showExploreScreen(showScreenFn),
    notifications: (_, showScreenFn) => showNotificationsScreen(showScreenFn),
    ranking: (_, showScreenFn) => showRankingScreen(showScreenFn),
    likes: (_, showScreenFn) => showLikesScreen(showScreenFn),
    hub: (params, showScreenFn) => showHubScreen(params, showScreenFn),
    stars: (_, showScreenFn) => showStarsScreen(showScreenFn),
    rule: (_, showScreenFn) => showRuleScreen(showScreenFn),
    'docs-api': (_, showScreenFn) => showDocsApiScreen(showScreenFn),
    'doc-detail': (params, showScreenFn) => showDocDetailScreen(params.docId, showScreenFn),
    'docs-portal': (_, showScreenFn) => showDocsPortalScreen(showScreenFn),
    'link-request': (params, showScreenFn) => showLinkRequestScreen(params.requestId, showScreenFn),
    'nyaitter-auth': (_, showScreenFn) => showNyaitterAuthScreen(showScreenFn),
};

export function renderRoute(route, showScreenFn) {
    const handler = screenHandlers[route?.name] || screenHandlers.main;
    return handler(route?.params || {}, showScreenFn);
}

export function loadRouteStyles(name) {
    switch (name) {
        case 'stage':
        case 'stages':
            return loadStylesheet('stage');
        case 'call-stage':
            return Promise.all([loadStylesheet('stage'), loadStylesheet('call')]);
        case 'call-dm':
            return Promise.all([loadStylesheet('call'), loadStylesheet('message')]);
        case 'dm':
            return loadStylesheet('message');
        case 'settings':
            return Promise.all([
                loadStylesheet('advancedTheme'),
                loadStylesheet('message'),
                loadStylesheet('sound'),
            ]);
        case 'lists':
            return loadStylesheet('lists');
    }
}

export async function refreshScreen(context, showScreen) {
    switch (context.type) {
        case 'profile': {
            const { refreshActiveProfileTab } = await import('./screens/profileScreen.js');
            return refreshActiveProfileTab(context);
        }
        case 'post-activity':
            return showPostActivityScreen(context.postId, context.tab || 'quotes', { forceRefresh: true, resetScroll: true }, showScreen);
        case 'post-detail':
            return showPostDetail(context.postId, { forceRefresh: true }, showScreen);
        case 'dm': {
            const match = location.hash.match(/^#dm\/(.+)$/);
            return showDmScreen(match ? decodeURIComponent(match[1]) : null, showScreen);
        }
        case 'lists': {
            if (getActiveScreenContext()?.screenId !== 'lists-screen') return;
            const route = resolveRoute(location.hash, getCurrentUser());
            if (route?.name === 'lists' && !route.params?.section) return renderRoute(route, showScreen);
            return;
        }
        case 'group': {
            if (getActiveScreenContext()?.screenId !== 'groups-screen') return;
            const route = resolveRoute(location.hash, getCurrentUser());
            if (route?.name === 'groups' || route?.name === 'group-detail') return renderRoute(route, showScreen);
            return;
        }
        case 'search':
            return showSearchResults(context.query, getCurrentSearchTab() || 'posts', showScreen, context);
        case 'admin-reports':
            return context.reportId
                ? showAdminReportDetailScreen(context.reportId, showScreen)
                : showAdminReportsScreen(showScreen);
        case 'admin-logs':
        case 'likes':
        case 'stars':
        case 'notifications':
        case 'explore':
            return screenHandlers[context.type]({}, showScreen);
    }
}
