// A pointer/touch sequence is never carried across a suspended page.
// Only currently active, short-lived owners need to register cancellation.
const cancellations = new Set();
function interrupt() {
    for (const cancel of [...cancellations]) cancel();
}
let listening = false;
export function watchTransientInput(cancel) {
    if (!listening) {
        listening = true;
        window.addEventListener('pagehide', interrupt);
        window.addEventListener('pageshow', event => { if (event.persisted) interrupt(); });
        document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
    }
    cancellations.add(cancel);
    return () => cancellations.delete(cancel);
}
