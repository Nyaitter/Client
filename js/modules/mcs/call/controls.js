import { t } from '../../i18n.js';
import { ICONS } from '../../../icons.js';
import { escapeHTML } from '../../../utils/helpers.js';
import '../../../iconsExtra.js';

export function volumeControl(name, level) {
    const pct = Math.round(100 * Math.min(1, Math.max(0, level ?? 1)));
    return `<label class="mcs-sheet-volume">
        ${ICONS.callVolume}<span>${t('callview.volume')}</span><output>${pct}%</output>
        <input type="range" min="0" max="100" step="1" value="${pct}" style="--mcs-range-pct:${pct}%" data-person-volume aria-label="${escapeHTML(t('callview.person_volume_label', { name }))}">
    </label>`;
}

export function changeVolume(input) {
    const value = Math.min(100, Math.max(0, Number(input.value)));
    input.style.setProperty('--mcs-range-pct', `${value}%`);
    input.closest('label').querySelector('output').textContent = `${value}%`;
    return value / 100;
}

export function preferenceButton(action, icon, label, active, attrs = '') {
    return `<button type="button" class="mcs-preference" aria-pressed="${Boolean(active)}" data-person-action="${action}" ${attrs}>
        ${icon}<span>${escapeHTML(label)}</span><span class="mcs-preference-switch" aria-hidden="true"></span>
    </button>`;
}

export function durationText(seconds) {
    const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
    if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
    return parts.map(part => String(part).padStart(2, '0')).join(':');
}

// Keep keyboard navigation inside the visible settings panel.
export function trapFocus(event, container) {
    if (!container || container.hidden || event.key !== 'Tab') return;
    const items = [...container.querySelectorAll('button, input, select, a[href]')].filter(el => !el.disabled && el.getClientRects().length);
    const edge = event.shiftKey ? items[0] : items.at(-1);
    if (!items.includes(document.activeElement) || document.activeElement === edge) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) : items[0])?.focus();
    }
}
