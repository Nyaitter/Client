import { t } from './i18n.js';
import {
    openCall as openCallCore,
    handleCallEvent,
    leaveCall,
    backgroundCall,
    foregroundCall,
    callConnectionClosed,
    callConnectionInterrupted,
    callConnectionRestored,
} from './callsCore.js';

// The original call panel implementation lives in callsCore.js unchanged from
// the first window UI. This wrapper keeps the tab route contract while letting
// the original markup and logic render inside #call-content.
export { handleCallEvent, leaveCall, callConnectionClosed, callConnectionInterrupted, callConnectionRestored };

const callHash = (kind, id) => `#call/${kind === 'stage' ? 'stage' : 'dm'}/${encodeURIComponent(String(id))}`;
let mountedKey = null;
const pendingAutoJoin = new Set();

export async function openCall(kind, id, options = {}) {
    if (kind !== 'stage' && kind !== 'dm') throw new Error(t('calls.invalid_kind'));
    if (id === undefined || id === null || id === '') throw new Error(t('calls.invalid_id'));
    if (options.autoJoin) pendingAutoJoin.add(`${kind}:${id}`);
    const hash = callHash(kind, id);
    if (window.location.hash !== hash) {
        window.location.hash = hash;
        return;
    }
    // Already on this call route; make sure the original core mounted it.
    pendingAutoJoin.delete(`${kind}:${id}`);
    await openCallCore(kind, id, options);
}

export async function mountCallScreen(kind, id, container, context) {
    const key = `${kind}:${id}`;
    mountedKey = key;
    const cleanup = () => {
        if (mountedKey !== key) return;
        mountedKey = null;
        backgroundCall(kind, id);
    };
    context?.signal?.addEventListener('abort', cleanup, { once: true });
    const autoJoin = pendingAutoJoin.delete(key);
    await openCallCore(kind, id, autoJoin ? { autoJoin: true } : {});
    foregroundCall(kind, id);
}
