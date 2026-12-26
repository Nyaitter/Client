import { t } from './modules/i18n.js';

// ログイン画面は開く時点で読み込む。
export function renderLoginShellHTML() {
    return `
        <!-- ログインモーダル -->
        <div id="login-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-hidden="true" aria-labelledby="login-title" tabindex="-1">
            <div class="modal-content login-modal-content nui-modal" style="width: min(416px, calc(100% - 2rem)); max-height: min(608px, calc(100dvh - 2rem)); padding: clamp(1.25rem, 4vw, 2rem); border-radius: 16px;">
                <button type="button" class="modal-close-btn" aria-label="${t('common.close')}">×</button>
                <div class="login-modal-heading">
                    <button type="button" id="login-back-btn" class="login-modal-back-btn hidden" aria-label="${t('login.back_to_methods')}">←</button>
                    <h3 id="login-title">${t('login.title.select')}</h3>
                </div>

                <!-- Provider Selection Screen -->
                <div id="auth-provider-select">
                    <p class="settings-help-text nui-help-text">${t('login.select_provider')}</p>
                    <div id="login-provider-buttons" class="login-provider-list"></div>
                </div>

                <!-- Scratch Flow -->
                <div id="auth-scratch-panel" class="hidden">
                    <div id="auth-step1" class="hidden">
                        <p id="login-instruction" class="settings-help-text nui-help-text">${t('login.scratch.instruction')}</p>
                        <label class="login-modal-field" for="username-input">ScratchID</label>
                        <input type="text" id="username-input" class="nui-input" placeholder="ScratchID" autocomplete="username" />
                        <button type="button" id="get-code-btn" class="settings-primary-button login-auth-action nui-button">${t('login.scratch.get_code')}</button>
                    </div>
                    <div id="auth-step2" class="hidden">
                        <p class="settings-help-text nui-help-text">${t('login.scratch.step2')}</p>
                        <button type="button" id="verification-code" class="login-verification-code" title="${t('login.scratch.copy_title')}"></button>
                        <div class="login-modal-links">
                            <a class="login-secondary-button nui-button-secondary" href="https://scratch.mit.edu/projects/1239738451/" target="_blank" rel="noopener noreferrer" id="projlink">${t('login.scratch.open_project')}</a>
                            <a class="login-secondary-button nui-button-secondary" href="https://scratch.mit.edu/" target="_blank" rel="noopener noreferrer" id="pflink">${t('login.scratch.open_profile')}</a>
                        </div>
                        <button type="button" id="verify-comment-btn" class="settings-primary-button login-auth-action nui-button">${t('login.scratch.verify')}</button>
                    </div>
                </div>

                <!-- Email Flow -->
                <div id="auth-email-panel" class="hidden">
                    <div id="auth-email-step1">
                        <p class="settings-help-text nui-help-text">${t('login.email.instruction')}</p>
                        <label class="login-modal-field" for="login-email-input">${t('login.email.address')}</label>
                        <input type="email" id="login-email-input" class="nui-input" placeholder="you@example.com" autocomplete="email" />
                        <button type="button" id="get-email-code-btn" class="settings-primary-button login-auth-action nui-button">${t('login.email.send_code')}</button>
                    </div>
                    <div id="auth-email-step2" class="hidden">
                        <p class="settings-help-text nui-help-text">${t('login.email.step2')}</p>
                        <label class="login-modal-field" for="login-email-code-input">${t('login.email.code')}</label>
                        <input type="text" id="login-email-code-input" class="nui-input" placeholder="123456" maxlength="8" autocomplete="one-time-code" />
                        <button type="button" id="verify-email-code-btn" class="settings-primary-button login-auth-action nui-button">${t('login.login')}</button>
                        <div class="login-modal-links">
                            <button type="button" id="resend-email-code-btn" class="login-secondary-button nui-button-secondary">${t('login.email.resend')}</button>
                        </div>
                    </div>
                    <div id="auth-email-step3" class="hidden">
                        <div id="auth-email-name-fields">
                            <p class="settings-help-text nui-help-text">${t('login.email.name_instruction')}</p>
                            <label class="login-modal-field" for="login-email-name-input">${t('login.email.username')}</label>
                            <input type="text" id="login-email-name-input" class="nui-input" placeholder="${t('login.email.username')}" maxlength="50" autocomplete="nickname" />
                        </div>
                        <button type="button" id="submit-email-signup-btn" class="settings-primary-button login-auth-action nui-button">${t('login.email.finish')}</button>
                    </div>
                </div>

                <!-- Passkey Flow -->
                <div id="auth-passkey-panel" class="hidden">
                    <p class="settings-help-text nui-help-text">${t('login.passkey.instruction')}</p>
                    <button type="button" id="passkey-signin-btn" class="settings-primary-button login-auth-action nui-button">${t('login.passkey.signin')}</button>
                </div>

                <!-- NyaitterAuth Flow -->
                <div id="auth-nyaitter-panel" class="hidden">
                    <p class="settings-help-text nui-help-text">${t('login.nyaitter.instruction')}</p>
                    <label class="login-modal-field" for="login-nyaitter-server-input">${t('login.nyaitter.url')}</label>
                    <input type="url" id="login-nyaitter-server-input" class="nui-input" placeholder="https://example.com" autocomplete="url" required />
                    <button type="button" id="nyaitter-signin-btn" class="settings-primary-button login-auth-action nui-button">${t('login.login')}</button>
                </div>

                <!-- WhatsApp Flow -->
                <div id="auth-whatsapp-panel" class="hidden">
                    <div id="auth-whatsapp-step1">
                        <p class="settings-help-text nui-help-text">${t('login.whatsapp.instruction')}</p>
                        <label class="login-modal-field" for="login-whatsapp-phone-input">${t('login.whatsapp.phone')}</label>
                        <input type="tel" id="login-whatsapp-phone-input" class="nui-input" placeholder="${t('login.whatsapp.phone_placeholder')}" autocomplete="tel" />
                        <button type="button" id="get-whatsapp-code-btn" class="settings-primary-button login-auth-action nui-button">${t('login.email.send_code')}</button>
                    </div>
                    <div id="auth-whatsapp-step2" class="hidden">
                        <p class="settings-help-text nui-help-text">${t('login.whatsapp.step2')}</p>
                        <label class="login-modal-field" for="login-whatsapp-code-input">${t('login.email.code')}</label>
                        <input type="text" id="login-whatsapp-code-input" class="nui-input" placeholder="123456" maxlength="8" autocomplete="one-time-code" />
                        <button type="button" id="verify-whatsapp-code-btn" class="settings-primary-button login-auth-action nui-button">${t('login.login')}</button>
                        <div class="login-modal-links">
                            <button type="button" id="resend-whatsapp-code-btn" class="login-secondary-button nui-button-secondary">${t('login.email.resend')}</button>
                        </div>
                    </div>
                    <div id="auth-whatsapp-step3" class="hidden">
                        <div id="auth-whatsapp-name-fields">
                            <p class="settings-help-text nui-help-text">${t('login.email.name_instruction')}</p>
                            <label class="login-modal-field" for="login-whatsapp-name-input">${t('login.email.username')}</label>
                            <input type="text" id="login-whatsapp-name-input" class="nui-input" placeholder="${t('login.email.username')}" maxlength="50" autocomplete="nickname" />
                        </div>
                        <button type="button" id="submit-whatsapp-signup-btn" class="settings-primary-button login-auth-action nui-button">${t('login.email.finish')}</button>
                    </div>
                </div>

                <!-- Atten Flow -->
                <div id="auth-atten-panel" class="hidden">
                    <div id="auth-atten-step1">
                        <p class="settings-help-text nui-help-text">${t('login.atten.instruction')}</p>
                        <label class="login-modal-field" for="login-atten-id-input">${t('login.atten.id')}</label>
                        <input type="text" id="login-atten-id-input" class="nui-input" placeholder="${t('login.atten.id')}" autocomplete="username" />
                        <button type="button" id="get-atten-code-btn" class="settings-primary-button login-auth-action nui-button">${t('login.email.send_code')}</button>
                    </div>
                    <div id="auth-atten-step2" class="hidden">
                        <p class="settings-help-text nui-help-text">${t('login.atten.step2')}</p>
                        <label class="login-modal-field" for="login-atten-code-input">${t('login.email.code')}</label>
                        <input type="text" id="login-atten-code-input" class="nui-input" placeholder="123456" maxlength="8" autocomplete="one-time-code" />
                        <button type="button" id="verify-atten-code-btn" class="settings-primary-button login-auth-action nui-button">${t('login.login')}</button>
                        <div class="login-modal-links">
                            <button type="button" id="resend-atten-code-btn" class="login-secondary-button nui-button-secondary">${t('login.email.resend')}</button>
                        </div>
                        <div class="login-modal-links">
                            <a class="login-secondary-button nui-button-secondary" href="https://atten.win/messages/" target="_blank" rel="noopener noreferrer">${t('login.atten.open')}</a>
                        </div>
                    </div>
                    <div id="auth-atten-step3" class="hidden">
                        <div id="auth-atten-name-fields">
                            <p class="settings-help-text nui-help-text">${t('login.email.name_instruction')}</p>
                            <label class="login-modal-field" for="login-atten-name-input">${t('login.email.username')}</label>
                            <input type="text" id="login-atten-name-input" class="nui-input" placeholder="${t('login.email.username')}" maxlength="50" autocomplete="nickname" />
                        </div>
                        <button type="button" id="submit-atten-signup-btn" class="settings-primary-button login-auth-action nui-button">${t('login.email.finish')}</button>
                    </div>
                </div>

                <!-- Telegram Flow -->
                <div id="auth-telegram-panel" class="hidden">
                    <div id="auth-telegram-step1">
                        <p class="settings-help-text nui-help-text">${t('login.telegram.instruction')}</p>
                        <div id="auth-telegram-widget" class="login-telegram-widget"></div>
                    </div>
                    <div id="auth-telegram-step2" class="hidden">
                        <div id="auth-telegram-name-fields">
                            <p class="settings-help-text nui-help-text">${t('login.email.name_instruction')}</p>
                            <label class="login-modal-field" for="login-telegram-name-input">${t('login.email.username')}</label>
                            <input type="text" id="login-telegram-name-input" class="nui-input" placeholder="${t('login.email.username')}" maxlength="50" autocomplete="nickname" />
                        </div>
                        <button type="button" id="submit-telegram-name-btn" class="settings-primary-button login-auth-action nui-button">${t('login.email.finish')}</button>
                    </div>
                </div>

                <!-- Device Flow -->
                <div id="auth-device-panel" class="hidden">
                    <p class="settings-help-text nui-help-text">${t('login.device.instruction')}</p>
                    <button type="button" id="auth-device-code" class="login-verification-code" title="${t('login.scratch.copy_title')}"></button>
                    <div class="login-device-qr-wrap">
                        <canvas id="auth-device-qr" class="login-device-qr" width="232" height="232"></canvas>
                    </div>
                    <p id="auth-device-status" class="settings-help-text nui-help-text login-device-status" role="status"></p>
                </div>

                <form id="login-signup-retry-panel" class="hidden" autocomplete="off">
                    <div id="login-signup-invite" style="margin-bottom: 1rem;">
                        <label class="login-modal-field" for="login-signup-invite-input">${t('login.invite.label')}</label>
                        <input type="text" id="login-signup-invite-input" class="nui-input" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="256" disabled />
                    </div>
                    <div id="login-signup-retry-name-fields" class="hidden">
                        <label class="login-modal-field" for="login-signup-retry-name-input">${t('login.email.username')}</label>
                        <input type="text" id="login-signup-retry-name-input" class="nui-input" maxlength="50" autocomplete="nickname" />
                    </div>
                    <button type="submit" id="login-signup-retry-btn" class="settings-primary-button login-auth-action nui-button">${t('login.email.finish')}</button>
                </form>

                <div id="login-turnstile-container" class="login-turnstile-container hidden">
                    <p class="login-turnstile-hint settings-help-text nui-help-text">${t('login.turnstile.hint')}</p>
                    <div id="login-turnstile-widget"></div>
                </div>

                <p id="error-message" class="login-modal-message login-modal-error hidden" role="alert"></p>
                <p id="copy-message" class="login-modal-message login-modal-copy hidden" role="status">${t('login.copied')}</p>
                <div id="login-loading-overlay" class="login-loading-overlay hidden" aria-live="polite"><div class="spinner"></div></div>
            </div>
        </div>

        <div id="login-approval-wait-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="login-approval-wait-title">
            <section class="modal-content login-approval-modal-content login-approval-wait-content nui-modal" style="width: min(384px, calc(100% - 2rem)); padding: 1.7rem 1.25rem 1.25rem;">
                <div class="login-modal-heading">
                    <h3 id="login-approval-wait-title">${t('login.approval.title')}</h3>
                </div>
                <p id="login-approval-wait-description" class="settings-help-text nui-help-text">${t('login.approval.description')}</p>
                <div class="login-approval-wait-progress" aria-hidden="true"><div class="spinner"></div><span id="login-approval-wait-progress-label">${t('login.approval.checking')}</span></div>
                <p id="login-approval-wait-status" class="login-approval-detail login-approval-wait-status" role="status">${t('login.approval.waiting')}</p>
                <div id="login-approval-recovery-section" class="login-approval-recovery hidden">
                    <p class="settings-help-text nui-help-text">${t('login.approval.no_device_help')}</p>
                    <button type="button" id="account-recovery-start-btn" class="login-secondary-button nui-button-secondary">${t('login.recovery.start')}</button>
                </div>
                <p id="account-recovery-wait-status" class="login-approval-detail login-approval-wait-status hidden" role="status"></p>
                <div class="login-approval-actions login-approval-wait-actions">
                    <button type="button" id="login-approval-wait-cancel-btn" class="login-secondary-button nui-button-secondary">${t('login.cancel')}</button>
                </div>
            </section>
        </div>

    `;
}
