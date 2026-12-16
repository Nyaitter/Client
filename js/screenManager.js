/**
 * Shared lifecycle manager for screens.
 *
 * Each navigation gets an AbortSignal and a cleanup bucket so controllers can
 * cancel requests and unsubscribe listeners consistently.
 */

let activeScreenId = null;
let activeContext = null;

function createContext(screenId) {
    const controller = new AbortController();
    const cleanups = new Set();

    return {
        screenId,
        signal: controller.signal,
        addCleanup(cleanup) {
            if (typeof cleanup !== 'function') return () => {};
            cleanups.add(cleanup);
            return () => cleanups.delete(cleanup);
        },
        abort() {
            controller.abort();
            for (const cleanup of cleanups) {
                try {
                    cleanup();
                } catch (error) {
                    console.warn(`[screen:${screenId}] cleanup failed`, error);
                }
            }
            cleanups.clear();
        },
    };
}

const SCREEN_ENTER_CLASSES = ['screen-enter', 'screen-enter-peer', 'screen-enter-zoom', 'screen-enter-zoom-out', 'screen-enter-back'];

// 押した投稿の画面上の枠。詳細へズームするときの起点にする。
// 戻るときも同じ起点へ縮む。投稿以外からの詳細表示では空のまま。
let zoomOrigin = null;

export function setZoomOrigin(rect) {
    if (!rect || !(rect.width > 0 && rect.height > 0)) {
        zoomOrigin = null;
        return;
    }
    zoomOrigin = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
    };
}

let enterGeneration = 0;

// 画面の種類で動きを分ける。peer は並列の行き先、zoom は詳細への
// 潜り込み、zoom-out は詳細からの戻り、back はそれ以外の戻る動き。
// 種類はルーターが決めて渡す。
export function activateScreen(screenId, { restart = false, transition = 'peer' } = {}) {
    const changed = restart || activeScreenId !== screenId;
    // 入る画面は描画前で高さ 0 のことがある。ズームの基準は、出る画面の枠を
    // 隠す前に控える。
    const outgoingRect =
        changed && activeScreenId
            ? (document.getElementById(activeScreenId)?.getBoundingClientRect() ?? null)
            : null;
    if (changed) {
        activeContext?.abort();
        activeContext = createContext(screenId);
        activeScreenId = screenId;
    }

    document.querySelectorAll('.screen').forEach((screen) => {
        screen.classList.toggle('hidden', screen.id !== screenId);
    });
    document.body.dataset.activeScreen = screenId;

    if (changed) {
        const next = document.getElementById(screenId);
        if (next) {
            // forward は残していない。詳細への潜り込みは zoom にする。
            let kind = transition === 'forward' ? 'zoom' : transition;
            if (kind === 'zoom-out' || (kind === 'back' && zoomOrigin)) kind = 'zoom-out';
            if (kind === 'peer') zoomOrigin = null;
            const enterClass =
                kind === 'zoom'
                    ? 'screen-enter-zoom'
                    : kind === 'zoom-out'
                        ? 'screen-enter-zoom-out'
                        : kind === 'back'
                            ? 'screen-enter-back'
                            : 'screen-enter-peer';
            const generation = ++enterGeneration;
            const clearEnter = () => {
                if (generation !== enterGeneration) return;
                next.classList.remove(...SCREEN_ENTER_CLASSES);
                next.style.transformOrigin = '';
                next.style.removeProperty('--modern-zoom-scale');
                document.body.classList.remove('modern-screen-entering');
            };
            if (kind === 'zoom' || kind === 'zoom-out') {
                const screenRect = next.getBoundingClientRect();
                const ref =
                    screenRect.width > 0 && screenRect.height > 0
                        ? screenRect
                        : outgoingRect && outgoingRect.width > 0 && outgoingRect.height > 0
                            ? outgoingRect
                            : {
                                  left: 0,
                                  top: 0,
                                  width: window.innerWidth || 1,
                                  height: window.innerHeight || 1,
                              };
                if (zoomOrigin) {
                    const cx =
                        ((zoomOrigin.left + zoomOrigin.width / 2 - ref.left) /
                            ref.width) *
                        100;
                    const cy =
                        ((zoomOrigin.top + zoomOrigin.height / 2 - ref.top) /
                            ref.height) *
                        100;
                    next.style.transformOrigin = `${cx.toFixed(1)}% ${cy.toFixed(1)}%`;
                    if (kind === 'zoom') {
                        const scale = Math.min(
                            0.95,
                            Math.max(0.6, zoomOrigin.width / ref.width),
                        );
                        next.style.setProperty('--modern-zoom-scale', scale.toFixed(2));
                    }
                }
                if (kind === 'zoom-out') zoomOrigin = null;
            }
            next.classList.remove(...SCREEN_ENTER_CLASSES);
            void next.offsetWidth;
            document.body.classList.add('modern-screen-entering');
            next.classList.add('screen-enter', enterClass);
            next.addEventListener('animationend', clearEnter, { once: true });
            // animation がないときは animationend が来ないため、時間でも外す。
            window.setTimeout(clearEnter, 400);
        }
    }

    return activeContext;
}

export function showScreenCompat(screenId, showScreenFn) {
    if (typeof showScreenFn === 'function') return showScreenFn(screenId);
    return activateScreen(screenId);
}

export function getActiveScreenContext() {
    return activeContext;
}

export function onScreenCleanup(cleanup) {
    return activeContext?.addCleanup(cleanup) || (() => {});
}
