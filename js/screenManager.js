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

const SCREEN_ENTER_CLASSES = ['screen-enter', 'screen-enter-peer', 'screen-enter-peer-push', 'screen-enter-zoom', 'screen-enter-zoom-out', 'screen-enter-back'];

// 並列の行き先の並び順。ALL_SIDEBAR_ITEMS の並びと同じにする。
// 左右のスクロールは、この順で進む向きに流れる。
const PEER_SCREEN_ORDER = [
    'main-screen',
    'explore-screen',
    'notifications-screen',
    'likes-screen',
    'stars-screen',
    'dm-screen',
    'profile-screen',
    'settings-screen',
    'stages-screen',
    'groups-screen',
    'hub-screen',
    'admin-reports-screen',
];

function isModernStyle() {
    return document.documentElement.dataset.uiStyle === 'modern';
}

function prefersReducedMotion() {
    return (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}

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
    const outgoing =
        changed && activeScreenId ? document.getElementById(activeScreenId) : null;
    // 入る画面は描画前で高さ 0 のことがある。ズームの基準は、出る画面の枠を
    // 隠す前に控える。
    const outgoingRect =
        changed && activeScreenId
            ? (document.getElementById(activeScreenId)?.getBoundingClientRect() ?? null)
            : null;
    // 前の遷移で出ていく途中の画面が残っていたら、ここで隠す。
    document.querySelectorAll('.screen.screen-leaving').forEach((screen) => {
        if (screen.id !== screenId) {
            screen.classList.add('hidden');
            screen.classList.remove('screen-leaving');
            screen.style.top = '';
            screen.style.removeProperty('--modern-peer-exit');
        }
    });
    document.body.classList.remove('modern-peer-scrolling');
    if (changed) {
        activeContext?.abort();
        activeContext = createContext(screenId);
        activeScreenId = screenId;
    }

    // forward は残していない。詳細への潜り込みは zoom にする。
    let kind = transition === 'forward' ? 'zoom' : transition;
    if (kind === 'zoom-out' || (kind === 'back' && zoomOrigin)) kind = 'zoom-out';
    if (kind === 'peer') zoomOrigin = null;
    // 並列の行き先と履歴の戻りは、左右のスクロールにする。両画面が
    // 見える押し出しで、入る画面と出る画面が同じ向きに同じ速さで
    // 流れる。スライドやフェードは使わない。並び順が分からない
    // 画面では、従来のフェード／スライドのままにする。
    const fromIndex = outgoing ? PEER_SCREEN_ORDER.indexOf(outgoing.id) : -1;
    const toIndex = PEER_SCREEN_ORDER.indexOf(screenId);
    const push =
        changed &&
        outgoing &&
        document.getElementById(screenId) &&
        (kind === 'peer' || kind === 'back') &&
        isModernStyle() &&
        !prefersReducedMotion() &&
        fromIndex >= 0 &&
        toIndex >= 0 &&
        fromIndex !== toIndex;
    const pushDir = push ? (toIndex > fromIndex ? 1 : -1) : 0;

    document.querySelectorAll('.screen').forEach((screen) => {
        if (push && screen === outgoing) return;
        screen.classList.toggle('hidden', screen.id !== screenId);
    });
    document.body.dataset.activeScreen = screenId;

    if (changed) {
        const next = document.getElementById(screenId);
        if (next) {
            const enterClass =
                kind === 'zoom'
                    ? 'screen-enter-zoom'
                    : kind === 'zoom-out'
                        ? 'screen-enter-zoom-out'
                        : kind === 'back' && !push
                            ? 'screen-enter-back'
                            : push
                                ? 'screen-enter-peer-push'
                                : 'screen-enter-peer';
            const generation = ++enterGeneration;
            const clearEnter = () => {
                if (generation !== enterGeneration) return;
                next.classList.remove(...SCREEN_ENTER_CLASSES);
                next.style.transformOrigin = '';
                next.style.removeProperty('--modern-zoom-scale');
                next.style.removeProperty('--modern-peer-enter');
            };
            const clearLeaving = () => {
                if (generation !== enterGeneration) return;
                outgoing.classList.add('hidden');
                outgoing.classList.remove('screen-leaving');
                outgoing.style.top = '';
                outgoing.style.removeProperty('--modern-peer-exit');
                document.body.classList.remove('modern-peer-scrolling');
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
            if (push) {
                // 出る画面は、入る画面の上に重ねて置き、同じ速さで
                // 反対側へ流す。出る画面の上端は、入る画面の上端に揃える。
                document.body.classList.add('modern-peer-scrolling');
                next.style.setProperty('--modern-peer-enter', pushDir > 0 ? '100%' : '-100%');
                outgoing.classList.remove(...SCREEN_ENTER_CLASSES);
                outgoing.classList.add('screen-leaving');
                outgoing.style.setProperty('--modern-peer-exit', pushDir > 0 ? '-100%' : '100%');
                const contentArea = document.getElementById('content-area');
                if (contentArea) {
                    const areaRect = contentArea.getBoundingClientRect();
                    const nextRect = next.getBoundingClientRect();
                    outgoing.style.top = `${Math.max(0, nextRect.top - areaRect.top)}px`;
                }
                outgoing.addEventListener('animationend', clearLeaving, { once: true });
            }
            next.classList.remove(...SCREEN_ENTER_CLASSES);
            void next.offsetWidth;
            next.classList.add('screen-enter', enterClass);
            next.addEventListener('animationend', clearEnter, { once: true });
            // animation がないときは animationend が来ないため、時間でも外す。
            window.setTimeout(() => {
                clearEnter();
                if (push) clearLeaving();
            }, 400);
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
