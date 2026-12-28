// Shared privacy settings panel for MCS Message.
// Mounted in the conversation sheet and in Settings.

import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import '../../../iconsExtra.js';
import {
    loadPrivacy,
    updatePrivacy,
    eraseLocalMessageData,
    DEFAULT_PRIVACY,
} from './privacy.js';
import { escapeHTML } from './util.js';

export const PRIVACY_ITEMS = Object.freeze([
    { group: 'messages', key: 'enterToSend', labelKey: 'mcsmsg.enter_to_send', descKey: 'mcsmsg.enter_to_send_hint' },
    { group: 'privacy', key: 'sendReadReceipts', labelKey: 'mcsmsg.privacy.read_receipts', descKey: 'mcsmsg.privacy.read_receipts_desc' },
    { group: 'privacy', key: 'sendTyping', labelKey: 'mcsmsg.privacy.typing', descKey: 'mcsmsg.privacy.typing_desc' },
    { group: 'messages', key: 'autoLoadImages', labelKey: 'mcsmsg.privacy.auto_images', descKey: 'mcsmsg.privacy.auto_images_desc' },
    { group: 'messages', key: 'linkPreviews', labelKey: 'mcsmsg.privacy.link_previews', descKey: 'mcsmsg.privacy.link_previews_desc' },
    { group: 'privacy', key: 'stripTracking', labelKey: 'mcsmsg.privacy.strip_tracking', descKey: 'mcsmsg.privacy.strip_tracking_desc' },
    { group: 'storage', key: 'saveDrafts', labelKey: 'mcsmsg.privacy.save_drafts', descKey: 'mcsmsg.privacy.save_drafts_desc' },
]);

export function privacyPanelHTML(prefs, { group = null, idPrefix = '' } = {}) {
    const current = { ...DEFAULT_PRIVACY, ...(prefs || {}) };
    const itemId = key => idPrefix ? `id="${escapeHTML(idPrefix)}-${key}"` : '';
    const items = PRIVACY_ITEMS.filter(item => !group || item.group === group).map((item) => `
        <label class="mcs-msg-toggle nui-toggle">
            <span class="mcs-msg-toggle-text">
                <span class="mcs-msg-toggle-label" data-settings-search-title>${escapeHTML(t(item.labelKey))}</span>
                <span class="mcs-msg-toggle-desc">${escapeHTML(t(item.descKey))}</span>
            </span>
            <input type="checkbox" class="nui-toggle-input" role="switch" data-privacy-key="${escapeHTML(item.key)}" ${itemId(item.key)} ${current[item.key] ? 'checked' : ''}>
            <span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span>
        </label>`).join('');
    return `<div class="mcs-msg-privacy-panel">
        ${items}
        ${!group || group === 'storage' ? `<button type="button" ${itemId('erase')} class="mcs-btn mcs-msg-erase nui-button-danger" data-privacy-action="erase" data-settings-search>${ICONS.trash}<span>${escapeHTML(t('mcsmsg.privacy.erase_local'))}</span></button>` : ''}
    </div>`;
}

export function mountPrivacyPanel(host, {
    group = null,
    storage = null,
    onChange = null,
    confirm = null,
    toast = null,
} = {}) {
    if (!host) return { destroy() {}, getPrefs: () => loadPrivacy(storage) };
    let prefs = loadPrivacy(storage);
    let lastErase = '';
    const render = () => {
        host.innerHTML = privacyPanelHTML(prefs, { group, idPrefix: host.id });
    };
    const handleChange = (event) => {
        const input = event.target.closest?.('[data-privacy-key]');
        if (!input) return;
        prefs = updatePrivacy({ [input.dataset.privacyKey]: Boolean(input.checked) }, storage);
        onChange?.(prefs);
    };
    const handleClick = async (event) => {
        const erase = event.target.closest?.('[data-privacy-action="erase"]');
        if (!erase) return;
        const message = t('mcsmsg.privacy.erase_local_confirm');
        let ok = false;
        try {
            ok = typeof confirm === 'function' ? await confirm(message) : globalThis.confirm?.(message);
        } catch (_) {
            ok = false;
        }
        if (!ok) return;
        try {
            eraseLocalMessageData(storage);
        } catch (_) {}
        prefs = loadPrivacy(storage);
        onChange?.(prefs, { erased: true });
        render();
        lastErase = new Date().toISOString();
        toast?.(t('mcsmsg.privacy.erased'));
    };
    host.addEventListener('change', handleChange);
    host.addEventListener('click', handleClick);
    render();
    return {
        destroy() {
            host.removeEventListener('change', handleChange);
            host.removeEventListener('click', handleClick);
        },
        getPrefs: () => prefs,
        getLastErase: () => lastErase,
        refresh() {
            prefs = loadPrivacy(storage);
            render();
        },
    };
}
