import { reloadAfterChunkFailure } from './staleChunkReload.js';

// リアルタイム接続本体はログイン後に読み込む。購読したいストリームと
// 接続の開始・停止の入口だけをここに置き、初期表示では本体を読まない。
let desiredTimelineStream = null;
let streamChangeHandler = null;
let hashListenerBound = false;

export function getDesiredTimelineStream() {
    return desiredTimelineStream;
}

export function setRealtimeTimelineStream(stream) {
    const next = stream || null;
    if (desiredTimelineStream === next) return;
    const previous = desiredTimelineStream;
    desiredTimelineStream = next;
    if (!hashListenerBound) {
        hashListenerBound = true;
        window.addEventListener('hashchange', () => {
            if ((window.location.hash || '#') !== '#') setRealtimeTimelineStream(null);
        });
    }
    streamChangeHandler?.(previous, next);
}

export function onRealtimeTimelineStreamChange(handler) {
    streamChangeHandler = handler;
}

let realtimeModule = null;
let realtimePromise = null;

export function registerRealtimeModule(module) {
    realtimeModule = module;
}

function loadRealtime() {
    if (!realtimePromise) {
        realtimePromise = import('./realtime.js').then(
            (module) => {
                realtimeModule = module;
                return module;
            },
            (error) => {
                realtimePromise = null;
                reloadAfterChunkFailure(error);
                throw error;
            },
        );
    }
    return realtimePromise;
}

export function subscribeToChanges() {
    if (realtimeModule) {
        realtimeModule.subscribeToChanges();
        return;
    }
    void loadRealtime().then((module) => module.subscribeToChanges()).catch(() => {});
}

export function unsubscribeFromChanges() {
    if (realtimeModule) {
        realtimeModule.unsubscribeFromChanges();
        return;
    }
    if (!realtimePromise) return;
    void realtimePromise.then((module) => module.unsubscribeFromChanges()).catch(() => {});
}

export function applyDataSaverRealtimePreference() {
    if (realtimeModule) {
        realtimeModule.applyDataSaverRealtimePreference();
        return;
    }
    void loadRealtime().then((module) => module.applyDataSaverRealtimePreference()).catch(() => {});
}
