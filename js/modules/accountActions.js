import { t } from './i18n.js';
import { getCurrentUser, setCurrentUser, setRecommendedUsersCache, getDmUnreadCounts } from '../state.js';
import { clearAccountLocalState, invalidateTimelinePageCache, invalidateDmCaches } from './cache.js';
import { applyInterfaceTheme } from './theme.js';
import { showAppAlert } from '../utils/helpers.js';
import { checkSession, getAccountList, setAccountList, openAccountSwitcherModal } from './auth.js';

export async function handleLogout(onLogoutComplete) {
    const currentUser = getCurrentUser();
    if (currentUser?.is_imposter || currentUser?.auth_provider === 'imposter' || currentUser?.settings?.imposter?.parent_id) {
        await showAppAlert(t('auth.imposter_logout_forbidden'));
        await openAccountSwitcherModal();
        return;
    }
    const userId = currentUser?.id ?? null;
    try {
        await globalThis.NyaitterClientInstance.auth.logout();
    } catch (error) {
        console.error('ログアウト処理エラー:', error);
    }
    // ログアウトの成否にかかわらず、対象アカウントの残置を消す。
    if (userId != null) await clearAccountLocalState(userId);
    setCurrentUser(null);
    setRecommendedUsersCache(null);
    getDmUnreadCounts().clear();
    try {
        const { clearPresenceCache } = await import('./presence.js');
        clearPresenceCache();
    } catch (_) {}
    try {
        const { setPushCurrentUser } = await import('./dmCrypto.js');
        await setPushCurrentUser(null);
    } catch (_) {}
    applyInterfaceTheme();
    invalidateTimelinePageCache();
    invalidateDmCaches();
    if (typeof onLogoutComplete === 'function') {
        await onLogoutComplete();
    }
    await checkSession({ route: true, refreshAccounts: true });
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

