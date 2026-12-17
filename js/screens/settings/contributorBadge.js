import { getCurrentUser } from '../../state.js';
import { t } from '../../modules/i18n.js';

export async function requestContributorStatus(signal, refresh = false) {
    const client = globalThis.NyaitterClientInstance;
    const data = refresh
        ? await client.request('POST', '/auth/contributor-badge/refresh', { body: {}, signal })
        : await client.request('GET', '/auth/contributor-badge', { signal });
    if (!['enabled', 'linked', 'eligible', 'stale'].every(key => typeof data?.[key] === 'boolean')) {
        throw new Error('Invalid Contributor status');
    }
    return data;
}

export function bindGithubApplication(list, status, { signal, openLoginModal, showAppConfirm, showAppAlert, reload, reloadBadges }) {
    const userId = getCurrentUser()?.id;
    const active = () => !signal.aborted && list.isConnected && getCurrentUser()?.id === userId;
    const make = (tag, className) => Object.assign(document.createElement(tag), { className });
    const item = make('article', 'settings-session-item settings-auth-provider-item nui-list-item');
    const details = make('div', 'settings-session-details nui-list-copy');
    const title = make('div', 'settings-session-title nui-list-title');
    const state = make('span', status.linked ? 'settings-session-current' : 'settings-provider-unlinked');
    state.textContent = t(status.linked ? 'settings.providers.linked' : 'settings.providers.not_linked');
    title.append('GitHub', state);
    details.append(title);
    const actions = make('div', 'settings-session-actions nui-actions');
    const button = make('button', status.linked ? 'settings-session-revoke-button nui-button-danger' : 'settings-session-link-button');
    button.type = 'button';
    button.textContent = t(status.linked ? 'settings.providers.unlink' : 'settings.providers.link');
    button.addEventListener('click', async () => {
        if (!active() || button.disabled) return;
        if (status.linked && !await showAppConfirm(t('settings.providers.unlink_confirm', { name: 'GitHub' }))) return;
        if (!active()) return;
        button.disabled = true;
        try {
            if (status.linked) {
                await globalThis.NyaitterClientInstance.request('DELETE', '/auth/link/github', { body: { purpose: 'application' }, signal });
                if (active()) { reloadBadges(); void reload(); }
            } else {
                const opened = await openLoginModal({ mode: 'link', provider: { name: 'github', displayName: 'GitHub', type: 'redirect', linkPurpose: 'application' } });
                if (!opened && active()) showAppAlert(t('settings.providers.modal_unavailable'));
            }
        } catch (error) {
            if (active()) showAppAlert(t('settings.providers.unlink_failed', { message: error.message }));
        } finally {
            if (active()) button.disabled = false;
        }
    });
    actions.append(button);
    if (status.linked && (!status.eligible || status.stale)) {
        const check = make('button', 'nui-button-secondary');
        check.type = 'button';
        check.textContent = t('badges.contributor_check');
        check.disabled = Number(status.retry_after) > 0;
        let timer;
        if (check.disabled) timer = setTimeout(() => { if (active()) check.disabled = false; }, Math.min(86400, Number(status.retry_after)) * 1000);
        signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
        check.addEventListener('click', async () => {
            if (!active() || check.disabled) return;
            check.disabled = true;
            try {
                await requestContributorStatus(signal, true);
                if (active()) { reloadBadges(); void reload(); }
            } catch (_) {
                if (active()) check.disabled = false;
            }
        });
        actions.prepend(check);
    }
    item.append(details, actions);
    list.append(item);
}
