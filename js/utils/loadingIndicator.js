import { t } from '../modules/i18n.js';

export function createLoadingIndicator(compact = false, standalone = true) {
    const spinner = document.createElement('span');
    spinner.className = compact ? 'spinner spinner-compact' : 'spinner';
    if (standalone) {
        spinner.setAttribute('role', 'status');
        spinner.setAttribute('aria-label', t('common.loading'));
    } else spinner.setAttribute('aria-hidden', 'true');
    return spinner;
}

export function showLoadingStatus(status, compact = false) {
    if (status.firstElementChild?.classList.contains('spinner')) return;
    const label = document.createElement('span');
    label.className = 'spinner-label';
    label.textContent = t('common.loading');
    status.replaceChildren(createLoadingIndicator(compact, false), label);
}
