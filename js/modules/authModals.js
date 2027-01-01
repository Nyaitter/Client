import { t } from './i18n.js';
import { accountHierarchyRows, accountParentId, isImposterAccount } from '../utils/accountHierarchy.js';
import {
    getCurrentUser,
    setCurrentUser,
    setRecommendedUsersCache,
} from '../state.js';
import { invalidateTimelinePageCache } from './cache.js';
import { router } from '../router.js';
import { unsubscribeFromChanges } from './realtimeClient.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import {
    showAppAlert,
    showAppConfirm,
    escapeHTML,
    getUserDisplayId,
    showLoading,
} from '../utils/helpers.js';
import { getEmoji } from './format.js';
import { holdLoadingScreen } from '../utils/deferredHelpers.js';
import { trackModalOpen, trackModalClose } from './modalHistory.js';
import { ensureModalsShell } from '../appShell.js';
import {
    goToLoginPage,
    getAccountList,
    refreshAccountList,
    checkSession,
    invalidateSessionCheck,
} from './auth.js';
import { removeAccountFromList } from './accountActions.js';

let accountSwitchInFlight = null;

export async function openAccountSwitcherModal() {
    await ensureModalsShell().catch(() => {});
    const modal = document.getElementById('account-switcher-modal');
    const content = document.getElementById('account-switcher-modal-content');
    if (!modal || !content) return;

    const closeModal = () => {
        modal.classList.add('hidden');
        trackModalClose('account-switcher');
    };
    const openLoginFromSwitcher = () => {
        closeModal();
        goToLoginPage();
    };

    modal.classList.remove('hidden');
    trackModalOpen('account-switcher', closeModal, { reuse: true });
    modal.querySelector('.modal-close-btn').onclick = closeModal;
    modal.onclick = (event) => {
        if (event.target === modal) closeModal();
    };
    content.innerHTML = `
        <button type="button" class="account-switcher-add-btn nui-button">${t('auth.account_add')}</button>
        <ul class="account-switcher-list">
            <li class="account-switcher-empty"><div class="spinner" aria-label="${t('auth.accounts_loading_label')}"></div></li>
        </ul>
    `;
    content.querySelector('.account-switcher-add-btn').onclick = openLoginFromSwitcher;

    let accounts = getAccountList();
    if (accounts.length === 0 || accounts.some(acc => isImposterAccount(acc) && accountParentId(acc) === undefined)) {
        accounts = await refreshAccountList();
        if (modal.classList.contains('hidden')) return;
    }
    const current = getCurrentUser();
    const currentId = current ? Number(current.id) : null;
    const rows = accountHierarchyRows(accounts.map(account => {
        if (Number(account.id) !== currentId) return account;
        const parentId = accountParentId(account) === undefined ? accountParentId(current) : accountParentId(account);
        return { ...account, is_imposter: isImposterAccount(account) || isImposterAccount(current),
            ...(parentId !== undefined ? { imposter_parent_id: parentId } : {}) };
    }));

    content.innerHTML = `
        <button type="button" class="account-switcher-add-btn nui-button">${t('auth.account_add')}</button>
        <ul class="account-switcher-list">
            ${
                rows.length > 0
                    ? rows
                          .map(({ account: acc, indented }) => {
                              const isThisAccCurrent = Number(acc.id) === currentId;
                              const isAccImposter = isImposterAccount(acc);
                              return `
                    <li class="account-switcher-item${isThisAccCurrent ? ' active' : ''}${indented ? ' is-imposter-child' : ''}" data-id="${escapeHTML(String(acc.id))}" data-automatic-imposter="${acc.automatic_imposter ? 'true' : 'false'}" data-imposter="${isAccImposter ? 'true' : 'false'}">
                        <span class="switcher-user-info">
                            <img class="switcher-user-icon" ${userAvatarAttributes(acc)} alt="${escapeHTML(acc.name || '')}">
                            <span class="switcher-user-name" title="${escapeHTML(acc.name || t('composer.account_unknown'))}">${getEmoji(escapeHTML(acc.name || t('composer.account_unknown')))}</span>
                            <span class="switcher-user-handle" title="${escapeHTML(getUserDisplayId(acc))}">${escapeHTML(getUserDisplayId(acc))}</span>
                            ${isAccImposter ? `<span class="settings-session-current switcher-imposter-badge">${t('post.imposter_badge')}</span>` : ''}
                        </span>
                        ${acc.automatic_imposter || isAccImposter ? '' : `<button type="button" class="switcher-delete-btn" title="${t('auth.account_remove_title')}">×</button>`}
                    </li>`;
                          })
                          .join('')
                    : `<li class="account-switcher-empty">${t('auth.accounts_none')}</li>`
            }
        </ul>
    `;

    content.querySelector('.account-switcher-add-btn').onclick = openLoginFromSwitcher;

    content.querySelectorAll('.account-switcher-item').forEach((item) => {
        const userId = Number(item.dataset.id);
        const automaticImposter = item.dataset.automaticImposter === 'true';
        const isImposter = item.dataset.imposter === 'true';
        item.onclick = async (event) => {
            if (!isImposter && event.target.closest('.switcher-delete-btn')) {
                if (
                    !(await showAppConfirm(
                        t('auth.account_remove_confirm'),
                    ))
                )
                    return;
                const { data: removeResult, error: removeError } = await globalThis.NyaitterClientInstance.auth
                    .unlinkAccount(userId)
                    .then(
                        (data) => ({ data, error: null }),
                        (error) => ({ data: null, error }),
                    );
                if (removeError) {
                    await showAppAlert(
                        t('auth.account_remove_failed', { message: removeError.message }),
                    );
                    return;
                }
                removeAccountFromList(userId);
                if (removeResult?.active_removed) {
                    // 現在使用中のアカウントが解除された。
                    // 残っているアカウントがある場合は一覧の先頭のアカウントへ
                    // 自動で切り替え、モーダルを再読み込みして最新の一覧を表示する。
                    setCurrentUser(null);
                    unsubscribeFromChanges();
                    const remainingAccounts = await refreshAccountList();
                    if (remainingAccounts.length > 0) {
                        const nextAccount = remainingAccounts[0];
                        const { error: switchError } = await globalThis.NyaitterClientInstance.auth
                            .switchAccount({ userId: Number(nextAccount.id) })
                            .then(
                                () => ({ error: null }),
                                (error) => ({ error }),
                            );
                        if (switchError) {
                            await showAppAlert(
                                t('auth.account_switch_failed', { message: switchError.message }),
                            );
                        }
                    }
                    await checkSession();
                }
                await openAccountSwitcherModal();
                return;
            }
            if (userId === currentId) {
                closeModal();
                return;
            }

            if (accountSwitchInFlight) return;
            accountSwitchInFlight = true;
            closeModal();
            const releaseLoadingScreen = holdLoadingScreen();
            let switchError = null;
            try {
                // 切り替え開始前の遅いセッション確認が結果を上書きしないようにする。
                invalidateSessionCheck();
                switchError = await (automaticImposter
                    ? globalThis.NyaitterClientInstance.auth.switchImposter(userId)
                    : globalThis.NyaitterClientInstance.auth.switchAccount({ userId })
                ).then(
                    () => null,
                    (error) => error,
                );
                if (!switchError) {
                    unsubscribeFromChanges();
                    const switchedUser = await checkSession({
                        route: false,
                        refreshAccounts: false,
                    });
                    if (!switchedUser) {
                        switchError = new Error(t('auth.account_switch_verify_failed'));
                    } else {
                        setRecommendedUsersCache(null);
                        invalidateTimelinePageCache();
                        await router();
                    }
                }
            } catch (error) {
                switchError = error instanceof Error
                    ? error
                    : new Error(t('auth.account_switch_network_error'));
            } finally {
                accountSwitchInFlight = null;
                releaseLoadingScreen();
            }

            if (switchError) {
                await showAppAlert(
                    t('auth.account_switch_failed', { message: switchError.message }),
                );
            }
        };
    });
}

export async function openLoginApprovalModal(approvalRequest) {
    await ensureModalsShell().catch(() => {});
    const modal = document.getElementById('login-approval-modal');
    const body = document.getElementById('login-approval-modal-body');
    if (!modal || !body) return;

    let requestData = approvalRequest;
    if (typeof approvalRequest === 'string') {
        const approvalId = approvalRequest.trim();
        if (!approvalId) return;
        const { data, error } = await globalThis.NyaitterClientInstance.auth.getLoginApproval(approvalId).then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        if (error || !data?.approval) {
            await showAppAlert(error?.message || t('auth.approval_fetch_failed'));
            return;
        }
        requestData = data.approval;
    }
    if (!requestData?.id) {
        await showAppAlert(t('auth.approval_invalid'));
        return;
    }

    const closeModal = () => {
        modal.classList.add('hidden');
        if (window.location.hash.startsWith('#login-approval/')) {
            window.history.replaceState(window.history.state, '', '#notifications');
        }
    };
    modal.querySelector('.modal-close-btn').onclick = closeModal;
    modal.onclick = (event) => {
        if (event.target === modal) closeModal();
    };

    body.innerHTML = `
        <h3 id="login-approval-modal-title" class="nui-modal-title">${t('auth.approval_title')}</h3>
        <p class="settings-help-text nui-help-text">${t('auth.approval_desc')}</p>
        <div class="login-approval-details">
            <p><strong>${t('auth.ip_address_label')}</strong> ${escapeHTML(requestData.ip_masked || requestData.ip || t('dm.unknown_name'))}</p>
            <p><strong>${t('auth.device_info_label')}</strong> ${escapeHTML(requestData.user_agent || t('dm.unknown_name'))}</p>
            <p><strong>${t('auth.request_date_label')}</strong> ${new Date(requestData.created_at).toLocaleString()}</p>
        </div>
        <div class="login-approval-actions">
            <button type="button" class="login-secondary-button login-approval-deny-btn nui-button-secondary">${t('auth.deny_button')}</button>
            <button type="button" class="settings-primary-button login-approval-approve-btn nui-button">${t('auth.approve_login_button')}</button>
        </div>
    `;

    const decide = async (action) => {
        showLoading(true);
        try {
            await globalThis.NyaitterClientInstance.auth.decideLoginApproval(requestData.id, action);
            closeModal();
        } catch (error) {
            console.error('ログイン許可の送信に失敗:', error);
            await showAppAlert(t('auth.process_failed'));
        } finally {
            showLoading(false);
        }
    };

    body.querySelector('.login-approval-deny-btn')?.addEventListener('click', () => decide('deny'));
    body.querySelector('.login-approval-approve-btn')?.addEventListener('click', () => decide('approve'));
    modal.classList.remove('hidden');
}

export async function lookupDeviceLoginRequest(code) {
    const data = await globalThis.NyaitterClientInstance.auth.lookupDeviceLoginRequest(code).catch((error) => {
        throw new Error(error?.message || t('settings.device_login.not_found'));
    });
    const request = data.request;
    if (!request?.id) {
        throw new Error(t('settings.device_login.not_found'));
    }
    return request;
}

export async function openDeviceLoginApprovalModal(requestData) {
    await ensureModalsShell().catch(() => {});
    const modal = document.getElementById('login-approval-modal');
    const body = document.getElementById('login-approval-modal-body');
    if (!modal || !body || !requestData) return;

    const closeModal = () => {
        modal.classList.add('hidden');
    };
    modal.querySelector('.modal-close-btn').onclick = closeModal;
    modal.onclick = (event) => {
        if (event.target === modal) closeModal();
    };

    body.innerHTML = `
        <h3 id="login-approval-modal-title" class="nui-modal-title">${t('auth.approval_title')}</h3>
        <p class="settings-help-text nui-help-text">${t('auth.approval_desc')}</p>
        <div class="login-approval-details">
            <p><strong>${t('auth.ip_address_label')}</strong> ${escapeHTML(requestData.ip_masked || t('dm.unknown_name'))}</p>
            <p><strong>${t('auth.device_info_label')}</strong> ${escapeHTML(requestData.user_agent || t('dm.unknown_name'))}</p>
            <p><strong>${t('auth.request_date_label')}</strong> ${new Date(requestData.created_at).toLocaleString()}</p>
        </div>
        <div class="login-approval-actions">
            <button type="button" class="login-secondary-button login-approval-deny-btn nui-button-secondary">${t('auth.deny_button')}</button>
            <button type="button" class="settings-primary-button login-approval-approve-btn nui-button">${t('auth.approve_login_button')}</button>
        </div>
    `;

    const decide = async (action) => {
        showLoading(true);
        try {
            await globalThis.NyaitterClientInstance.auth.decideDeviceLoginRequest(requestData.id, action);
            closeModal();
        } catch (error) {
            await showAppAlert(error?.message || t('auth.process_failed'));
        } finally {
            showLoading(false);
        }
    };

    body.querySelector('.login-approval-deny-btn')?.addEventListener('click', () => decide('deny'));
    body.querySelector('.login-approval-approve-btn')?.addEventListener('click', () => decide('approve'));
    modal.classList.remove('hidden');
}

function accountRecoveryStatusLabel(status) {
    switch (status) {
        case 'waiting': return t('auth.status_waiting');
        case 'approved': return t('auth.status_approved');
        case 'blocked': return t('auth.status_blocked');
        case 'consumed': return t('auth.status_consumed');
        default: return t('dm.unknown_name');
    }
}

export async function openAccountRecoveryModal(recoveryRequest) {
    await ensureModalsShell().catch(() => {});
    const modal = document.getElementById('account-recovery-modal');
    const body = document.getElementById('account-recovery-modal-body');
    if (!modal || !body) return;

    let requestData = recoveryRequest;
    if (typeof recoveryRequest === 'string') {
        const recoveryId = recoveryRequest.trim();
        if (!recoveryId) return;
        const { data, error } = await globalThis.NyaitterClientInstance.auth.getAccountRecovery(recoveryId).then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error }),
        );
        if (error || !data?.recovery) {
            await showAppAlert(error?.message || t('auth.recovery_fetch_failed'));
            return;
        }
        requestData = data.recovery;
    }
    if (!requestData?.id) {
        await showAppAlert(t('auth.recovery_invalid'));
        return;
    }

    const closeModal = () => {
        modal.classList.add('hidden');
        if (window.location.hash.startsWith('#account-recovery/')) {
            window.history.replaceState(window.history.state, '', '#notifications');
        }
    };
    modal.querySelector('.modal-close-btn').onclick = closeModal;
    modal.onclick = (event) => {
        if (event.target === modal) closeModal();
    };

    const providerName =
        requestData.auth_provider_display_name ||
        requestData.auth_provider ||
        t('auth.unknown_provider');
    const status = String(requestData.status || '');
    const pending = status === 'waiting';
    const isCurrentIp = requestData.is_your_current_ip === true;
    const formatDate = value => {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? t('dm.unknown_name') : date.toLocaleString();
    };

    body.innerHTML = `
        <h3 id="account-recovery-modal-title" class="nui-modal-title">${t('auth.recovery_title')}</h3>
        <p class="settings-help-text nui-help-text">${t('auth.recovery_desc')}</p>
        <dl class="account-recovery-facts">
            <div><dt>${t('auth.recovery_source_label')}</dt><dd>${escapeHTML(requestData.ip_masked || t('dm.unknown_name'))}</dd></div>
            <div><dt>${t('auth.recovery_device_label')}</dt><dd>${escapeHTML(requestData.user_agent || t('dm.unknown_name'))}</dd></div>
            <div><dt>${t('auth.recovery_method_label')}</dt><dd>${escapeHTML(providerName)}</dd></div>
            <div><dt>${t('auth.recovery_date_label')}</dt><dd>${escapeHTML(formatDate(requestData.started_at))}</dd></div>
            ${pending ? `<div><dt>${t('auth.recovery_wait_end_label')}</dt><dd>${escapeHTML(formatDate(requestData.wait_until))}</dd></div>` : ''}
        </dl>
        ${isCurrentIp ? `<p class="account-recovery-warning" role="alert">${t('auth.recovery_current_ip_warning')}</p>` : ''}
        ${pending ? `
            <p class="settings-help-text nui-help-text">${t('auth.recovery_choose_hint')}</p>
            <div class="login-approval-actions">
                <button type="button" class="login-secondary-button account-recovery-block-btn nui-button-secondary">${t('profile.block')}</button>
                <button type="button" class="settings-primary-button account-recovery-approve-btn nui-button">${t('group.approve')}</button>
            </div>
            <details class="account-recovery-more">
                <summary>${t('auth.recovery_block_summary')}</summary>
                <p>${t('auth.recovery_block_explain')}</p>
            </details>
        ` : `<p class="settings-help-text nui-help-text">${t('auth.recovery_already_processed', { status: escapeHTML(accountRecoveryStatusLabel(status)) })}</p>`}
    `;

    const decide = async (action) => {
        if (action === 'block') {
            const confirmed = await showAppConfirm(
                isCurrentIp
                    ? t('auth.recovery_block_confirm_current')
                    : t('auth.recovery_block_confirm'),
            );
            if (!confirmed) return;
        }
        showLoading(true);
        try {
            const data = await globalThis.NyaitterClientInstance.auth.decideAccountRecovery(requestData.id, action);
            closeModal();
            if (action === 'approve') {
                await showAppAlert(t('auth.recovery_approved'));
            } else if (data?.current_ip_blocked) {
                await showAppAlert(t('auth.recovery_blocked_current'));
            } else {
                await showAppAlert(t('auth.recovery_blocked'));
            }
        } catch (error) {
            console.error('復旧依頼の処理に失敗:', error);
            await showAppAlert(t('auth.process_failed'));
        } finally {
            showLoading(false);
        }
    };

    body.querySelector('.account-recovery-block-btn')?.addEventListener('click', () => decide('block'));
    body.querySelector('.account-recovery-approve-btn')?.addEventListener('click', () => decide('approve'));
    modal.classList.remove('hidden');
}

