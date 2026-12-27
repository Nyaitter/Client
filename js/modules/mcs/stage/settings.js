// Viewer/speaker local stage settings (volume, latency-stability buffer, quality preset).

import { t } from '../../i18n.js';
import { normalizeQualityMode, buildQualityParams } from '../call/quality.js';

export const STAGE_SETTINGS_KEY = 'nyaitter_stage_settings';
export const STAGE_PRESETS = ['fast', 'auto', 'super'];
export const DEFAULT_STAGE_SETTINGS = Object.freeze({
    volume: 100,     // 0..100 viewer volume
    buffer: 50,      // 0 = 低遅延寄り, 100 = 安定寄り (20..260 ms)
    preset: 'auto',  // fast / auto / super (host・speaker の送信品質)
    audioMode: 'voice',
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, Number(value) || 0));

export function normalizeStageSettings(raw = {}) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const preset = normalizeQualityMode(source.preset);
    return {
        volume: Math.round(clamp(source.volume ?? DEFAULT_STAGE_SETTINGS.volume, 0, 100)),
        buffer: Math.round(clamp(source.buffer ?? DEFAULT_STAGE_SETTINGS.buffer, 0, 100)),
        preset: STAGE_PRESETS.includes(preset) ? preset : 'auto',
        audioMode: source.audioMode === 'music' ? 'music' : 'voice',
    };
}

// localStorage can throw on mere access (privacy mode / sandboxed iframes), so the
// default is resolved inside the try block instead of as a default parameter.
export function loadStageSettings(storage) {
    try {
        const store = storage === undefined ? globalThis.localStorage : storage;
        const raw = store?.getItem?.(STAGE_SETTINGS_KEY);
        if (!raw) return { ...DEFAULT_STAGE_SETTINGS };
        return normalizeStageSettings(JSON.parse(raw));
    } catch (_) {
        return { ...DEFAULT_STAGE_SETTINGS };
    }
}

export function saveStageSettings(storage, patch = {}) {
    const safePatch = patch && typeof patch === 'object' ? patch : {};
    const next = normalizeStageSettings({ ...loadStageSettings(storage), ...safePatch });
    try {
        const store = storage === undefined ? globalThis.localStorage : storage;
        store?.setItem?.(STAGE_SETTINGS_KEY, JSON.stringify(next));
    } catch (_) {}
    return next;
}

/** Buffer slider (0..100) → target jitter buffer in ms (20..260). */
export function bufferToJitterMs(buffer = 50) {
    return Math.round(20 + (clamp(buffer, 0, 100) / 100) * 240);
}

export function jitterMsToBuffer(ms = 140) {
    return Math.round(clamp(((Number(ms) || 0) - 20) / 240 * 100, 0, 100));
}

export function volumeToGain(volume = 100) {
    return clamp(volume, 0, 100) / 100;
}

/** Fast / Auto / Super → quality.js parameter set used for stage senders. */
export function stagePresetParams(preset = 'auto', { audioMode = 'voice' } = {}) {
    const mode = normalizeQualityMode(preset);
    const q = mode === 'fast' ? 0 : mode === 'super' ? 1 : 0.5;
    return buildQualityParams(q, { audioMode });
}

export function presetLabel(preset = 'auto') {
    const mode = normalizeQualityMode(preset);
    return t(`callview.quality_${mode}`);
}
