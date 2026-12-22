import { getSafeColorPalette, normalizeColorTheme } from '../../modules/theme.js';
import { normalizePostTimestampFormat, normalizeToastDurationSeconds } from '../../utils/helpers.js';
import { normalizeDmInvitation, normalizeLargePostDisplay, normalizePostActionLayout } from './config.js';
import { normalizeRingtoneId } from '../../modules/ringtones.js';

export function readSettingsForm(form, currentSettings = {}) {
    const ngWordsInput = form.querySelector('#setting-ng-words');
    const displayRanks = { ...(currentSettings.display_ranks || {}) };
    form.querySelectorAll('[data-display-rank-setting]').forEach(control => {
        displayRanks[control.dataset.displayRankSetting] = JSON.parse(control.value);
    });
    const badgeShownList = form.querySelector('[data-badge-shown-list]');
    const badgeMode = badgeShownList?.dataset.badgeMode;
    const displayGroupBadges = !badgeShownList || !badgeMode
        ? currentSettings.display_group_badges
        : badgeMode === 'custom'
            ? [...badgeShownList.querySelectorAll(':scope > [data-badge-id]')].map(item => JSON.parse(item.dataset.badgeId))
            : null;
    const ringtoneSelect = form.querySelector('#setting-ringtone');
    const ringtoneValue = ringtoneSelect?.value || '';
    return {
        name: form.querySelector('#setting-username')?.value.trim(),
        me: form.querySelector('#setting-me')?.value.trim(),
        handle_id: form.querySelector('#setting-handle-id')?.value.trim(),
        settings: {
            ...currentSettings,
            ringtone: ringtoneValue
                ? normalizeRingtoneId(ringtoneValue)
                : normalizeRingtoneId(currentSettings.ringtone),
            show_ranks: form.querySelector('#setting-show-ranks')?.checked ?? (currentSettings.show_ranks !== false),
            presence_status: ['online', 'afk', 'dnd', 'private'].includes(form.querySelector('#setting-presence-status')?.value)
                ? form.querySelector('#setting-presence-status').value
                : (currentSettings.presence_status || 'online'),
            presence_text: form.querySelector('#setting-presence-text')?.value ?? (currentSettings.presence_text || ''),
            display_ranks: displayRanks,
            display_group_badges: displayGroupBadges,
            lock: form.querySelector('#setting-lock')?.checked || false,
            show_like: form.querySelector('#setting-show-like')?.checked || false,
            show_follow: form.querySelector('#setting-show-follow')?.checked || false,
            show_follower: form.querySelector('#setting-show-follower')?.checked ?? true,
            show_star: form.querySelector('#setting-show-star')?.checked || false,
            reject_unknown_login: form.querySelector('#setting-reject-unknown-login')?.checked ?? false,
            dm_invitation: normalizeDmInvitation(form.querySelector('#setting-dm-invitation')?.value),
            large_post_display: normalizeLargePostDisplay(form.querySelector('#setting-large-post-display')?.value),
            post_action_layout: normalizePostActionLayout(form.querySelector('#setting-post-action-layout')?.value),
            toast_duration: normalizeToastDurationSeconds(form.querySelector('#setting-toast-duration')?.value, currentSettings.toast_duration),
            post_timestamp_format: normalizePostTimestampFormat(form.querySelector('#setting-post-timestamp-format')?.value),
            emoji: form.querySelector('#setting-emoji-kind')?.value || 'twemoji',
            content_editor: form.querySelector('#setting-content-editor')?.value === 'nyaitter' ? 'nyaitter' : 'textarea',
            data_saver: form.querySelector('#setting-data-saver')?.checked || false,
            auto_translate:
                form.querySelector('#setting-auto-translate')?.checked ??
                (currentSettings.auto_translate !== false),
            show_community_notes:
                form.querySelector('#setting-show-community-notes')?.checked ??
                (currentSettings.show_community_notes !== false),
            theme: form.querySelector('#setting-theme')?.value || 'light',
            color_theme: normalizeColorTheme(form.querySelector('#setting-color-theme')?.value),
            custom_colors: getCustomColorsFromInputs(form),
            ng_words: ngWordsInput
                ? (ngWordsInput.value || '').split(/[\n,]+/).map((word) => word.trim()).filter(Boolean)
                : (currentSettings.ng_words || []),
        },
    };
}

export function getCustomColorsFromInputs(root = document) {
    const requestedColors = {};
    root.querySelectorAll('.settings-color-code[data-color-key]').forEach((input) => {
        requestedColors[input.dataset.colorKey] = input.value.trim();
    });
    return getSafeColorPalette('custom', requestedColors);
}

