import { t } from './i18n.js';
import { trackModalOpen, trackModalClose, trackModalForget } from './modalHistory.js';

let current;

function createScreen(accountId) {
    const screen = document.createElement('dialog');
    screen.id = 'freeze-overlay';
    screen.className = 'modal-overlay';
    screen.innerHTML = `
        <section class="login-modal-content" id="freeze-notice">
            <div class="login-modal-heading"><h2 id="freeze-title" tabindex="-1" autofocus>${t('appshell.frozen_title')}</h2></div>
            <p class="settings-help-text nui-help-text">${t('appshell.frozen_lead')}</p>
            <dl class="freeze-reason"><dt>${t('appshell.freeze_reason')}</dt><dd id="freeze-reason"></dd></dl>
            <p id="freeze-appeal-status" class="settings-help-text nui-help-text" role="status"></p>
            <button id="open-freeze-appeal-btn" type="button" class="settings-primary-button login-auth-action nui-button">${t('auth.appeal_open')}</button>
        </section>
        <section class="login-modal-content hidden" id="freeze-appeal">
            <div class="login-modal-heading">
                <button type="button" id="freeze-back" class="login-modal-back-btn" aria-label="${t('common.back')}">←</button>
                <h2 id="freeze-appeal-title" tabindex="-1">${t('appshell.appeal_title')}</h2>
            </div>
            <form id="freeze-appeal-form">
                <label class="login-modal-field" for="freeze-appeal-description">${t('report.description_label')}</label>
                <textarea id="freeze-appeal-description" class="nui-input" maxlength="2000" rows="5" required placeholder="${t('appshell.appeal_placeholder')}"></textarea>
                <p id="freeze-appeal-error" class="login-modal-message login-modal-error hidden" role="alert"></p>
                <button type="submit" class="settings-primary-button login-auth-action nui-button">${t('appshell.appeal_submit')}</button>
            </form>
        </section>`;
    const el = (selector) => screen.querySelector(selector);
    const notice = el('#freeze-notice'), appealPage = el('#freeze-appeal');
    const open = el('#open-freeze-appeal-btn'), text = el('textarea'), form = el('form');
    const status = el('#freeze-appeal-status'), error = el('#freeze-appeal-error'), send = el('[type=submit]');
    let sending = false, revision = 0;

    function showStep(appealing, moveFocus = true) {
        notice.classList.toggle('hidden', appealing);
        appealPage.classList.toggle('hidden', !appealing);
        screen.dataset.step = appealing ? 'appeal' : 'notice';
        const title = appealing ? 'freeze-appeal-title' : 'freeze-title';
        screen.setAttribute('aria-labelledby', title);
        screen.scrollTop = 0;
        if (moveFocus) {
            const target = !appealing && !open.classList.contains('hidden') ? open : el('#' + title);
            target.focus();
        }
    }
    function back() {
        trackModalClose('freeze-appeal');
        showStep(false);
    }
    function setStatus(appeal) {
        const result = appeal?.status === 'assigned' ? 'pending' : appeal?.status;
        const messages = { pending: 'auth.appeal_status_reviewing', approved: 'auth.appeal_status_approved', rejected: 'auth.appeal_status_rejected' };
        status.textContent = messages[result] ? t(messages[result], { note: '' }) : '';
        open.textContent = t(result === 'rejected' ? 'auth.appeal_reopen' : 'auth.appeal_open');
        const closed = result === 'pending' || result === 'approved';
        open.classList.toggle('hidden', closed);
        if (closed && screen.dataset.step === 'appeal') back();
    }
    async function refresh() {
        if (sending) return;
        const request = ++revision;
        try {
            const data = await globalThis.NyaitterClientInstance.appeals.getStatus();
            if (request === revision && screen.isConnected) setStatus(data?.appeal);
        } catch (_) {
            // The server still checks whether a new appeal is allowed when submitting.
        }
    }
    open.addEventListener('click', () => {
        if (sending || open.classList.contains('hidden')) return;
        form.reset();
        text.setCustomValidity('');
        error.classList.add('hidden');
        showStep(true);
        trackModalOpen('freeze-appeal', back, { reuse: true });
    });
    el('#freeze-back').addEventListener('click', back);
    screen.addEventListener('cancel', (event) => {
        event.preventDefault();
        if (screen.dataset.step === 'appeal') back();
    });
    text.addEventListener('input', () => text.setCustomValidity(''));
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (sending || screen.dataset.step !== 'appeal') return;
        const description = text.value.trim();
        if (!description) {
            text.setCustomValidity(t('appshell.appeal_placeholder'));
            text.reportValidity();
            return;
        }
        sending = send.disabled = open.disabled = true;
        ++revision;
        error.classList.add('hidden');
        try {
            const data = await globalThis.NyaitterClientInstance.appeals.create({ description });
            if (!screen.isConnected) return;
            if (!data) throw new Error(t('auth.appeal_send_failed'));
            setStatus(data.appeal || { status: 'pending' });
            if (screen.dataset.step === 'appeal') back();
            form.reset();
        } catch (err) {
            if (!screen.isConnected) return;
            const message = err?.message || t('auth.appeal_send_failed');
            if (screen.dataset.step === 'appeal') {
                error.textContent = message;
                error.classList.remove('hidden');
            } else status.textContent = message;
        } finally {
            sending = send.disabled = open.disabled = false;
        }
    });
    showStep(false, false);
    document.body.appendChild(screen);
    screen.showModal();
    return { accountId, screen, reason: el('#freeze-reason'), refresh };
}

export function showFreezeScreen(user) {
    if (!current || current.accountId !== user.id) {
        hideFreezeScreen();
        current = createScreen(user.id);
    }
    current.reason.textContent = user.freeze_reason || (typeof user.freeze === 'string' ? user.freeze : t('auth.freeze_reason_default'));
    void current.refresh();
}

export function hideFreezeScreen() {
    if (!current) return;
    trackModalForget('freeze-appeal');
    current.screen.close();
    current.screen.remove();
    current = null;
}
