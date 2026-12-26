import { getActiveScreenContext } from '../screenManager.js';

let activeTip = null;

function dismissTip(tip = activeTip) {
    if (!tip || tip !== activeTip) return;
    activeTip = null;
    clearTimeout(tip.closeTimer);
    tip.controller.abort();
    tip.removeScreenCleanup?.();
    tip.anchor.removeAttribute('aria-describedby');
    tip.element.remove();
}

function showTip(anchor, data, pinned = false) {
    if (activeTip?.anchor === anchor) {
        activeTip.pinned ||= pinned;
        clearTimeout(activeTip.closeTimer);
        return;
    }
    dismissTip();
    const element = document.createElement('div');
    element.id = 'profile-badge-tip';
    element.className = 'profile-badge-tip';
    element.setAttribute('role', 'tooltip');

    const title = document.createElement('strong');
    title.textContent = data.title;
    element.append(title);
    if (typeof data.flavor === 'string' && data.flavor.trim()) {
        const flavor = document.createElement('em');
        flavor.textContent = data.flavor;
        element.append(flavor);
    }
    const summary = document.createElement('p');
    summary.textContent = data.summary;
    element.append(summary);

    const controller = new AbortController();
    const tip = { anchor, element, controller, pinned, closeTimer: null };
    activeTip = tip;
    document.body.append(element);
    anchor.setAttribute('aria-describedby', element.id);

    const position = () => {
        if (!anchor.isConnected || !anchor.getClientRects().length) {
            dismissTip(tip);
            return;
        }
        const box = anchor.getBoundingClientRect();
        const viewport = window.visualViewport;
        const left = viewport?.offsetLeft ?? 0;
        const top = viewport?.offsetTop ?? 0;
        const right = left + (viewport?.width ?? window.innerWidth);
        const bottom = top + (viewport?.height ?? window.innerHeight);
        if (box.bottom < top || box.top > bottom || box.right < left || box.left > right) {
            dismissTip(tip);
            return;
        }
        const inset = 8;
        element.style.maxWidth = `min(18rem, ${Math.max(0, right - left - inset * 2)}px)`;
        element.style.maxHeight = Math.max(0, bottom - top - inset * 2) + 'px';
        const { width, height } = element.getBoundingClientRect();
        const x = Math.max(left + inset, Math.min(box.left + (box.width - width) / 2, right - width - inset));
        const y = box.top - height - inset >= top + inset ? box.top - height - inset : box.bottom + inset;
        element.style.left = x + 'px';
        element.style.top = Math.max(top + inset, Math.min(y, bottom - height - inset)) + 'px';
    };
    position();
    if (activeTip !== tip) return;

    const opts = { signal: controller.signal };
    element.addEventListener('pointerenter', () => clearTimeout(tip.closeTimer), opts);
    element.addEventListener('pointerleave', () => delayDismiss(anchor), opts);
    document.addEventListener('pointerdown', event => {
        if (!anchor.contains(event.target) && !element.contains(event.target)) dismissTip(tip);
    }, { ...opts, capture: true });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            dismissTip(tip);
        }
    }, opts);
    window.addEventListener('resize', position, opts);
    window.addEventListener('scroll', position, { ...opts, capture: true, passive: true });
    window.visualViewport?.addEventListener('resize', position, opts);
    window.visualViewport?.addEventListener('scroll', position, opts);
    tip.removeScreenCleanup = getActiveScreenContext()?.addCleanup(() => dismissTip(tip));
}

function delayDismiss(anchor) {
    const tip = activeTip;
    if (!tip || tip.anchor !== anchor || tip.pinned || anchor.matches(':focus-visible')) return;
    clearTimeout(tip.closeTimer);
    tip.closeTimer = setTimeout(() => dismissTip(tip), 140);
}

export function bindBadgeTip(anchor, data, { tap = false } = {}) {
    anchor.addEventListener('pointerenter', event => {
        if (event.pointerType !== 'touch') showTip(anchor, data);
    });
    anchor.addEventListener('pointerleave', () => delayDismiss(anchor));
    anchor.addEventListener('focus', () => {
        if (anchor.matches(':focus-visible')) showTip(anchor, data);
    });
    anchor.addEventListener('blur', () => {
        if (activeTip?.anchor === anchor) dismissTip();
    });
    anchor.addEventListener('click', event => {
        if (tap) {
            event.preventDefault();
            event.stopPropagation();
            if (activeTip?.anchor === anchor && activeTip.pinned) dismissTip();
            else showTip(anchor, data, true);
        } else if (activeTip?.anchor === anchor) {
            dismissTip();
        }
    });
}
