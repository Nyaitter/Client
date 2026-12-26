// Tiny event bridge between realtime.js and the MCS Message screen.

const listeners = new Set();

export function subscribeDmEvents(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function emitDmEvent(event) {
    if (!event || typeof event !== 'object') return;
    for (const listener of [...listeners]) {
        try {
            listener(event);
        } catch (error) {
            console.warn('[mcs-message] event listener failed', error);
        }
    }
}
