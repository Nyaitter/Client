function lt(key, params) {
  return globalThis.NyaitterI18n?.t(key, params) ?? String(key || '');
}

let loginModalSetupPromise = null;
let openLoginModalImpl = null;
let callbackStartup = Promise.resolve();

// ログイン画面の要素は開く時点で差し込まれるため、そろってから初期化する。
function setupLoginModal() {
  if (!loginModalSetupPromise) {
    loginModalSetupPromise = (async () => {
      let getCurrentUser;
      let createProviderIcon;
      try {
        const shell = await import('./js/appShell.js');
        ({ getCurrentUser } = await import('./js/state.js'));
        await shell.ensureLoginShell();
      } catch (_) {}
      if (document.documentElement.dataset.guestAccess !== 'ready') {
        try {
          await import('./js/iconsExtra.js');
          ({ createIconElement: createProviderIcon } = await import('./js/icons.js'));
        } catch (_) {}
      }
      setupLoginModalNow(getCurrentUser, createProviderIcon);
      if (!openLoginModalImpl) loginModalSetupPromise = null;
      return Boolean(openLoginModalImpl);
    })();
  }
  return loginModalSetupPromise;
}

window.openNyaitterLoginModal = async (options) => {
  await setupLoginModal();
  if (!openLoginModalImpl) return false;
  if (options?.guestLanding) {
    document.getElementById('login-modal')?.setAttribute('data-guest-landing', '');
    // A redirect/device callback may already own the name, invitation or approval step.
    await callbackStartup;
    if (document.documentElement.dataset.guestAccess !== 'blocked' ||
        !document.getElementById('login-modal')?.classList.contains('hidden') ||
        !document.getElementById('login-approval-wait-modal')?.classList.contains('hidden')) return true;
  }
  return openLoginModalImpl(options);
};

function setupLoginModalNow(getCurrentUser, createProviderIcon) {
  const { apiUrl } = globalThis.NyaitterClientConfig || {};
  if (!apiUrl) return;
  const AUTH_API = apiUrl('/server/auth');

  const loginModal = document.getElementById('login-modal');
  const loginTitle = document.getElementById('login-title');
  const loginBackBtn = document.getElementById('login-back-btn');
  const authProviderSelect = document.getElementById('auth-provider-select');
  const loginProviderButtons = document.getElementById('login-provider-buttons');
  const signupInviteInput = document.getElementById('login-signup-invite-input');
  const signupRetryPanel = document.getElementById('login-signup-retry-panel');
  const signupRetryNameFields = document.getElementById('login-signup-retry-name-fields');
  const signupRetryNameInput = document.getElementById('login-signup-retry-name-input');
  const signupRetryBtn = document.getElementById('login-signup-retry-btn');

  // Scratch panel elements
  const authScratchPanel = document.getElementById('auth-scratch-panel');
  const authStep1 = document.getElementById('auth-step1');
  const authStep2 = document.getElementById('auth-step2');
  const profileLink = document.getElementById('pflink');
  const projLink = document.getElementById('projlink');
  const usernameInput = document.getElementById('username-input');
  const getCodeBtn = document.getElementById('get-code-btn');
  const verificationCodeElem = document.getElementById('verification-code');
  const verifyCommentBtn = document.getElementById('verify-comment-btn');

  // Email panel elements
  const authEmailPanel = document.getElementById('auth-email-panel');
  const authEmailStep1 = document.getElementById('auth-email-step1');
  const authEmailStep2 = document.getElementById('auth-email-step2');
  const authEmailStep3 = document.getElementById('auth-email-step3');
  const loginEmailInput = document.getElementById('login-email-input');
  const getEmailCodeBtn = document.getElementById('get-email-code-btn');
  const loginEmailCodeInput = document.getElementById('login-email-code-input');
  const loginEmailNameInput = document.getElementById('login-email-name-input');
  const verifyEmailCodeBtn = document.getElementById('verify-email-code-btn');
  const submitEmailSignupBtn = document.getElementById('submit-email-signup-btn');
  const resendEmailCodeBtn = document.getElementById('resend-email-code-btn');

  // Passkey panel elements
  const authPasskeyPanel = document.getElementById('auth-passkey-panel');
  const passkeySigninBtn = document.getElementById('passkey-signin-btn');

  // NyaitterAuth panel elements
  const authNyaitterPanel = document.getElementById('auth-nyaitter-panel');
  const loginNyaitterServerInput = document.getElementById('login-nyaitter-server-input');
  const nyaitterSigninBtn = document.getElementById('nyaitter-signin-btn');

  // WhatsApp panel elements
  const authWhatsappPanel = document.getElementById('auth-whatsapp-panel');
  const authWhatsappStep1 = document.getElementById('auth-whatsapp-step1');
  const authWhatsappStep2 = document.getElementById('auth-whatsapp-step2');
  const authWhatsappStep3 = document.getElementById('auth-whatsapp-step3');
  const loginWhatsappPhoneInput = document.getElementById('login-whatsapp-phone-input');
  const getWhatsappCodeBtn = document.getElementById('get-whatsapp-code-btn');
  const loginWhatsappCodeInput = document.getElementById('login-whatsapp-code-input');
  const loginWhatsappNameInput = document.getElementById('login-whatsapp-name-input');
  const verifyWhatsappCodeBtn = document.getElementById('verify-whatsapp-code-btn');
  const submitWhatsappSignupBtn = document.getElementById('submit-whatsapp-signup-btn');
  const resendWhatsappCodeBtn = document.getElementById('resend-whatsapp-code-btn');

  // Atten panel elements
  const authAttenPanel = document.getElementById('auth-atten-panel');
  const authAttenStep1 = document.getElementById('auth-atten-step1');
  const authAttenStep2 = document.getElementById('auth-atten-step2');
  const authAttenStep3 = document.getElementById('auth-atten-step3');
  const loginAttenIdInput = document.getElementById('login-atten-id-input');
  const getAttenCodeBtn = document.getElementById('get-atten-code-btn');
  const loginAttenCodeInput = document.getElementById('login-atten-code-input');
  const loginAttenNameInput = document.getElementById('login-atten-name-input');
  const verifyAttenCodeBtn = document.getElementById('verify-atten-code-btn');
  const submitAttenSignupBtn = document.getElementById('submit-atten-signup-btn');
  const resendAttenCodeBtn = document.getElementById('resend-atten-code-btn');

  // Telegram panel elements
  const authTelegramPanel = document.getElementById('auth-telegram-panel');
  const authTelegramStep1 = document.getElementById('auth-telegram-step1');
  const authTelegramStep2 = document.getElementById('auth-telegram-step2');
  const authTelegramWidget = document.getElementById('auth-telegram-widget');
  const telegramNameFields = document.getElementById('auth-telegram-name-fields');
  const loginTelegramNameInput = document.getElementById('login-telegram-name-input');
  const submitTelegramNameBtn = document.getElementById('submit-telegram-name-btn');

  // Device panel elements
  const authDevicePanel = document.getElementById('auth-device-panel');
  const authDeviceCode = document.getElementById('auth-device-code');
  const authDeviceQr = document.getElementById('auth-device-qr');
  const authDeviceStatus = document.getElementById('auth-device-status');

  // Common elements
  const loadingOverlay = document.getElementById('login-loading-overlay') || document.getElementById('loading-overlay');
  const errorMessage = document.getElementById('error-message');
  const copyMessage = document.getElementById('copy-message');
  const loginApprovalWaitModal = document.getElementById('login-approval-wait-modal');
  const loginApprovalWaitTitle = document.getElementById('login-approval-wait-title');
  const loginApprovalWaitDescription = document.getElementById('login-approval-wait-description');
  const loginApprovalWaitProgressLabel = document.getElementById('login-approval-wait-progress-label');
  const loginApprovalWaitStatus = document.getElementById('login-approval-wait-status');
  const loginApprovalWaitCancelBtn = document.getElementById('login-approval-wait-cancel-btn');
  const loginApprovalRecoverySection = document.getElementById('login-approval-recovery-section');
  const accountRecoveryStartBtn = document.getElementById('account-recovery-start-btn');
  const accountRecoveryWaitStatus = document.getElementById('account-recovery-wait-status');
  const turnstileContainer = document.getElementById('login-turnstile-container');
  const turnstileWidget = document.getElementById('login-turnstile-widget');

  if (!loginModal || !authProviderSelect || !loginProviderButtons) {
    return;
  }

  let currentEmail = '';
  let currentWhatsappPhone = '';
  let telegramPendingAuth = null;
  let devicePollGeneration = 0;
  let scratchUsername = '';
  let scratchCode = '';
  let scratchCodeRequestSeq = 0;
  let currentAttenId = '';
  let scratchSessionToken = '';
  let emailSessionToken = '';
  let whatsappSessionToken = '';
  let attenSessionToken = '';
  let activeApprovalWait = null;
  let loginModalReturnFocus = null;
  let loginModalOpening = false;
  let guestHomePresented = false;
  let loginPanelGeneration = 0;
  let existingOnly = false;
  let signupRetry = null;

  const EXISTING_LOGIN_REDIRECT_KEY = 'nyaitter_existing_login_redirect';
  const EXISTING_LOGIN_REDIRECT_TTL_MS = 10 * 60 * 1000;
  try { sessionStorage.removeItem('nyaitter_signup_invite_redirect'); } catch (_) {}

  // 連携のモード用の状態。通常ログイン時は常に 'login'。
  let loginModalMode = 'login';
  let linkProvider = null; // { name, displayName? }
  let modeOnSuccess = null;
  let modeOnCancel = null;
  let extensionLink = null;
  const LINK_RETURN_KEY = 'nyaitter_link_request_return';

  function clearLinkReturn() {
    try { sessionStorage.removeItem(LINK_RETURN_KEY); } catch (_) {}
  }

  function saveLinkReturn() {
    const hash = location.hash;
    if (!/^#link-request\?request_id=[a-f0-9-]{36}$/.test(hash)) return;
    try {
      sessionStorage.setItem(LINK_RETURN_KEY, JSON.stringify({ hash, expires: Date.now() + 10 * 60 * 1000 }));
    } catch (_) {}
  }

  function takeLinkReturn() {
    try {
      const value = JSON.parse(sessionStorage.getItem(LINK_RETURN_KEY));
      clearLinkReturn();
      if (value?.expires > Date.now() && /^#link-request\?request_id=[a-f0-9-]{36}$/.test(value.hash)) {
        return value.hash;
      }
    } catch (_) {}
    return '';
  }

  // Keep only an ordinary in-app location across an external identity-provider hop.
  // Never persist a callback query, verification payload or absolute URL.
  const guestReturnKey = 'nyaitter_guest_route';
  function saveGuestReturn() {
    try {
      sessionStorage.removeItem(guestReturnKey);
      if (document.documentElement.dataset.guestAccess !== 'blocked') return;
      const url = new URL(location.href);
      const direct = url.pathname.match(/\/posts\/(\d+)\/?$/)?.[1] || url.searchParams.get('post');
      const hash = url.hash.length > 1 ? url.hash : /^\d+$/.test(direct || '') ? '#post/' + direct : '';
      if (/^#[\w-]+(?:\/[^?&#=]*)*$/.test(hash) && hash.length <= 2048) {
        sessionStorage.setItem(guestReturnKey, JSON.stringify({hash, expires:Date.now() + 10 * 60_000}));
      }
    } catch (_) {}
  }
  function takeGuestReturn() {
    try {
      const entry = JSON.parse(sessionStorage.getItem(guestReturnKey));
      sessionStorage.removeItem(guestReturnKey);
      if (entry?.expires > Date.now() && /^#[\w-]+(?:\/[^?&#=]*)*$/.test(entry.hash)) return entry.hash;
    } catch (_) {}
    return '#';
  }

  const isModeAction = () => loginModalMode === 'link';
  const modePath = (name, action) => `/${loginModalMode}/${name}/${action}`;
  const modeFailedMessage = () => lt('login.link_failed');
  let providerListCache = [];

  const NYAITTER_LINK_INTENT_KEY = 'nyaitter_link_intent';
  const NYAITTER_LINK_INTENT_TTL_MS = 10 * 60 * 1000;

  const PROVIDER_DISPLAY_NAMES = {
    scratch: 'Scratch',
    email: lt('login.email.address'),
    passkey: lt('login.provider.passkey'),
    nyaitter: 'NyaitterAuth',
    nyaitterauth: 'NyaitterAuth',
    'nyaitter-auth': 'NyaitterAuth',
    google: 'Google',
    microsoft: 'Microsoft',
    github: 'GitHub',
    telegram: 'Telegram',
    whatsapp: 'WhatsApp',
    atten: 'Atten',
    device: lt('login.provider.device'),
  };

  function normalizeLinkProvider(provider) {
    if (!provider) return null;
    if (typeof provider === 'string') return { name: provider };
    const name = provider.name || provider.provider || '';
    return { ...provider, name };
  }

  function resolveProviderDisplayName(name) {
    const key = String(name || '').toLowerCase();
    const found = providerListCache.find((p) => String(p?.name || '').toLowerCase() === key);
    return found?.displayName || PROVIDER_DISPLAY_NAMES[key] || name || '';
  }

  function findProvider(name) {
    const key = String(name || '').toLowerCase();
    return providerListCache.find((p) => String(p?.name || '').toLowerCase() === key) || null;
  }

  function isRedirectProvider(provider) {
    const type = provider?.type || findProvider(provider?.name)?.type;
    return type === 'redirect';
  }

  function clearSignupRetry() {
    signupRetry = null;
    signupRetryPanel?.classList.add('hidden');
    if (signupInviteInput) {
      signupInviteInput.value = '';
      signupInviteInput.disabled = true;
      signupInviteInput.removeAttribute('aria-invalid');
    }
    if (signupRetryNameInput) signupRetryNameInput.value = '';
    if (signupRetryBtn) signupRetryBtn.disabled = false;
  }

  function saveExistingLoginRedirect(provider, binding) {
    try {
      sessionStorage.removeItem(EXISTING_LOGIN_REDIRECT_KEY);
      if (existingOnly && binding) {
        sessionStorage.setItem(EXISTING_LOGIN_REDIRECT_KEY, JSON.stringify({
          provider, binding, expires: Date.now() + EXISTING_LOGIN_REDIRECT_TTL_MS,
        }));
      }
    } catch (_) {}
  }

  function takeExistingLoginRedirect(provider, binding) {
    try {
      const raw = sessionStorage.getItem(EXISTING_LOGIN_REDIRECT_KEY);
      sessionStorage.removeItem(EXISTING_LOGIN_REDIRECT_KEY);
      const saved = raw && JSON.parse(raw);
      return Boolean(binding && saved?.provider === provider && saved.binding === binding && saved.expires > Date.now());
    } catch (_) {
      return false;
    }
  }

  function inviteErrorMessage(response, data) {
    if (response.status !== 422) return '';
    if (data.code === 'signup_invite_required') return lt('login.invite.required');
    if (data.code === 'signup_invite_invalid') return lt('login.invite.invalid');
    return '';
  }

  function signupPendingToken(data) {
    return typeof data.signup_pending_token === 'string' ? data.signup_pending_token.trim() : '';
  }

  function leaveSignupVerification() {
    turnstileRequiredForModal = Boolean(turnstileEnabled && !isTurnstileResolved());
    if (turnstileRequiredForModal) showTurnstileOnlyScreen();
    else showProviderSelect();
  }

  function restartSignupVerification() {
    leaveSignupVerification();
    showError(lt('login.invite.restart'));
  }

  function showSignupInvite(provider, response, data, { redirect = false, name = '' } = {}) {
    const message = inviteErrorMessage(response, data);
    if (!message) return false;
    if (existingOnly || isModeAction()) throw new Error(lt('login.auth_failed'));
    const pendingToken = signupPendingToken(data);
    if (!pendingToken || typeof data.signup_name_required !== 'boolean') {
      restartSignupVerification();
      return true;
    }

    hideAllPanels();
    turnstileRequiredForModal = false;
    resetTurnstile();
    hideTurnstile();
    signupRetry = { provider, pendingToken, needsName: data.signup_name_required, redirect };
    signupRetryPanel?.classList.remove('hidden');
    signupRetryNameFields?.classList.toggle('hidden', !signupRetry.needsName);
    if (signupRetryNameInput && signupRetry.needsName) signupRetryNameInput.value = name;
    if (signupInviteInput) signupInviteInput.disabled = false;
    loginBackBtn?.classList.remove('hidden');
    if (loginTitle) loginTitle.textContent = lt('login.invite.signup');
    showLoading(false);
    showError(message);
    if (data.code === 'signup_invite_invalid') signupInviteInput?.setAttribute('aria-invalid', 'true');
    signupInviteInput?.focus();
    return true;
  }

  // 認証サーバーから返る遷移先をそのまま location に入れない。
  // javascript: や資格情報付き URL を弾き、http(s) だけを許可する。
  function getSafeAuthUrl(value) {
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

  function readLinkIntent() {
    try {
      const raw = sessionStorage.getItem(NYAITTER_LINK_INTENT_KEY);
      if (!raw) return null;
      const intent = JSON.parse(raw);
      if (!intent || typeof intent !== 'object') return null;
      if (intent.at && Date.now() - Number(intent.at) > NYAITTER_LINK_INTENT_TTL_MS) {
        sessionStorage.removeItem(NYAITTER_LINK_INTENT_KEY);
        return null;
      }
      return intent;
    } catch (_) {
      return null;
    }
  }

  function writeLinkIntent(intent) {
    try {
      sessionStorage.setItem(NYAITTER_LINK_INTENT_KEY, JSON.stringify({ ...intent, at: Date.now() }));
    } catch (_) {}
  }

  function clearLinkIntent() {
    try {
      sessionStorage.removeItem(NYAITTER_LINK_INTENT_KEY);
    } catch (_) {}
  }

  // Cloudflare Turnstile
  let turnstileEnabled = false;
  let turnstileInitialized = false;
  let turnstileWidgetId = null;
  let turnstileToken = null;
  let turnstileRequiredForModal = false;

  function isTurnstileResolved() {
    if (!turnstileEnabled) return true;
    if (turnstileToken) return true;
    if (turnstileWidgetId != null && window.turnstile?.getResponse) {
      try {
        const resp = window.turnstile.getResponse(turnstileWidgetId);
        if (resp) {
          turnstileToken = resp;
          return true;
        }
      } catch (_) {}
    }
    return false;
  }

  function updateAuthButtonsState() {
    if (isTurnstileResolved()) {
      enableAuthActionButtons();
    } else {
      disableAuthActionButtons();
    }
  }

  function disableAuthActionButtons() {
    if (isTurnstileResolved()) {
      enableAuthActionButtons();
      return;
    }
    if (verifyCommentBtn) verifyCommentBtn.disabled = true;
    if (verifyEmailCodeBtn) verifyEmailCodeBtn.disabled = true;
    if (verifyWhatsappCodeBtn) verifyWhatsappCodeBtn.disabled = true;
    if (passkeySigninBtn) passkeySigninBtn.disabled = true;
    if (nyaitterSigninBtn) nyaitterSigninBtn.disabled = true;
  }

  function enableAuthActionButtons() {
    if (verifyCommentBtn) verifyCommentBtn.disabled = false;
    if (verifyEmailCodeBtn) verifyEmailCodeBtn.disabled = false;
    if (verifyWhatsappCodeBtn) verifyWhatsappCodeBtn.disabled = false;
    if (passkeySigninBtn) passkeySigninBtn.disabled = false;
    if (nyaitterSigninBtn) nyaitterSigninBtn.disabled = false;
  }

  function loadTurnstileScript() {
    return new Promise((resolve, reject) => {
      if (window.turnstile) {
        resolve();
        return;
      }
      const existing = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error(lt('settings.security.turnstile_failed'))), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(lt('settings.security.turnstile_failed')));
      document.head.appendChild(script);
    });
  }

  let detectTurnstilePromise = null;

  async function detectTurnstileRequirement() {
    if (!turnstileContainer || !turnstileWidget) return;
    if (detectTurnstilePromise) return detectTurnstilePromise;
    detectTurnstilePromise = (async () => {
      try {
        let data = globalThis.NyaitterServerStatus;
        if (!data && globalThis.__nyaitterStatusPromise) {
          const res = await globalThis.__nyaitterStatusPromise;
          data = res?.data;
        }
        if (!data) {
          const response = await globalThis.NyaitterClientInstance.system.getStatusResponse();
          data = await response.json().catch(() => ({}));
          if (response.ok && data) {
            globalThis.NyaitterServerStatus = data;
          }
        }
        const configuredTurnstileSiteKey = String(globalThis.NyaitterClientConfig?.turnstileSiteKey || '').trim();
        if (data?.turnstile?.enabled && configuredTurnstileSiteKey) {
          turnstileEnabled = true;
          // スクリプトを先行ロード
          void loadTurnstileScript().catch(() => {});
        }
      } catch (_) {}
    })();
    return detectTurnstilePromise;
  }

  async function setupTurnstile() {
    if (!turnstileEnabled || !turnstileContainer || !turnstileWidget) {
      enableAuthActionButtons();
      return;
    }
    if (!turnstileInitialized) {
      turnstileInitialized = true;
      try {
        await loadTurnstileScript();
      } catch (error) {
        turnstileEnabled = false;
        enableAuthActionButtons();
        return;
      }
    }
    if (turnstileWidgetId != null) {
      updateAuthButtonsState();
      return;
    }

    const configuredTurnstileSiteKey = String(globalThis.NyaitterClientConfig?.turnstileSiteKey || '').trim();
    if (!configuredTurnstileSiteKey) {
      enableAuthActionButtons();
      return;
    }

    const widgetId = window.turnstile.render(turnstileWidget, {
      sitekey: configuredTurnstileSiteKey,
      theme: 'auto',
      callback: (token) => {
        turnstileToken = token;
        enableAuthActionButtons();
        // Turnstile専用画面で完了したら本来の画面へ遷移
        if (turnstileRequiredForModal) {
          turnstileRequiredForModal = false;
          afterTurnstileResolved();
        }
      },
      'expired-callback': () => {
        turnstileToken = null;
        updateAuthButtonsState();
      },
      'error-callback': () => {
        turnstileToken = null;
        updateAuthButtonsState();
      },
    });
    turnstileWidgetId = widgetId;
    updateAuthButtonsState();
  }

  function mountTurnstile(beforeElement) {
    if (!turnstileEnabled || !turnstileContainer || !beforeElement) {
      enableAuthActionButtons();
      return;
    }
    if (beforeElement.parentNode && turnstileContainer.parentNode !== beforeElement.parentNode) {
      beforeElement.parentNode.insertBefore(turnstileContainer, beforeElement);
    }
    turnstileContainer.classList.remove('hidden');
    void setupTurnstile();
  }

  function hideTurnstile() {
    if (turnstileContainer) turnstileContainer.classList.add('hidden');
  }

  function resetTurnstile() {
    turnstileToken = null;
    if (turnstileWidgetId != null && window.turnstile) {
      try {
        window.turnstile.reset(turnstileWidgetId);
      } catch (_) {}
    }
    disableAuthActionButtons();
  }

  function showTurnstileInline(anchorElement, onSuccess) {
    if (!turnstileEnabled || !turnstileContainer || !anchorElement) {
      onSuccess?.();
      return;
    }
    if (anchorElement.parentNode && turnstileContainer.parentNode !== anchorElement.parentNode) {
      anchorElement.parentNode.insertBefore(turnstileContainer, anchorElement.nextSibling);
    }
    turnstileContainer.classList.remove('hidden');
    const prevCallback = window.turnstile?.render ? null : undefined;
    void setupTurnstile().then(() => {
      const checkToken = setInterval(() => {
        if (turnstileToken) {
          clearInterval(checkToken);
          turnstileContainer.classList.add('hidden');
          onSuccess?.();
        }
      }, 300);
    });
  }

  function showLoading(show) {
    if (loadingOverlay) loadingOverlay.classList.toggle('hidden', !show);
  }

  function showError(message) {
    if (errorMessage) {
      errorMessage.textContent = message;
      errorMessage.classList.remove('hidden');
    }
  }

  function hideMessages() {
    if (errorMessage) errorMessage.classList.add('hidden');
    if (copyMessage) copyMessage.classList.add('hidden');
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const textArea = document.createElement('textarea');
    textArea.value = String(text);
    textArea.setAttribute('readonly', '');
    textArea.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none;';
    document.body.appendChild(textArea);
    textArea.select();
    const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    textArea.remove();
    if (!copied) throw new Error('Clipboard API is not available');
  }

  const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

  function formatRecoveryRemaining(waitUntil) {
    const remainMs = Math.max(0, new Date(waitUntil || 0).getTime() - Date.now());
    const hours = Math.max(1, Math.ceil(remainMs / 3600000));
    if (hours >= 48) return lt('login.duration_days', { days: Math.floor(hours / 24) });
    if (hours >= 24) return lt('login.duration_1day');
    return lt('login.duration_hours', { hours });
  }

  function updateRecoveryStatus(waitUntil) {
    if (!accountRecoveryWaitStatus) return;
    accountRecoveryWaitStatus.textContent = lt('login.recovery.remaining', { remaining: formatRecoveryRemaining(waitUntil) });
    accountRecoveryWaitStatus.classList.remove('hidden');
    if (loginApprovalWaitStatus) loginApprovalWaitStatus.textContent = lt('login.recovery.status_short');
  }

  async function postLoginVerification(provider, payload) {
    if (provider === 'email') {
      const response = await globalThis.NyaitterClientInstance.auth.verifyEmailResponse(payload);
      return { response, data: await response.json().catch(() => ({})) };
    }
    return postAuthJson(`/${encodeURIComponent(provider)}/verify`, payload);
  }

  async function postAuthJson(path, payload) {
    const handoff = path.startsWith('/link/') ? extensionLink : null;
    const initPath = handoff ? `/link/${encodeURIComponent(linkProvider.name)}/initiate` : null;
    const useRequest = path === initPath && !handoff.started;
    if (handoff && (location.hash !== handoff.hash || ![
      initPath, `/link/${encodeURIComponent(linkProvider.name)}/verify`
    ].includes(path))) {
      throw new Error(lt('nyauth.request_not_found'));
    }
    const response = await fetch(`${AUTH_API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      ...(payload.signup_pending_token ? { redirect: 'error', cache: 'no-store' } : {}),
      body: JSON.stringify(useRequest ? {
        ...payload,
        extension_request_id: handoff.id,
        confirmed_sensitive_scopes: ['login-methods:request'],
      } : payload),
    });
    const data = await response.json().catch(() => ({}));
    if (handoff && (extensionLink !== handoff || location.hash !== handoff.hash)) {
      throw new Error(lt('nyauth.request_not_found'));
    }
    if (useRequest && response.ok && !data.error) handoff.started = true;
    if (useRequest && response.status === 403 && data.code === 'recent_login_required') {
      closeLoginModal();
      handoff.onRecentLoginRequired?.();
      throw new Error(lt('nyauth.recent_login_required'));
    }
    return { response, data };
  }

  async function startAccountRecoveryForWait(pendingLogin, waitState) {
    const approvalId = String(pendingLogin?.approval_id || '');
    const approvalToken = String(pendingLogin?.approval_token || '');
    const { response, data } = await postAuthJson('/account-recovery/start', {
      approval_id: approvalId,
      approval_token: approvalToken,
    });
    if (!response.ok || !data.success) {
      throw new Error(data.error || lt('login.recovery.failed'));
    }
    waitState.recovery = { id: String(data.recovery_id), token: String(data.recovery_token) };
    if (loginApprovalRecoverySection) loginApprovalRecoverySection.classList.add('hidden');
    if (accountRecoveryStartBtn) accountRecoveryStartBtn.disabled = true;
    updateRecoveryStatus(data.wait_until);
    return waitState.recovery;
  }

  async function pollRecoveryForWait(recovery) {
    const { response, data } = await postAuthJson(
      `/account-recovery/${encodeURIComponent(recovery.id)}/poll`,
      { recovery_token: recovery.token },
    );
    if (response.status === 202 && data.pending) {
      updateRecoveryStatus(data.wait_until);
      return null;
    }
    if (!response.ok || data.error || !data.success) {
      throw new Error(data.error || lt('login.recovery_confirm_failed'));
    }
    return data;
  }

  function showApprovalWait(pendingLogin) {
    const state = { cancelled: false, pendingLogin, recovery: null };
    activeApprovalWait = state;
    loginModal?.classList.add('hidden');
    showLoading(false);
    if (loginApprovalWaitTitle) loginApprovalWaitTitle.textContent = lt('login.approval.title');
    if (loginApprovalWaitDescription) loginApprovalWaitDescription.textContent = lt('login.approval.description');
    if (loginApprovalWaitProgressLabel) loginApprovalWaitProgressLabel.textContent = lt('login.approval.checking');
    if (loginApprovalWaitStatus) {
      loginApprovalWaitStatus.textContent = lt('login.approval.waiting');
      loginApprovalWaitStatus.classList.remove('hidden');
    }
    if (accountRecoveryWaitStatus) {
      accountRecoveryWaitStatus.textContent = '';
      accountRecoveryWaitStatus.classList.add('hidden');
    }
    if (loginApprovalRecoverySection) {
      const enabled = pendingLogin?.account_recovery_enabled !== false;
      loginApprovalRecoverySection.classList.toggle('hidden', !enabled);
    }
    if (accountRecoveryStartBtn) {
      accountRecoveryStartBtn.disabled = false;
      accountRecoveryStartBtn.textContent = lt('login.recovery.start');
    }
    loginApprovalWaitModal?.classList.remove('hidden');
    return state;
  }

  function closeApprovalWait({ restoreLogin = false } = {}) {
    loginApprovalWaitModal?.classList.add('hidden');
    if (restoreLogin) loginModal?.classList.remove('hidden');
  }

  function showRecoveryWait(data) {
    const state = {
      cancelled: false,
      pendingLogin: null,
      recovery: { id: String(data.recovery_id), token: String(data.recovery_token) },
    };
    activeApprovalWait = state;
    loginModal?.classList.add('hidden');
    showLoading(false);
    if (loginApprovalWaitTitle) loginApprovalWaitTitle.textContent = lt('login.recovery.title');
    if (loginApprovalWaitDescription) loginApprovalWaitDescription.textContent = lt('login.recovery.description');
    if (loginApprovalWaitProgressLabel) loginApprovalWaitProgressLabel.textContent = lt('login.recovery.waiting');
    if (loginApprovalWaitStatus) loginApprovalWaitStatus.classList.add('hidden');
    if (loginApprovalRecoverySection) loginApprovalRecoverySection.classList.add('hidden');
    updateRecoveryStatus(data.wait_until);
    loginApprovalWaitModal?.classList.remove('hidden');
    return state;
  }

  async function completeRecoveryWait(data) {
    const waitState = showRecoveryWait(data);
    let approved = false;
    try {
      while (!waitState.cancelled) {
        const recovered = await pollRecoveryForWait(waitState.recovery);
        if (recovered) {
          approved = true;
          return recovered;
        }
        if (waitState.cancelled) break;
        await wait(30000);
      }
      throw new Error(lt('login.cancelled'));
    } finally {
      const ownsWaitModal = activeApprovalWait === waitState;
      if (ownsWaitModal) {
        activeApprovalWait = null;
        closeApprovalWait({ restoreLogin: !approved });
      }
    }
  }

  function cancelApprovalWait() {
    if (!activeApprovalWait) return;
    activeApprovalWait.cancelled = true;
    closeApprovalWait({ restoreLogin: true });
    showError(lt('login.cancelled'));
  }

  async function completeApprovedLogin(pendingLogin) {
    if (pendingLogin?.recovery_waiting) return completeRecoveryWait(pendingLogin);
    const approvalId = String(pendingLogin?.approval_id || '');
    const approvalToken = String(pendingLogin?.approval_token || '');
    const expiresAt = new Date(pendingLogin?.expires_at || 0).getTime();
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(approvalId) || !/^[A-Za-z0-9_-]{20,128}$/.test(approvalToken)) {
      throw new Error(lt('login.approval_invalid'));
    }
    const waitState = showApprovalWait(pendingLogin);
    let approved = false;
    try {
      while (!waitState.cancelled) {
        if (waitState.recovery) {
          await wait(30000);
          if (waitState.cancelled) break;
          const recovered = await pollRecoveryForWait(waitState.recovery);
          if (recovered) {
            approved = true;
            return recovered;
          }
          // 通常の承認が先に行われた場合に備え、有効期限内は承認も確認する。
          if (Date.now() < expiresAt) {
            try {
              const response = await globalThis.NyaitterClientInstance.auth.pollLoginApprovalResponse(approvalId, approvalToken);
              const data = await response.json().catch(() => ({}));
              if (response.ok && data.success && !data.pending) {
                approved = true;
                return data;
              }
            } catch (_) {
              // 承認期限切れなどは無視して復旧の待機を続ける。
            }
          }
          continue;
        }

        if (Date.now() >= expiresAt) {
          throw new Error(lt('login.approval_expired'));
        }
        await wait(2500);
        if (waitState.cancelled || waitState.recovery) continue;
        const response = await globalThis.NyaitterClientInstance.auth.pollLoginApprovalResponse(approvalId, approvalToken);
        const data = await response.json().catch(() => ({}));
        if (response.status === 202 && data.pending) {
          if (loginApprovalWaitStatus) loginApprovalWaitStatus.textContent = lt('login.approval.waiting_device');
          continue;
        }
        if (!response.ok || data.error || !data.success) {
          throw new Error(data.error || lt('login.request_denied'));
        }
        approved = true;
        return data;
      }
      throw new Error(lt('login.cancelled'));
    } finally {
      const ownsWaitModal = activeApprovalWait === waitState;
      if (ownsWaitModal) {
        activeApprovalWait = null;
        closeApprovalWait({ restoreLogin: !approved });
      }
    }
  }

  function clearLoginQuery() {
    const url = new URL(window.location.href);
    url.searchParams.delete('login');
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
  }

  function hideAllPanels() {
    loginModal.removeAttribute('data-guest-intro');
    loginPanelGeneration += 1;
    scratchCodeRequestSeq += 1;
    clearSignupRetry();
    showLoading(false);
    stopDeviceLoginPolling();
    authProviderSelect?.classList.add('hidden');
    authScratchPanel?.classList.add('hidden');
    authEmailPanel?.classList.add('hidden');
    authPasskeyPanel?.classList.add('hidden');
    authNyaitterPanel?.classList.add('hidden');
    authWhatsappPanel?.classList.add('hidden');
    authAttenPanel?.classList.add('hidden');
    authTelegramPanel?.classList.add('hidden');
    authDevicePanel?.classList.add('hidden');
  }

  function presentGuestHome() {
    if (guestHomePresented || document.documentElement.dataset.guestAccess !== 'blocked' ||
        !loginModal.hasAttribute('data-guest-landing') || loginModal.classList.contains('hidden') ||
        !authProviderSelect || authProviderSelect.classList.contains('hidden')) return;
    guestHomePresented = true;
    if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      loginModal.setAttribute('data-guest-intro', '');
    }
  }

  function ensureGuestStageEntry() {
    if (document.documentElement.dataset.stageGuestAllowed !== 'true') return;
    if (!loginProviderButtons || document.getElementById('guest-stage-entry')) return;
    const link = document.createElement('a');
    link.id = 'guest-stage-entry';
    link.className = 'login-provider-btn';
    link.href = '#stages';
    link.textContent = lt('stage.guest_entry_button');
    loginProviderButtons.appendChild(link);
  }

  function showProviderSelect() {
    hideAllPanels();
    hideTurnstile();
    authProviderSelect?.classList.remove('hidden');
    loginBackBtn?.classList.add('hidden');
    const guestHome = loginModal.hasAttribute('data-guest-landing')
      && document.documentElement.dataset.guestAccess === 'blocked';
    if (loginTitle) {
      loginTitle.textContent = guestHome ? 'Welcome to Nyaitter!' : lt('login.title.select');
    }
    hideMessages();
    presentGuestHome();
    if (guestHome) ensureGuestStageEntry();
  }

  function showTurnstileOnlyScreen() {
    hideAllPanels();
    hideTurnstile();
    loginBackBtn?.classList.add('hidden');
    if (loginTitle) loginTitle.textContent = lt('login.title.challenge');
    hideMessages();
    mountTurnstile(authProviderSelect); // mount inside the provider select area
  }

  function resetLoginModal() {
    existingOnly = false;
    scratchUsername = '';
    scratchCode = '';
    scratchSessionToken = '';
    emailSessionToken = '';
    whatsappSessionToken = '';
    attenSessionToken = '';
    currentAttenId = '';
    currentEmail = '';
    currentWhatsappPhone = '';
    telegramPendingAuth = null;
    turnstileToken = null;
    turnstileRequiredForModal = false;
    loginModalMode = 'login';
    linkProvider = null;
    modeOnSuccess = null;
    modeOnCancel = null;
    extensionLink = null;
    if (usernameInput) usernameInput.value = '';
    if (loginEmailInput) loginEmailInput.value = '';
    if (loginEmailCodeInput) loginEmailCodeInput.value = '';
    if (loginEmailNameInput) loginEmailNameInput.value = '';
    if (loginNyaitterServerInput) loginNyaitterServerInput.value = '';
    if (loginWhatsappPhoneInput) loginWhatsappPhoneInput.value = '';
    if (loginWhatsappCodeInput) loginWhatsappCodeInput.value = '';
    if (loginWhatsappNameInput) loginWhatsappNameInput.value = '';
    if (loginTelegramNameInput) loginTelegramNameInput.value = '';
    if (loginAttenIdInput) loginAttenIdInput.value = '';
    if (loginAttenCodeInput) loginAttenCodeInput.value = '';
    if (loginAttenNameInput) loginAttenNameInput.value = '';
    if (verificationCodeElem) verificationCodeElem.textContent = '';
    if (profileLink) profileLink.href = 'https://scratch.mit.edu/';

    authScratchPanel?.classList.add('hidden');
    authEmailPanel?.classList.add('hidden');
    authPasskeyPanel?.classList.add('hidden');
    authNyaitterPanel?.classList.add('hidden');
    authWhatsappPanel?.classList.add('hidden');
    authAttenPanel?.classList.add('hidden');
    authTelegramPanel?.classList.add('hidden');
    authDevicePanel?.classList.add('hidden');

    authStep2?.classList.add('hidden');
    authStep1?.classList.add('hidden');
    authEmailStep3?.classList.add('hidden');
    authEmailStep2?.classList.add('hidden');
    authEmailStep1?.classList.remove('hidden');
    authWhatsappStep3?.classList.add('hidden');
    authWhatsappStep2?.classList.add('hidden');
    authWhatsappStep1?.classList.remove('hidden');
    authAttenStep3?.classList.add('hidden');
    authAttenStep2?.classList.add('hidden');
    authAttenStep1?.classList.remove('hidden');
    authTelegramStep2?.classList.add('hidden');
    authTelegramStep1?.classList.remove('hidden');

    showLoading(false);
    hideTurnstile();
    showProviderSelect();
  }

  function selectProvider(provider) {
    hideAllPanels();
    hideTurnstile();
    loginBackBtn?.classList.remove('hidden');
    loginBackBtn?.setAttribute('aria-label', lt('login.back_to_methods'));
    hideMessages();

    const name = String(provider?.name || '').toLowerCase();
    if (name === 'scratch') {
      if (loginTitle) loginTitle.textContent = lt('login.title.scratch');
      authScratchPanel?.classList.remove('hidden');
      authStep1?.classList.remove('hidden');
      authStep2?.classList.add('hidden');
      window.setTimeout(() => usernameInput?.focus(), 0);
    } else if (name === 'email') {
      if (loginTitle) loginTitle.textContent = lt('login.title.email');
      authEmailPanel?.classList.remove('hidden');
      authEmailStep1?.classList.remove('hidden');
      authEmailStep2?.classList.add('hidden');
      authEmailStep3?.classList.add('hidden');
      window.setTimeout(() => loginEmailInput?.focus(), 0);
    } else if (name === 'passkey') {
      if (loginTitle) loginTitle.textContent = lt('login.title.passkey');
      authPasskeyPanel?.classList.remove('hidden');
    } else if (name === 'nyaitter' || name === 'nyaitterauth' || name === 'nyaitter-auth') {
      if (loginTitle) loginTitle.textContent = lt('login.title.nyaitter');
      authNyaitterPanel?.classList.remove('hidden');
      window.setTimeout(() => loginNyaitterServerInput?.focus(), 0);
    } else if (name === 'whatsapp') {
      if (loginTitle) loginTitle.textContent = lt('login.title.whatsapp');
      authWhatsappPanel?.classList.remove('hidden');
      authWhatsappStep1?.classList.remove('hidden');
      authWhatsappStep2?.classList.add('hidden');
      authWhatsappStep3?.classList.add('hidden');
      window.setTimeout(() => loginWhatsappPhoneInput?.focus(), 0);
    } else if (name === 'atten') {
      if (loginTitle) loginTitle.textContent = lt('login.title.atten');
      authAttenPanel?.classList.remove('hidden');
      authAttenStep1?.classList.remove('hidden');
      authAttenStep2?.classList.add('hidden');
      authAttenStep3?.classList.add('hidden');
      window.setTimeout(() => loginAttenIdInput?.focus(), 0);
    } else if (name === 'telegram') {
      if (loginTitle) loginTitle.textContent = lt('login.title.telegram');
      authTelegramPanel?.classList.remove('hidden');
      authTelegramStep1?.classList.remove('hidden');
      authTelegramStep2?.classList.add('hidden');
      telegramNameFields?.classList.remove('hidden');
      mountTelegramWidget(provider);
    } else if (name === 'device') {
      if (loginTitle) loginTitle.textContent = lt('login.title.device');
      authDevicePanel?.classList.remove('hidden');
      void startDeviceLogin();
    } else if (isRedirectProvider(provider)) {
      if (loginTitle) loginTitle.textContent = lt('login.title.provider', { name: provider?.displayName || name });
      void startOAuthRedirect(provider);
    } else {
      if (loginTitle) loginTitle.textContent = lt('login.title.provider', { name: provider?.displayName || name });
    }

    if (isModeAction()) {
      const displayName = provider?.displayName || resolveProviderDisplayName(name) || name;
      if (loginTitle) {
        loginTitle.textContent = lt('login.title.link', { name: displayName });
      }
      loginBackBtn?.classList.remove('hidden');
      loginBackBtn?.setAttribute('aria-label', lt('login.link_cancel'));
    }
  }

  async function startOAuthRedirect(provider) {
    const generation = loginPanelGeneration;
    const name = String(provider?.name || '').toLowerCase();
    if (!isRedirectProvider(provider)) return;

    showLoading(true);
    hideMessages();
    try {
      const isMode = isModeAction();
      const path = isMode
        ? `/link/${encodeURIComponent(name)}/initiate`
        : `/${encodeURIComponent(name)}/initiate`;
      const linkPurpose = isMode && name === 'github' && (provider.linkPurpose === 'login' || extensionLink)
        ? 'login' : undefined;
      const { response, data } = await postAuthJson(path, {
        turnstile_token: turnstileEnabled ? turnstileToken : undefined,
        purpose: linkPurpose,
      });
      if (generation !== loginPanelGeneration) return;
      if (!response.ok || data.error || !data.auth_url) {
        if (response.status === 403 || data.code === 'turnstile_required') {
          resetTurnstile();
          showTurnstileInline(loginBackBtn || authProviderSelect, () => startOAuthRedirect(provider));
          showLoading(false);
          return;
        }
        throw new Error(data.error || lt('login.auth_start_failed'));
      }
      if (isMode) {
        writeLinkIntent({
          provider: name,
          githubReturn: name === 'github' && !extensionLink
            ? (linkPurpose === 'login' ? '#settings/login' : '#settings/apps') : undefined,
          linkPurpose,
          displayName: provider?.displayName || resolveProviderDisplayName(name),
        });
      }
      const safeAuthUrl = getSafeAuthUrl(data.auth_url);
      if (!safeAuthUrl) throw new Error(lt('login.auth_start_failed'));
      if (!isMode) { saveGuestReturn(); saveExistingLoginRedirect(name, data.state); }
      window.location.href = safeAuthUrl;
    } catch (error) {
      showLoading(false);
      showError(error.message || lt('login.auth_start_failed'));
    }
  }

  function afterTurnstileResolved() {
    if (loginModalMode === 'link') {
      enterLinkProvider();
    } else {
      showProviderSelect();
    }
  }

  function enterLinkProvider() {
    if (!linkProvider) {
      showProviderSelect();
      return;
    }
    selectProvider(linkProvider);
  }

  const providerIcons = new Map([
    ['scratch', 'code'], ['passkey', 'key'], ['github', 'external_link'],
    ['atten', 'mention'], ['device', 'client'], ['email', 'dm'],
    ['nyaitter', 'hub'], ['whatsapp', 'reply'], ['telegram', 'send'],
  ]);

  async function renderProviderButtons(advertised) {
    loginProviderButtons.replaceChildren();
    let providers = advertised;
    if (!Array.isArray(providers)) try {
      const response = await globalThis.NyaitterClientInstance.auth.getProvidersResponse();
      const data = await response.json().catch(() => ({}));
      providers = Array.isArray(data?.providers) ? data.providers : [];
    } catch (_) {
      providers = [];
    }

    if (!Array.isArray(advertised) && providers.length === 0 && document.documentElement.dataset.guestAccess !== 'blocked') {
      providers = [{ name: 'scratch', displayName: 'Scratch' }];
    }

    providerListCache = providers;
    providers.forEach((provider) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'login-provider-btn';

      const labelSpan = document.createElement('span');
      labelSpan.textContent = lt('login.provider_button', { name: provider.displayName || provider.name });

      if (createProviderIcon && loginModal.hasAttribute('data-guest-landing')) {
        const icon = document.createElement('span');
        icon.className = 'login-provider-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.append(createProviderIcon(providerIcons.get(String(provider.name).toLowerCase()) || 'profile_outline'));
        btn.append(icon);
      }
      btn.appendChild(labelSpan);
      btn.addEventListener('click', () => selectProvider(provider));
      loginProviderButtons.appendChild(btn);
    });
  }

  async function openLoginModal({
    reset = true, mode = 'login', provider = null, onSuccess = null, onCancel = null,
    extensionRequestId = null, onRecentLoginRequired = null, existingAccountOnly = false, providers = null,
  } = {}) {
    if (!loginModal || loginModalOpening) return;
    if (document.documentElement.dataset.guestAccess === 'ready') loginModal.removeAttribute('data-guest-landing');
    loginModalOpening = true;
    if (loginModal.classList.contains('hidden')) loginModalReturnFocus = document.activeElement;
    try {
      if (reset) resetLoginModal();
      else hideMessages();

      // resetLoginModal が連携状態を初期化するため、モード確定は reset の後に行う。
      loginModalMode = mode === 'link' ? mode : 'login';
      existingOnly = existingAccountOnly;
      linkProvider = loginModalMode === 'link' ? normalizeLinkProvider(provider) : null;
      modeOnSuccess = isModeAction() && typeof onSuccess === 'function' ? onSuccess : null;
      modeOnCancel = isModeAction() && typeof onCancel === 'function' ? onCancel : null;
      if (isModeAction() && extensionRequestId && linkProvider?.name) {
        extensionLink = { id: extensionRequestId, hash: location.hash, onRecentLoginRequired, started: false };
      }
      clearLinkReturn();
      if (!isModeAction()) saveLinkReturn();

      // Turnstileの要件を検出してスクリプトを先行ロード
      await detectTurnstileRequirement();

      await renderProviderButtons(providers);

      // Turnstileが必要で未解決の場合は先にチャレンジ画面を表示
      turnstileRequiredForModal = Boolean(turnstileEnabled && !isTurnstileResolved());
      if (turnstileRequiredForModal) {
        showTurnstileOnlyScreen();
      } else if (loginModalMode === 'link') {
        enterLinkProvider();
      } else {
        showProviderSelect();
      }

      loginModal.classList.remove('hidden');
      loginModal.setAttribute('aria-hidden', 'false');
      presentGuestHome();
      requestAnimationFrame(() => {
        if (loginModal.classList.contains('hidden') || signupRetry) return;
        (loginModal.querySelector('.login-provider-btn:not(:disabled)') || loginModal.querySelector('.modal-close-btn'))?.focus();
      });
    } finally {
      loginModalOpening = false;
    }
  }

  function closeLoginModal() {
    if (!loginModal) return;
    if (document.documentElement.dataset.guestAccess === 'blocked' && !getCurrentUser?.()) return;
    // ログインを中断したら、デバイスコードの承認も持ち越さない。
    clearPendingDeviceLoginCode();
    const onCancel = modeOnCancel;
    clearLinkReturn();
    resetLoginModal();
    try { onCancel?.(); } catch (_) {}
    loginModal.classList.add('hidden');
    loginModal.setAttribute('aria-hidden', 'true');
    if (loginModalReturnFocus?.isConnected) loginModalReturnFocus.focus();
    loginModalReturnFocus = null;
    if (new URL(window.location.href).searchParams.get('login') === '1') clearLoginQuery();
  }

  openLoginModalImpl = openLoginModal;
  window.closeNyaitterLoginModal = () => {
    if (loginModal?.classList.contains('hidden')) return;
    try { closeLoginModal(); } catch (_) {}
  };
  signupInviteInput?.addEventListener('input', () => {
    signupInviteInput.removeAttribute('aria-invalid');
  });
  let lastUserId = getCurrentUser?.()?.id ?? null;
  document.addEventListener('current-user-change', () => {
    const id = getCurrentUser?.()?.id ?? null;
    if (signupRetry && id !== lastUserId) closeLoginModal();
    lastUserId = id;
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && signupRetry) closeLoginModal();
  });
  loginApprovalWaitCancelBtn?.addEventListener('click', cancelApprovalWait);
  accountRecoveryStartBtn?.addEventListener('click', async () => {
    const waitState = activeApprovalWait;
    if (!waitState || waitState.recovery || accountRecoveryStartBtn.disabled) return;
    accountRecoveryStartBtn.disabled = true;
    accountRecoveryStartBtn.textContent = lt('login.recovery.starting');
    try {
      await startAccountRecoveryForWait(waitState.pendingLogin, waitState);
    } catch (error) {
      accountRecoveryStartBtn.disabled = false;
      accountRecoveryStartBtn.textContent = lt('login.recovery.start');
      if (accountRecoveryWaitStatus) {
        accountRecoveryWaitStatus.textContent = error.message || lt('login.recovery.failed');
        accountRecoveryWaitStatus.classList.remove('hidden');
      }
    }
  });
  loginBackBtn?.addEventListener('click', () => {
    if (loginModalMode === 'link') {
      closeLoginModal();
      return;
    }
    telegramPendingAuth = null;
    if (signupRetry) leaveSignupVerification();
    else showProviderSelect();
  });

  if (loginModal) {
    loginModal.querySelector('.modal-close-btn')?.addEventListener('click', closeLoginModal);
    loginModal.addEventListener('click', (event) => {
      if (event.target === loginModal) closeLoginModal();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !loginModal.classList.contains('hidden') && !loadingOverlay?.classList.contains('hidden')) return;
      if (event.key === 'Escape' && !loginModal.classList.contains('hidden')) closeLoginModal();
    });
  }

  function finishLogin() {
    clearSignupRetry();
    loginPanelGeneration += 1;
    try {
      localStorage.removeItem('nyaitter_session_token');
    } catch (_) {}

    const url = new URL(window.location.href);
    url.searchParams.delete('login');
    const resumeLink = takeLinkReturn();
    if (resumeLink) url.hash = resumeLink;
    const pathname = url.pathname === '/login' ? '/' : url.pathname;
    const destination = `${pathname}${url.search}${url.hash}`;

    if (window.history.replaceState) {
      window.history.replaceState({}, '', destination);
    }

    loginModal?.classList.add('hidden');
    showLoading(false);

    if (typeof window.NyaitterOnLoginSuccess === 'function') {
      window.NyaitterOnLoginSuccess();
    } else {
      window.dispatchEvent(new CustomEvent('nyaitter:login-success'));
    }

    const pendingDeviceCode = readPendingDeviceLoginCode();
    if (pendingDeviceCode) {
      clearPendingDeviceLoginCode();
      void (async () => {
        // コードを入れたときにログインしていた利用者と違う場合は、承認を開かない。
        if (pendingDeviceCode.userId != null) {
          let currentUserId = null;
          try {
            const me = await globalThis.NyaitterClientInstance.auth.getMe();
            currentUserId = me?.user?.id ?? me?.id ?? null;
          } catch (_) {}
          if (Number(currentUserId) !== Number(pendingDeviceCode.userId)) return;
        }
        await openDeviceLoginApprovalForCode(pendingDeviceCode.code);
      })();
    }
  }

  function showLinkCompletionAlert(message) {
    if (typeof globalThis.showAppAlert === 'function') {
      try {
        return globalThis.showAppAlert(message);
      } catch (_) {}
    }
    if (typeof window.alert === 'function') return window.alert(message);
    return undefined;
  }

  function finishModeAction(providerOverride = null, modeOverride = null) {
    const provider = providerOverride || linkProvider;
    const mode = modeOverride || loginModalMode;
    const onSuccess = modeOnSuccess;
    const name = provider?.name || provider?.provider || '';
    const key = String(name || '').toLowerCase();
    const displayName = provider?.displayName || resolveProviderDisplayName(name) || name || lt('login.provider_fallback');

    clearLinkIntent();
    resetLoginModal();
    loginModal?.classList.add('hidden');
    loginModal.setAttribute('aria-hidden', 'true');
    showLoading(false);
    if (loginModalReturnFocus?.isConnected) {
      try { loginModalReturnFocus.focus(); } catch (_) {}
    }
    loginModalReturnFocus = null;

    void showLinkCompletionAlert(lt('login.link_completed', { name: displayName }));
    try {
      onSuccess?.();
    } catch (_) {}
    if (mode === 'link') {
      try {
        window.dispatchEvent(new CustomEvent('nyaitter:link-success', { detail: { provider: key } }));
      } catch (_) {}
    }
  }

  // --- Scratch Flow Handlers ---
  let safeUrlModulePromise = null;
  function loadSafeUrl() {
    if (!safeUrlModulePromise) {
      safeUrlModulePromise = import('./js/modules/safeUrl.js').catch(() => null);
    }
    return safeUrlModulePromise;
  }

  async function requestScratchCode(username) {
    const seq = ++scratchCodeRequestSeq;
    scratchUsername = username;
    hideMessages();
    authStep1?.classList.add('hidden');
    authStep2?.classList.add('hidden');

    if (turnstileEnabled && !isTurnstileResolved()) {
      resetTurnstile();
      showTurnstileInline(authScratchPanel, () => {
        if (seq === scratchCodeRequestSeq) void requestScratchCode(scratchUsername);
      });
      return;
    }

    showLoading(true);
    try {
      let data;
      if (isModeAction()) {
        const initRes = await postAuthJson(modePath('scratch', 'initiate'), { username: scratchUsername });
        if (!initRes.response.ok || initRes.data.error) {
          throw new Error(initRes.data.error || lt('login.code_generate_failed'));
        }
        data = initRes.data;
      } else {
        const initRes = await postAuthJson('/scratch/generate', { username: scratchUsername });
        if (!initRes.response.ok || initRes.data.error) {
          throw new Error(initRes.data.error || lt('login.code_generate_failed'));
        }
        data = initRes.data;
      }

      if (seq !== scratchCodeRequestSeq) return;
      scratchCode = data.code || '';
      scratchSessionToken = data.session_token || '';
      if (verificationCodeElem) verificationCodeElem.textContent = scratchCode;
      const safeUrl = await loadSafeUrl();
      if (profileLink) {
        profileLink.href = data.profileUrl && safeUrl?.isSafeWebUrl(data.profileUrl)
          ? `${data.profileUrl}#comments`
          : `https://scratch.mit.edu/users/${encodeURIComponent(scratchUsername)}/#comments`;
      }
      if (projLink && data.projectUrl && safeUrl?.isSafeWebUrl(data.projectUrl)) {
        projLink.href = data.projectUrl;
      }
      authStep1?.classList.add('hidden');
      authStep2?.classList.remove('hidden');
    } catch (error) {
      if (seq !== scratchCodeRequestSeq) return;
      authStep1?.classList.remove('hidden');
      showError(error.message);
    } finally {
      if (seq === scratchCodeRequestSeq) showLoading(false);
    }
  }

  getCodeBtn?.addEventListener('click', () => {
    const loginInput = usernameInput?.value.trim();
    if (!loginInput) {
      showError(lt('login.scratch_username_required'));
      return;
    }
    void requestScratchCode(loginInput);
  });

  usernameInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      getCodeBtn?.click();
    }
  });

  verificationCodeElem?.addEventListener('click', () => {
    copyTextToClipboard(verificationCodeElem.textContent).then(() => {
      copyMessage?.classList.remove('hidden');
      errorMessage?.classList.add('hidden');
      window.setTimeout(() => copyMessage?.classList.add('hidden'), 2000);
    }).catch(() => showError(lt('login.code_copy_failed')));
  });

  verifyCommentBtn?.addEventListener('click', async () => {
    const generation = loginPanelGeneration;
    const attemptVerify = async () => {
      if (generation !== loginPanelGeneration) return;
      showLoading(true);
      hideMessages();
      try {
        if (isModeAction()) {
          const { response, data } = await postAuthJson(modePath('scratch', 'verify'), {
            username: scratchUsername,
            code: scratchCode,
            session_token: scratchSessionToken,
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
          });
          if (!response.ok || data.error) {
            if (response.status === 403 || data.code === 'turnstile_required') {
              resetTurnstile();
              showTurnstileInline(verifyCommentBtn, attemptVerify);
              return;
            }
            throw new Error(data.error || modeFailedMessage());
          }
          resetTurnstile();
          if (!data.success) throw new Error(modeFailedMessage());
          finishModeAction();
          return;
        }
        const { response, data: verifyData } = await postLoginVerification('scratch', {
            username: scratchUsername,
            code: scratchCode,
            session_token: scratchSessionToken,
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
        });
        if (generation !== loginPanelGeneration) return;
        if (showSignupInvite('scratch', response, verifyData)) return;
        let data = verifyData;
        if (!response.ok || data.error) {
          if (response.status === 403 || data.code === 'turnstile_required') {
            resetTurnstile();
            showTurnstileInline(verifyCommentBtn, attemptVerify);
            return;
          }
          throw new Error(data.error || lt('login.auth_failed'));
        }
        resetTurnstile();
        if (data.approval_required || data.recovery_waiting) data = await completeApprovedLogin(data);
        if (!data.success) throw new Error(lt('login.session_failed'));
        finishLogin();
      } catch (error) {
        if (generation === loginPanelGeneration) showError(error.message);
      } finally {
        if (generation === loginPanelGeneration) showLoading(false);
      }
    };
    await attemptVerify();
  });

  // --- Email Flow Handlers ---
  async function requestEmailCode() {
    const email = loginEmailInput?.value.trim();
    if (!email) {
      showError(lt('login.email.instruction'));
      return;
    }

    showLoading(true);
    hideMessages();
    try {
      currentEmail = email;
      if (isModeAction()) {
        const { response, data } = await postAuthJson(modePath('email', 'initiate'), { email });
        if (!response.ok || data.error) {
          throw new Error(data.error || lt('login.code_send_failed'));
        }
        emailSessionToken = data.session_token || '';
      } else {
        const response = await globalThis.NyaitterClientInstance.auth.initiateEmailResponse(currentEmail);
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.error) {
          throw new Error(data.error || lt('login.code_send_failed'));
        }
        emailSessionToken = data.session_token || '';
      }

      authEmailStep1?.classList.add('hidden');
      authEmailStep2?.classList.remove('hidden');
      window.setTimeout(() => loginEmailCodeInput?.focus(), 0);
    } catch (error) {
      showError(error.message);
    } finally {
      showLoading(false);
    }
  }

  getEmailCodeBtn?.addEventListener('click', requestEmailCode);
  resendEmailCodeBtn?.addEventListener('click', requestEmailCode);

  loginEmailInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      getEmailCodeBtn?.click();
    }
  });

  verifyEmailCodeBtn?.addEventListener('click', async () => {
    const code = loginEmailCodeInput?.value.trim();
    if (!code) {
      showError(lt('login.code_required'));
      return;
    }

    const generation = loginPanelGeneration;
    const attemptVerify = async () => {
      if (generation !== loginPanelGeneration) return;
      showLoading(true);
      hideMessages();
      try {
        if (isModeAction()) {
          const { response, data } = await postAuthJson(modePath('email', 'verify'), {
            email: currentEmail,
            code,
            session_token: emailSessionToken,
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
          });
          if (!response.ok || data.error) {
            if (response.status === 403 || data.code === 'turnstile_required') {
              resetTurnstile();
              showTurnstileInline(verifyEmailCodeBtn, attemptVerify);
              return;
            }
            throw new Error(data.error || modeFailedMessage());
          }
          resetTurnstile();
          if (!data.success) throw new Error(modeFailedMessage());
          finishModeAction();
          return;
        }
        const { response, data: verification } = await postLoginVerification('email', {
            email: currentEmail,
            code,
            session_token: emailSessionToken,
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
        });
        if (generation !== loginPanelGeneration) return;
        if (showSignupInvite('email', response, verification)) return;
        let data = verification;
        if (!response.ok || data.error) {
          if (response.status === 403 || data.code === 'turnstile_required') {
            resetTurnstile();
            showTurnstileInline(verifyEmailCodeBtn, attemptVerify);
            return;
          }
          if (data.code === 'username_required') {
            if (existingOnly) throw new Error(lt('login.auth_failed'));
            hideMessages();
            if (loginTitle) loginTitle.textContent = lt('login.title.username');
            authEmailStep2?.classList.add('hidden');
            authEmailStep3?.classList.remove('hidden');
            hideTurnstile();
            window.setTimeout(() => loginEmailNameInput?.focus(), 0);
            return;
          }
          throw new Error(data.error || lt('login.auth_failed'));
        }
        resetTurnstile();
        if (data.approval_required || data.recovery_waiting) data = await completeApprovedLogin(data);
        if (!data.success) throw new Error(lt('login.session_failed'));
        finishLogin();
      } catch (error) {
        if (generation === loginPanelGeneration) showError(error.message);
      } finally {
        if (generation === loginPanelGeneration) showLoading(false);
      }
    };
    await attemptVerify();
  });

  async function submitEmailSignup() {
    const code = loginEmailCodeInput?.value.trim();
    const name = loginEmailNameInput?.value.trim();
    if (!name) {
      showError(lt('login.username_required'));
      loginEmailNameInput?.focus();
      return;
    }

    const generation = loginPanelGeneration;
    const attemptSignup = async () => {
      if (generation !== loginPanelGeneration) return;
      showLoading(true);
      hideMessages();
      try {
        const { response, data: verification } = await postLoginVerification('email', {
            email: currentEmail,
            code,
            name,
            session_token: emailSessionToken,
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
        });
        if (generation !== loginPanelGeneration) return;
        if (showSignupInvite('email', response, verification, { name })) return;
        let data = verification;
        if (!response.ok || data.error) {
          if (response.status === 403 || data.code === 'turnstile_required') {
            resetTurnstile();
            showTurnstileInline(submitEmailSignupBtn, attemptSignup);
            return;
          }
          throw new Error(data.error || lt('login.register_failed'));
        }
        if (data.approval_required || data.recovery_waiting) data = await completeApprovedLogin(data);
        if (!data.success) throw new Error(lt('login.session_failed'));
        finishLogin();
      } catch (error) {
        if (generation === loginPanelGeneration) showError(error.message);
      } finally {
        if (generation === loginPanelGeneration) showLoading(false);
      }
    };
    await attemptSignup();
  }

  submitEmailSignupBtn?.addEventListener('click', submitEmailSignup);

  loginEmailCodeInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      verifyEmailCodeBtn?.click();
    }
  });

  loginEmailNameInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submitEmailSignup();
    }
  });

  // --- WhatsApp Flow Handlers ---
  async function requestWhatsappCode() {
    const phone = loginWhatsappPhoneInput?.value.trim();
    if (!phone) {
      showError(lt('login.whatsapp.phone_required'));
      return;
    }

    showLoading(true);
    hideMessages();
    try {
      currentWhatsappPhone = phone;
      const path = isModeAction() ? modePath('whatsapp', 'initiate') : '/whatsapp/initiate';
      const { response, data } = await postAuthJson(path, {
        phone,
        turnstile_token: turnstileEnabled ? turnstileToken : undefined,
      });
      if (!response.ok || data.error) {
        if (response.status === 403 || data.code === 'turnstile_required') {
          resetTurnstile();
          showTurnstileInline(getWhatsappCodeBtn, requestWhatsappCode);
          return;
        }
        throw new Error(data.error || lt('login.code_send_failed'));
      }
      whatsappSessionToken = data.session_token || '';
      resetTurnstile();

      authWhatsappStep1?.classList.add('hidden');
      authWhatsappStep2?.classList.remove('hidden');
      window.setTimeout(() => loginWhatsappCodeInput?.focus(), 0);
    } catch (error) {
      showError(error.message);
    } finally {
      showLoading(false);
    }
  }

  getWhatsappCodeBtn?.addEventListener('click', requestWhatsappCode);
  resendWhatsappCodeBtn?.addEventListener('click', requestWhatsappCode);

  loginWhatsappPhoneInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      getWhatsappCodeBtn?.click();
    }
  });

  verifyWhatsappCodeBtn?.addEventListener('click', async () => {
    const code = loginWhatsappCodeInput?.value.trim();
    if (!code) {
      showError(lt('login.code_required'));
      return;
    }

    const generation = loginPanelGeneration;
    const attemptVerify = async () => {
      if (generation !== loginPanelGeneration) return;
      showLoading(true);
      hideMessages();
      try {
        if (isModeAction()) {
          const { response, data } = await postAuthJson(modePath('whatsapp', 'verify'), {
            phone: currentWhatsappPhone,
            code,
            session_token: whatsappSessionToken,
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
          });
          if (!response.ok || data.error) {
            if (response.status === 403 || data.code === 'turnstile_required') {
              resetTurnstile();
              showTurnstileInline(verifyWhatsappCodeBtn, attemptVerify);
              return;
            }
            throw new Error(data.error || modeFailedMessage());
          }
          resetTurnstile();
          if (!data.success) throw new Error(modeFailedMessage());
          finishModeAction();
          return;
        }
        const { response, data } = await postLoginVerification('whatsapp', {
          phone: currentWhatsappPhone,
          code,
          session_token: whatsappSessionToken,
          turnstile_token: turnstileEnabled ? turnstileToken : undefined,
        });
        if (generation !== loginPanelGeneration) return;
        if (showSignupInvite('whatsapp', response, data)) return;
        let result = data;
        if (!response.ok || data.error) {
          if (response.status === 403 || data.code === 'turnstile_required') {
            resetTurnstile();
            showTurnstileInline(verifyWhatsappCodeBtn, attemptVerify);
            return;
          }
          if (data.code === 'username_required') {
            if (existingOnly) throw new Error(lt('login.auth_failed'));
            hideMessages();
            if (loginTitle) loginTitle.textContent = lt('login.title.username');
            authWhatsappStep2?.classList.add('hidden');
            authWhatsappStep3?.classList.remove('hidden');
            hideTurnstile();
            window.setTimeout(() => loginWhatsappNameInput?.focus(), 0);
            return;
          }
          throw new Error(data.error || lt('login.auth_failed'));
        }
        resetTurnstile();
        if (result.approval_required || result.recovery_waiting) result = await completeApprovedLogin(result);
        if (!result.success) throw new Error(lt('login.session_failed'));
        finishLogin();
      } catch (error) {
        if (generation === loginPanelGeneration) showError(error.message);
      } finally {
        if (generation === loginPanelGeneration) showLoading(false);
      }
    };
    await attemptVerify();
  });

  async function submitWhatsappSignup() {
    const code = loginWhatsappCodeInput?.value.trim();
    const name = loginWhatsappNameInput?.value.trim();
    if (!name) {
      showError(lt('login.username_required'));
      loginWhatsappNameInput?.focus();
      return;
    }

    const generation = loginPanelGeneration;
    const attemptSignup = async () => {
      if (generation !== loginPanelGeneration) return;
      showLoading(true);
      hideMessages();
      try {
        const { response, data } = await postLoginVerification('whatsapp', {
          phone: currentWhatsappPhone,
          code,
          session_token: whatsappSessionToken,
          name,
          turnstile_token: turnstileEnabled ? turnstileToken : undefined,
        });
        if (generation !== loginPanelGeneration) return;
        if (showSignupInvite('whatsapp', response, data, { name })) return;
        let result = data;
        if (!response.ok || data.error) {
          if (response.status === 403 || data.code === 'turnstile_required') {
            resetTurnstile();
            showTurnstileInline(submitWhatsappSignupBtn, attemptSignup);
            return;
          }
          throw new Error(data.error || lt('login.register_failed'));
        }
        if (result.approval_required || result.recovery_waiting) result = await completeApprovedLogin(result);
        if (!result.success) throw new Error(lt('login.session_failed'));
        finishLogin();
      } catch (error) {
        if (generation === loginPanelGeneration) showError(error.message);
      } finally {
        if (generation === loginPanelGeneration) showLoading(false);
      }
    };
    await attemptSignup();
  }

  submitWhatsappSignupBtn?.addEventListener('click', submitWhatsappSignup);

  loginWhatsappCodeInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      verifyWhatsappCodeBtn?.click();
    }
  });

  loginWhatsappNameInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submitWhatsappSignup();
    }
  });

  // --- Atten Flow Handlers ---
  async function requestAttenCode() {
    const attenId = loginAttenIdInput?.value.trim();
    if (!attenId) {
      showError(lt('login.atten.id_required'));
      return;
    }

    showLoading(true);
    hideMessages();
    try {
      currentAttenId = attenId;
      const path = isModeAction() ? modePath('atten', 'initiate') : '/atten/initiate';
      const { response, data } = await postAuthJson(path, {
        attenId,
        turnstile_token: turnstileEnabled ? turnstileToken : undefined,
      });
      if (!response.ok || data.error) {
        if (response.status === 403 || data.code === 'turnstile_required') {
          resetTurnstile();
          showTurnstileInline(getAttenCodeBtn, requestAttenCode);
          return;
        }
        throw new Error(data.error || lt('login.code_send_failed'));
      }
      attenSessionToken = data.session_token || '';
      resetTurnstile();

      authAttenStep1?.classList.add('hidden');
      authAttenStep2?.classList.remove('hidden');
      window.setTimeout(() => loginAttenCodeInput?.focus(), 0);
    } catch (error) {
      showError(error.message);
    } finally {
      showLoading(false);
    }
  }

  getAttenCodeBtn?.addEventListener('click', requestAttenCode);
  resendAttenCodeBtn?.addEventListener('click', requestAttenCode);

  loginAttenIdInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      getAttenCodeBtn?.click();
    }
  });

  verifyAttenCodeBtn?.addEventListener('click', async () => {
    const code = loginAttenCodeInput?.value.trim();
    if (!code) {
      showError(lt('login.code_required'));
      return;
    }

    const generation = loginPanelGeneration;
    const attemptVerify = async () => {
      if (generation !== loginPanelGeneration) return;
      showLoading(true);
      hideMessages();
      try {
        if (isModeAction()) {
          const { response, data } = await postAuthJson(modePath('atten', 'verify'), {
            attenId: currentAttenId,
            code,
            session_token: attenSessionToken,
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
          });
          if (!response.ok || data.error) {
            if (response.status === 403 || data.code === 'turnstile_required') {
              resetTurnstile();
              showTurnstileInline(verifyAttenCodeBtn, attemptVerify);
              return;
            }
            throw new Error(data.error || modeFailedMessage());
          }
          resetTurnstile();
          if (!data.success) throw new Error(modeFailedMessage());
          finishModeAction();
          return;
        }
        const { response, data } = await postLoginVerification('atten', {
          attenId: currentAttenId,
          code,
          session_token: attenSessionToken,
          turnstile_token: turnstileEnabled ? turnstileToken : undefined,
        });
        if (generation !== loginPanelGeneration) return;
        if (showSignupInvite('atten', response, data)) return;
        let result = data;
        if (!response.ok || data.error) {
          if (response.status === 403 || data.code === 'turnstile_required') {
            resetTurnstile();
            showTurnstileInline(verifyAttenCodeBtn, attemptVerify);
            return;
          }
          if (data.code === 'username_required') {
            if (existingOnly) throw new Error(lt('login.auth_failed'));
            hideMessages();
            if (loginTitle) loginTitle.textContent = lt('login.title.username');
            authAttenStep2?.classList.add('hidden');
            authAttenStep3?.classList.remove('hidden');
            hideTurnstile();
            if (data.error) showError(data.error);
            window.setTimeout(() => loginAttenNameInput?.focus(), 0);
            return;
          }
          throw new Error(data.error || lt('login.auth_failed'));
        }
        resetTurnstile();
        if (result.approval_required || result.recovery_waiting) result = await completeApprovedLogin(result);
        if (!result.success) throw new Error(lt('login.session_failed'));
        finishLogin();
      } catch (error) {
        if (generation === loginPanelGeneration) showError(error.message);
      } finally {
        if (generation === loginPanelGeneration) showLoading(false);
      }
    };
    await attemptVerify();
  });

  async function submitAttenSignup() {
    const code = loginAttenCodeInput?.value.trim();
    const name = loginAttenNameInput?.value.trim();
    if (!name) {
      showError(lt('login.username_required'));
      loginAttenNameInput?.focus();
      return;
    }

    const generation = loginPanelGeneration;
    const attemptSignup = async () => {
      if (generation !== loginPanelGeneration) return;
      showLoading(true);
      hideMessages();
      try {
        const { response, data } = await postLoginVerification('atten', {
          attenId: currentAttenId,
          code,
          session_token: attenSessionToken,
          name,
          turnstile_token: turnstileEnabled ? turnstileToken : undefined,
        });
        if (generation !== loginPanelGeneration) return;
        if (showSignupInvite('atten', response, data, { name })) return;
        let result = data;
        if (!response.ok || data.error) {
          if (response.status === 403 || data.code === 'turnstile_required') {
            resetTurnstile();
            showTurnstileInline(submitAttenSignupBtn, attemptSignup);
            return;
          }
          throw new Error(data.error || lt('login.register_failed'));
        }
        if (result.approval_required || result.recovery_waiting) result = await completeApprovedLogin(result);
        if (!result.success) throw new Error(lt('login.session_failed'));
        finishLogin();
      } catch (error) {
        if (generation === loginPanelGeneration) showError(error.message);
      } finally {
        if (generation === loginPanelGeneration) showLoading(false);
      }
    };
    await attemptSignup();
  }

  submitAttenSignupBtn?.addEventListener('click', submitAttenSignup);

  loginAttenCodeInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      verifyAttenCodeBtn?.click();
    }
  });

  loginAttenNameInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submitAttenSignup();
    }
  });

  // --- Telegram Flow Handlers ---
  function mountTelegramWidget(provider) {
    if (!authTelegramWidget) return;
    authTelegramWidget.replaceChildren();
    const botUsername = String(provider?.botUsername || findProvider('telegram')?.botUsername || '').trim();
    if (!botUsername) {
      showError(lt('login.telegram.widget_failed'));
      return;
    }
    const generation = loginPanelGeneration;
    window.onTelegramAuth = (user) => {
      if (generation === loginPanelGeneration) void handleTelegramAuth(user);
    };
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.setAttribute('data-telegram-login', botUsername);
    script.setAttribute('data-size', 'large');
    script.setAttribute('data-userpic', 'false');
    script.setAttribute('data-onauth', 'onTelegramAuth(user)');
    script.onerror = () => showError(lt('login.telegram.widget_failed'));
    authTelegramWidget.appendChild(script);
  }

  async function completeTelegramVerify(response, data, retry) {
    if (!response.ok || data.error) {
      if (response.status === 403 || data.code === 'turnstile_required') {
        resetTurnstile();
        showTurnstileInline(submitTelegramNameBtn || authTelegramPanel || loginBackBtn, retry);
        return;
      }
      if (data.code === 'username_required') {
        if (existingOnly) throw new Error(lt('login.auth_failed'));
        hideMessages();
        if (loginTitle) loginTitle.textContent = lt('login.title.username');
        authTelegramStep1?.classList.add('hidden');
        authTelegramStep2?.classList.remove('hidden');
        telegramNameFields?.classList.remove('hidden');
        hideTurnstile();
        window.setTimeout(() => loginTelegramNameInput?.focus(), 0);
        return;
      }
      throw new Error(data.error || lt('login.auth_failed'));
    }
    resetTurnstile();
    let result = data;
    if (result.approval_required || result.recovery_waiting) result = await completeApprovedLogin(result);
    if (!result.success) throw new Error(lt('login.session_failed'));
    finishLogin();
  }

  async function handleTelegramAuth(user, name) {
    if (!user || typeof user !== 'object') return;
    const generation = loginPanelGeneration;
    telegramPendingAuth = user;
    const credential = Object.fromEntries(
      ['id', 'first_name', 'last_name', 'username', 'photo_url', 'auth_date', 'hash'].map((key) => [key, user[key]]),
    );
    showLoading(true);
    hideMessages();
    try {
      if (isModeAction()) {
        const { response, data } = await postAuthJson(modePath('telegram', 'verify'), credential);
        if (!response.ok || data.error) {
          throw new Error(data.error || modeFailedMessage());
        }
        if (!data.success) throw new Error(modeFailedMessage());
        finishModeAction();
        return;
      }
      const { response, data } = await postLoginVerification('telegram', {
        ...credential,
        name,
        turnstile_token: turnstileEnabled ? turnstileToken : undefined,
      });
      if (generation !== loginPanelGeneration) return;
      if (inviteErrorMessage(response, data)) {
        telegramPendingAuth = null;
        showSignupInvite('telegram', response, data, { name });
        return;
      }
      await completeTelegramVerify(response, data, () => {
        if (telegramPendingAuth === user) void handleTelegramAuth(user, name);
      });
    } catch (error) {
      if (generation === loginPanelGeneration) showError(error.message);
    } finally {
      if (generation === loginPanelGeneration) showLoading(false);
    }
  }

  submitTelegramNameBtn?.addEventListener('click', () => {
    const needsName = !telegramNameFields?.classList.contains('hidden');
    const name = needsName ? loginTelegramNameInput?.value.trim() : undefined;
    if (needsName && !name) {
      showError(lt('login.username_required'));
      loginTelegramNameInput?.focus();
      return;
    }
    if (!telegramPendingAuth) {
      showError(lt('login.auth_failed'));
      return;
    }
    void handleTelegramAuth(telegramPendingAuth, name);
  });

  loginTelegramNameInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submitTelegramNameBtn?.click();
    }
  });

  // --- Device Flow Handlers ---
  function stopDeviceLoginPolling() {
    devicePollGeneration += 1;
  }

  let qrModulePromise = null;
  function loadQrModule() {
    if (!qrModulePromise) {
      qrModulePromise = import('./js/modules/qrcode.js').catch(() => null);
    }
    return qrModulePromise;
  }

  async function startDeviceLogin() {
    stopDeviceLoginPolling();
    const generation = devicePollGeneration;
    if (authDeviceCode) authDeviceCode.textContent = '';
    if (authDeviceStatus) authDeviceStatus.textContent = '';
    showLoading(true);
    hideMessages();

    let pollToken = '';
    let requestId = '';
    let expiresAt = 0;
    try {
      const { response, data } = await postAuthJson('/device/requests', {});
      if (!response.ok || data.error || !data.code) {
        throw new Error(data.error || lt('login.device.start_failed'));
      }
      if (generation !== devicePollGeneration) return;
      pollToken = String(data.poll_token || '');
      requestId = String(data.request_id || '');
      expiresAt = new Date(data.expires_at || 0).getTime();
      if (authDeviceCode) authDeviceCode.textContent = data.code;
      const qrModule = await loadQrModule();
      if (generation !== devicePollGeneration) return;
      if (qrModule && authDeviceQr && data.verification_url) {
        try {
          qrModule.drawQrCode(authDeviceQr, String(data.verification_url));
        } catch (_) {}
      }
      if (authDeviceStatus) authDeviceStatus.textContent = lt('login.approval.waiting');
    } catch (error) {
      if (generation === devicePollGeneration) {
        showError(error.message || lt('login.device.start_failed'));
      }
      showLoading(false);
      return;
    }
    showLoading(false);

    try {
      while (generation === devicePollGeneration) {
        await wait(2500);
        if (generation !== devicePollGeneration) return;
        if (expiresAt && Date.now() >= expiresAt) {
          throw new Error(lt('login.approval_expired'));
        }
        const { response, data } = await postAuthJson(
          `/device/requests/${encodeURIComponent(requestId)}/poll`,
          { poll_token: pollToken },
        );
        if (generation !== devicePollGeneration) return;
        if (response.status === 202 && data.pending) continue;
        if (response.status === 429) {
          await wait(15000);
          continue;
        }
        if (!response.ok || data.error) {
          throw new Error(data.error || lt('login.device.failed'));
        }
        if (!data.success) continue;
        stopDeviceLoginPolling();
        finishLogin();
        return;
      }
    } catch (error) {
      if (generation === devicePollGeneration) {
        showError(error.message || lt('login.device.failed'));
      }
    }
  }

  authDeviceCode?.addEventListener('click', () => {
    if (!authDeviceCode.textContent) return;
    copyTextToClipboard(authDeviceCode.textContent).then(() => {
      copyMessage?.classList.remove('hidden');
      errorMessage?.classList.add('hidden');
      window.setTimeout(() => copyMessage?.classList.add('hidden'), 2000);
    }).catch(() => showError(lt('login.code_copy_failed')));
  });

  // --- Device Login URL Handling ---
  const DEVICE_LOGIN_CODE_KEY = 'nyaitter_device_login_code';

  // 保存されたデバイスコードと、コードを入れたときの利用者を読む。
  // 旧形式（コードだけの文字列）も読める。
  function readPendingDeviceLoginCode() {
    let raw = null;
    try {
      raw = sessionStorage.getItem(DEVICE_LOGIN_CODE_KEY);
    } catch (_) {}
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.code === 'string') {
        return { code: parsed.code, userId: parsed.userId ?? null };
      }
    } catch (_) {}
    return { code: raw, userId: null };
  }

  function storePendingDeviceLoginCode(code, userId) {
    try {
      sessionStorage.setItem(
        DEVICE_LOGIN_CODE_KEY,
        JSON.stringify({ code, userId: userId ?? null }),
      );
    } catch (_) {}
  }

  function clearPendingDeviceLoginCode() {
    try {
      sessionStorage.removeItem(DEVICE_LOGIN_CODE_KEY);
    } catch (_) {}
  }

  async function openDeviceLoginApprovalForCode(code) {
    const authModule = await import('./js/modules/auth.js').catch(() => null);
    if (!authModule) return;
    showLoading(true);
    try {
      const request = await authModule.lookupDeviceLoginRequest(code);
      await authModule.openDeviceLoginApprovalModal(request);
    } catch (error) {
      await showLinkCompletionAlert(error?.message || lt('settings.device_login.not_found'));
    } finally {
      showLoading(false);
    }
  }

  async function processDeviceLoginCode(code) {
    let me = null;
    try {
      me = await globalThis.NyaitterClientInstance.auth.getMe();
    } catch (_) {
      me = null;
    }
    const user = me?.user || me;
    if (user?.id != null) {
      await openDeviceLoginApprovalForCode(code);
      return;
    }
    storePendingDeviceLoginCode(code, user?.id ?? null);
    await openLoginModal({ existingAccountOnly: true });
  }

  // --- Passkey Flow Handlers ---
  function base64urlToUint8Array(base64url) {
    let base64 = String(base64url || '').replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4 !== 0) {
      base64 += '=';
    }
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function bufferToBase64url(buffer) {
    if (!buffer) return null;
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  }

  function getEffectiveRpId(serverRpId) {
    const host = window.location.hostname;
    if (!host) return undefined;
    // IPアドレス直アクセスの場合は WebAuthn 仕様上 rpId を渡さない
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(':')) {
      return undefined;
    }
    if (serverRpId && serverRpId !== 'localhost' && (host === serverRpId || host.endsWith('.' + serverRpId))) {
      return serverRpId;
    }
    return host;
  }

  passkeySigninBtn?.addEventListener('click', async () => {
    if (!window.PublicKeyCredential) {
      showError(lt('login.passkey_unsupported'));
      return;
    }

    const attemptPasskey = async () => {
      showLoading(true);
      hideMessages();
      try {
        if (loginModalMode === 'link') {
          // Step 1: サーバーからチャレンジを取得
          const initRes = await postAuthJson('/link/passkey/initiate', {
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
          });
          const initData = initRes.data || {};
          if (!initRes.response.ok || initData.error) {
            if (initRes.response.status === 403 || initData.code === 'turnstile_required') {
              resetTurnstile();
              showTurnstileInline(passkeySigninBtn, attemptPasskey);
              return;
            }
            throw new Error(initData.error || lt('login.passkey_link_start_failed'));
          }

          // 連携先アカウントの表示名（user.id は常駐キーの識別子に使われるだけで認証には影響しない）
          let userName = 'Nyaitter';
          let userId = 'nyaitter-user';
          try {
            const me = await globalThis.NyaitterClientInstance.auth.getMe();
            const user = me?.user || me || {};
            if (user.name) userName = String(user.name);
            if (user.id != null) userId = String(user.id);
            else if (user.nyaitter_id != null) userId = String(user.nyaitter_id);
          } catch (_) {}

          // Step 2: WebAuthn API で新しいパスキーを作成
          const challengeBytes = base64urlToUint8Array(initData.challenge);
          const rpId = getEffectiveRpId(initData.rpId);
          showLoading(false); // ブラウザのパスキーダイアログを表示する前にローディングを非表示に

          let credential;
          try {
            credential = await navigator.credentials.create({
              publicKey: {
                challenge: challengeBytes,
                rp: { name: initData.rpName || 'Nyaitter', ...(rpId ? { id: rpId } : {}) },
                user: {
                  id: new TextEncoder().encode(userId),
                  name: userName,
                  displayName: userName,
                },
                pubKeyCredParams: [
                  { type: 'public-key', alg: -7 },
                  { type: 'public-key', alg: -257 },
                ],
                timeout: initData.timeout || 60000,
                authenticatorSelection: {
                  userVerification: initData.userVerification || 'preferred',
                  residentKey: 'preferred',
                },
                attestation: 'none',
                extensions: { credProps: true },
              },
            });
          } catch (webAuthnError) {
            if (webAuthnError.name === 'NotAllowedError') {
              throw new Error(lt('login.passkey_create_cancelled'));
            }
            throw new Error(lt('login.passkey_create_failed', { message: webAuthnError.message }));
          }

          if (!credential) {
            throw new Error(lt('login.passkey_create_cancelled'));
          }

          showLoading(true);

          // Step 3: credential をサーバーに送信して連携
          const verifyRes = await postAuthJson('/link/passkey/verify', {
            credentialId: credential.id,
            rawId: bufferToBase64url(credential.rawId),
            response: {
              clientDataJSON: bufferToBase64url(credential.response.clientDataJSON),
              attestationObject: bufferToBase64url(credential.response.attestationObject),
            },
            type: credential.type,
            name: userName,
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
          });
          if (!verifyRes.response.ok || verifyRes.data.error) {
            if (verifyRes.response.status === 403 || verifyRes.data.code === 'turnstile_required') {
              resetTurnstile();
              showTurnstileInline(passkeySigninBtn, attemptPasskey);
              return;
            }
            throw new Error(verifyRes.data.error || lt('login.passkey_link_failed'));
          }
          resetTurnstile();
          if (!verifyRes.data.success) throw new Error(lt('login.passkey_link_failed'));
          finishModeAction();
          return;
        }

        // Step 1: サーバーからチャレンジを取得
        const initiateResponse = await globalThis.NyaitterClientInstance.auth.initiatePasskeyResponse({
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
        });
        const initiateData = await initiateResponse.json().catch(() => ({}));
        if (!initiateResponse.ok || initiateData.error) {
          if (initiateResponse.status === 403 || initiateData.code === 'turnstile_required') {
            resetTurnstile();
            showTurnstileInline(passkeySigninBtn, attemptPasskey);
            return;
          }
          throw new Error(initiateData.error || lt('login.passkey_auth_start_failed'));
        }

        // Step 2: WebAuthn API でパスキーウィンドウを表示して認証
        const challengeBytes = base64urlToUint8Array(initiateData.challenge);
        showLoading(false); // ブラウザのパスキーダイアログを表示する前にローディングを非表示に

        const rpId = getEffectiveRpId(initiateData.rpId);

        let credential;
        try {
          credential = await navigator.credentials.get({
            publicKey: {
              challenge: challengeBytes,
              ...(rpId ? { rpId } : {}),
              timeout: initiateData.timeout || 60000,
              userVerification: initiateData.userVerification || 'preferred',
            },
          });
        } catch (webAuthnError) {
          if (webAuthnError.name === 'NotAllowedError') {
            throw new Error(lt('login.passkey_auth_cancelled'));
          }
          throw new Error(lt('login.passkey_auth_failed_msg', { message: webAuthnError.message }));
        }

        if (!credential) {
          throw new Error(lt('login.passkey_auth_cancelled'));
        }

        showLoading(true);

        // Step 3: credential をサーバーに送信して検証
        const verifyPayload = {
          credentialId: credential.id,
          rawId: bufferToBase64url(credential.rawId),
          response: {
            clientDataJSON: bufferToBase64url(credential.response.clientDataJSON),
            authenticatorData: bufferToBase64url(credential.response.authenticatorData),
            signature: bufferToBase64url(credential.response.signature),
            userHandle: credential.response.userHandle ? bufferToBase64url(credential.response.userHandle) : null,
          },
          type: credential.type,
        };

        const verifyResponse = await globalThis.NyaitterClientInstance.auth.verifyPasskeyResponse(verifyPayload);
        let data = await verifyResponse.json().catch(() => ({}));
        if (!verifyResponse.ok || data.error) {
          if (verifyResponse.status === 403 || data.code === 'turnstile_required') {
            resetTurnstile();
            showTurnstileInline(passkeySigninBtn, attemptPasskey);
            return;
          }
          throw new Error(data.error || lt('login.passkey_auth_failed'));
        }
        if (data.approval_required || data.recovery_waiting) data = await completeApprovedLogin(data);
        if (!data.success) throw new Error(lt('login.session_failed'));
        finishLogin();
      } catch (error) {
        showError(error.message);
      } finally {
        showLoading(false);
      }
    };
    await attemptPasskey();
  });

  // --- NyaitterAuth Flow Handlers ---
  nyaitterSigninBtn?.addEventListener('click', async () => {
    const serverUrl = (loginNyaitterServerInput?.value || '').trim();
    if (!serverUrl) {
      showError(lt('login.server_url_required'));
      return;
    }

    const generation = loginPanelGeneration;
    const attemptNyaitter = async () => {
      if (generation !== loginPanelGeneration) return;
      showLoading(true);
      hideMessages();
      try {
        if (loginModalMode === 'link') {
          const { response, data } = await postAuthJson('/link/nyaitter/initiate', {
            serverUrl,
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
          });
          if (!response.ok || data.error || !data.auth_url) {
            if (response.status === 403 || data.code === 'turnstile_required') {
              resetTurnstile();
              showTurnstileInline(nyaitterSigninBtn, attemptNyaitter);
              return;
            }
            throw new Error(data.error || lt('login.nyaitterauth_link_start_failed'));
          }
          // リダイレクトを跨いで連携意図を復元できるよう sessionStorage に保持する。
          writeLinkIntent({
            provider: 'nyaitter',
            serverUrl: data.server_url || serverUrl,
            displayName: resolveProviderDisplayName('nyaitter'),
          });
          const safeAuthUrl = getSafeAuthUrl(data.auth_url);
          if (!safeAuthUrl) throw new Error(lt('login.nyaitterauth_link_start_failed'));
          window.location.href = safeAuthUrl;
          return;
        }

        const initiateRes = await globalThis.NyaitterClientInstance.auth.initiateNyaitterResponse({
            serverUrl,
            turnstile_token: turnstileEnabled ? turnstileToken : undefined,
        });
        const initiateData = await initiateRes.json().catch(() => ({}));
        if (generation !== loginPanelGeneration) return;
        if (!initiateRes.ok || initiateData.error || !initiateData.auth_url) {
          if (initiateRes.status === 403 || initiateData.code === 'turnstile_required') {
            resetTurnstile();
            showTurnstileInline(nyaitterSigninBtn, attemptNyaitter);
            return;
          }
          throw new Error(initiateData.error || lt('login.nyaitterauth_auth_start_failed'));
        }

        // Redirect to authorization URL
        const safeAuthUrl = getSafeAuthUrl(initiateData.auth_url);
        if (!safeAuthUrl) throw new Error(lt('login.nyaitterauth_auth_start_failed'));
        saveGuestReturn();
        saveExistingLoginRedirect('nyaitter', initiateData.server_url);
        window.location.href = safeAuthUrl;
      } catch (error) {
        showError(error.message);
        showLoading(false);
      }
    };
    await attemptNyaitter();
  });

  // Handle OAuth redirect callbacks.
  function clearOAuthCallbackQuery() {
    const url = new URL(window.location.href);
    ['oauth', 'code', 'state', 'error', 'error_description', 'error_uri', 'session_state', 'token', 'provider', 'server_url'].forEach((key) => {
      url.searchParams.delete(key);
    });
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
  }

  async function promptOAuthUsername() {
    document.documentElement.dataset.loginPrompt = 'username';
    try {
      const { showAppPrompt } = await import('./js/utils/appFeedback.js');
      return await showAppPrompt(lt('login.username_prompt'), '');
    } finally {
      delete document.documentElement.dataset.loginPrompt;
    }
  }

  signupRetryPanel?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const retry = signupRetry;
    if (!retry || signupRetryBtn.disabled) return;

    const inviteCode = signupInviteInput?.value.trim();
    if (!inviteCode) {
      showError(lt('login.invite.required'));
      signupInviteInput?.focus();
      return;
    }
    const name = retry.needsName ? signupRetryNameInput?.value.trim() : undefined;
    if (retry.needsName && !name) {
      showError(lt('login.username_required'));
      signupRetryNameInput?.focus();
      return;
    }

    const generation = loginPanelGeneration;
    signupRetryBtn.disabled = true;
    showLoading(true);
    hideMessages();
    try {
      const { response, data } = await postAuthJson(`/${encodeURIComponent(retry.provider)}/verify`, {
        signup_pending_token: retry.pendingToken,
        invite_code: inviteCode,
        name,
      });
      if (signupRetry !== retry) return;

      const message = inviteErrorMessage(response, data);
      const needsName = response.status === 400 && data.code === 'username_required';
      if (message || needsName) {
        const pendingToken = signupPendingToken(data);
        if (!pendingToken) {
          restartSignupVerification();
          return;
        }
        retry.pendingToken = pendingToken;
        retry.needsName = needsName || data.signup_name_required === true;
        signupRetryNameFields?.classList.toggle('hidden', !retry.needsName);
        showError(message || lt('login.username_required'));
        if (message) {
          signupInviteInput?.setAttribute('aria-invalid', 'true');
          signupInviteInput?.focus();
          signupInviteInput?.select();
        } else {
          signupRetryNameInput?.focus();
        }
        return;
      }
      if ([400, 401, 410].includes(response.status) || data.code === 'signup_pending_invalid' || data.code === 'turnstile_required') {
        restartSignupVerification();
        return;
      }
      if (!response.ok || data.error) throw new Error(data.error || lt('login.auth_failed'));

      if (!data.success && !data.approval_required && !data.recovery_waiting) throw new Error(lt('login.session_failed'));
      clearSignupRetry();
      let result = data;
      if (result.approval_required || result.recovery_waiting) result = await completeApprovedLogin(result);
      if (!result.success) throw new Error(lt('login.session_failed'));
      if (retry.redirect) window.location.hash = takeGuestReturn();
      finishLogin();
    } catch (error) {
      if (signupRetry === retry) showError(error.message || lt('login.process_failed'));
      else if (loginPanelGeneration === generation && !loginModal.classList.contains('hidden')) {
        leaveSignupVerification();
        showError(error.message || lt('login.process_failed'));
      }
    } finally {
      if (signupRetry === retry) {
        signupRetryBtn.disabled = false;
        showLoading(false);
      }
    }
  });

  async function showCallbackSignupInvite(provider, response, data, existingAccountOnly, name) {
    if (existingAccountOnly) throw new Error(lt('login.auth_failed'));
    await openLoginModal();
    showSignupInvite(provider, response, data, { redirect: true, name });
  }

  async function processOAuthCallback(fullUrl, provider) {
    const code = fullUrl.searchParams.get('code') || '';
    const state = fullUrl.searchParams.get('state') || '';
    const oauthError = fullUrl.searchParams.get('error');
    const linkIntent = readLinkIntent();
    const isLink = Boolean(linkIntent && String(linkIntent.provider || '').toLowerCase() === provider);
    const existingAccountOnly = takeExistingLoginRedirect(provider, isLink ? '' : state);
    clearOAuthCallbackQuery();

    if (!code || oauthError) {
      const message = oauthError
        ? lt('login.auth_cancelled_or_error')
        : lt('login.auth_code_missing');
      if (isLink) clearLinkIntent();
      showLoading(false);
      await openLoginModal({ existingAccountOnly });
      showError(message);
      return true;
    }

    showLoading(true);
    try {
      if (isLink) {
        const { response, data } = await postAuthJson(`/link/${encodeURIComponent(provider)}/verify`, { code, state, purpose: provider === 'github' ? linkIntent.linkPurpose : undefined });
        if (!response.ok || data.error) {
          throw new Error(data.error || modeFailedMessage());
        }
        if (!data.success) throw new Error(modeFailedMessage());
        const githubReturn = ['#settings/login', '#settings/apps'].includes(linkIntent.githubReturn) ? linkIntent.githubReturn : '#';
        window.location.hash = provider === 'github' ? githubReturn : '#';
        finishModeAction({
          name: provider,
          displayName: linkIntent.displayName || resolveProviderDisplayName(provider),
        }, 'link');
        return true;
      }

      const generation = loginPanelGeneration;
      const { response, data } = await postLoginVerification(provider, { code, state });
      if (generation !== loginPanelGeneration) return true;
      let result = data;
      let ok = response.ok;
      if (inviteErrorMessage(response, data)) {
        await showCallbackSignupInvite(provider, response, data, existingAccountOnly);
        return true;
      }
      if (existingAccountOnly && data.code === 'username_required') throw new Error(lt('login.auth_failed'));
      let pendingToken = data?.code === 'username_required' ? data.pending_token : null;
      for (let attempt = 0; pendingToken && attempt < 3; attempt += 1) {
        const input = await promptOAuthUsername();
        if (generation !== loginPanelGeneration) return true;
        if (input == null) throw new Error(lt('login.username_setup_cancelled'));
        const name = String(input).trim();
        const retry = await postLoginVerification(provider, { pending_token: pendingToken, name });
        if (generation !== loginPanelGeneration) return true;
        if (inviteErrorMessage(retry.response, retry.data)) {
          await showCallbackSignupInvite(provider, retry.response, retry.data, existingAccountOnly, name);
          return true;
        }
        result = retry.data;
        ok = retry.response.ok;
        pendingToken = retry.data?.code === 'username_required' ? retry.data.pending_token : null;
      }
      if (!ok || result.error) {
        throw new Error(result.error || lt('login.auth_failed'));
      }
      if (result.approval_required || result.recovery_waiting) result = await completeApprovedLogin(result);
      if (!result.success) throw new Error(lt('login.session_failed'));

      window.location.hash = takeGuestReturn();
      finishLogin();
      return true;
    } catch (error) {
      showLoading(false);
      if (isLink) clearLinkIntent();
      await openLoginModal({ existingAccountOnly });
      showError(error.message || lt('login.process_failed'));
      return true;
    }
  }

  function clearNyaitterCallbackUrl() {
    const url = new URL(window.location.href);
    ['token', 'code', 'provider', 'server_url'].forEach((key) => url.searchParams.delete(key));
    if (url.hash.includes('login-callback') || url.hash.includes('token=') || url.hash.includes('code=')) url.hash = '';
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
  }

  // Handle login callback parameters.
  async function processLoginCallback() {
    const fullUrl = new URL(window.location.href);
    let oauthProvider = String(fullUrl.searchParams.get('oauth') || '').toLowerCase();
    if (!oauthProvider) {
      const stateParam = String(fullUrl.searchParams.get('state') || '');
      if (stateParam && (fullUrl.searchParams.has('code') || fullUrl.searchParams.has('error'))) {
        oauthProvider = stateParam.split('.')[0].toLowerCase();
      }
    }
    if (oauthProvider) {
      return await processOAuthCallback(fullUrl, oauthProvider);
    }

    let token = fullUrl.searchParams.get('token') || fullUrl.searchParams.get('code');
    let provider = fullUrl.searchParams.get('provider') || 'nyaitter';
    let serverUrl = fullUrl.searchParams.get('server_url') || '';

    const hash = window.location.hash || '';
    if (hash.includes('login-callback') || hash.includes('token=') || hash.includes('code=')) {
      const qIndex = hash.indexOf('?');
      if (qIndex !== -1) {
        const hashParams = new URLSearchParams(hash.substring(qIndex + 1));
        token = token || hashParams.get('token') || hashParams.get('code');
        provider = hashParams.get('provider') || provider;
        serverUrl = hashParams.get('server_url') || serverUrl;
      }
    }

    if (!token) {
      takeExistingLoginRedirect();
      // コード無しでログインコールバックへ戻った場合は連携が中断されたとみなし、意図を破棄する。
      if (hash.includes('login-callback') && readLinkIntent()) clearLinkIntent();
      if (hash.includes('login-callback') || fullUrl.searchParams.has('error')) clearOAuthCallbackQuery();
      return false;
    }

    const linkIntent = readLinkIntent();
    const existingAccountOnly = takeExistingLoginRedirect(provider, linkIntent ? '' : serverUrl);
    clearNyaitterCallbackUrl();
    if (linkIntent) {
      showLoading(true);
      try {
        const targetServerUrl = linkIntent.serverUrl || serverUrl || '';
        const { response, data } = await postAuthJson('/link/nyaitter/verify', {
          code: token,
          serverUrl: targetServerUrl || undefined,
        });
        if (!response.ok || data.error) {
          throw new Error(data.error || modeFailedMessage());
        }
        if (!data.success) throw new Error(modeFailedMessage());

        clearOAuthCallbackQuery();
        window.location.hash = '#';
        finishModeAction({
          name: linkIntent.provider || 'nyaitter',
          displayName: linkIntent.displayName || resolveProviderDisplayName('nyaitter'),
        });
        return true;
      } catch (error) {
        showLoading(false);
        clearOAuthCallbackQuery();
        window.location.hash = '#';
        clearLinkIntent();
        await openLoginModal({ existingAccountOnly });
        showError(error.message || lt('login.link_process_failed'));
        return true;
      }
    }

    showLoading(true);
    try {
      const generation = loginPanelGeneration;
      const payload = { code: token, serverUrl: serverUrl || undefined };
      const response = await globalThis.NyaitterClientInstance.auth.verifyProviderResponse(provider, payload);
      let data = await response.json().catch(() => ({}));
      if (generation !== loginPanelGeneration) return true;
      if (inviteErrorMessage(response, data)) {
        await showCallbackSignupInvite(provider, response, data, existingAccountOnly);
        return true;
      }
      if (!response.ok || data.error) {
        throw new Error(data.error || lt('login.auth_failed'));
      }
      if (data.approval_required || data.recovery_waiting) data = await completeApprovedLogin(data);
      if (!data.success) throw new Error(lt('login.session_failed'));

      // Clear callback url params
      clearOAuthCallbackQuery();
      window.location.hash = takeGuestReturn();
      finishLogin();
      return true;
    } catch (error) {
      showLoading(false);
      clearOAuthCallbackQuery();
      window.location.hash = '#';
      await openLoginModal({ existingAccountOnly });
      showError(error.message || lt('login.process_failed'));
      return true;
    }
  }

  callbackStartup = Promise.all([(async () => {
    const handled = await processLoginCallback();
    if (!handled && new URL(window.location.href).searchParams.get('login') === '1') {
      await openLoginModal();
    }
  })(), (async () => {
    const url = new URL(window.location.href);
    const deviceCode = url.searchParams.get('device_login');
    if (!deviceCode) return;
    url.searchParams.delete('device_login');
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
    await processDeviceLoginCode(deviceCode.trim());
  })()]);
}

globalThis.initNyaitterLoginModal = setupLoginModal;
if (document.readyState !== 'loading') {
  setupLoginModal();
} else {
  document.addEventListener('DOMContentLoaded', setupLoginModal, { once: true });
}
