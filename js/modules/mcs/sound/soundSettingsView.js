// Sound settings view: ringtone picker (built-in / Nyaitter Sounds Pack / custom), volume and mute.

import {
    BUILTIN_RINGTONES,
    SILENT_RINGTONE,
    getSelectedRingtone,
    setSelectedRingtone,
    previewRingtone,
    stopPreview,
    getPreviewState,
    subscribePreviewState,
    loadSoundsPack,
    getSoundsPackTracks,
    describeRingtone,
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
    type: 'この形式には対応していません',
    size: '2MB までのファイルを選んでください',
    empty: 'ファイルが空です',
    decode: 'この端末では再生できません',
    short: '1秒以上の音を選んでください',
    long: '30秒以下の音を選んでください',
    count: '登録できるのは5件までです',
    quota: '空き容量が足りません',
    storage: '保存できませんでした',
};

const formatDuration = (seconds) => {
    const value = Number(seconds) || 0;
    if (value < 60) return `${Math.max(1, Math.round(value))}秒`;
    return `${Math.floor(value / 60)}分${Math.round(value % 60)}秒`;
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

const itemMarkup = ({ id, name, meta, selected: isSelected, deletable = false }) => `<li class="mcs-sound-item${isSelected ? ' is-selected' : ''}" data-sound-id="${escapeHTML(id)}">
    <button type="button" class="mcs-sound-item-btn" data-sound-select="${escapeHTML(id)}" role="radio" aria-checked="${isSelected ? 'true' : 'false'}">
        <span class="mcs-sound-item-icon" data-sound-icon aria-hidden="true">▶</span>
        <span class="mcs-sound-item-copy">
            <span class="mcs-sound-item-name">${escapeHTML(name)}</span>
            <span class="mcs-sound-item-meta">${escapeHTML(meta)}</span>
        </span>
        <span class="mcs-sound-item-state" data-sound-state>${isSelected ? '使用中' : ''}</span>
    </button>
    ${deletable ? `<button type="button" class="mcs-sound-item-delete" data-sound-delete="${escapeHTML(id)}" aria-label="${escapeHTML(name)} を削除">削除</button>` : ''}
</li>`;

/**
 * Renders and wires the sound picker inside root. Returns a cleanup function.
 */
export function mountSoundSettings(root) {
    if (!root) return () => {};
    let disposed = false;
    let packState = 'idle';
    let customItems = [];
    let settings = getSoundSettings();
    let nowRequest = 0;
    const listenerController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const signal = listenerController?.signal;

    root.innerHTML = `<div class="mcs-sound">
        <section class="mcs-sound-block nui-card">
            <div class="mcs-sound-block-head">
                <h4 class="mcs-sound-block-title">着信音</h4>
                <p class="mcs-sound-now" data-sound-now></p>
            </div>
            <ul class="mcs-sound-list" data-sound-list role="radiogroup" aria-label="着信音"></ul>
            <p class="mcs-sound-status" data-sound-status role="status" aria-live="polite"></p>
        </section>
        <section class="mcs-sound-block nui-card">
            <h4 class="mcs-sound-block-title">音量</h4>
            <div class="mcs-sound-volume-row">
                <input type="range" class="mcs-sound-volume-slider" min="0" max="100" step="1" data-sound-volume aria-label="着信音の音量">
                <output class="mcs-sound-volume-value" data-sound-volume-value></output>
            </div>
            <label class="mcs-sound-switch-row nui-toggle">
                <span class="mcs-sound-switch-copy nui-toggle-label">消音</span>
                <input type="checkbox" class="nui-toggle-input" role="switch" data-sound-muted>
                <span class="nui-toggle-track" aria-hidden="true"><span class="nui-toggle-thumb"></span></span>
            </label>
        </section>
        <section class="mcs-sound-block nui-card">
            <h4 class="mcs-sound-block-title">カスタム着信音</h4>
            <p class="mcs-sound-block-note">この端末に保存されます</p>
            <ul class="mcs-sound-list mcs-sound-custom-list" data-sound-custom-list></ul>
            <label class="mcs-sound-upload nui-button">
                <input type="file" class="mcs-sound-upload-input" accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/webm,audio/aac,.mp3,.ogg,.opus,.wav,.m4a,.aac,.webm" data-sound-upload>
                <span class="mcs-sound-upload-label">ファイルを選ぶ</span>
            </label>
            <p class="mcs-sound-status" data-sound-upload-status role="status" aria-live="polite"></p>
        </section>
        <p class="mcs-sound-credit">Nyaitter Sounds — CC BY-SA 4.0（sounds.nyaitter.jp）</p>
    </div>`;

    const listEl = root.querySelector('[data-sound-list]');
    const statusEl = root.querySelector('[data-sound-status]');
    const uploadStatusEl = root.querySelector('[data-sound-upload-status]');
    const customListEl = root.querySelector('[data-sound-custom-list]');
    const nowEl = root.querySelector('[data-sound-now]');
    const volumeInput = root.querySelector('[data-sound-volume]');
    const volumeValue = root.querySelector('[data-sound-volume-value]');
    const mutedInput = root.querySelector('[data-sound-muted]');

    const applyPreviewState = (state) => {
        if (disposed) return;
        const selected = getSelectedRingtone();
        root.querySelectorAll('.mcs-sound-item').forEach((item) => {
            const id = item.dataset.soundId;
            const active = state.id === id && (state.playing || state.loading);
            item.classList.toggle('is-playing', active);
            const icon = item.querySelector('[data-sound-icon]');
            if (icon) icon.textContent = active ? (state.loading ? '…' : '■') : '▶';
            const stateText = item.querySelector('[data-sound-state]');
            if (stateText) stateText.textContent = id === selected ? '使用中' : '';
            const btn = item.querySelector('[data-sound-select]');
            if (btn) btn.setAttribute('aria-checked', String(id === selected));
        });
        if (nowEl) {
            const request = ++nowRequest;
            void describeRingtone(selected)
                .then((info) => {
                    if (disposed || !nowEl || request !== nowRequest) return;
                    nowEl.textContent = `使用中: ${info.name}`;
                })
                .catch(() => {});
        }
    };

    const renderList = () => {
        if (disposed || !listEl) return;
        const selected = getSelectedRingtone();
        const rows = [];
        for (const tone of BUILTIN_RINGTONES) {
            rows.push(itemMarkup({ id: tone.id, name: tone.name, meta: `内蔵 · ${tone.desc}`, selected: selected === tone.id }));
        }
        if (packState === 'loading') {
            rows.push('<li class="mcs-sound-item mcs-sound-item-loading"><span class="mcs-sound-item-icon" aria-hidden="true">…</span><span class="mcs-sound-item-copy"><span class="mcs-sound-item-name">Nyaitter Sounds</span><span class="mcs-sound-item-meta">読み込み中</span></span></li>');
        } else if (packState === 'error') {
            rows.push('<li class="mcs-sound-item mcs-sound-item-error"><button type="button" class="mcs-sound-item-btn" data-sound-retry><span class="mcs-sound-item-copy"><span class="mcs-sound-item-name">Nyaitter Sounds</span><span class="mcs-sound-item-meta">読み込めませんでした · タップして再試行</span></span></button></li>');
        } else if (packState === 'ready') {
            for (const track of getSoundsPackTracks()) {
                rows.push(itemMarkup({ id: track.ringtoneId, name: track.name, meta: 'Nyaitter Sounds', selected: selected === track.ringtoneId }));
            }
        }
        rows.push(itemMarkup({ id: SILENT_RINGTONE.id, name: SILENT_RINGTONE.name, meta: SILENT_RINGTONE.desc, selected: selected === SILENT_RINGTONE.id }));
        listEl.innerHTML = rows.join('');
        applyPreviewState(getPreviewState());
    };

    const renderCustom = () => {
        if (disposed || !customListEl) return;
        const selected = getSelectedRingtone();
        if (!customItems.length) {
            customListEl.innerHTML = '<li class="mcs-sound-empty">まだ追加されていません</li>';
            return;
        }
        customListEl.innerHTML = customItems.map((item) => itemMarkup({
            id: item.ringtoneId,
            name: item.name,
            meta: `カスタム · ${formatDuration(item.durationSec)}`,
            selected: selected === item.ringtoneId,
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
                renderList();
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
    };

    const handleSelect = (id) => {
        if (disposed) return;
        const state = getPreviewState();
        if (getSelectedRingtone() === id && state.id === id && (state.playing || state.loading)) {
            stopPreview();
            setStatus('');
            return;
        }
        setSelectedRingtone(id);
        renderList();
        renderCustom();
        if (id === 'mute') {
            stopPreview();
            setStatus('着信音を鳴らしません');
            return;
        }
        setStatus('');
        void previewRingtone(id)
            .then((ok) => {
                if (!ok && !disposed && getSelectedRingtone() === id) setStatus('この端末では再生できません', 'error');
            })
            .catch(() => {});
    };

    root.addEventListener('click', (event) => {
        if (disposed) return;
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
                    if (uploadStatusEl) uploadStatusEl.textContent = '削除しました';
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
            if (uploadStatusEl) uploadStatusEl.textContent = '確認中…';
            void addCustomRingtone(file)
                .then((result) => {
                    if (disposed) return;
                    if (!result?.ok) {
                        if (uploadStatusEl) uploadStatusEl.textContent = UPLOAD_ERRORS[result?.error] || '追加できませんでした';
                        return;
                    }
                    if (uploadStatusEl) uploadStatusEl.textContent = '追加しました';
                    void refreshCustom();
                })
                .catch(() => {
                    if (!disposed && uploadStatusEl) uploadStatusEl.textContent = '追加できませんでした';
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
        const state = getPreviewState();
        if ((state.playing || state.loading) && !state.incoming) stopPreview();
    };
}
