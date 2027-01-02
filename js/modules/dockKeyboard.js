// クイックポストエディタを開いている間、ソフトウェアキーボードの分だけ
// ドックを上へ上げる。
// resizes-visual ではレイアウトの高さが変わらないので差分がそのまま
// キーボードの高さになる。resizes-content ではレイアウトも縮むので差分は
// 0 になり、余分な余白は付かない。

const MIN_KEYBOARD_HEIGHT = 60;
// 画面の半分より大きい値は、キーボードではなく測定の途中経過とみなす。
// そのまま使うと、ドックが画面の外へ飛んで、古い描画が残ることがある。
const MAX_KEYBOARD_RATIO = 0.5;
const INSET_PROPERTY = '--dock-keyboard-inset';

let dockController = null;
let dockOwner = null;
let refreshDock = null;

function measureKeyboardHeight() {
    const viewport = window.visualViewport;
    if (!viewport) return 0;
    // ピンチズーム中は見えている範囲そのものが変わるので対象にしない。
    if (Math.abs((viewport.scale || 1) - 1) >= 0.05) return 0;
    const layoutHeight = window.innerHeight || document.documentElement.clientHeight || 0;
    const hidden = layoutHeight - (viewport.offsetTop || 0) - viewport.height;
    if (!(hidden >= MIN_KEYBOARD_HEIGHT)) return 0;
    return Math.min(hidden, layoutHeight * MAX_KEYBOARD_RATIO);
}

function observeViewport(update, cleanup, signal, observeLayoutScroll = false) {
    if (signal.aborted) return;
    let frame = null;
    function refresh() {
        frame = null;
        update();
    }
    function scheduleUpdate() {
        if (frame === null) frame = window.requestAnimationFrame(refresh);
    }
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', scheduleUpdate, { signal });
    viewport?.addEventListener('scroll', scheduleUpdate, { signal });
    window.addEventListener('resize', scheduleUpdate, { signal });
    window.addEventListener('orientationchange', scheduleUpdate, { signal });
    if (observeLayoutScroll) window.addEventListener('scroll', scheduleUpdate, { passive: true, signal });
    document.addEventListener('focusin', scheduleUpdate, { signal, capture: true });
    document.addEventListener('focusout', scheduleUpdate, { signal, capture: true });
    signal.addEventListener('abort', () => {
        if (frame !== null) window.cancelAnimationFrame(frame);
        cleanup();
    }, { once: true });
    refresh();
    return () => {
        if (frame !== null) window.cancelAnimationFrame(frame);
        refresh();
    };
}

export function observeKeyboardInset(target, property, signal) {
    if (!target) return;
    observeViewport(() => {
        const height = measureKeyboardHeight();
        if (height > 0) target.style.setProperty(property, `${height.toFixed(1)}px`);
        else target.style.removeProperty(property);
    }, () => target.style.removeProperty(property), signal);
}

export function observeComposerViewport(target, signal) {
    observeVisualViewportBounds(target, signal, {
        mediaQuery: '(max-width: 544px)',
        heightProperty: '--composer-viewport-height',
        topProperty: '--composer-viewport-top',
    });
}

export function observeVisualViewportBounds(target, signal, { mediaQuery, heightProperty, topProperty, onUpdate }) {
    if (!target) return;
    const media = window.matchMedia(mediaQuery);
    const clear = () => {
        target.style.removeProperty(heightProperty);
        target.style.removeProperty(topProperty);
    };
    observeViewport(() => {
        const viewport = window.visualViewport;
        if (!media.matches || !viewport || Math.abs((viewport.scale || 1) - 1) >= 0.05) {
            clear();
            return;
        }
        const { height, offsetTop } = viewport;
        if (!(height > 0) || !Number.isFinite(offsetTop)) return;
        target.style.setProperty(heightProperty, `${height}px`);
        target.style.setProperty(topProperty, `${offsetTop}px`);
        onUpdate?.();
    }, clear, signal);
}

// A fixed-position sibling has the SAME containing block as the dock, but
// neither its keyboard offset nor its morph transform. Its measured bounds
// remain correct when native UI reports innerHeight/visualViewport before
// CSS layout catches up (or when the browser actually resizes the layout).
export function attachDockKeyboardInset() {
    const nav = document.getElementById('left-nav');
    if (!nav?.parentElement) return;
    if (nav === dockOwner && dockController && !dockController.signal.aborted) {
        refreshDock?.();
        return;
    }
    detachDockKeyboardInset();
    const probe = document.createElement('div');
    probe.className = 'modern-dock-viewport-probe';
    probe.setAttribute('aria-hidden', 'true');
    nav.parentElement.append(probe);
    dockOwner = nav;
    dockController = new AbortController();
    const HEIGHT_PROPERTY = '--dock-visible-height';
    const clear = () => {
        nav.style.removeProperty(INSET_PROPERTY);
        nav.style.removeProperty(HEIGHT_PROPERTY);
    };
    const update = () => {
        const view = window.visualViewport;
        if (!view || Math.abs((view.scale || 1) - 1) >= 0.05) {
            clear();
            return;
        }
        const fixed = probe.getBoundingClientRect();
        const top = view.offsetTop;
        const bottom = top + view.height;
        // Keep the last valid bounds through transient native resize samples.
        if (!(view.height > 0 && fixed.height > 0 && Number.isFinite(bottom))) return;
        const inset = Math.max(0, fixed.bottom - bottom);
        const usableHeight = Math.max(0, Math.min(fixed.bottom, bottom) - Math.max(fixed.top, top));
        if (!usableHeight) return;
        nav.style.setProperty(INSET_PROPERTY, inset.toFixed(1) + 'px');
        nav.style.setProperty(HEIGHT_PROPERTY, usableHeight.toFixed(1) + 'px');
    };
    refreshDock = observeViewport(update, () => {
        clear();
        probe.remove();
    }, dockController.signal, true);
}

export function detachDockKeyboardInset() {
    dockController?.abort();
    dockController = dockOwner = refreshDock = null;
}
