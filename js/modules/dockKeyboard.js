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

function observeViewport(update, cleanup, signal) {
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
    document.addEventListener('focusin', scheduleUpdate, { signal, capture: true });
    document.addEventListener('focusout', scheduleUpdate, { signal, capture: true });
    signal.addEventListener('abort', () => {
        if (frame !== null) window.cancelAnimationFrame(frame);
        cleanup();
    }, { once: true });
    refresh();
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
    if (!target) return;
    const clear = () => {
        target.style.removeProperty('--composer-viewport-height');
        target.style.removeProperty('--composer-viewport-top');
    };
    observeViewport(() => {
        const viewport = window.visualViewport;
        if (!window.matchMedia('(max-width: 544px)').matches || !viewport
            || Math.abs((viewport.scale || 1) - 1) >= 0.05) {
            clear();
            return;
        }
        target.style.setProperty('--composer-viewport-height', `${viewport.height}px`);
        target.style.setProperty('--composer-viewport-top', `${viewport.offsetTop}px`);
    }, clear, signal);
}

export function attachDockKeyboardInset() {
    detachDockKeyboardInset();
    dockController = new AbortController();
    observeKeyboardInset(document.getElementById('left-nav'), INSET_PROPERTY, dockController.signal);
}

export function detachDockKeyboardInset() {
    dockController?.abort();
    dockController = null;
}
