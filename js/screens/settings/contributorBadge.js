import { getCurrentUser } from '../../state.js';
import { t } from '../../modules/i18n.js';
import { badgeName, renderBadge } from '../../utils/userBadges.js';

const contributor = { id: 'role:contributor', type: 'role' };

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

export function bindContributorBadge(item, signal, reloadBadges, { initial, linkOnly }) {
    const user = getCurrentUser();
    if (!user || user.is_imposter) return;
    const active = () => !signal.aborted && item.isConnected && getCurrentUser()?.id === user.id;
    const section = document.createElement('section');
    section.className = 'settings-contributor-badge';
    const title = document.createElement('strong');
    title.append(renderBadge(contributor), ' ', badgeName(contributor), ': ', t('badges.contributor'));
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const actions = document.createElement('div');
    actions.className = 'settings-session-actions nui-actions';
    const edit = document.createElement('a');
    edit.href = '#settings/profile/badges';
    edit.className = 'nui-button-secondary';
    edit.textContent = t('badges.edit');
    const check = document.createElement('button');
    check.type = 'button';
    check.className = 'nui-button-secondary';
    section.append(title, status);
    let timer;
    let linked = false;
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });

    const hide = () => {
        if (linkOnly) item.remove();
        else {
            section.remove();
            item.classList.remove('settings-provider-github');
        }
    };

    const load = async ({ refresh = false, attempts = 0, result } = {}) => {
        if (!active()) return;
        clearTimeout(timer);
        check.disabled = true;
        check.textContent = t('login.approval.checking');
        try {
            if (result?.error) throw result.error;
            const data = result ? result.data : await requestContributorStatus(signal, refresh);
            if (!active()) return;
            if (!data.enabled) return hide();
            linked = data.linked;
            const earned = linked && data.eligible;
            const owned = getCurrentUser().available_badges?.some(b => b.id === contributor.id);
            if (earned !== Boolean(owned)) void reloadBadges();

            status.textContent = t(!linked ? 'badges.contributor_link' : earned ? 'badges.contributor_earned'
                : data.stale ? 'badges.contributor_pending' : 'badges.contributor_missing');
            actions.replaceChildren();
            if (earned) actions.append(edit);
            if (linked && (!earned || data.stale)) {
                actions.append(check);
                const wait = Number(data.retry_after);
                if (wait > 0 && Number.isSafeInteger(wait)) {
                    const time = new Date(Date.now() + wait * 1000).toLocaleTimeString();
                    check.textContent = t('badges.contributor_wait', { time });
                    timer = setTimeout(() => load(), wait * 1000);
                } else {
                    check.textContent = t('badges.contributor_check');
                    check.disabled = false;
                    // 連携直後の照合を待つ。手動での再確認は本人の操作だけで行う。
                    if (data.stale && !refresh && attempts < 2) {
                        timer = setTimeout(() => load({ attempts: attempts + 1 }), 2500 * (attempts + 1));
                    }
                }
            }
        } catch (error) {
            if (!active()) return;
            if ([401, 403, 404].includes(error?.status)) return hide();
            status.textContent = t('badges.contributor_failed');
            check.textContent = t('common.retry');
            check.disabled = false;
            actions.append(check);
        }
        if (actions.childElementCount) section.append(actions);
        else actions.remove();
        item.classList.add('settings-provider-github');
        item.append(section);
    };
    check.addEventListener('click', () => load({ refresh: linked }));
    void load({ result: initial });
}
