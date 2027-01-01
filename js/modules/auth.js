import { reloadAfterChunkFailure } from './staleChunkReload.js';
import { accountParentId, isImposterAccount } from '../utils/accountHierarchy.js';
import { renderLoginProviders, showLoginProviders } from './loginProviders.js';
import { i18nReady } from './i18n.js';
import { DOM } from '../dom.js';
import { getCurrentUser, setCurrentUser, setRecommendedUsersCache, getDmUnreadCounts } from '../state.js';
import {
    cacheUser,
    clearAccountLocalState,
    clearAccountPageCaches,
    clearAccountViewerCaches,
    invalidateTimelinePageCache,
} from './cache.js';
import { applyInterfaceTheme } from './theme.js';
import { router } from '../router.js';
import { unsubscribeFromChanges } from './realtimeClient.js';
import { showLoading } from '../utils/helpers.js';
import { isOffline, getOfflineTimelineViewer, rememberTimelineViewer } from './offlineTimeline.js';
import { ensureLoginShell, showConnectionErrorOverlay } from '../appShell.js';

export const ACCOUNT_LIST_STORAGE_KEY = 'nyaitter_accounts';

let sessionCheckGeneration = 0;
let freezeScreen;
// 閲覧制限中も Stage だけはゲストに許可するかどうか（サーバーの案内に従う）。
let guestStageAllowedPolicy = false;
// 閲覧制限中もポスト詳細・プロフィールだけはゲストに許可するかどうか（サーバーの案内に従う）。
let guestPostProfileAllowedPolicy = false;

export function isGuestStageRouteHash(hash = '') {
    const value = String(hash || '');
    return value === '#stages' || /^#stage\/[a-f0-9-]+$/i.test(value) || /^#call\/stage\/[^/?#]+$/i.test(value);
}

export function isGuestPostProfileRouteHash(hash = '') {
    const value = String(hash || '');
    return /^#\/?post\/\d+(?:\/activity(?:\/[^/]+)?)?$/i.test(value)
        || /^#profile\/\d+(?:\/.*)?$/.test(value)
        || /^#\/?user\/[^/?#]+$/i.test(value)
        || /^#@[^/?#]+$/.test(value);
}

function isGuestLimitedRouteHash(hash = '') {
    return guestStageAllowedPolicy && isGuestStageRouteHash(hash)
        || guestPostProfileAllowedPolicy && isGuestPostProfileRouteHash(hash);
}

// 閲覧制限中のゲストが許可された画面を開こうとしたときだけ通す。
export function enterGuestLimitedRouteIfAllowed() {
    const root = document.documentElement;
    if (root.dataset.guestAccess !== 'blocked' || !isGuestLimitedRouteHash(window.location.hash || '')) return false;
    root.dataset.guestAccess = 'ready';
    root.dataset.guestLimitedView = 'true';
    DOM.loginBanner?.classList.toggle('hidden', false);
    if (globalThis.closeNyaitterLoginModal) globalThis.closeNyaitterLoginModal();
    else {
        const modal = document.getElementById('login-modal');
        modal?.classList.add('hidden');
        modal?.setAttribute('aria-hidden', 'true');
    }
    applyInterfaceTheme();
    syncAdvancedThemeSession();
    showLoading(false);
    return true;
}

// 許可された画面以外へ移ったら、通常の閲覧制限の画面に戻す。
export function leaveGuestLimitedRoute() {
    const root = document.documentElement;
    if (root.dataset.guestLimitedView !== 'true') return false;
    if (isGuestLimitedRouteHash(window.location.hash || '')) return false;
    delete root.dataset.guestLimitedView;
    root.dataset.guestAccess = 'blocked';
    void checkSession();
    return true;
}

// 進行中のセッション確認の結果を捨てる。アカウント切り替えの開始時に使う。
export function invalidateSessionCheck() {
    sessionCheckGeneration += 1;
    rememberTimelineViewer(null);
}
let advancedThemeModulePromise = null;

// 高度なテーマはログイン中だけ必要なので、初回は読み込まず同期のたびに遅延で取りに行く。
// 未ログインで一度も読み込んでいなければ、同期する状態自体がない。
function syncAdvancedThemeSession() {
    if (!getCurrentUser() && !advancedThemeModulePromise) return Promise.resolve();
    if (!advancedThemeModulePromise) {
        advancedThemeModulePromise = import('./advancedTheme.js');
    }
    return advancedThemeModulePromise
        .then((module) => module.syncAdvancedThemeSession())
        .catch(() => {});
}

let loginScriptPromise = null;

function loadLoginScript() {
    void ensureLoginShell().catch(() => {});
    if (typeof window.openNyaitterLoginModal === 'function') return Promise.resolve(true);
    if (!loginScriptPromise) {
        loginScriptPromise = import('../../login.js').then(
            () => typeof window.openNyaitterLoginModal === 'function',
            () => {
                loginScriptPromise = null;
                return false;
            },
        );
    }
    return loginScriptPromise;
}

export async function openLoginModal(options = {}) {
    const ready = await loadLoginScript();
    if (!ready) return false;
    return (await window.openNyaitterLoginModal(options)) !== false;
}

async function showGuestLogin(providers) {
    if (typeof window.openNyaitterLoginModal === 'function') {
        return openLoginModal({ guestLanding: true, providers });
    }
    await ensureLoginShell();
    if (document.documentElement.dataset.guestAccess !== 'blocked') return true;
    const modal = document.getElementById('login-modal');
    modal.setAttribute('data-guest-landing', '');
    renderLoginProviders(modal, providers, async selectedProvider => {
        const buttons = [...modal.querySelectorAll('button.login-provider-btn')];
        buttons.forEach(button => { button.disabled = true; });
        try {
            if (!await openLoginModal({ guestLanding: true, providers, selectedProvider })) {
                showConnectionErrorOverlay();
            }
        } finally {
            buttons.forEach(button => { button.disabled = false; });
        }
    });
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    showLoginProviders(modal);
    return true;
}

export function goToLoginPage() {
    void openLoginModal({ reset: true }).then((opened) => {
        if (!opened) window.location.href = './index.html?login=1';
    });
}

export async function handleLoginSuccess() {
    const modal = document.getElementById('login-modal');
    modal?.classList.add('hidden');
    invalidateTimelinePageCache();
    await checkSession({ route: true, refreshAccounts: true });
}

window.NyaitterOnLoginSuccess = handleLoginSuccess;
window.addEventListener('nyaitter:login-success', () => {
    void handleLoginSuccess();
});

export function ensureAccountListStorage() {
    const raw = localStorage.getItem(ACCOUNT_LIST_STORAGE_KEY);
    if (!raw) {
        localStorage.setItem(ACCOUNT_LIST_STORAGE_KEY, JSON.stringify([]));
    }
}

export function getAccountList() {
    ensureAccountListStorage();
    try {
        const raw = localStorage.getItem(ACCOUNT_LIST_STORAGE_KEY);
        const list = JSON.parse(raw);
        return Array.isArray(list) ? list : [];
    } catch (_) {
        return [];
    }
}

export function setAccountList(accounts) {
    const valid = Array.isArray(accounts)
        ? accounts.filter((acc) => acc && Number.isInteger(Number(acc.id)))
        : [];
    localStorage.setItem(ACCOUNT_LIST_STORAGE_KEY, JSON.stringify(valid));
}

export async function refreshAccountList() {
    try {
        const data = await globalThis.NyaitterClientInstance.auth.getAccounts();
        if (!Array.isArray(data?.accounts)) {
            return getAccountList();
        }

        const accounts = data.accounts.filter(
            (account) => account && Number.isInteger(Number(account.id)),
        );
        setAccountList(accounts);
        return accounts;
    } catch (_) {
        return getAccountList();
    }
}

export function addAccountToList(user) {
    if (!user || !Number.isInteger(Number(user.id))) return;
    const isImposter = isImposterAccount(user);
    const parentId = accountParentId(user);
    const existing = getAccountList();
    const previous = existing.find(acc => Number(acc.id) === Number(user.id));
    const list = existing.filter(acc => Number(acc.id) !== Number(user.id));
    list.unshift({
        ...previous,
        id: Number(user.id),
        name: String(user.name || ''),
        icon_data: user.icon_data || null,
        nyaitter_id: user.nyaitter_id ?? Number(user.id),
        handle_id: user.handle_id || null,
        is_imposter: isImposter,
        auth_provider: user.auth_provider || null,
        ...(parentId !== undefined ? { imposter_parent_id: parentId }
            : isImposter ? {} : { imposter_parent_id: null }),
        ...(!isImposter ? { automatic_imposter: false } : {}),
    });
    setAccountList(list);
}

// 凍結の異議申し立て・アカウント切り替え・ログイン承認・復旧のモーダルは
// 使う時点で読み込む。凍結中・承認リンク・切り替え操作のときだけ必要になる。
const loadAuthModals = () => import('./authModals.js');
export const openAccountSwitcherModal = async (...args) => (await loadAuthModals()).openAccountSwitcherModal(...args);
export const openLoginApprovalModal = async (...args) => (await loadAuthModals()).openLoginApprovalModal(...args);
export const lookupDeviceLoginRequest = async (...args) => (await loadAuthModals()).lookupDeviceLoginRequest(...args);
export const openDeviceLoginApprovalModal = async (...args) => (await loadAuthModals()).openDeviceLoginApprovalModal(...args);
export const openAccountRecoveryModal = async (...args) => (await loadAuthModals()).openAccountRecoveryModal(...args);

export async function checkSession({
    route = true,
    onSessionReady = null,
    refreshAccounts = true,
    startup = false,
} = {}) {
    const generation = ++sessionCheckGeneration;
    const root = document.documentElement;
    root.dataset.guestAccess = 'pending';
    showLoading(true);
    try {
        let sessionData = { session: null };
        let sessionError = null;
        let usedStartupSession = false;
        try {
            if (isOffline()) throw new TypeError('Offline');
            const client = globalThis.NyaitterClientInstance;
            const early = startup && globalThis.NyaitterStartupPreflight?.take('session', client);
            let me;
            if (early) {
                usedStartupSession = true;
                const { data, error } = await early;
                if (error) throw error;
                me = data;
            } else me = await client.auth.getMe();
            sessionData = { session: { user: me?.user ?? null } };
        } catch (e) {
            sessionError = e;
        }
        if (generation !== sessionCheckGeneration) return getCurrentUser();
        const session = sessionData?.session;

        if (sessionError && isOffline(sessionError)) {
            const previousUser = getCurrentUser();
            const savedViewer = getOfflineTimelineViewer();
            if (!previousUser?.freeze && savedViewer
                && (!previousUser || previousUser.id === savedViewer.id)) {
                const viewer = previousUser || savedViewer;
                setCurrentUser(viewer);
                delete root.dataset.guestLimitedView;
                root.dataset.offlineSession = 'true';
                root.dataset.guestAccess = 'ready';
                DOM.loginBanner?.classList.add('hidden');
                unsubscribeFromChanges();
                if (route) await router();
                return viewer;
            }
        }
        delete root.dataset.offlineSession;

        if (sessionError || !session || !session.user) {
            const previousUser = getCurrentUser();
            if (previousUser?.freeze && sessionError && sessionError.status !== 401) {
                // 通信エラーをログアウトとして扱わない。
                root.dataset.guestAccess = 'frozen';
                showLoading(false);
                return null;
            }
            if (!sessionError || !isOffline(sessionError)) rememberTimelineViewer(null);
            if (previousUser?.id != null) {
                await clearAccountLocalState(previousUser.id);
            }
            if (generation !== sessionCheckGeneration) return getCurrentUser();
            freezeScreen?.hideFreezeScreen();
            setCurrentUser(null);
            setRecommendedUsersCache(null);
            getDmUnreadCounts().clear();
            if (previousUser) try {
                const { clearPresenceCache } = await import('./presence.js');
                clearPresenceCache();
            } catch (_) {}
            try {
                await globalThis.NyaitterDmKeyCodeStore?.setCurrentUserId(null);
            } catch (_) {}
            unsubscribeFromChanges();
            // No persisted allow decision: a server can turn guest access off at any time.
            const client = globalThis.NyaitterClientInstance;
            const early = usedStartupSession && globalThis.NyaitterStartupPreflight?.take('providers', client);
            let response;
            if (early) {
                const { data, error } = await early;
                if (error) throw error;
                response = data;
            } else response = await client.auth.getProvidersResponse();
            if (!response.ok) throw new Error('Guest policy unavailable');
            const policy = await response.json();
            if (!Array.isArray(policy?.providers) ||
                ('guestBrowsingAllowed' in policy && typeof policy.guestBrowsingAllowed !== 'boolean')) {
                throw new Error('Invalid guest policy');
            }
            if (generation !== sessionCheckGeneration) return getCurrentUser();
            const restricted = policy.guestBrowsingAllowed === false;
            if (restricted) await i18nReady;
            if (generation !== sessionCheckGeneration) return getCurrentUser();
            guestStageAllowedPolicy = policy.stageGuestAllowed === true;
            guestPostProfileAllowedPolicy = policy.postProfileGuestAllowed === true;
            root.dataset.postProfileGuestAllowed = guestPostProfileAllowedPolicy ? 'true' : 'false';
            if (restricted && isGuestLimitedRouteHash(window.location.hash || '')) {
                root.dataset.guestAccess = 'ready';
                root.dataset.guestLimitedView = 'true';
                DOM.loginBanner?.classList.toggle('hidden', false);
                applyInterfaceTheme();
                syncAdvancedThemeSession();
                if (typeof onSessionReady === 'function') {
                    await onSessionReady(null);
                }
                if (route) await router();
                return null;
            }
            delete root.dataset.guestLimitedView;
            root.dataset.guestAccess = restricted ? 'blocked' : 'ready';
            DOM.loginBanner?.classList.toggle('hidden', restricted);
            applyInterfaceTheme();
            syncAdvancedThemeSession();
            if (restricted) {
                showLoading(false);
                if (!await showGuestLogin(policy.providers)) {
                    throw new Error('Guest login screen unavailable');
                }
                return null;
            }
            if (typeof onSessionReady === 'function') {
                await onSessionReady(null);
            }
            if (route) await router();
            return null;
        }

        const userData = session.user;

        const previousUser = getCurrentUser();
        if (previousUser?.id != null && Number(previousUser.id) !== Number(userData.id)) {
            // アカウント切替時は前の利用者のソケットを閉じ、切替後に張り直す。
            unsubscribeFromChanges();
            // アカウント切替時は前の利用者の翻訳キャッシュを消す。
            try {
                const { clearTranslationCache } = await import('./translateText.js');
                clearTranslationCache();
            } catch (_) {}
            // 前の利用者のページキャッシュは消し、下書きは残す。
            clearAccountPageCaches(previousUser.id);
            await clearAccountViewerCaches();
            setRecommendedUsersCache(null);
            getDmUnreadCounts().clear();
            try {
                const { clearPresenceCache } = await import('./presence.js');
                clearPresenceCache();
            } catch (_) {}
            try {
                const { clearDmKeyMemory } = await import('./dmCrypto.js');
                clearDmKeyMemory(previousUser.id);
            } catch (_) {}
        }

        setCurrentUser(userData);
        try {
            await globalThis.NyaitterDmKeyCodeStore?.setCurrentUserId(userData.id);
        } catch (_) {}
        rememberTimelineViewer(userData);
        delete root.dataset.guestLimitedView;
        root.dataset.guestAccess = userData.freeze ? 'frozen' : 'ready';
        cacheUser(userData);
        if (userData.freeze) {
            const module = await import('./freezeScreen.js');
            freezeScreen = module;
            if (generation !== sessionCheckGeneration) return getCurrentUser();
            freezeScreen.showFreezeScreen(userData);
            showLoading(false);
            return null;
        }
        freezeScreen?.hideFreezeScreen();

        DOM.loginBanner?.classList.add('hidden');
        addAccountToList(userData);
        if (refreshAccounts) void refreshAccountList();
        applyInterfaceTheme();
        void syncAdvancedThemeSession();

        if (typeof onSessionReady === 'function') {
            await onSessionReady(userData);
        }
        if (route) await router();
        return userData;
    } catch (error) {
        if (generation !== sessionCheckGeneration) return getCurrentUser();
        if (reloadAfterChunkFailure(error)) return getCurrentUser();
        console.error('Session check failed:', error);
        root.dataset.guestAccess = 'pending';
        setCurrentUser(null);
        DOM.loginBanner?.classList.add('hidden');
        unsubscribeFromChanges();
        showLoading(false);
        showConnectionErrorOverlay();
        return null;
    }
}
