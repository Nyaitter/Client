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

const SCREEN_ENTER_CLASSES = ['screen-enter', 'screen-enter-peer', 'screen-enter-forward', 'screen-enter-back'];

// 画面の種類で動きを分ける。peer は並列の行き先、forward は詳細への
// 潜り込み、back は戻る動き。種類はルーターが決めて渡す。
export function activateScreen(screenId, { restart = false, transition = 'peer' } = {}) {
    const changed = restart || activeScreenId !== screenId;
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
            const enterClass =
                transition === 'forward'
                    ? 'screen-enter-forward'
                    : transition === 'back'
                        ? 'screen-enter-back'
                        : 'screen-enter-peer';
            next.classList.remove(...SCREEN_ENTER_CLASSES);
            void next.offsetWidth;
            next.classList.add('screen-enter', enterClass);
            next.addEventListener('animationend', () => next.classList.remove(...SCREEN_ENTER_CLASSES), { once: true });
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
