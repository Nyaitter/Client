import { t } from './i18n.js';
import { getCurrentUser } from '../state.js';
import { showAppConfirm } from '../utils/helpers.js';
import {
    setupDmKeyCode,
    unlockDmKeyCode,
    changeDmKeyCode,
    resetDmKeyCode,
} from './dmCrypto.js';

// 6桁のキーコード入力。マスは打った分だけ塗りつぶされる。
export function renderDmKeyCode(container, { mode, onDone, onCancel = null }) {
    const userId = getCurrentUser()?.id;
    let currentMode = mode;
    let pendingChange = false;
    let step = 'first';
    let firstCode = '';
    let busy = false;

    container.innerHTML = `
        <div class="dm-key-code">
            <p class="dm-key-code-title"></p>
            <div class="dm-key-code-cells" role="button" tabindex="0" aria-label="${t('dm.key_code.cells_label')}">
                ${'<span class="dm-key-code-cell"></span>'.repeat(6)}
            </div>
            <input class="dm-key-code-input" type="text" inputmode="numeric" pattern="[0-9]*"
                autocomplete="one-time-code" maxlength="6" aria-label="${t('dm.key_code.cells_label')}">
            <p class="dm-key-code-error" role="alert"></p>
            <div class="dm-key-code-actions">
                <button type="button" class="dm-key-code-reset nui-button-secondary">${t('dm.key_code.reset')}</button>
                ${onCancel ? `<button type="button" class="dm-key-code-cancel nui-button-secondary">${t('common.cancel')}</button>` : ''}
            </div>
        </div>
    `;

    const titleEl = container.querySelector('.dm-key-code-title');
    const cellsEl = container.querySelector('.dm-key-code-cells');
    const cellEls = [...container.querySelectorAll('.dm-key-code-cell')];
    const inputEl = container.querySelector('.dm-key-code-input');
    const errorEl = container.querySelector('.dm-key-code-error');
    const resetBtn = container.querySelector('.dm-key-code-reset');
    const cancelBtn = container.querySelector('.dm-key-code-cancel');

    const titleFor = () => {
        if (currentMode === 'locked') return t('dm.key_code.locked');
        if (step === 'confirm') return t('dm.key_code.confirm');
        if (currentMode === 'setup') return t('dm.key_code.setup');
        if (currentMode === 'change') return t('dm.key_code.change');
        if (currentMode === 'reset') return t('dm.key_code.setup');
        return t('dm.key_code.unlock');
    };

    const render = () => {
        titleEl.textContent = titleFor();
        const length = inputEl.value.length;
        cellEls.forEach((cell, index) => {
            cell.classList.toggle('is-filled', index < length);
        });
        const locked = currentMode === 'locked';
        cellsEl.classList.toggle('is-locked', locked);
        inputEl.disabled = locked || busy;
        resetBtn.classList.toggle('hidden', currentMode === 'setup' || currentMode === 'reset');
    };

    const focusInput = () => {
        if (currentMode !== 'locked') inputEl.focus({ preventScroll: true });
    };

    const fail = (message) => {
        errorEl.textContent = message;
        cellsEl.classList.remove('is-error');
        void cellsEl.offsetWidth;
        cellsEl.classList.add('is-error');
        inputEl.value = '';
        render();
        focusInput();
    };

    const submit = async (code) => {
        if (currentMode === 'unlock') {
            busy = true;
            render();
            try {
                await unlockDmKeyCode(userId, code);
                if (pendingChange) {
                    pendingChange = false;
                    currentMode = 'change';
                    step = 'first';
                    firstCode = '';
                    inputEl.value = '';
                    errorEl.textContent = '';
                    busy = false;
                    render();
                    focusInput();
                    return;
                }
                onDone();
            } catch (error) {
                busy = false;
                if (error?.locked) {
                    currentMode = 'locked';
                    inputEl.value = '';
                    errorEl.textContent = '';
                    render();
                } else if (error?.code === 'not-configured') {
                    currentMode = 'setup';
                    step = 'first';
                    fail('');
                } else if (error?.status === 403) {
                    fail(t('dm.key_code.wrong'));
                } else {
                    fail(t('dm.key_code.failed'));
                }
            }
            return;
        }
        if (step === 'first') {
            firstCode = code;
            step = 'confirm';
            inputEl.value = '';
            errorEl.textContent = '';
            render();
            focusInput();
            return;
        }
        if (code !== firstCode) {
            step = 'first';
            firstCode = '';
            fail(t('dm.key_code.mismatch'));
            return;
        }
        busy = true;
        render();
        try {
            if (currentMode === 'setup') await setupDmKeyCode(userId, code);
            else if (currentMode === 'change') await changeDmKeyCode(userId, code);
            else if (currentMode === 'reset') await resetDmKeyCode(userId, code);
            onDone();
        } catch (error) {
            busy = false;
            step = 'first';
            firstCode = '';
            if (currentMode === 'setup' && error?.status === 409) {
                currentMode = 'unlock';
                fail('');
            } else if (error?.data?.code === 'dm-key-proof-required') {
                // 未確認のまま変更へ進んだ場合は、先に入力へ誘導する
                pendingChange = currentMode === 'change';
                currentMode = 'unlock';
                fail('');
            } else {
                fail(t('dm.key_code.failed'));
            }
        }
    };

    inputEl.addEventListener('input', () => {
        inputEl.value = inputEl.value.replace(/[^0-9]/g, '').slice(0, 6);
        errorEl.textContent = '';
        render();
        if (inputEl.value.length === 6 && !busy) {
            void submit(inputEl.value);
        }
    });
    cellsEl.addEventListener('click', focusInput);
    cellsEl.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            focusInput();
        }
    });
    resetBtn.addEventListener('click', async () => {
        const confirmed = await showAppConfirm(t('dm.key_code.reset_confirm'));
        if (!confirmed) return;
        currentMode = 'reset';
        step = 'first';
        firstCode = '';
        inputEl.value = '';
        errorEl.textContent = '';
        render();
        focusInput();
    });
    cancelBtn?.addEventListener('click', () => onCancel());

    render();
    focusInput();
}
