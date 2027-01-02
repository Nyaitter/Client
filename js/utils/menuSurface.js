// Shared anchored action-menu lifecycle. A closing menu is immediately inert,
// but its pixels remain until the common Modern motion finishes.
const closeTimers = new WeakMap();
const triggers = new WeakMap();
const CLOSE_MS = 260;

export function prepareMenuSurfaceOpen(menu, trigger) {
    if (!menu?.classList) return;
    clearTimeout(closeTimers.get(menu));
    closeTimers.delete(menu);
    const previous = triggers.get(menu);
    if (previous && previous !== trigger) previous.setAttribute('aria-expanded', 'false');
    menu.classList.remove('is-closing');
    menu.hidden = false;
    menu.inert = false;
    menu.removeAttribute('aria-hidden');
    if (trigger) {
        triggers.set(menu, trigger);
        trigger.setAttribute('aria-expanded', 'true');
    }
}

export function isMenuSurfaceOpen(menu) {
    return Boolean(menu?.classList.contains('is-visible') && !menu.classList.contains('is-closing'));
}

export function closeMenuSurface(menu, {
    restoreFocus = false, hide = false, immediate = false, onFinish = null,
} = {}) {
    if (!menu?.classList || (!isMenuSurfaceOpen(menu) && !immediate)) return false;
    const trigger = triggers.get(menu);
    trigger?.setAttribute('aria-expanded', 'false');
    if ((restoreFocus || menu.contains(document.activeElement)) && trigger?.isConnected && trigger.getClientRects().length) {
        trigger.focus({ preventScroll: true });
    }
    menu.inert = true;
    menu.setAttribute('aria-hidden', 'true');
    menu.classList.add('is-closing');
    clearTimeout(closeTimers.get(menu));
    const finish = () => {
        closeTimers.delete(menu);
        menu.classList.remove('is-visible', 'is-closing');
        if (hide) menu.hidden = true;
        onFinish?.();
    };
    if (immediate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) finish();
    else closeTimers.set(menu, setTimeout(finish, CLOSE_MS));
    return true;
}

// The viewport is the visual viewport; an embedded call can further restrict
// its conversation menu to its own pane without changing the placement rule.
export function positionMenuSurface(menu, trigger, { boundary = null } = {}) {
    if (!menu || !trigger) return;
    const margin = 8, gap = 4;
    const viewport = window.visualViewport;
    let leftEdge = viewport?.offsetLeft || 0, topEdge = viewport?.offsetTop || 0;
    let rightEdge = leftEdge + (viewport?.width || window.innerWidth);
    let bottomEdge = topEdge + (viewport?.height || window.innerHeight);
    let baseLeft = 0, baseTop = 0, scale = 1;
    if (boundary) {
        const rect = boundary.getBoundingClientRect();
        leftEdge = Math.max(leftEdge, rect.left); topEdge = Math.max(topEdge, rect.top);
        rightEdge = Math.min(rightEdge, rect.right); bottomEdge = Math.min(bottomEdge, rect.bottom);
        baseLeft = rect.left; baseTop = rect.top;
        scale = rect.width && boundary.offsetWidth ? rect.width / boundary.offsetWidth : 1;
    }
    const buttonRect = trigger.getBoundingClientRect();
    menu.style.maxWidth = `${Math.max(0, (rightEdge - leftEdge - margin * 2) / scale)}px`;
    menu.style.minWidth = `min(12rem, ${menu.style.maxWidth})`;
    menu.style.maxHeight = `${Math.max(0, (bottomEdge - topEdge - margin * 2) / scale)}px`;
    const menuWidth = menu.offsetWidth * scale || menu.getBoundingClientRect().width;
    const menuHeight = menu.offsetHeight * scale || menu.getBoundingClientRect().height;
    const left = Math.max(leftEdge + margin, Math.min(buttonRect.right - menuWidth, rightEdge - menuWidth - margin));
    const above = buttonRect.bottom + gap + menuHeight > bottomEdge - margin;
    const preferredTop = above ? buttonRect.top - menuHeight - gap : buttonRect.bottom + gap;
    const top = Math.max(topEdge + margin, Math.min(preferredTop, bottomEdge - menuHeight - margin));
    menu.style.setProperty('--menu-origin', above ? 'bottom right' : 'top right');
    menu.style.setProperty('--menu-offset', above ? '4.8px' : '-4.8px');
    menu.style.left = `${(left - baseLeft) / scale}px`;
    menu.style.top = `${(top - baseTop) / scale}px`;
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
}

export function clearMenuSurfacePosition(menu) {
    for (const name of ['top', 'right', 'bottom', 'left', 'max-height', 'max-width', 'min-width', '--menu-origin', '--menu-offset']) menu.style.removeProperty(name);
}
