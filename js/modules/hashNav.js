// Replace the current history entry with another in-app hash route.
// The old route is removed from the back history, so returning from a call
// cannot send the browser back into the call screen.

export function replaceHash(hash) {
    if (!hash || window.location.hash === hash) return false;
    try {
        history.replaceState(history.state, '', `${window.location.pathname}${window.location.search}${hash}`);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        return true;
    } catch (_) {
        window.location.replace(hash);
        return true;
    }
}

// Push a hash route, or replace the matching room route so the call screen
// does not stack on top of the conversation it was started from.
export function openHash(hash, { replaceCurrent = false } = {}) {
    if (window.location.hash === hash) return false;
    if (replaceCurrent) return replaceHash(hash);
    window.location.hash = hash;
    return true;
}
