import { getCurrentUser } from '../state.js';

let visibilityObserver = null;
const visibilityWaiters = new Map();
let visibilityCleanupAtTime = Date.now();

// 要素が画面に表示されたら一度だけ実行する。表示されていないコンテンツは対象にしない。
export function whenVisible(element, callback) {
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
        callback();
        return;
    }
    if (!visibilityObserver) {
        visibilityObserver = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                visibilityObserver.unobserve(entry.target);
                const waiter = visibilityWaiters.get(entry.target);
                visibilityWaiters.delete(entry.target);
                if (waiter) {
                    for (const callback of waiter.callbacks) callback();
                }
            }
        }, { rootMargin: '200px' });
    }
    const existingWaiter = visibilityWaiters.get(element);
    if (existingWaiter) {
        existingWaiter.callbacks.push(callback);
        return;
    }
    // 画面から外れたまま戻らない要素の控えを残し続けない。
    // 構築直後で未挿入の要素を消さないよう、古いものだけを対象にする。
    // 消せるのは古い控えだけなので、走査は時間間隔を空けて行う。
    const now = Date.now();
    if (visibilityWaiters.size >= 300 && now - visibilityCleanupAtTime > 30000) {
        visibilityCleanupAtTime = now;
        for (const [target, waiter] of visibilityWaiters) {
            if (!target.isConnected && now - waiter.registeredAt > 30000) {
                visibilityWaiters.delete(target);
                visibilityObserver.unobserve(target);
            }
        }
    }
    visibilityWaiters.set(element, { callbacks: [callback], registeredAt: now });
    visibilityObserver.observe(element);
}

export function autoTranslateEnabled() {
    return getCurrentUser()?.settings?.auto_translate !== false;
}
