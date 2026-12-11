import { t } from './modules/i18n.js';

// 報告・承認・確認などのモーダルは使う時点で読み込む。
export function renderModalsShellHTML() {
    return `
        <div id="report-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
            <div class="modal-content report-modal-content nui-modal" style="width: min(520px, calc(100vw - 2rem)); padding: 1.6rem;">
                <button type="button" class="modal-close-btn" aria-label="${t('common.close')}">×</button>
                <div class="report-modal-heading">
                    <h3 id="report-modal-title" class="nui-modal-title">${t('report.title')}</h3>
                    <p id="report-modal-target" class="settings-help-text nui-help-text"></p>
                </div>
                <form id="report-form">
                    <label for="report-description">${t('report.description_label')}</label>
                    <textarea id="report-description" class="nui-input" maxlength="2000" rows="5" placeholder="${t('report.placeholder')}"></textarea>
                    <p class="report-modal-note">${t('report.note')}</p>
                    <div class="report-modal-actions">
                        <button type="button" class="login-secondary-button nui-button-secondary" data-action="close-report-modal">${t('common.cancel')}</button>
                        <button type="submit" class="settings-primary-button nui-button">${t('common.send')}</button>
                    </div>
                    <p id="report-modal-error" class="login-modal-message login-modal-error hidden" role="alert"></p>
                </form>
            </div>
        </div>

        <div id="moderation-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="moderation-modal-title">
            <div class="modal-content report-modal-content nui-modal" style="width: min(560px, calc(100vw - 2rem)); padding: 1.6rem; max-height: calc(100dvh - 2rem); overflow-y: auto;">
                <button type="button" class="modal-close-btn" aria-label="${t('common.close')}">×</button>
                <div class="report-modal-heading">
                    <h3 id="moderation-modal-title" class="nui-modal-title">${t('admin.start_moderation')}</h3>
                    <p id="moderation-modal-target" class="settings-help-text nui-help-text"></p>
                </div>
                <form id="moderation-direct-form">
                    <div id="moderation-direct-fields"></div>
                    <div class="report-modal-actions">
                        <button type="button" class="login-secondary-button nui-button-secondary" data-action="close-moderation-modal">${t('common.cancel')}</button>
                        <button type="submit" class="settings-primary-button nui-button">${t('admin.start_moderation')}</button>
                    </div>
                    <p id="moderation-direct-error" class="login-modal-message login-modal-error hidden" role="alert"></p>
                </form>
            </div>
        </div>

        <div id="account-switcher-modal" class="modal-overlay nui-modal-backdrop hidden">
            <div class="modal-content nui-modal" style="max-width: 400px; width: min(400px, calc(100vw - 2rem));">
                <button class="modal-close-btn">×</button>
                <div id="account-switcher-modal-content"></div>
            </div>
        </div>

        <div id="login-approval-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="login-approval-modal-title">
            <div class="modal-content login-approval-modal-content nui-modal" style="width: min(480px, calc(100vw - 2rem)); padding: 1.7rem 1.25rem 1.25rem;">
                <button type="button" class="modal-close-btn" aria-label="${t('common.close')}">×</button>
                <div id="login-approval-modal-body"></div>
            </div>
        </div>

        <div id="account-recovery-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="account-recovery-modal-title">
            <div class="modal-content login-approval-modal-content account-recovery-modal-content nui-modal" style="width: min(480px, calc(100vw - 2rem)); padding: 1.7rem 1.25rem 1.25rem;">
                <button type="button" class="modal-close-btn" aria-label="${t('common.close')}">×</button>
                <div id="account-recovery-modal-body"></div>
            </div>
        </div>

        <div id="app-dialog-modal" class="modal-overlay app-dialog-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="app-dialog-title" aria-describedby="app-dialog-message">
            <div class="modal-content app-dialog-content nui-modal" style="width: min(420px, calc(100vw - 2rem)); padding: 1.7rem 1.25rem 1.25rem;">
                <button type="button" id="app-dialog-close-btn" class="modal-close-btn" aria-label="${t('common.close')}">×</button>
                <div class="login-modal-heading">
                    <h3 id="app-dialog-title" class="nui-modal-title">${t('nav.notifications')}</h3>
                </div>
                <p id="app-dialog-message" class="app-dialog-message" role="alert"></p>
                <div id="app-dialog-input-group" class="app-dialog-input-group hidden">
                    <label for="app-dialog-input">${t('dialog.input_label')}</label>
                    <input id="app-dialog-input" class="nui-input" type="text" autocomplete="off" />
                </div>
                <div class="app-dialog-actions">
                    <button type="button" id="app-dialog-cancel-btn" class="login-secondary-button nui-button-secondary">${t('common.cancel')}</button>
                    <button type="button" id="app-dialog-submit-btn" class="settings-primary-button nui-button">${t('common.close')}</button>
                </div>
            </div>
        </div>

    `;
}

export function renderFreezeAppealShellHTML() {
    return `
        <div id="freeze-appeal-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="freeze-appeal-title">
            <section class="modal-content freeze-appeal-modal-content nui-modal" style="width: min(100% - 2rem, 34rem); padding: 0;">
                <button type="button" class="modal-close-btn" data-action="close-freeze-appeal" aria-label="${t('common.close')}">×</button>
                <p class="freeze-panel-eyebrow">REVIEW REQUEST</p>
                <h2 id="freeze-appeal-title">${t('appshell.appeal_title')}</h2>
                <p>${t('appshell.appeal_lead')}</p>
                <form id="freeze-appeal-form">
                    <label for="freeze-appeal-description">${t('report.description_label')} <span aria-hidden="true">*</span></label>
                    <textarea id="freeze-appeal-description" class="nui-input" maxlength="2000" rows="7" required placeholder="${t('appshell.appeal_placeholder')}"></textarea>
                    <p id="freeze-appeal-error" class="login-modal-message login-modal-error hidden" role="alert"></p>
                    <div class="freeze-appeal-modal-actions">
                        <button type="button" class="cancel-button" data-action="close-freeze-appeal">${t('common.cancel')}</button>
                        <button type="submit" class="freeze-appeal-button nui-button">${t('appshell.appeal_submit')}</button>
                    </div>
                </form>
            </section>
        </div>

    `;
}
