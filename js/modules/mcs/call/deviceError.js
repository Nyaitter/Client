import { t } from '../../i18n.js';

export function deviceError(kind, error) {
    const device = t(kind === 'audio' ? 'call.device_microphone' : 'call.device_camera');
    if (['NotAllowedError', 'SecurityError'].includes(error.name)) return t('call.allow_device', { device });
    if (['NotFoundError', 'OverconstrainedError'].includes(error.name)) return t('call.no_device', { device });
    return t('call.check_device', { device });
}
