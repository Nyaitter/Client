// クイックポストエディタを開いている間、ソフトウェアキーボードの分だけ
// ドックを上へ上げる。html は --app-scale で zoom されているので、
// 見た目の高さを割って CSS の長さにする。
// resizes-visual ではレイアウトの高さが変わらないので差分がそのまま
// キーボードの高さになる。resizes-content ではレイアウトも縮むので差分は
// 0 になり、余分な余白は付かない。

const MIN_KEYBOARD_HEIGHT = 60;
// 画面の半分より大きい値は、キーボードではなく測定の途中経過とみなす。
// そのまま使うと、ドックが画面の外へ飛んで、古い描画が残ることがある。
const MAX_KEYBOARD_RATIO = 0.5;
const INSET_PROPERTY = '--dock-keyboard-inset';

let cleanup = null;
let frame = null;

function readAppScale() {
    const scale = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--app-scale'),
    );
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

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

function updateInset() {
    const nav = document.getElementById('left-nav');
    if (!nav) return;
    const keyboardHeight = measureKeyboardHeight();
    if (keyboardHeight > 0) {
        nav.style.setProperty(
            INSET_PROPERTY,
            `${(keyboardHeight / readAppScale()).toFixed(1)}px`,
        );
    } else {
        nav.style.removeProperty(INSET_PROPERTY);
    }
}

function scheduleUpdate() {
    if (frame !== null) return;
    frame = window.requestAnimationFrame(() => {
        frame = null;
        updateInset();
    });
}

export function attachDockKeyboardInset() {
    detachDockKeyboardInset();
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', scheduleUpdate);
    viewport?.addEventListener('scroll', scheduleUpdate);
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('orientationchange', scheduleUpdate);
    document.addEventListener('focusin', scheduleUpdate, true);
    document.addEventListener('focusout', scheduleUpdate, true);
    updateInset();
    cleanup = () => {
        viewport?.removeEventListener('resize', scheduleUpdate);
        viewport?.removeEventListener('scroll', scheduleUpdate);
        window.removeEventListener('resize', scheduleUpdate);
        window.removeEventListener('orientationchange', scheduleUpdate);
        document.removeEventListener('focusin', scheduleUpdate, true);
        document.removeEventListener('focusout', scheduleUpdate, true);
        if (frame !== null) {
            window.cancelAnimationFrame(frame);
            frame = null;
        }
    };
}

export function detachDockKeyboardInset() {
    cleanup?.();
    cleanup = null;
    document.getElementById('left-nav')?.style.removeProperty(INSET_PROPERTY);
}
