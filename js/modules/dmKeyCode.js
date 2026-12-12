import { t } from './i18n.js';
import { getCurrentUser } from '../state.js';
import { showAppConfirm } from '../utils/helpers.js';
import {
    dmKeySaveAllowed,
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
    let reauthPending = false;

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
        inputEl.disabled = locked || busy || reauthPending;
        resetBtn.classList.toggle('hidden', currentMode === 'setup' || currentMode === 'reset');
    };

    const focusInput = () => {
        if (currentMode !== 'locked') inputEl.focus({ preventScroll: true });
    };

    // 初回設定とリセットの前に、ログイン手段での本人確認を通す。
    const ensureReauth = async () => {
        try {
            if (await dmKeySaveAllowed()) return true;
        } catch (_) {
            // 状態が取れない場合は本人確認へ進む。
        }
        const { openLoginModal } = await import('./auth.js');
        return new Promise((resolve) => {
            void openLoginModal({
                mode: 'reauth',
                onSuccess: () => resolve(true),
                onCancel: () => resolve(false),
            }).then((opened) => {
                if (!opened) resolve(false);
            });
        });
    };

    const gateReauth = async () => {
        if (currentMode !== 'setup' && currentMode !== 'reset') return;
        reauthPending = true;
        busy = true;
        render();
        const ok = await ensureReauth();
        busy = false;
        reauthPending = !ok;
        if (!ok) errorEl.textContent = t('dm.key_code.reauth_required');
        render();
        if (ok) focusInput();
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

    const resetInput = () => {
        step = 'first';
        firstCode = '';
        inputEl.value = '';
    };

    // 別のモードの入力へ移る。
    const showMode = (mode) => {
        currentMode = mode;
        resetInput();
        errorEl.textContent = '';
        render();
        focusInput();
        void gateReauth();
    };

    const failInMode = (mode, message) => {
        currentMode = mode;
        resetInput();
        fail(message);
    };

    const submitUnlock = async (code) => {
        busy = true;
        render();
        try {
            await unlockDmKeyCode(userId, code);
        } catch (error) {
            busy = false;
            if (error?.locked) showMode('locked');
            else if (error?.code === 'not-configured') failInMode('setup', '');
            else if (error?.status === 403) fail(t('dm.key_code.wrong'));
            else fail(t('dm.key_code.failed'));
            return;
        }
        // 未確認のまま変更へ進んでいた場合は、続けて変更の入力へ移る。
        if (pendingChange) {
            pendingChange = false;
            busy = false;
            showMode('change');
            return;
        }
        onDone();
    };

    // setup / change / reset は新しいコードを2回入力して確定する。
    const submitNewCode = async (code) => {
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
            failInMode(currentMode, t('dm.key_code.mismatch'));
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
            if (currentMode === 'setup' && error?.status === 409) {
                failInMode('unlock', '');
            } else if (error?.data?.code === 'dm-key-reauth-required') {
                busy = false;
                reauthPending = true;
                render();
                void gateReauth().then(() => {
                    if (!reauthPending) void submitNewCode(code);
                });
            } else if (error?.data?.code === 'dm-key-proof-required') {
                // 未確認のまま変更へ進んだ場合は、先に入力へ誘導する
                pendingChange = currentMode === 'change';
                failInMode('unlock', '');
            } else {
                failInMode(currentMode, t('dm.key_code.failed'));
            }
        }
    };

    const submit = (code) => (
        currentMode === 'unlock' ? submitUnlock(code) : submitNewCode(code)
    );

    inputEl.addEventListener('input', () => {
        inputEl.value = inputEl.value.replace(/[^0-9]/g, '').slice(0, 6);
        errorEl.textContent = '';
        render();
        if (inputEl.value.length === 6 && !busy) {
            void submit(inputEl.value);
        }
    });
    cellsEl.addEventListener('click', () => {
        if (reauthPending && !busy) void gateReauth();
        else focusInput();
    });
    cellsEl.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            focusInput();
        }
    });
    resetBtn.addEventListener('click', async () => {
        const confirmed = await showAppConfirm(t('dm.key_code.reset_confirm'));
        if (!confirmed) return;
        showMode('reset');
    });
    cancelBtn?.addEventListener('click', () => onCancel());

    render();
    focusInput();
    void gateReauth();
}
