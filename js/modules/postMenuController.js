import { decorateMenuButtons } from '../icons.js';
import { registerPostMenuController } from '../utils/postMenuBridge.js';
import {
    prepareMenuSurfaceOpen, closeMenuSurface, isMenuSurfaceOpen,
    positionMenuSurface, clearMenuSurfacePosition,
} from '../utils/menuSurface.js';

function close(menu) {
    closeMenuSurface(menu, { onFinish: () => {
        menu.classList.remove('post-menu-popover');
        clearMenuSurfacePosition(menu);
    } });
}

function closeAll() {
    const menus = document.querySelectorAll('.post-menu.is-visible:not(.is-closing)');
    for (const menu of menus) close(menu);
    return menus.length > 0;
}

function toggle(menu, button, focusFirst = false) {
    if (!menu) return;
    decorateMenuButtons(menu);
    const visible = isMenuSurfaceOpen(menu);
    closeAll();
    if (visible) return;
    prepareMenuSurfaceOpen(menu, button);
    menu.style.inset = '';
    menu.classList.add('post-menu-popover', 'is-visible');
    if (!button) return;
    positionMenuSurface(menu, button);
    if (focusFirst) menu.querySelector('button:not(:disabled),a[href]')?.focus({ preventScroll: true });
}

registerPostMenuController({ toggle, close, closeAll });
