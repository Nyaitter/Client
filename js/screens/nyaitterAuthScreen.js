import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { getCurrentUser } from '../state.js';
import { refreshAccountList, checkSession, openLoginModal } from '../modules/auth.js';

import { userAvatarAttributes } from '../utils/userAvatar.js';
import { escapeHTML, showLoading, getSafeHttpUrl, getUserDisplayId } from '../utils/helpers.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';

const LOGIN_METHOD_REQUEST_SCOPE = 'login-methods:request';
const CONTINUOUS_ACCESS_SCOPE = 'continuous_access';
const SENSITIVE_WARNING = 'センシティブな権限が要求されています!このアプリケーションの発行元が信頼できない場合はキャンセルしてください!!';

function getPublisherOrigin(value) {
    if (typeof value !== 'string' || !value.startsWith('https://')) return '';
    const safe = getSafeHttpUrl(value);
    if (!safe) return '';
    const url = new URL(safe);
    return url.protocol === 'https:' && safe === url.origin + '/' ? url.origin : '';
}

function sensitiveWarning(message) {
    return message === SENSITIVE_WARNING ? message : SENSITIVE_WARNING;
}

let renderGeneration = 0;

// 認証サーバーから返る遷移先をそのまま location に入れない。
// javascript: や資格情報付き URL を弾き、http(s) だけを許可する。
function getSafeRedirectUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
        const url = new URL(raw, window.location.origin);
        if (!['http:', 'https:'].includes(url.protocol)) return '';
        if (url.username || url.password) return '';
        return url.href;
    } catch (_) {
        return '';
    }
}

function getRequestIdFromLocation() {
    // Check search params in window.location.href or hash
    const fullUrl = new URL(window.location.href);
    let reqId = fullUrl.searchParams.get('request_id');
    if (reqId) return reqId;

    const hash = window.location.hash || '';
    const hashIndex = hash.indexOf('?');
    if (hashIndex !== -1) {
        const hashParams = new URLSearchParams(hash.substring(hashIndex + 1));
        reqId = hashParams.get('request_id');
        if (reqId) return reqId;
    }

    const slashMatch = hash.match(/^#nyaitter-auth\/([A-Za-z0-9_-]+)/);
    if (slashMatch) return slashMatch[1];

    return null;
}

export async function showNyaitterAuthScreen(showScreenFn) {
    DOM.pageHeaderMain.innerHTML = `
        <div style="display: flex; align-items: center; gap: 0.8rem;">
            <h2 style="margin: 0; font-size: 1.25rem;">${t('nyauth.title')}</h2>
        </div>
    `;

    showScreenCompat('nyaitter-auth-screen', showScreenFn);
    const generation = ++renderGeneration;
    const screenContext = getActiveScreenContext();
    const isCurrentRender = () => renderGeneration === generation && !screenContext?.signal.aborted;

    const contentDiv = document.getElementById('nyaitter-auth-content') || DOM.mainContent;
    if (!contentDiv) return;

    contentDiv.innerHTML = '<div class="spinner" style="margin: 3rem auto;"></div>';
    showLoading(true);

    const requestId = getRequestIdFromLocation();
    if (!requestId) {
        showLoading(false);
        contentDiv.innerHTML = `
            <div class="nyauth-container nui-page" data-nui="page">
                <div class="nyauth-card nyauth-error-card nui-card nui-danger-card" data-nui="card">
                    <h3>${t('nyauth.invalid_request')}</h3>
                    <p class="settings-help-text nui-help-text">${t('nyauth.missing_request_id')}</p>
                    <a href="#" class="settings-primary-button nui-button" style="display:inline-block; margin-top:1rem; text-decoration:none;">${t('nyauth.back_home')}</a>
                </div>
            </div>
        `;
        return;
    }

    try {
        const response = await globalThis.NyaitterClientInstance.nyaitterAuth.getRequestResponse(
            requestId, { signal: screenContext?.signal },
        );
        const data = await response.json().catch(() => ({}));

        if (!response.ok || !data.success || !data.request) {
            throw new Error(data.error || t('nyauth.request_not_found'));
        }

        const authReq = data.request;
        const scopes = Array.isArray(authReq.scopes) ? authReq.scopes : [];
        const sensitiveScopes = new Set(scopes
            .filter(scope => scope.sensitive === true || scope.scope === LOGIN_METHOD_REQUEST_SCOPE)
            .map(scope => scope.scope));
        const hasSensitiveScopes = sensitiveScopes.size > 0;
        const publisher = getPublisherOrigin(authReq.publisher);
        const redirect = getSafeHttpUrl(authReq.redirect_uri);
        const canGrantSensitive = Boolean(publisher && redirect && new URL(redirect).origin === publisher);
        const publisherHtml = publisher ? `
            <p class="nyauth-publisher">${escapeHTML(t('nyauth.publisher'))}: <bdi dir="ltr">${escapeHTML(publisher)}</bdi></p>
        ` : '';
        const warningHtml = hasSensitiveScopes ? `
            <div class="nyauth-sensitive-warning" role="note">
                <p id="nyauth-sensitive-warning">${escapeHTML(sensitiveWarning(authReq.sensitive_warning))}</p>
                ${canGrantSensitive ? '' : `<p>${escapeHTML(t('nyauth.publisher_unavailable'))}</p>`}
            </div>
        ` : '';
        const currentUser = getCurrentUser();
        const accounts = currentUser ? await refreshAccountList() : [];
        if (!isCurrentRender() || currentUser?.id !== getCurrentUser()?.id) return;

        // If user is not logged in, prompt for login
        if (!currentUser) {
            showLoading(false);
            contentDiv.innerHTML = `
                <div class="nyauth-container nui-page" data-nui="page">
                    <div class="nyauth-card nui-card" data-nui="card">
                        <div class="nyauth-app-header">
                            ${authReq.icon_url ? `<img src="${escapeHTML(getSafeHttpUrl(authReq.icon_url))}" class="nyauth-app-icon" alt="${escapeHTML(authReq.name)}">` : `<div class="nyauth-app-icon-placeholder">${ICONS.apps || '📱'}</div>`}
                            <div>
                                <h3 class="nyauth-app-title">${escapeHTML(authReq.name)}</h3>
                                ${publisherHtml}
                            </div>
                        </div>
                        ${warningHtml}
                        <div class="nyauth-login-notice" style="margin: 1.5rem 0; padding: 1rem; background: color-mix(in srgb, var(--primary-color) 10%, transparent); border-radius: 6.4px;">
                            <p style="margin: 0 0 0.75rem 0;">${t('nyauth.login_to_connect')}</p>
                            <button type="button" id="nyauth-login-btn" class="settings-primary-button nui-button" style="width: 100%;">${t('nyauth.login_button')}</button>
                        </div>
                    </div>
                </div>
            `;
            document.getElementById('nyauth-login-btn')?.addEventListener('click', () => {
                void openLoginModal();
            });
            return;
        }

        if (!hasSensitiveScopes && accounts.length === 1 && authReq.can_pass_through) {
            const autoPassRes = await globalThis.NyaitterClientInstance.nyaitterAuth
                .autoPass(requestId)
                .then(
                    (data) => ({ data, error: null }),
                    (error) => ({ data: null, error }),
                );
            if (!isCurrentRender() || currentUser.id !== getCurrentUser()?.id) return;
            const safeRedirect = getSafeRedirectUrl(autoPassRes.data?.redirect_uri);
            if (!autoPassRes.error && autoPassRes.data?.success && safeRedirect) {
                window.location.href = safeRedirect;
                return;
            }
        }

        // User is logged in: Render permission selection form & Account Selector
        const existingScopesSet = new Set(Array.isArray(authReq.existing_scopes) ? authReq.existing_scopes : []);
        const alreadyAuthorized = Boolean(authReq.already_authorized);
        const scopesHtml = scopes.map((scope, index) => {
            const sensitive = sensitiveScopes.has(scope.scope);
            const requiresExplicitSelection = sensitive || (hasSensitiveScopes && scope.scope === CONTINUOUS_ACCESS_SCOPE);
            const required = !requiresExplicitSelection && Boolean(scope.required);
            const checked = !requiresExplicitSelection && (required || !alreadyAuthorized || existingScopesSet.has(scope.scope));
            const continuous = scope.scope === CONTINUOUS_ACCESS_SCOPE || scope.scope === 'offline_access';
            const description = scope.scope === LOGIN_METHOD_REQUEST_SCOPE
                ? t('nyauth.login_methods_request_desc') : scope.description;

            return `
                <div class="nyauth-scope-choice${sensitive ? ' is-sensitive' : ''}">
                    <label class="nyauth-scope-item${continuous ? ' is-continuous' : ''}">
                        <input type="checkbox" name="nyauth_scope" autocomplete="off" value="${escapeHTML(scope.scope)}"
                            ${checked ? 'checked' : ''}
                            ${required ? 'disabled' : ''}
                            ${sensitive ? `aria-describedby="nyauth-sensitive-warning${description ? ` nyauth-scope-desc-${index}` : ''}"` : ''}
                            ${sensitive && !canGrantSensitive ? 'disabled' : ''}>
                        <span class="nyauth-scope-info">
                            <span class="nyauth-scope-name">
                                <strong>${escapeHTML(scope.name || scope.scope)}</strong>
                                ${required ? `<span class="nyauth-badge-required nui-badge nui-badge-danger">${t('nyauth.badge_required')}</span>` : ''}
                                ${continuous ? `<span class="nyauth-badge-continuous nui-badge">${t('nyauth.badge_continuous')}</span>` : ''}
                                ${sensitive ? `<span class="nyauth-badge-required nui-badge nui-badge-danger">${t('nyauth.badge_sensitive')}</span>` : ''}
                            </span>
                            ${description ? `<span id="nyauth-scope-desc-${index}" class="nyauth-scope-desc">${escapeHTML(description)}</span>` : ''}
                        </span>
                    </label>
                    ${sensitive && canGrantSensitive ? `
                        <label class="nyauth-scope-confirm" hidden>
                            <input type="checkbox" name="nyauth_confirm_sensitive" autocomplete="off" value="${escapeHTML(scope.scope)}"
                                aria-describedby="nyauth-sensitive-warning">
                            <span>${escapeHTML(t('nyauth.sensitive_confirm', { scope: scope.name || scope.scope, publisher }))}</span>
                        </label>
                    ` : ''}
                </div>
            `;
        }).join('');

        // Build account selection section
        const hasMultipleAccounts = accounts.length > 1;
        let accountSectionHtml = '';
        if (hasMultipleAccounts) {
            accountSectionHtml = `
                <div class="nyauth-account-section">
                    <div class="nyauth-account-section-header">
                        <label class="settings-help-text nui-help-text" style="font-weight: 600; color: var(--text-color);">${t('nyauth.select_account')}</label>
                        <button type="button" id="nyauth-add-account-btn" class="settings-bot-secondary-button nui-button-secondary" style="font-size: 0.8rem; padding: 0.2rem 0.5rem;">${t('nyauth.add_account')}</button>
                    </div>
                    <div class="nyauth-account-list">
                        ${accounts.map((acc) => {
                            const isSelected = Number(acc.id) === Number(currentUser.id);
                            return `
                                <div class="nyauth-account-option ${isSelected ? 'selected' : ''}" data-account-id="${escapeHTML(String(acc.id))}" data-imposter="${acc.is_imposter ? 'true' : 'false'}">
                                    <img ${userAvatarAttributes(acc)} class="nyauth-account-avatar" alt="${escapeHTML(acc.name || '')}">
                                    <div class="nyauth-account-details">
                                        <div class="nyauth-account-name">
                                            <strong>${escapeHTML(acc.name || t('composer.account_unknown'))}</strong>
                                            ${acc.is_imposter ? `<span class="settings-session-current nui-badge" style="font-size:0.7rem; padding: 0.1rem 0.3rem;">${t('post.imposter_badge')}</span>` : ''}
                                        </div>
                                        <span class="nyauth-account-id">${escapeHTML(getUserDisplayId(acc))}</span>
                                    </div>
                                    <div class="nyauth-account-radio">
                                        <input type="radio" name="nyauth_selected_account" value="${escapeHTML(String(acc.id))}" ${isSelected ? 'checked' : ''}>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        } else {
            accountSectionHtml = `
                <div class="nyauth-account-section">
                    <div class="nyauth-account-section-header">
                        <span class="settings-help-text nui-help-text" style="font-weight: 600; color: var(--text-color);">${t('nyauth.select_account')}</span>
                        <button type="button" id="nyauth-add-account-btn" class="settings-bot-secondary-button nui-button-secondary" style="font-size: 0.8rem; padding: 0.2rem 0.5rem;">${t('nyauth.add_account')}</button>
                    </div>
                    <div class="nyauth-account-option selected" style="cursor: default;">
                        <img ${userAvatarAttributes(currentUser)} class="nyauth-account-avatar" alt="${escapeHTML(currentUser.name || '')}">
                        <div class="nyauth-account-details">
                            <div class="nyauth-account-name">
                                <strong>${escapeHTML(currentUser.name || t('composer.account_unknown'))}</strong>
                            </div>
                            <span class="nyauth-account-id">${escapeHTML(getUserDisplayId(currentUser))}</span>
                        </div>
                    </div>
                </div>
            `;
        }

        contentDiv.innerHTML = `
            <div class="nyauth-container nui-page" data-nui="page">
                <div class="nyauth-card nui-card" data-nui="card">
                    <div class="nyauth-app-header">
                        ${authReq.icon_url ? `<img src="${escapeHTML(getSafeHttpUrl(authReq.icon_url))}" class="nyauth-app-icon" alt="${escapeHTML(authReq.name)}">` : `<div class="nyauth-app-icon-placeholder">${ICONS.apps || '📱'}</div>`}
                        <div style="flex: 1;">
                            <h3 class="nyauth-app-title">${escapeHTML(authReq.name)}</h3>
                            ${publisherHtml}
                            ${authReq.application_id ? `<small>ID: ${escapeHTML(authReq.application_id)}</small>` : ''}
                        </div>
                    </div>

                    ${alreadyAuthorized ? `
                        <div class="nyauth-already-authorized-badge">
                            <span>${t('nyauth.connected')}</span>
                        </div>
                    ` : ''}

                    <div class="nyauth-prompt-text">
                        <p>${t('nyauth.request_text', { name: escapeHTML(authReq.name) })}</p>
                    </div>

                    ${accountSectionHtml}

                    <p class="settings-help-text nui-help-text" style="margin-top: 1rem; margin-bottom: 0.5rem; font-weight: 600; color: var(--text-color);">${t('nyauth.permissions_heading')}</p>
                    ${warningHtml}
                    <div class="nyauth-scopes-list">
                        ${scopesHtml}
                    </div>

                    <p id="nyauth-sensitive-status" class="nyauth-sensitive-status settings-help-text nui-help-text" role="status" hidden></p>
                    <div id="nyauth-error-msg" role="alert" class="error-message nui-help-text hidden" style="margin-top: 1rem;"></div>

                    <div class="nyauth-actions nui-actions" style="margin-top: 1.5rem; display: flex; gap: 0.75rem; justify-content: flex-end;">
                        <button type="button" id="nyauth-deny-btn" class="login-secondary-button nui-button-secondary">${t('common.cancel')}</button>
                        <button type="button" id="nyauth-approve-btn" class="settings-primary-button nui-button">${t('nyauth.approve_button')}</button>
                    </div>
                </div>
            </div>
        `;

        let pending = false;
        const isCurrentAccount = () => isCurrentRender() && currentUser.id === getCurrentUser()?.id;
        // Account Switch Handlers
        contentDiv.querySelectorAll('.nyauth-account-option').forEach((opt) => {
            const accId = Number(opt.dataset.accountId);
            if (!accId || accId === Number(currentUser.id)) return;
            const isImposter = opt.dataset.imposter === 'true';

            opt.addEventListener('click', async () => {
                if (pending || !isCurrentAccount()) return;
                pending = true;
                showLoading(true);
                try {
                    if (isImposter) {
                        await globalThis.NyaitterClientInstance.auth.switchImposter(accId);
                    } else {
                        await globalThis.NyaitterClientInstance.auth.switchAccount({ userId: accId });
                    }
                    await checkSession({ route: false, refreshAccounts: false });
                    if (isCurrentRender()) await showNyaitterAuthScreen(showScreenFn);
                } catch (err) {
                    if (!isCurrentRender()) return;
                    showLoading(false);
                    errorMsg.textContent = err.message || t('nyauth.switch_failed');
                    errorMsg.classList.remove('hidden');
                } finally {
                    pending = false;
                }
            });
        });

        contentDiv.querySelector('#nyauth-add-account-btn').addEventListener('click', () => {
            if (!pending && isCurrentAccount()) void openLoginModal();
        });

        const approveBtn = contentDiv.querySelector('#nyauth-approve-btn');
        const denyBtn = contentDiv.querySelector('#nyauth-deny-btn');
        const errorMsg = contentDiv.querySelector('#nyauth-error-msg');
        const status = contentDiv.querySelector('#nyauth-sensitive-status');
        const scopeInputs = Array.from(contentDiv.querySelectorAll('[name="nyauth_scope"]'));
        const confirmations = new Map(Array.from(contentDiv.querySelectorAll('[name="nyauth_confirm_sensitive"]'))
            .map(input => [input.value, input]));
        const checkedScopes = () => scopeInputs.filter(input => input.checked).map(input => input.value);
        const syncSensitiveControls = () => {
            const selected = checkedScopes();
            const sensitiveSelected = selected.filter(scope => sensitiveScopes.has(scope));
            const missingContinuous = sensitiveSelected.length > 0 && !selected.includes(CONTINUOUS_ACCESS_SCOPE);
            for (const [scope, confirmation] of confirmations) {
                confirmation.closest('label').hidden = !selected.includes(scope);
                confirmation.disabled = !selected.includes(scope) || missingContinuous;
                if (confirmation.disabled) confirmation.checked = false;
            }
            const missingConfirmation = sensitiveSelected.some(scope => !confirmations.get(scope)?.checked);
            const reason = missingContinuous ? t('nyauth.sensitive_continuous_required')
                : missingConfirmation ? t('nyauth.sensitive_confirm_required') : '';
            status.textContent = reason;
            status.hidden = !reason;
            approveBtn.disabled = pending || Boolean(reason);
            denyBtn.disabled = pending;
            return !reason;
        };
        contentDiv.querySelector('.nyauth-scopes-list').addEventListener('change', syncSensitiveControls);
        syncSensitiveControls();

        approveBtn.addEventListener('click', async () => {
            if (pending || !isCurrentAccount() || !syncSensitiveControls()) return;
            const selectedScopes = checkedScopes();
            const confirmedSensitiveScopes = selectedScopes.filter(scope => confirmations.get(scope)?.checked);
            pending = true;
            syncSensitiveControls();
            errorMsg.classList.add('hidden');
            showLoading(true);

            try {
                const appRes = await globalThis.NyaitterClientInstance.nyaitterAuth.approveResponse({
                    request_id: requestId,
                    granted_scopes: selectedScopes,
                    ...(confirmedSensitiveScopes.length > 0 && { confirmed_sensitive_scopes: confirmedSensitiveScopes }),
                });
                const appData = await appRes.json().catch(() => ({}));
                if (!isCurrentAccount()) return;
                if (!appRes.ok || !appData.success || !appData.redirect_uri) {
                    throw new Error(appData.error || t('nyauth.approve_failed'));
                }

                const safeRedirect = getSafeRedirectUrl(appData.redirect_uri);
                if (!safeRedirect || (confirmedSensitiveScopes.length > 0 && new URL(safeRedirect).origin !== publisher)) {
                    throw new Error(t('nyauth.invalid_redirect'));
                }
                // Redirect to app's callback URL with code/token
                contentDiv.innerHTML = `
                    <div class="nyauth-container nui-page" data-nui="page">
                        <div class="nyauth-card nui-card" data-nui="card" style="text-align: center; padding: 3rem 1.5rem;">
                            <div class="spinner" style="margin: 0 auto 1.5rem;"></div>
                            <h3>${t('nyauth.connected_title')}</h3>
                            <p class="settings-help-text nui-help-text">${t('nyauth.redirecting')}</p>
                        </div>
                    </div>
                `;
                window.location.href = safeRedirect;
            } catch (err) {
                if (!isCurrentAccount()) return;
                pending = false;
                for (const confirmation of confirmations.values()) confirmation.checked = false;
                syncSensitiveControls();
                showLoading(false);
                errorMsg.textContent = err.message || t('nyauth.error_generic');
                errorMsg.classList.remove('hidden');
            }
        });

        // Deny action
        denyBtn.addEventListener('click', async () => {
            if (pending || !isCurrentAccount()) return;
            pending = true;
            syncSensitiveControls();
            showLoading(true);

            try {
                const denRes = await globalThis.NyaitterClientInstance.nyaitterAuth.denyResponse({ request_id: requestId });
                const denData = await denRes.json().catch(() => ({}));
                if (!isCurrentAccount()) return;
                const safeRedirect = getSafeRedirectUrl(denData.redirect_uri);
                if (safeRedirect) {
                    window.location.href = safeRedirect;
                } else {
                    window.location.hash = '#';
                }
            } catch (_) {
                if (isCurrentAccount()) window.location.hash = '#';
            } finally {
                if (isCurrentAccount()) showLoading(false);
            }
        });

    } catch (err) {
        if (!isCurrentRender()) return;
        console.error('[nyaitter-auth] Error loading auth request:', err);
        contentDiv.innerHTML = `
            <div class="nyauth-container nui-page" data-nui="page">
                <div class="nyauth-card nyauth-error-card nui-card nui-danger-card" data-nui="card">
                    <h3>${t('nyauth.error_title')}</h3>
                    <p class="settings-help-text nui-help-text">${escapeHTML(err.message || t('nyauth.fetch_failed'))}</p>
                    <a href="#" class="settings-primary-button nui-button" style="display:inline-block; margin-top:1rem; text-decoration:none;">${t('nyauth.back_home')}</a>
                </div>
            </div>
        `;
    } finally {
        if (isCurrentRender()) showLoading(false);
    }
}

const ownerLinkProviders = new Set(['passkey', 'email', 'scratch', 'whatsapp', 'atten', 'github', 'google', 'microsoft']);

export async function showLinkRequestScreen(requestId, showScreenFn) {
    DOM.pageHeaderMain.innerHTML = `<h2>${escapeHTML(t('nyauth.link_request'))}</h2>`;
    showScreenCompat('nyaitter-auth-screen', showScreenFn);

    const generation = ++renderGeneration;
    const screenContext = getActiveScreenContext();
    const owner = getCurrentUser();
    const content = document.getElementById('nyaitter-auth-content');
    if (!content || !owner) return;
    const onCurrentScreen = () => renderGeneration === generation && !screenContext?.signal.aborted;
    const onOwnerScreen = () => onCurrentScreen() && getCurrentUser()?.id === owner.id;
    const cancel = `<a href="#settings/login" class="nui-button-secondary">${escapeHTML(t('common.cancel'))}</a>`;
    const card = html => {
        content.innerHTML = `<div class="nyauth-container nui-page"><div class="nyauth-card nui-card">${html}</div></div>`;
    };
    const cannotContinue = message => card(`<h3>${escapeHTML(message)}</h3><div class="nyauth-actions nui-actions">${cancel}</div>`);
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(requestId || '')) {
        cannotContinue(t('nyauth.request_not_found'));
        return;
    }

    card('<div class="spinner"></div>');
    try {
        const client = globalThis.NyaitterClientInstance;
        const response = await client.requestResponse(`/auth/link-requests/${encodeURIComponent(requestId)}`, {
            signal: screenContext?.signal,
            cache: 'no-store',
        });
        const detail = await response.json().catch(() => ({}));
        if (!onOwnerScreen()) return;
        if (!response.ok || !detail.app_name || !(Date.parse(detail.expires_at) > Date.now())) {
            cannotContinue(t('nyauth.request_not_found'));
            return;
        }
        const publisher = getPublisherOrigin(detail.publisher)
            || (/^[a-z][a-z0-9_-]{0,31}$/.test(detail.publisher || '') ? detail.publisher : '');
        if (!publisher) {
            cannotContinue(t('nyauth.publisher_unavailable'));
            return;
        }
        if (!ownerLinkProviders.has(detail.provider)) {
            cannotContinue(t('settings.providers.none_available'));
            return;
        }
        const { providers } = await client.auth.getProviders();
        if (!onOwnerScreen()) return;
        const provider = Array.isArray(providers) && providers.find(item => item.name === detail.provider);
        if (!provider) {
            cannotContinue(t('settings.providers.none_available'));
            return;
        }
        const providerName = provider.displayName || provider.name;
        card(`
            <div class="nyauth-app-header">
                <div>
                    <h3 class="nyauth-app-title">${escapeHTML(detail.app_name)}</h3>
                    <p class="nyauth-publisher">${escapeHTML(t('nyauth.publisher'))}: <bdi dir="ltr">${escapeHTML(publisher)}</bdi></p>
                </div>
            </div>
            <dl class="nyauth-link-details">
                <dt>${escapeHTML(t('nyauth.owner_account'))}</dt>
                <dd>${escapeHTML(owner.name)} <bdi dir="ltr">${escapeHTML(getUserDisplayId(owner))}</bdi></dd>
                <dt>${escapeHTML(t('settings.providers.link_title'))}</dt>
                <dd>${escapeHTML(providerName)}</dd>
            </dl>
            <div class="nyauth-sensitive-warning" role="note">
                <p id="nyauth-sensitive-warning">${escapeHTML(sensitiveWarning(detail.sensitive_warning))}</p>
                <p>${escapeHTML(t('nyauth.login_methods_request_desc'))}</p>
            </div>
            <label class="nyauth-scope-confirm">
                <input type="checkbox" id="nyauth-link-confirm" autocomplete="off" aria-describedby="nyauth-sensitive-warning">
                <span>${escapeHTML(t('nyauth.sensitive_confirm', { scope: providerName, publisher }))}</span>
            </label>
            <p id="nyauth-link-status" role="status" hidden></p>
            <div class="nyauth-actions nui-actions">
                ${cancel}
                <button type="button" id="nyauth-link-start" class="nui-button" disabled>${escapeHTML(t('settings.providers.link'))}</button>
                <button type="button" id="nyauth-link-reauth" class="nui-button" hidden>${escapeHTML(t('nyauth.login_button'))}</button>
            </div>
        `);
        const confirm = content.querySelector('#nyauth-link-confirm');
        const start = content.querySelector('#nyauth-link-start');
        const reauth = content.querySelector('#nyauth-link-reauth');
        const status = content.querySelector('#nyauth-link-status');
        const showStatus = message => {
            status.textContent = message;
            status.hidden = false;
        };
        confirm.addEventListener('change', () => { start.disabled = !confirm.checked; });
        start.addEventListener('click', async () => {
            if (!onOwnerScreen() || !confirm.checked || start.disabled) return;
            if (!(Date.parse(detail.expires_at) > Date.now())) {
                cannotContinue(t('nyauth.request_not_found'));
                return;
            }
            confirm.checked = false;
            start.disabled = true;
            const opened = await openLoginModal({
                mode: 'link',
                provider,
                extensionRequestId: requestId,
                onSuccess: () => {
                    if (onOwnerScreen()) window.location.hash = '#settings/login';
                },
                onRecentLoginRequired: () => {
                    if (!onOwnerScreen()) return;
                    confirm.closest('label').hidden = true;
                    start.hidden = true;
                    reauth.hidden = false;
                    showStatus(t('nyauth.recent_login_required'));
                    reauth.focus();
                },
            });
            if (!opened && onOwnerScreen()) showStatus(t('settings.providers.modal_unavailable'));
        });
        reauth.addEventListener('click', async () => {
            if (!onOwnerScreen() || reauth.disabled) return;
            reauth.disabled = true;
            if (!await openLoginModal({ existingAccountOnly: true }) && onOwnerScreen()) {
                showStatus(t('settings.providers.modal_unavailable'));
            }
            reauth.disabled = false;
        });
    } catch (error) {
        if (onOwnerScreen()) cannotContinue(t('nyauth.fetch_failed'));
    }
}
