import { activateScreen, onScreenCleanup } from '../screenManager.js';
import { t } from '../modules/i18n.js';
import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { clientVersionPanel, loadClientSettings } from '../modules/clientVersion.js';

export async function showClientVersionsScreen(showScreenFn) {
    if (typeof showScreenFn !== 'function') {
        showScreenFn = activateScreen;
    }
    if (DOM.pageHeaderMain) {
        DOM.pageHeaderMain.innerHTML = `
        <div class="header-with-back-button">
            <button class="header-back-btn" data-action="history-back" aria-label="${t('common.back')}">${ICONS.back}</button>
            <h2 id="page-title">${t('settings.group.client.title')}</h2>
        </div>`;
    }
    const screen = document.getElementById('settings-screen');
    if (!screen) return;
    screen.innerHTML = clientVersionPanel();
    showScreenFn('settings-screen');
    document.body.classList.add('client-versions-screen');
    onScreenCleanup(() => document.body.classList.remove('client-versions-screen'));
    await loadClientSettings();
}
