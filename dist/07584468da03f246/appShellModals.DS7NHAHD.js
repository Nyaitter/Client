import{b as o}from"./chunk.GUJJLBMJ.js";import"./chunk.UE7AA56Q.js";function t(){return`
        <div id="report-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
            <div class="modal-content report-modal-content nui-modal" style="width: min(416px, calc(100% - 2rem)); padding: 1.6rem;">
                <button type="button" class="modal-close-btn" aria-label="${o("common.close")}">\xD7</button>
                <div class="report-modal-heading">
                    <h3 id="report-modal-title" class="nui-modal-title">${o("report.title")}</h3>
                    <p id="report-modal-target" class="settings-help-text nui-help-text"></p>
                </div>
                <form id="report-form">
                    <label for="report-description">${o("report.description_label")}</label>
                    <textarea id="report-description" class="nui-input" maxlength="2000" rows="5" placeholder="${o("report.placeholder")}"></textarea>
                    <p class="report-modal-note">${o("report.note")}</p>
                    <div class="report-modal-actions">
                        <button type="button" class="login-secondary-button nui-button-secondary" data-action="close-report-modal">${o("common.cancel")}</button>
                        <button type="submit" class="settings-primary-button nui-button">${o("common.send")}</button>
                    </div>
                    <p id="report-modal-error" class="login-modal-message login-modal-error hidden" role="alert"></p>
                </form>
            </div>
        </div>

        <div id="moderation-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="moderation-modal-title">
            <div class="modal-content report-modal-content nui-modal" style="width: min(448px, calc(100% - 2rem)); padding: 1.6rem; max-height: calc(100dvh - 2rem); overflow-y: auto;">
                <button type="button" class="modal-close-btn" aria-label="${o("common.close")}">\xD7</button>
                <div class="report-modal-heading">
                    <h3 id="moderation-modal-title" class="nui-modal-title">${o("admin.start_moderation")}</h3>
                    <p id="moderation-modal-target" class="settings-help-text nui-help-text"></p>
                </div>
                <form id="moderation-direct-form">
                    <div id="moderation-direct-fields"></div>
                    <div class="report-modal-actions">
                        <button type="button" class="login-secondary-button nui-button-secondary" data-action="close-moderation-modal">${o("common.cancel")}</button>
                        <button type="submit" class="settings-primary-button nui-button">${o("admin.start_moderation")}</button>
                    </div>
                    <p id="moderation-direct-error" class="login-modal-message login-modal-error hidden" role="alert"></p>
                </form>
            </div>
        </div>

        <div id="account-switcher-modal" class="modal-overlay nui-modal-backdrop hidden">
            <div class="modal-content nui-modal" style="max-width: 320px; width: min(320px, calc(100% - 2rem));">
                <button class="modal-close-btn">\xD7</button>
                <div id="account-switcher-modal-content"></div>
            </div>
        </div>

        <div id="login-approval-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="login-approval-modal-title">
            <div class="modal-content login-approval-modal-content nui-modal" style="width: min(384px, calc(100% - 2rem)); padding: 1.7rem 1.25rem 1.25rem;">
                <button type="button" class="modal-close-btn" aria-label="${o("common.close")}">\xD7</button>
                <div id="login-approval-modal-body"></div>
            </div>
        </div>

        <div id="account-recovery-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="account-recovery-modal-title">
            <div class="modal-content login-approval-modal-content account-recovery-modal-content nui-modal" style="width: min(384px, calc(100% - 2rem)); padding: 1.7rem 1.25rem 1.25rem;">
                <button type="button" class="modal-close-btn" aria-label="${o("common.close")}">\xD7</button>
                <div id="account-recovery-modal-body"></div>
            </div>
        </div>

        <div id="app-dialog-modal" class="modal-overlay app-dialog-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="app-dialog-title" aria-describedby="app-dialog-message">
            <div class="modal-content app-dialog-content nui-modal" style="width: min(336px, calc(100% - 2rem)); padding: 1.7rem 1.25rem 1.25rem;">
                <button type="button" id="app-dialog-close-btn" class="modal-close-btn" aria-label="${o("common.close")}">\xD7</button>
                <div class="login-modal-heading">
                    <h3 id="app-dialog-title" class="nui-modal-title">${o("nav.notifications")}</h3>
                </div>
                <p id="app-dialog-message" class="app-dialog-message" role="alert"></p>
                <div id="app-dialog-input-group" class="app-dialog-input-group hidden">
                    <label for="app-dialog-input">${o("dialog.input_label")}</label>
                    <input id="app-dialog-input" class="nui-input" type="text" autocomplete="off" />
                </div>
                <div class="app-dialog-actions">
                    <button type="button" id="app-dialog-cancel-btn" class="login-secondary-button nui-button-secondary">${o("common.cancel")}</button>
                    <button type="button" id="app-dialog-submit-btn" class="settings-primary-button nui-button">${o("common.close")}</button>
                </div>
            </div>
        </div>

    `}export{t as renderModalsShellHTML};
//# sourceMappingURL=appShellModals.DS7NHAHD.js.map
