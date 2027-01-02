import { watchTransientInput } from '../utils/transientInput.js';
import { getCurrentUser } from '../state.js';
import { lazyModule } from '../utils/lazyModule.js';
import { preloadMobileSidebar } from './mobileSidebarLoader.js';

const mobile = () => window.matchMedia('(max-width: 544px)').matches;
const load = lazyModule(() => import('./dockGestures.js').then(module => {
    module.setupDockGestures();
    return module;
}));
export function warmDockGestures() {
    return load();
}

let nav;
let activeGesture;
let pendingIntent;
let suppressClickUntil = 0;
let suppressInterruptedClick = false;
let unwatchInput = null;
let listening = false;

export function isDockPillHolding(element = nav) {
    return Boolean(element?.querySelector('#nav-menu-top.nav-pill-holding'));
}

function dockScope() {
    const user = getCurrentUser();
    const root = document.documentElement;
    if (!user || user.freeze || root.dataset.guestAccess !== 'ready' || root.dataset.offlineSession === 'true'
        || !mobile() || !nav?.isConnected || !nav.getClientRects().length
        || (root.classList.contains('modern-dock-composer-open')
            && !root.classList.contains('modern-dock-composer-closing'))
        || document.body.classList.contains('mobile-sidebar-open')
        || document.querySelector('.modal-overlay:not(.hidden):not([hidden]):not(.modal-animate-leave)')) return null;
    return { account: user.id, client: globalThis.NyaitterClientInstance, href: location.href,
        screen: document.body.dataset.activeScreen, nav };
}

function sameScope(scope) {
    const current = dockScope();
    return current && Object.keys(scope).every(key => current[key] === scope[key]);
}

function releaseWatchIfIdle() {
    if (activeGesture || pendingIntent) return;
    unwatchInput?.();
    unwatchInput = null;
}

function watchInput() {
    if (!unwatchInput) unwatchInput = watchTransientInput(() => invalidateInput({ interrupted: true }));
}

function releaseGesture({ keepLift = false } = {}) {
    activeGesture = null;
    releaseWatchIfIdle();
    document.documentElement.classList.remove('modern-dock-dragging');
    if (!keepLift) nav?.style.removeProperty('--dock-drag');
}

function invalidateInput({ interrupted = false } = {}) {
    if (interrupted && (activeGesture || pendingIntent)) suppressInterruptedClick = true;
    pendingIntent = null;
    if (activeGesture) releaseGesture();
    releaseWatchIfIdle();
}

export function suppressDockClick() {
    suppressClickUntil = performance.now() + 400;
}

function start(event) {
    if (activeGesture) releaseGesture();
    const scope = dockScope();
    if (!scope || event.touches.length !== 1 || isDockPillHolding()
        || event.target.closest?.('.nav-item-post, .modern-dock-composer')) return;
    const touch = event.touches[0];
    activeGesture = { scope, id: touch.identifier, x: touch.clientX, y: touch.clientY,
        dx: 0, dy: 0, axis: null, locked: false };
    watchInput();
    // Usually ready before touchend; only the small input owner is eager.
    if (!load.current) void warmDockGestures().catch(() => {});
}

function move(event) {
    const gesture = activeGesture;
    if (!gesture) return;
    const touch = event.touches[0];
    if (!sameScope(gesture.scope) || isDockPillHolding()
        || event.touches.length !== 1 || touch?.identifier !== gesture.id) {
        releaseGesture();
        return;
    }
    gesture.dx = touch.clientX - gesture.x;
    gesture.dy = touch.clientY - gesture.y;
    if (!gesture.locked) {
        if (Math.hypot(gesture.dx, gesture.dy) < 8) return;
        gesture.locked = true;
        gesture.axis = Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2 ? 'x' : 'y';
        document.documentElement.classList.add('modern-dock-dragging');
    }
    if (!gesture.sidebarWarmed && (gesture.axis === 'x' ? gesture.dx > 8 : gesture.dy > 8)) {
        gesture.sidebarWarmed = true;
        preloadMobileSidebar();
    }
    if (event.cancelable) event.preventDefault();
    if (gesture.axis === 'y') {
        const pull = gesture.dy < 0 ? Math.max(-22, gesture.dy * 0.4) : Math.min(16, gesture.dy * 0.25);
        nav.style.setProperty('--dock-drag', pull.toFixed(1) + 'px');
    }
}

function deliver(action, scope) {
    if (load.current) {
        load.current.dispatchDockGestureAction(action);
        return;
    }
    // No replay of native events or fake editable: remember the semantic
    // intent only while the same authenticated screen still owns it.
    const intent = pendingIntent = { action, scope };
    watchInput();
    void warmDockGestures().then(module => {
        if (pendingIntent !== intent) return;
        pendingIntent = null;
        releaseWatchIfIdle();
        if (sameScope(scope)) module.dispatchDockGestureAction(action);
    }, () => {
        if (pendingIntent === intent) pendingIntent = null;
        releaseWatchIfIdle();
    });
}

function end(event) {
    const gesture = activeGesture;
    if (!gesture) return;
    if (!sameScope(gesture.scope) || isDockPillHolding() || event.touches.length
        || event.changedTouches[0]?.identifier !== gesture.id) {
        releaseGesture();
        return;
    }
    const {dx,dy,axis,locked,scope} = gesture;
    let action;
    if (locked) {
        if (axis === 'x') {
            if (dx <= -34 && -dx > Math.abs(dy) * 1.2) action = 'debug';
            else if (dx >= 34) action = 'sidebar';
        } else if (dy <= -34) action = 'composer';
        else if (dy >= 34) action = 'sidebar';
    }
    // A ready controller morphs from the finger's actual lifted pose.
    // A genuinely cold controller starts at rest when the intent is accepted.
    releaseGesture({ keepLift: action === 'composer' && Boolean(load.current) });
    if (!locked) return;
    suppressDockClick();
    if (action) {
        if (event.cancelable) event.preventDefault();
        deliver(action,scope);
    }
}

export function bindDockGestureInput() {
    const next = document.getElementById('left-nav');
    if (next && next !== nav) {
        invalidateInput();
        nav = next;
        nav.addEventListener('touchstart', start, { passive: true });
        nav.addEventListener('touchmove', move, { passive: false });
        nav.addEventListener('touchend', end, { passive: false });
        nav.addEventListener('touchcancel', () => releaseGesture());
        nav.addEventListener('click', event => {
            if (event.detail === 0 || (!suppressInterruptedClick && performance.now() > suppressClickUntil)
                || event.target.closest?.('.modern-dock-composer')) return;
            suppressInterruptedClick = false;
            event.preventDefault();
            event.stopPropagation();
        }, true);
        nav.addEventListener('contextmenu', event => {
            if (mobile() && !event.target.closest?.('textarea,input,[contenteditable=true]')) event.preventDefault();
        });
    }
    if (listening) return;
    listening = true;
    const newInteraction = () => {
        if (pendingIntent) invalidateInput();
        suppressClickUntil = 0;
        suppressInterruptedClick = false;
    };
    // These are new input beginnings, not the synthetic click which may
    // follow the consumed swipe. Do not cancel or swallow ordinary taps.
    document.addEventListener('pointerdown', newInteraction, true);
    document.addEventListener('touchstart', newInteraction, true);
    document.addEventListener('keydown', newInteraction, true);
    const revalidateInput = () => {
        // Realtime settings/profile updates for the same session do not
        // discard an otherwise valid gesture.
        if ((pendingIntent && !sameScope(pendingIntent.scope))
            || (activeGesture && !sameScope(activeGesture.scope))) invalidateInput();
    };
    document.addEventListener('current-user-change', revalidateInput);
    window.addEventListener('hashchange', () => invalidateInput());
    // Closing a modal consumes its same-URL history entry asynchronously.
    // That bookkeeping must not cancel a newer gesture on the same screen.
    window.addEventListener('popstate', revalidateInput);
    window.matchMedia('(max-width: 544px)').addEventListener('change', () => invalidateInput());
}
