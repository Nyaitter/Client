// One screen lock per document, shared by all joined call/stage sessions.
// Wake Lock is best-effort: hidden pages, OS policy and unsupported browsers
// must never interfere with the call itself.
export function createScreenWakeLockManager({
    document: doc = globalThis.document,
    navigator: nav = globalThis.navigator,
    window: win = globalThis.window,
} = {}) {
    const owners = new Set();
    let sentinel = null;
    let pending = false;
    let retry = false;
    let pageActive = true;
    const shouldHold = () => owners.size > 0 && pageActive && doc?.visibilityState === 'visible';

    function release(lock) {
        if (!lock || lock.released) return;
        void Promise.resolve().then(() => lock.release()).catch(() => {});
    }

    function sync() {
        if (!shouldHold()) {
            retry = false;
            const previous = sentinel;
            sentinel = null;
            release(previous);
            return;
        }
        if (typeof nav?.wakeLock?.request !== 'function' || (sentinel && !sentinel.released)) return;
        if (pending) {
            retry = true;
            return;
        }
        sentinel = null;
        pending = true;
        void Promise.resolve().then(() => shouldHold() ? nav.wakeLock.request('screen') : null)
            .then(lock => {
                if (!lock) return;
                if (!shouldHold() || lock.released) {
                    release(lock);
                    return;
                }
                sentinel = lock;
                lock.addEventListener('release', () => {
                    if (sentinel === lock) sentinel = null;
                    // Do not fight automatic OS/battery-policy releases.
                    // The next foreground transition or new session can retry.
                }, { once: true });
            })
            .catch(() => {})
            .finally(() => {
                pending = false;
                const again = retry;
                retry = false;
                if (again && shouldHold() && !sentinel) sync();
            });
    }

    function setActive(owner, active) {
        if (active) {
            if (owners.has(owner)) return;
            owners.add(owner);
        } else if (!owners.delete(owner)) return;
        sync();
    }

    doc?.addEventListener('visibilitychange', sync);
    win?.addEventListener('pagehide', () => { pageActive = false; sync(); });
    win?.addEventListener('pageshow', () => { pageActive = true; sync(); });
    return { setActive };
}

const manager = createScreenWakeLockManager();
export const setCallWakeLockOwner = (owner, active) => manager.setActive(owner, active);
