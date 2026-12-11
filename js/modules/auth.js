import { t } from './i18n.js';
import { DOM } from '../dom.js';
import { getCurrentUser, setCurrentUser } from '../state.js';
import { cacheUser, invalidateTimelinePageCache, invalidateDmCaches } from './cache.js';
import { applyInterfaceTheme } from './theme.js';
import { router } from '../router.js';
import { subscribeToChanges, unsubscribeFromChanges } from './realtimeClient.js';
import { showAppAlert, showLoading } from '../utils/helpers.js';
import { ensureLoginShell } from '../appShell.js';

export const ACCOUNT_LIST_STORAGE_KEY = 'nyaitter_accounts';

let sessionCheckGeneration = 0;

// 進行中のセッション確認の結果を捨てる。アカウント切り替えの開始時に使う。
export function invalidateSessionCheck() {
    sessionCheckGeneration += 1;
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
        loginScriptPromise = new Promise((resolve) => {
            const script = document.createElement('script');
            script.src = new URL('../../login.js', import.meta.url).href;
            script.onload = () => {
                const ready = typeof window.openNyaitterLoginModal === 'function';
                if (!ready) loginScriptPromise = null;
                resolve(ready);
            };
            script.onerror = () => {
                loginScriptPromise = null;
                script.remove();
                resolve(false);
            };
            document.head.appendChild(script);
        });
    }
    return loginScriptPromise;
}

export async function openLoginModal(options = {}) {
    if (!await loadLoginScript()) return false;
    return (await window.openNyaitterLoginModal(options)) !== false;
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
    invalidateDmCaches();
    await checkSession({ route: true, refreshAccounts: true });
}

window.NyaitterOnLoginSuccess = handleLoginSuccess;
window.addEventListener('nyaitter:login-success', () => {
    void handleLoginSuccess();
});

export async function handleLogout(onLogoutComplete) {
    const currentUser = getCurrentUser();
    if (currentUser?.is_imposter || currentUser?.auth_provider === 'imposter' || currentUser?.settings?.imposter?.parent_id) {
        await showAppAlert(t('auth.imposter_logout_forbidden'));
        await openAccountSwitcherModal();
        return;
    }
    try {
        await globalThis.NyaitterClientInstance.auth.logout();
        if (currentUser?.id != null) {
            const { clearDmKeyCode } = await import('./dmCrypto.js');
            await clearDmKeyCode(currentUser.id);
        }
        setCurrentUser(null);
        applyInterfaceTheme();
        invalidateTimelinePageCache();
        invalidateDmCaches();
        if (typeof onLogoutComplete === 'function') {
            await onLogoutComplete();
        }
        await checkSession({ route: true, refreshAccounts: true });
    } catch (error) {
        console.error('ログアウト処理エラー:', error);
        await checkSession({ route: true, refreshAccounts: true });
    }
}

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
    const isImposter = Boolean(
        user.is_imposter ||
        user.auth_provider === 'imposter' ||
        user.account_provider === 'imposter' ||
        user.settings?.imposter?.parent_id
    );
    const list = getAccountList().filter(
        (acc) => Number(acc.id) !== Number(user.id),
    );
    list.unshift({
        id: Number(user.id),
        name: String(user.name || ''),
        icon_data: user.icon_data || null,
        nyaitter_id: user.nyaitter_id ?? Number(user.id),
        handle_id: user.handle_id || null,
        is_imposter: isImposter,
        auth_provider: user.auth_provider || null,
    });
    setAccountList(list);
}

export function removeAccountFromList(id) {
    const list = getAccountList().filter(
        (acc) => Number(acc.id) !== Number(id),
    );
    setAccountList(list);
}

export function updateAccountData(user, previousId = null) {
    if (!user || !Number.isInteger(Number(user.id))) return;
    const targetPreviousId = Number.isInteger(Number(previousId)) ? Number(previousId) : null;
    const list = getAccountList();
    const index = list.findIndex((acc) => (
        (targetPreviousId != null && Number(acc.id) === targetPreviousId)
        || Number(acc.id) === Number(user.id)
        || (user.scid && acc.scid === user.scid)
        || (user.uuid && acc.uuid === user.uuid)
    ));
    if (index !== -1) {
        const isImposter = Boolean(
            user.is_imposter ||
            user.auth_provider === 'imposter' ||
            user.account_provider === 'imposter' ||
            user.settings?.imposter?.parent_id ||
            list[index].is_imposter
        );
        list[index] = {
            ...list[index],
            id: Number(user.id),
            name: String(user.name || list[index].name),
            handle: user.handle || list[index].handle,
            icon_data: user.icon_data !== undefined ? user.icon_data : list[index].icon_data,
            nyaitter_id: user.nyaitter_id ?? list[index].nyaitter_id ?? Number(user.id),
            handle_id: user.handle_id !== undefined ? user.handle_id : (list[index].handle_id || null),
            is_imposter: isImposter,
            auth_provider: user.auth_provider || list[index].auth_provider,
        };
        setAccountList(list);
    }
}

// 凍結の異議申し立て・アカウント切り替え・ログイン承認・復旧のモーダルは
// 使う時点で読み込む。凍結中・承認リンク・切り替え操作のときだけ必要になる。
const loadAuthModals = () => import('./authModals.js');
export const updateFreezeAppealStatus = async (...args) => (await loadAuthModals()).updateFreezeAppealStatus(...args);
export const refreshFreezeAppealStatus = async (...args) => (await loadAuthModals()).refreshFreezeAppealStatus(...args);
export const closeFreezeAppealModal = async (...args) => (await loadAuthModals()).closeFreezeAppealModal(...args);
export const setupFreezeAppealUi = async (...args) => (await loadAuthModals()).setupFreezeAppealUi(...args);
export const openAccountSwitcherModal = async (...args) => (await loadAuthModals()).openAccountSwitcherModal(...args);
export const openLoginApprovalModal = async (...args) => (await loadAuthModals()).openLoginApprovalModal(...args);
export const lookupDeviceLoginRequest = async (...args) => (await loadAuthModals()).lookupDeviceLoginRequest(...args);
export const openDeviceLoginApprovalModal = async (...args) => (await loadAuthModals()).openDeviceLoginApprovalModal(...args);
export const openAccountRecoveryModal = async (...args) => (await loadAuthModals()).openAccountRecoveryModal(...args);

export async function checkSession({
    route = true,
    onSessionReady = null,
    refreshAccounts = true,
} = {}) {
    const generation = ++sessionCheckGeneration;
    showLoading(true);
    try {
        let sessionData = { session: null };
        let sessionError = null;
        try {
            const me = await globalThis.NyaitterClientInstance.auth.getMe();
            sessionData = { session: { user: me?.user ?? null } };
        } catch (e) {
            sessionError = e;
        }
        if (generation !== sessionCheckGeneration) return getCurrentUser();
        const session = sessionData?.session;

        if (sessionError || !session || !session.user) {
            setCurrentUser(null);
            DOM.loginBanner?.classList.remove('hidden');
            applyInterfaceTheme();
            syncAdvancedThemeSession();
            unsubscribeFromChanges();
            if (typeof onSessionReady === 'function') {
                await onSessionReady(null);
            }
            if (route) await router();
            return null;
        }

        const userData = session.user;

        setCurrentUser(userData);
        cacheUser(userData);
        if (userData.freeze) {
            if (DOM.freezeReason) {
                DOM.freezeReason.textContent = userData.freeze_reason || (typeof userData.freeze === 'string' ? userData.freeze : t('auth.freeze_reason_default'));
            }
            DOM.freezeOverlay?.classList.remove('hidden');
            try {
                await setupFreezeAppealUi();
                await refreshFreezeAppealStatus();
            } catch (_) {}
            showLoading(false);
            return null;
        } else {
            DOM.freezeOverlay?.classList.add('hidden');
        }

        DOM.loginBanner?.classList.add('hidden');
        addAccountToList(userData);
        if (refreshAccounts) void refreshAccountList();
        applyInterfaceTheme();
        void syncAdvancedThemeSession();
        subscribeToChanges();

        if (typeof onSessionReady === 'function') {
            await onSessionReady(userData);
        }
        if (route) await router();
        return userData;
    } catch (error) {
        console.error('Session check failed:', error);
        setCurrentUser(null);
        DOM.loginBanner?.classList.remove('hidden');
        applyInterfaceTheme();
        syncAdvancedThemeSession();
        // セッション確認に失敗した場合は未ログイン扱いにする。
        if (typeof onSessionReady === 'function') {
            await onSessionReady(null);
        }
        if (route) await router();
        return null;
    }
}
