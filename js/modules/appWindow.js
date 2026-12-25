import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import { replaceHash } from './hashNav.js';
import '../iconsExtra.js';

// Tab-compatible replacement for the original floating AppWindow. The original
// call panel (callsCore.js / callView.js) stays unchanged and keeps using this
// constructor, but the panel is hosted inside #call-content instead of a window.
export class AppWindow {
    constructor({ element, header, title, icon = ICONS.phone, onClose, onMinimize, maximized = true } = {}) {
        this.element = element;
        this.header = header;
        this.title = title;
        this.onClose = onClose;
        this.onMinimize = onMinimize;
        this.maximized = maximized;
        this.bounds = { x: 0, y: 0, width: element?.offsetWidth || 0, height: element?.offsetHeight || 0 };

        element.classList.add('app-window');
        element.setAttribute('data-maximized', 'true');
        header?.classList.add('app-window-header');

        this.controls = document.createElement('div');
        this.controls.className = 'app-window-controls';
        this.controls.innerHTML = `<button type="button" data-window-action="minimize" aria-label="${t('call.minimize')}" title="${t('call.minimize')}">${ICONS.minimize}</button><button type="button" data-window-action="close" aria-label="${t('common.close')}" title="${t('common.close')}">${ICONS.close}</button>`;
        this.controls.querySelector('[data-window-action="minimize"]')?.addEventListener('click', () => this.minimize());
        this.controls.querySelector('[data-window-action="close"]')?.addEventListener('click', () => this.close());
        header?.append(this.controls);

        const host = document.getElementById('call-content');
        if (host) host.replaceChildren(element);
        else document.body.append(element);

        this.show();
        // dialog.show() focuses its first control; keep the panel itself focused
        // so the close button does not open with a visible focus ring.
        element.tabIndex = -1;
        try { element.focus({ preventScroll: true }); } catch (_) {}
    }

    close() {
        if (typeof this.onClose === 'function') this.onClose();
        this.leaveScreen();
    }

    minimize() {
        if (typeof this.onMinimize === 'function') this.onMinimize();
        this.leaveScreen();
    }

    // In the original window UI, closing/minimizing the window left the app below.
    // In the tab UI, return to the DM/stage screen instead of an empty tab.
    // 通話の履歴を通話先の画面に置き換え、Back で通話へ戻らないようにする。
    leaveScreen() {
        const match = String(window.location.hash || '').match(/^#call\/(dm|stage)\/(.+)$/);
        if (match) {
            replaceHash(match[1] === 'stage'
                ? `#stage/${match[2]}`
                : `#dm/${match[2]}`);
        }
    }

    show() {
        const element = this.element;
        if (!element) return;
        element.removeAttribute('hidden');
        if (typeof element.show === 'function' && !element.open) {
            try { element.show(); } catch (_) { element.setAttribute('open', ''); }
        }
    }

    toggleMaximize() {
        // Always fills the tab host.
    }

    render() {
        // Fixed to the tab host.
    }

    destroy() {
        this.element?.remove();
    }
}
