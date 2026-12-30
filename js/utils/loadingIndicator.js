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

export function showLoadingStatus(status, compact = false, labelText = t('common.loading')) {
    if (status.firstElementChild?.classList.contains('spinner')) return;
    const label = document.createElement('span');
    label.className = 'spinner-label';
    label.textContent = labelText;
    status.replaceChildren(createLoadingIndicator(compact, false), label);
}

// Button labels share the same compact circle and accessible pending state.
export function setLoadingButtonContent(button, label = null) {
    if (label === null) {
        button.setAttribute('aria-busy', 'true');
        button.setAttribute('aria-label', t('common.loading'));
        button.replaceChildren(createLoadingIndicator(true, false));
    } else {
        button.removeAttribute('aria-busy');
        button.removeAttribute('aria-label');
        button.textContent = label;
    }
}
