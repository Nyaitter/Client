import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import '../iconsExtra.js';

// 非表示の間も通話ごとのメディアと入力中の内容を保持する。
export class AppWindow {
    constructor({ host, element, title, onClose, onMinimize }) {
        this.element = element;
        this.title = title;
        element.classList.add('app-window');
        element.setAttribute('data-maximized', 'true');
        element.tabIndex = -1;
        const header = element.querySelector('.call-panel-header');
        header.classList.add('app-window-header');
        const controls = document.createElement('div');
        controls.className = 'app-window-controls';
        controls.innerHTML = `<button type="button" data-window-action="minimize" aria-label="${t('call.minimize')}" title="${t('call.minimize')}">${ICONS.minimize}</button><button type="button" data-window-action="close" aria-label="${t('common.close')}" title="${t('common.close')}">${ICONS.close}</button>`;
        controls.querySelector('[data-window-action="minimize"]').addEventListener('click', onMinimize);
        this.closeButton = controls.querySelector('[data-window-action="close"]');
        this.closeButton.addEventListener('click', onClose);
        header.append(controls);
        host.append(element);
    }

    show() {
        this.element.classList.remove('hidden');
        if (!this.element.open) this.element.show();
        this.element.focus({ preventScroll: true });
    }

    hide() {
        this.element.classList.add('hidden');
    }

    setJoined() {
        this.closeButton.title = t('call.close_leave');
        this.closeButton.setAttribute('aria-label', this.closeButton.title);
    }
}
