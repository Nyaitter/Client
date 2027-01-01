import { t } from '../modules/i18n.js';

export const toggleTrack = '<span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span>';

export function closeButton({ id, action, className = 'modal-close-btn' } = {}) {
    return `<button type="button" class="${className}"${id ? ` id="${id}"` : ''}${action ? ` data-action="${action}"` : ''} data-i18n-aria-label="common.close" aria-label="${t('common.close')}">×</button>`;
}
