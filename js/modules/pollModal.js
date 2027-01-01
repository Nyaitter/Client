import { t } from './i18n.js';
import { closeButton } from '../utils/uiControls.js';
import { escapeHTML, enhanceDateTimeLocal, showAppAlert } from '../utils/helpers.js';

import { generateComposerAttachmentId, renderPollAttachmentPreviews } from './composer.js';

export function openCreatePollModal(container, pollId = null) {
    let existingModal = document.getElementById('create-poll-modal');
    if (existingModal) existingModal.remove();

    const modal = document.createElement('div');
    modal.id = 'create-poll-modal';
    modal.className = 'modal-overlay nui-modal-backdrop';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const initialPoll = pollId
        ? (container._attachedPolls || []).find((poll) => poll.id === pollId) || null
        : null;
    const initialTitle = initialPoll?.title || '';
    let initialOptions = initialPoll?.options && initialPoll.options.length >= 2
        ? initialPoll.options.map((o) => o.text)
        : ['', ''];
    const initialAllowMultiple = initialPoll?.allow_multiple || false;
    const initialAllowOther = initialPoll?.allow_other || false;
    const initialShowResults = initialPoll?.show_results_before_voting ?? true;

    modal.innerHTML = `
        <div class="poll-modal-content nui-modal">
            ${closeButton({ id: 'poll-modal-close-btn' })}
            <div class="poll-modal-title nui-modal-title">${t('post.poll_create')}</div>
            
            <div class="poll-field-group">
                <label class="poll-field-label" for="poll-title-input">${t('post.poll_title_label')}</label>
                <input type="text" id="poll-title-input" class="poll-text-input nui-input" placeholder="${t('post.poll_title_placeholder')}" value="${escapeHTML(initialTitle)}">
            </div>

            <div class="poll-field-group">
                <label class="poll-field-label">${t('post.poll_options_label')}</label>
                <div class="poll-options-list" id="poll-options-list"></div>
                <button type="button" class="poll-add-option-btn" id="poll-add-option-btn">${t('post.poll_add_option')}</button>
            </div>

            <div class="poll-field-group">
                <label class="poll-field-label">${t('post.poll_duration_label')}</label>
                <div class="poll-duration-tabs">
                    <button type="button" class="poll-duration-tab-btn active" data-duration-tab="relative">${t('post.poll_duration_relative')}</button>
                    <button type="button" class="poll-duration-tab-btn" data-duration-tab="absolute">${t('post.schedule_absolute')}</button>
                    <button type="button" class="poll-duration-tab-btn" data-duration-tab="unlimited">${t('post.poll_unlimited')}</button>
                </div>
                <div id="poll-duration-relative" class="poll-duration-content">
                    <select id="poll-relative-select" class="poll-text-input nui-input">
                        <option value="1h">${t('post.duration_1h')}</option>
                        <option value="6h">${t('post.duration_6h')}</option>
                        <option value="12h">${t('post.duration_12h')}</option>
                        <option value="1d" selected>${t('post.duration_1d')}</option>
                        <option value="3d">${t('post.duration_3d')}</option>
                        <option value="7d">${t('post.duration_7d')}</option>
                    </select>
                </div>
                <div id="poll-duration-absolute" class="poll-duration-content hidden">
                    <input type="datetime-local" id="poll-datetime-input" class="poll-text-input nui-input">
                </div>
                <div id="poll-duration-unlimited" class="poll-duration-content hidden">
                    <p style="font-size: 0.85rem; color: var(--secondary-text-color); margin: 0.4rem 0;">${t('post.poll_unlimited_desc')}</p>
                </div>
            </div>

            <div class="poll-field-group">
                <label class="poll-field-label">${t('post.poll_settings_label')}</label>
                <label class="poll-checkbox-label">
                    <input type="checkbox" id="poll-allow-multiple" ${initialAllowMultiple ? 'checked' : ''}>
                    <span>${t('post.poll_allow_multiple')}</span>
                </label>
                <label class="poll-checkbox-label">
                    <input type="checkbox" id="poll-allow-other" ${initialAllowOther ? 'checked' : ''}>
                    <span>${t('post.poll_allow_other')}</span>
                </label>
                <label class="poll-checkbox-label">
                    <input type="checkbox" id="poll-show-results" ${initialShowResults ? 'checked' : ''}>
                    <span>${t('post.poll_show_results_before')}</span>
                </label>
            </div>

            <div class="poll-modal-actions">
                <button type="button" class="poll-btn-cancel nui-button-secondary" data-nui="button-secondary" id="poll-btn-cancel">${t('common.cancel')}</button>
                <button type="button" class="poll-btn-submit nui-button" data-nui="button" id="poll-btn-submit">${t('post.poll_add')}</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const optionsList = modal.querySelector('#poll-options-list');
    const addOptionBtn = modal.querySelector('#poll-add-option-btn');
    const titleInput = modal.querySelector('#poll-title-input');

    function renderOptions() {
        optionsList.innerHTML = '';
        initialOptions.forEach((optText, index) => {
            const row = document.createElement('div');
            row.className = 'poll-option-input-row';
            row.innerHTML = `
                <input type="text" class="poll-text-input poll-opt-input nui-input" placeholder="${t('post.poll_option_placeholder', { n: index + 1 })}" value="${escapeHTML(optText)}">
                ${initialOptions.length > 2 ? `<button type="button" class="poll-option-remove-btn" title="${t('post.delete')}">×</button>` : ''}
            `;
            row.querySelector('.poll-opt-input').addEventListener('input', (e) => {
                initialOptions[index] = e.target.value;
            });
            row.querySelector('.poll-option-remove-btn')?.addEventListener('click', () => {
                initialOptions.splice(index, 1);
                renderOptions();
            });
            optionsList.appendChild(row);
        });

        if (initialOptions.length >= 10) {
            addOptionBtn.classList.add('hidden');
        } else {
            addOptionBtn.classList.remove('hidden');
        }
    }

    renderOptions();

    addOptionBtn.addEventListener('click', () => {
        if (initialOptions.length < 10) {
            initialOptions.push('');
            renderOptions();
            const inputs = optionsList.querySelectorAll('.poll-opt-input');
            inputs[inputs.length - 1]?.focus();
        }
    });

    // 期限タブ切り替え
    let activeDurationTab = 'relative';
    const durationTabBtns = modal.querySelectorAll('.poll-duration-tab-btn');
    const durationContents = {
        relative: modal.querySelector('#poll-duration-relative'),
        absolute: modal.querySelector('#poll-duration-absolute'),
        unlimited: modal.querySelector('#poll-duration-unlimited'),
    };

    durationTabBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            activeDurationTab = btn.dataset.durationTab;
            durationTabBtns.forEach((b) => b.classList.toggle('active', b === btn));
            Object.keys(durationContents).forEach((key) => {
                durationContents[key].classList.toggle('hidden', key !== activeDurationTab);
            });
        });
    });

    // 初期の日時指定値を設定
    const dtInput = modal.querySelector('#poll-datetime-input');
    const defaultDate = new Date(Date.now() + 24 * 3600 * 1000);
    const tzOffset = defaultDate.getTimezoneOffset() * 60000;
    dtInput.value = new Date(defaultDate.getTime() - tzOffset).toISOString().slice(0, 16);
    enhanceDateTimeLocal(dtInput);

    const closeModal = () => modal.remove();
    modal.querySelector('#poll-modal-close-btn').addEventListener('click', closeModal);
    modal.querySelector('#poll-btn-cancel').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    // 投票追加ボタン押下
    modal.querySelector('#poll-btn-submit').addEventListener('click', () => {
        const title = titleInput.value.trim();
        const validOptions = initialOptions
            .map((t, idx) => ({ id: idx + 1, text: t.trim() }))
            .filter((o) => o.text.length > 0);

        if (validOptions.length < 2) {
            return showAppAlert(t('post.poll_options_required'));
        }

        let expiresAt = null;
        if (activeDurationTab === 'relative') {
            const relVal = modal.querySelector('#poll-relative-select').value;
            const now = Date.now();
            const durations = {
                '1h': 1 * 3600 * 1000,
                '6h': 6 * 3600 * 1000,
                '12h': 12 * 3600 * 1000,
                '1d': 24 * 3600 * 1000,
                '3d': 3 * 24 * 3600 * 1000,
                '7d': 7 * 24 * 3600 * 1000,
            };
            expiresAt = new Date(now + (durations[relVal] || durations['1d'])).toISOString();
        } else if (activeDurationTab === 'absolute') {
            const dtVal = dtInput.value;
            if (!dtVal) return showAppAlert(t('post.poll_deadline_required'));
            const targetDate = new Date(dtVal);
            if (targetDate.getTime() <= Date.now()) {
                return showAppAlert(t('post.poll_future_required'));
            }
            expiresAt = targetDate.toISOString();
        } else {
            expiresAt = null; // 無制限
        }

        const allowMultiple = modal.querySelector('#poll-allow-multiple').checked;
        const allowOther = modal.querySelector('#poll-allow-other').checked;
        const showResults = modal.querySelector('#poll-show-results').checked;

        const pollData = {
            title: title || t('post.poll_fallback'),
            options: validOptions,
            allow_multiple: allowMultiple,
            allow_other: allowOther,
            show_results_before_voting: showResults,
            expires_at: expiresAt,
        };

        if (initialPoll) {
            Object.assign(initialPoll, pollData);
        } else {
            if (!Array.isArray(container._attachedPolls)) container._attachedPolls = [];
            container._attachedPolls.push({
                id: generateComposerAttachmentId(container),
                ...pollData,
            });
        }

        renderPollAttachmentPreviews(container);
        closeModal();
    });
}
