import { showLoadingStatus } from '../utils/loadingIndicator.js';
import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { currentCallRoute, mountCallScreen } from '../modules/calls.js';
import { escapeHTML } from '../utils/helpers.js';
import { getActiveScreenContext, showScreenCompat } from '../screenManager.js';

export async function showCallScreen(kind, id, showScreenFn) {
    const route = currentCallRoute(kind, id);
    if (!route) return;
    showScreenCompat('call-screen', showScreenFn);
    const context = getActiveScreenContext();
    const container = document.getElementById('call-content');
    if (!container || context?.screenId !== 'call-screen') return;
    DOM.pageHeaderMain.innerHTML = '';

    // 他のルームの再生中のメディアを含むため、画面全体を置き換えない。
    const notice = document.createElement('div');
    notice.className = 'call-error nui-empty-text';
    notice.setAttribute('role', 'status');
    showLoadingStatus(notice);
    container.append(notice);
    context.addCleanup(() => notice.remove());
    try {
        await mountCallScreen(route, container, context);
        notice.remove();
    } catch (error) {
        if (context.signal.aborted) return;
        notice.removeAttribute('role');
        notice.innerHTML = `<p role="alert">${escapeHTML(error.message)}</p><a class="nui-button-secondary" href="${escapeHTML(route.room)}">${t('admin.back_label')}</a>`;
    }
}
