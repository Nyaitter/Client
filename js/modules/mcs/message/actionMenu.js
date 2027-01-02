import { prepareMenuSurfaceOpen, closeMenuSurface, isMenuSurfaceOpen, positionMenuSurface, clearMenuSurfacePosition } from '../../../utils/menuSurface.js';
import { trackAnchoredElement } from '../../../utils/anchorPosition.js';

// Both the list filter and room context menu use the ordinary anchored surface;
// portal it outside the header's glass containing block.
export function createDmActionMenu({ className, id, label, onAction }) {
    const menu = document.createElement('div');
    menu.className = `nui-menu-surface mcs-msg-actionmenu ${className}`;
    if (id) menu.id = id;
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', label);
    let anchor = null;
    let controller = null;
    const items = () => [...menu.querySelectorAll('[role^="menuitem"]:not(:disabled)')];
    const close = ({ restoreFocus = false, immediate = false } = {}) => {
        controller?.abort();
        controller = null;
        anchor = null;
        closeMenuSurface(menu, { hide: true, restoreFocus, immediate, onFinish: () => {
            clearMenuSurfacePosition(menu);
            menu.remove();
        } });
    };
    const open = (trigger, html, selected = null) => {
        if (!trigger?.isConnected || !trigger.getClientRects().length) return;
        controller?.abort();
        controller = new AbortController();
        const { signal } = controller;
        anchor = trigger;
        menu.innerHTML = html;
        document.body.append(menu);
        prepareMenuSurfaceOpen(menu, trigger);
        menu.classList.add('is-visible');
        const position = () => {
            if (!anchor?.isConnected || !anchor.getClientRects().length || anchor.closest('[inert]')) {
                close({ immediate: true });
                return;
            }
            positionMenuSurface(menu, anchor);
        };
        trackAnchoredElement(position, signal, { defer: true, ignoreScrollWithin: menu, anchor: trigger });
        (selected ? menu.querySelector(selected) : items()[0])?.focus({ preventScroll: true });
        document.addEventListener('pointerdown', event => {
            if (!menu.contains(event.target) && !trigger.contains(event.target)) close();
        }, { capture: true, signal });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close({ restoreFocus: true });
            } else if (event.key === 'Tab') close();
        }, { capture: true, signal });
        menu.addEventListener('keydown', event => {
            const all = items();
            if (!all.length) return;
            const current = all.indexOf(document.activeElement);
            let index;
            if (event.key === 'Home') index = 0;
            else if (event.key === 'End') index = all.length - 1;
            else if (event.key === 'ArrowDown') index = (current + 1) % all.length;
            else if (event.key === 'ArrowUp') index = (current <= 0 ? all.length : current) - 1;
            else return;
            event.preventDefault();
            all[index].focus({ preventScroll: true });
        }, { signal });
        menu.addEventListener('click', event => {
            const item = event.target.closest('[role^="menuitem"]');
            if (item && menu.contains(item)) onAction?.(item);
        }, { signal });
    };
    return { element: menu, open, close, isOpen: () => isMenuSurfaceOpen(menu), getAnchor: () => anchor };
}
