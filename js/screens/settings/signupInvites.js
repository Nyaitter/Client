import { getCurrentUser } from '../../state.js';
import { getLanguage, t } from '../../modules/i18n.js';
import { copyTextToClipboard } from '../../utils/clipboard.js';
import { showToast } from '../../utils/helpers.js';

const endpoint = '/signup-invites';

function formatTime(timestamp) {
    const language = getLanguage();
    return new Date(timestamp).toLocaleString(language === 'emoji' ? undefined : language, {
        dateStyle: 'medium',
        timeStyle: 'medium',
    });
}

async function readRetryAfter(response) {
    const header = response.headers.get('Retry-After');
    if (header && /^\d+$/.test(header)) return Number(header) * 1000;
    const retryAt = header && Date.parse(header);
    if (retryAt) return retryAt - Date.now();
    const payload = await response.json().catch(() => null);
    return Number.isFinite(payload?.retryAfterSeconds) ? payload.retryAfterSeconds * 1000 : 0;
}

function renderIssuer(panel, active, signal) {
    const card = document.createElement('section');
    card.className = 'settings-signup-invites nui-section';
    card.setAttribute('aria-labelledby', 'settings-signup-invites-title');
    card.innerHTML = `
        <h4 id="settings-signup-invites-title" class="nui-section-title"></h4>
        <button type="button" class="nui-button-secondary" data-invite-action="issue"></button>
        <div data-invite-result hidden>
            <p class="settings-help-text nui-help-text" data-invite-expiry></p>
            <input type="text" class="nui-input" readonly autocomplete="off" spellcheck="false" dir="ltr">
            <button type="button" class="nui-button-secondary" data-invite-action="copy"></button>
        </div>
        <p class="settings-help-text nui-help-text" role="status"></p>`;

    const title = card.querySelector('h4');
    const issue = card.querySelector('[data-invite-action="issue"]');
    const result = card.querySelector('[data-invite-result]');
    const expiry = card.querySelector('[data-invite-expiry]');
    const code = result.querySelector('input');
    const copy = card.querySelector('[data-invite-action="copy"]');
    const status = card.querySelector('[role="status"]');
    title.textContent = t('settings.invites.title');
    issue.textContent = t('settings.invites.issue');
    code.setAttribute('aria-label', title.textContent);
    copy.textContent = t('common.copy');

    let pending = false;
    let retryTimer;
    const clearResult = () => {
        result.hidden = true;
        code.value = '';
        expiry.textContent = '';
    };
    signal.addEventListener('abort', () => {
        clearTimeout(retryTimer);
        clearResult();
        card.remove();
    }, { once: true });

    copy.addEventListener('click', async () => {
        if (!active() || result.hidden || pending || copy.disabled) return;
        copy.disabled = true;
        status.textContent = '';
        try {
            await copyTextToClipboard(code.value);
            if (active() && !result.hidden) status.textContent = t('common.copied');
        } catch {
            if (active() && !result.hidden) status.textContent = t('common.copy_failed');
        } finally {
            if (active()) copy.disabled = false;
        }
    });

    issue.addEventListener('click', async () => {
        if (!active() || pending || issue.disabled || copy.disabled) return;
        pending = true;
        issue.disabled = true;
        clearResult();
        status.textContent = t('settings.invites.issuing');
        try {
            const response = await globalThis.NyaitterClientInstance.requestResponse('POST', endpoint, { signal });
            if (!active()) return;
            if (response.status === 429) {
                const wait = await readRetryAfter(response);
                if (!active()) return;
                status.textContent = t('settings.invites.limit');
                if (wait > 0 && wait <= 2_147_483_647) {
                    status.textContent = t('settings.invites.retry_at', { time: formatTime(Date.now() + wait) });
                    retryTimer = setTimeout(() => {
                        retryTimer = undefined;
                        if (!active()) return;
                        issue.disabled = false;
                        status.textContent = t('settings.invites.retry_ready');
                    }, wait);
                }
                return;
            }
            if ([401, 403, 404].includes(response.status)) {
                card.remove();
                showToast(t('settings.invites.failed'));
                return;
            }
            if (!response.ok) throw new Error();

            const data = await response.json();
            if (!active()) return;
            const timestamp = typeof data?.expiresAt === 'string' ? Date.parse(data.expiresAt) : NaN;
            if (typeof data?.code !== 'string' || !data.code || !Number.isFinite(timestamp)) throw new Error();

            code.value = data.code;
            expiry.textContent = t('settings.invites.expires_at', { time: formatTime(timestamp) });
            result.hidden = false;
            status.textContent = t('settings.invites.issued');
        } catch {
            if (active()) status.textContent = t('settings.invites.failed');
        } finally {
            pending = false;
            if (active() && retryTimer === undefined) issue.disabled = false;
        }
    });

    panel.prepend(card);
}

export function bindSettingsSignupInvites(root, context) {
    const panel = root.querySelector('[data-settings-panel="account"]');
    const lifetime = new AbortController();
    let visit;
    let userId;
    let selected = false;

    const clear = () => {
        visit?.abort();
        visit = undefined;
    };
    const load = () => {
        clear();
        userId = getCurrentUser()?.id;
        if (!selected || userId == null || lifetime.signal.aborted || !panel.isConnected) return;

        visit = new AbortController();
        const { signal } = visit;
        const expectedUser = userId;
        const active = () => !signal.aborted && panel.isConnected && !panel.hidden && getCurrentUser()?.id === expectedUser;

        void (async () => {
            try {
                const capability = await globalThis.NyaitterClientInstance.request('GET', endpoint, { signal });
                if (active() && capability?.canIssue === true) renderIssuer(panel, active, signal);
            } catch {
                // Eligibility is unknown; do not show the issuer.
            }
        })();
    };

    const dispose = () => {
        clear();
        lifetime.abort();
        unregister?.();
    };
    const unregister = context?.addCleanup(dispose);
    const options = { signal: lifetime.signal };
    document.addEventListener('current-user-change', () => {
        if (userId !== getCurrentUser()?.id) load();
    }, options);
    window.addEventListener('pagehide', clear, options);
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) load();
    }, options);

    return {
        dispose,
        select(group) {
            const next = group === 'account';
            if (selected === next) return;
            selected = next;
            load();
        },
    };
}
