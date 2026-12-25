// Sound settings view: incoming ringtone and outgoing calling sound are picked
// separately from Nyaitter Sounds Pack tracks, custom sounds and silence.

import { t } from '../../i18n.js';
import {
    SILENT_RINGTONE,
    DEFAULT_INCOMING_RINGTONE_ID,
    DEFAULT_OUTGOING_RINGTONE_ID,
    getSelectedRingtone,
    setSelectedRingtone,
    previewRingtone,
    stopPreview,
    getPreviewState,
    subscribePreviewState,
    loadSoundsPack,
    getSoundsPackTracks,
    resolveRingtoneSelection,
    getSoundSettings,
    setSoundVolume,
    setSoundMuted,
    addCustomRingtone,
    removeCustomRingtone,
    listCustomRingtones,
} from './ringtones.js';

const escapeHTML = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const UPLOAD_ERRORS = {
    type: 'sound.upload_error_type',
    size: 'sound.upload_error_size',
    empty: 'sound.upload_error_empty',
    decode: 'sound.upload_error_decode',
    short: 'sound.upload_error_short',
    long: 'sound.upload_error_long',
    count: 'sound.upload_error_count',
    quota: 'sound.upload_error_quota',
    storage: 'sound.upload_error_storage',
};

const setRangeFill = (input) => {
    if (!input) return;
    const min = Number(input.min) || 0;
    const max = Number(input.max);
    const value = Number(input.value);
    if (!Number.isFinite(max) || max <= min || !Number.isFinite(value)) return;
    const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
    input.style.setProperty('--mcs-range-pct', `${pct.toFixed(1)}%`);
};

const kindLabel = (kind) => t(kind === 'outgoing' ? 'sound.outgoing' : 'sound.incoming');
const kindNote = (kind) => t(kind === 'outgoing' ? 'sound.outgoing_note' : 'sound.incoming_note');

/**
 * Renders and wires the sound picker inside root. Returns a cleanup function.
 */
export function mountSoundSettings(root) {
    if (!root) return () => {};
    let disposed = false;
    let activeKind = 'incoming';
    let packState = 'idle';
    let customItems = [];
    let settings = getSoundSettings();
    const listenerController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const signal = listenerController?.signal;

    root.innerHTML = `<div class="mcs-sound">
        <section class="mcs-sound-section">
            <div class="mcs-sound-kindtabs nui-tabs" role="tablist" aria-label="${escapeHTML(t('sound.kind_label'))}">
                <button type="button" class="nui-tab mcs-sound-kindtab is-active" role="tab" aria-selected="true" data-sound-kind="incoming">
                    <span class="mcs-sound-kindlabel">${escapeHTML(t('sound.incoming'))}</span>
                    <span class="mcs-sound-kindname" data-sound-kind-name="incoming"></span>
                </button>
                <button type="button" class="nui-tab mcs-sound-kindtab" role="tab" aria-selected="false" data-sound-kind="outgoing">
                    <span class="mcs-sound-kindlabel">${escapeHTML(t('sound.outgoing'))}</span>
                    <span class="mcs-sound-kindname" data-sound-kind-name="outgoing"></span>
                </button>
            </div>
            <p class="mcs-sound-section-note" data-sound-kind-note></p>
            <ul class="mcs-sound-list" data-sound-list role="radiogroup"></ul>
            <p class="mcs-sound-status" data-sound-status role="status" aria-live="polite"></p>
        </section>
        <section class="mcs-sound-section">
            <h4 class="mcs-sound-section-title">${escapeHTML(t('sound.volume'))}</h4>
            <div class="mcs-sound-volume-row">
                <input type="range" class="mcs-sound-volume-slider" min="0" max="100" step="1" data-sound-volume aria-label="${escapeHTML(t('sound.volume'))}">
                <output class="mcs-sound-volume-value" data-sound-volume-value></output>
            </div>
            <label class="mcs-sound-switch-row nui-toggle">
                <span class="mcs-sound-switch-copy nui-toggle-label">${escapeHTML(t('sound.muted'))}</span>
                <input type="checkbox" class="nui-toggle-input" role="switch" data-sound-muted>
                <span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span>
            </label>
        </section>
        <section class="mcs-sound-section">
            <h4 class="mcs-sound-section-title">${escapeHTML(t('sound.custom_title'))}</h4>
            <p class="mcs-sound-section-note">${escapeHTML(t('sound.custom_note'))}</p>
            <ul class="mcs-sound-list mcs-sound-custom-list" data-sound-custom-list></ul>
            <label class="mcs-sound-upload nui-button-secondary">
                <input type="file" class="mcs-sound-upload-input" accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/webm,audio/aac,.mp3,.ogg,.opus,.wav,.m4a,.aac,.webm" data-sound-upload>
                <span class="mcs-sound-upload-label">${escapeHTML(t('sound.custom_upload'))}</span>
            </label>
            <p class="mcs-sound-status" data-sound-upload-status role="status" aria-live="polite"></p>
        </section>
        <p class="mcs-sound-credit">Nyaitter Sounds — CC BY-SA 4.0（sounds.nyaitter.jp）</p>
    </div>`;

    const listEl = root.querySelector('[data-sound-list]');
    const statusEl = root.querySelector('[data-sound-status]');
    const uploadStatusEl = root.querySelector('[data-sound-upload-status]');
    const customListEl = root.querySelector('[data-sound-custom-list]');
    const volumeInput = root.querySelector('[data-sound-volume]');
    const volumeValue = root.querySelector('[data-sound-volume-value]');
    const mutedInput = root.querySelector('[data-sound-muted]');

    const otherKind = (kind) => (kind === 'outgoing' ? 'incoming' : 'outgoing');

    const nameOf = (id) => {
        if (id === SILENT_RINGTONE.id) return SILENT_RINGTONE.name;
        if (id.startsWith('custom:')) {
            const found = customItems.find((item) => item.ringtoneId === id);
            return found?.name || t('sound.custom_fallback');
        }
        const track = getSoundsPackTracks().find((item) => item.ringtoneId === id);
        if (track) return track.name;
        if (id === DEFAULT_INCOMING_RINGTONE_ID) return 'Dusk';
        if (id === DEFAULT_OUTGOING_RINGTONE_ID) return 'Dawn';
        return id.replace(/^pack:/, '');
    };

    const itemMarkup = ({ id, name, selected: isSelected, usedByOther = false, deletable = false, icon = '▶' }) => `<li class="mcs-sound-item${isSelected ? ' is-selected' : ''}" data-sound-id="${escapeHTML(id)}">
    <button type="button" class="mcs-sound-item-btn" data-sound-select="${escapeHTML(id)}" role="radio" aria-checked="${isSelected ? 'true' : 'false'}">
        <span class="mcs-sound-item-icon" data-sound-icon aria-hidden="true">${escapeHTML(icon)}</span>
        <span class="mcs-sound-item-name">${escapeHTML(name)}</span>
        ${usedByOther ? `<span class="mcs-sound-item-badge">${escapeHTML(kindLabel(otherKind(activeKind)))}</span>` : ''}
        <span class="mcs-sound-item-state" data-sound-state>${isSelected ? escapeHTML(t('sound.selected')) : ''}</span>
    </button>
    ${deletable ? `<button type="button" class="mcs-sound-item-delete" data-sound-delete="${escapeHTML(id)}" aria-label="${escapeHTML(t('sound.custom_delete', { name }))}">${escapeHTML(t('sound.delete'))}</button>` : ''}
</li>`;

    const applyPreviewState = (state) => {
        if (disposed) return;
        const selected = getSelectedRingtone(activeKind);
        const usedOther = getSelectedRingtone(otherKind(activeKind));
        root.querySelectorAll('.mcs-sound-item').forEach((item) => {
            const id = item.dataset.soundId;
            const active = state.id === id && (state.playing || state.loading);
            item.classList.toggle('is-playing', active);
            const icon = item.querySelector('[data-sound-icon]');
            if (icon) icon.textContent = active ? (state.loading ? '…' : '■') : (id === SILENT_RINGTONE.id ? '—' : '▶');
            const stateText = item.querySelector('[data-sound-state]');
            if (stateText) stateText.textContent = id === selected ? t('sound.selected') : '';
            item.classList.toggle('is-selected', id === selected);
            item.classList.toggle('is-used-other', id === usedOther && id !== selected);
            let badge = item.querySelector('.mcs-sound-item-badge');
            if (id === usedOther && id !== selected) {
                if (!badge) {
                    const nameEl = item.querySelector('.mcs-sound-item-name');
                    badge = document.createElement('span');
                    badge.className = 'mcs-sound-item-badge';
                    if (nameEl) nameEl.after(badge);
                }
                badge.textContent = kindLabel(otherKind(activeKind));
            } else if (badge) {
                badge.remove();
            }
            const btn = item.querySelector('[data-sound-select]');
            if (btn) btn.setAttribute('aria-checked', String(id === selected));
        });
    };

    const renderKindTabs = () => {
        for (const kind of ['incoming', 'outgoing']) {
            const tab = root.querySelector(`[data-sound-kind="${kind}"]`);
            if (!tab) continue;
            const active = kind === activeKind;
            tab.classList.toggle('is-active', active);
            tab.setAttribute('aria-selected', String(active));
            const nameEl = tab.querySelector('[data-sound-kind-name]');
            if (nameEl) nameEl.textContent = nameOf(getSelectedRingtone(kind));
        }
        const noteEl = root.querySelector('[data-sound-kind-note]');
        if (noteEl) noteEl.textContent = kindNote(activeKind);
    };

    const renderList = () => {
        if (disposed || !listEl) return;
        const selected = getSelectedRingtone(activeKind);
        const usedOther = getSelectedRingtone(otherKind(activeKind));
        const rows = [];
        if (packState === 'loading') {
            rows.push(`<li class="mcs-sound-item mcs-sound-item-loading">${escapeHTML(t('sound.pack_loading'))}</li>`);
        } else if (packState === 'error') {
            rows.push(`<li class="mcs-sound-item mcs-sound-item-error"><button type="button" class="mcs-sound-item-btn" data-sound-retry><span class="mcs-sound-item-name">${escapeHTML(t('sound.pack_error'))}</span><span class="mcs-sound-item-state">${escapeHTML(t('sound.retry'))}</span></button></li>`);
        } else if (packState === 'ready') {
            for (const track of getSoundsPackTracks()) {
                rows.push(itemMarkup({ id: track.ringtoneId, name: track.name, selected: selected === track.ringtoneId, usedByOther: usedOther === track.ringtoneId }));
            }
        }
        rows.push(itemMarkup({ id: SILENT_RINGTONE.id, name: SILENT_RINGTONE.name, selected: selected === SILENT_RINGTONE.id, usedByOther: usedOther === SILENT_RINGTONE.id, icon: '—' }));
        listEl.innerHTML = rows.join('');
        renderKindTabs();
        applyPreviewState(getPreviewState());
    };

    const renderCustom = () => {
        if (disposed || !customListEl) return;
        const selected = getSelectedRingtone(activeKind);
        const usedOther = getSelectedRingtone(otherKind(activeKind));
        if (!customItems.length) {
            customListEl.innerHTML = `<li class="mcs-sound-empty">${escapeHTML(t('sound.custom_empty'))}</li>`;
            return;
        }
        customListEl.innerHTML = customItems.map((item) => itemMarkup({
            id: item.ringtoneId,
            name: item.name,
            selected: selected === item.ringtoneId,
            usedByOther: usedOther === item.ringtoneId,
            deletable: true,
        })).join('');
        applyPreviewState(getPreviewState());
    };

    const setStatus = (text, kind = '') => {
        if (!statusEl) return;
        statusEl.textContent = text;
        statusEl.dataset.kind = kind;
    };

    const loadPack = () => {
        packState = 'loading';
        renderList();
        void loadSoundsPack()
            .then(() => {
                if (disposed) return;
                packState = 'ready';
                return Promise.all([
                    resolveRingtoneSelection('incoming'),
                    resolveRingtoneSelection('outgoing'),
                ]);
            })
            .then(() => {
                if (disposed) return;
                renderList();
                renderCustom();
            })
            .catch(() => {
                if (disposed) return;
                packState = 'error';
                renderList();
            });
    };

    const refreshCustom = async () => {
        customItems = await listCustomRingtones();
        if (disposed) return;
        renderCustom();
        renderKindTabs();
    };

    const handleSelect = (id) => {
        if (disposed) return;
        const state = getPreviewState();
        if (getSelectedRingtone(activeKind) === id && state.id === id && (state.playing || state.loading)) {
            stopPreview();
            setStatus('');
            return;
        }
        setSelectedRingtone(id, activeKind);
        renderList();
        renderCustom();
        renderKindTabs();
        if (id === SILENT_RINGTONE.id) {
            stopPreview();
            setStatus(t('sound.silent_selected'));
            return;
        }
        setStatus('');
        void previewRingtone(id, { kind: activeKind })
            .then((ok) => {
                if (!ok && !disposed && getSelectedRingtone(activeKind) === id) {
                    setStatus(t('sound.playback_failed'), 'error');
                }
            })
            .catch(() => {});
    };

    const selectKind = (kind) => {
        if (disposed || kind === activeKind || (kind !== 'incoming' && kind !== 'outgoing')) return;
        stopPreview();
        setStatus('');
        activeKind = kind;
        renderList();
        renderCustom();
    };

    root.addEventListener('click', (event) => {
        if (disposed) return;
        const kindTab = event.target.closest('[data-sound-kind]');
        if (kindTab) { selectKind(kindTab.dataset.soundKind); return; }
        if (event.target.closest('[data-sound-retry]')) { loadPack(); return; }
        const select = event.target.closest('[data-sound-select]');
        if (select) { handleSelect(select.dataset.soundSelect); return; }
        const del = event.target.closest('[data-sound-delete]');
        if (del) {
            const id = del.dataset.soundDelete;
            void removeCustomRingtone(id)
                .then(() => refreshCustom())
                .then(() => {
                    if (disposed) return;
                    renderList();
                    if (uploadStatusEl) uploadStatusEl.textContent = t('sound.deleted');
                })
                .catch(() => {});
        }
    }, signal ? { signal } : undefined);

    root.addEventListener('input', (event) => {
        if (disposed) return;
        if (event.target === volumeInput) {
            settings = setSoundVolume(volumeInput.value);
            if (volumeValue) volumeValue.textContent = `${settings.volume}%`;
            setRangeFill(volumeInput);
        }
    }, signal ? { signal } : undefined);

    root.addEventListener('change', (event) => {
        if (disposed) return;
        if (event.target === mutedInput) {
            settings = setSoundMuted(mutedInput.checked);
            if (volumeInput) volumeInput.disabled = settings.muted;
            root.querySelector('.mcs-sound-volume-row')?.classList.toggle('is-disabled', settings.muted);
            return;
        }
        if (event.target.matches('[data-sound-upload]')) {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            if (uploadStatusEl) uploadStatusEl.textContent = t('sound.checking');
            void addCustomRingtone(file)
                .then((result) => {
                    if (disposed) return;
                    if (!result?.ok) {
                        if (uploadStatusEl) uploadStatusEl.textContent = t(UPLOAD_ERRORS[result?.error] || 'sound.upload_error_generic');
                        return;
                    }
                    if (uploadStatusEl) uploadStatusEl.textContent = t('sound.added');
                    void refreshCustom();
                })
                .catch(() => {
                    if (!disposed && uploadStatusEl) uploadStatusEl.textContent = t('sound.upload_error_generic');
                });
        }
    }, signal ? { signal } : undefined);

    const unsubscribe = subscribePreviewState(applyPreviewState);
    renderList();
    if (customListEl) void refreshCustom();
    if (volumeInput) {
        volumeInput.value = String(settings.volume);
        volumeInput.disabled = settings.muted;
        root.querySelector('.mcs-sound-volume-row')?.classList.toggle('is-disabled', settings.muted);
        setRangeFill(volumeInput);
    }
    if (volumeValue) volumeValue.textContent = `${settings.volume}%`;
    if (mutedInput) mutedInput.checked = settings.muted;
    loadPack();

    return () => {
        disposed = true;
        listenerController?.abort();
        unsubscribe();
        stopPreview();
    };
}
