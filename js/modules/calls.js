import { t } from './i18n.js';
import {
    openCall as openCallCore,
    handleCallEvent as handleCallEventCore,
    leaveCall as leaveCallCore,
    backgroundCall,
    foregroundCall,
    callConnectionClosed as callConnectionClosedCore,
    callConnectionInterrupted as callConnectionInterruptedCore,
    callConnectionRestored as callConnectionRestoredCore,
} from './callsCore.js';

// Call routes keep the original wrapper contract (hash route + core mount).
// Stage rooms are a separate zero-based module (js/modules/mcs/stage/) mounted
// for `stage` calls, while DM calls continue through callsCore unchanged.

const callHash = (kind, id) => `#call/${kind === 'stage' ? 'stage' : 'dm'}/${encodeURIComponent(String(id))}`;
let mountedKey = null;
const pendingAutoJoin = new Set();
let stageModulePromise = null;

function loadStageModule() {
    if (!stageModulePromise) stageModulePromise = import('./mcs/stage/room.js');
    return stageModulePromise;
}

export function handleCallEvent(event) {
    if (event?.type === 'call:ring') return handleCallEventCore(event);
    if (event?.type?.startsWith('call:')) {
        const isStageRoom = String(event.room || '').startsWith('stage:');
        // call:error carries no room: forward to the stage room when it is open.
        if ((isStageRoom || event.type === 'call:error') && stageModulePromise) {
            void stageModulePromise.then((module) => module.handleStageEvent(event)).catch(() => {});
            if (isStageRoom) return true;
        }
    }
    return handleCallEventCore(event);
}

export function leaveCall(record) {
    return leaveCallCore(record);
}

export function callConnectionClosed() {
    callConnectionClosedCore();
    if (stageModulePromise) void stageModulePromise.then((module) => module.stageConnectionClosed()).catch(() => {});
}

export function callConnectionInterrupted() {
    callConnectionInterruptedCore();
    if (stageModulePromise) void stageModulePromise.then((module) => module.stageConnectionInterrupted()).catch(() => {});
}

export function callConnectionRestored() {
    callConnectionRestoredCore();
    if (stageModulePromise) void stageModulePromise.then((module) => module.stageConnectionRestored()).catch(() => {});
}

export async function openCall(kind, id, options = {}) {
    if (kind !== 'stage' && kind !== 'dm') throw new Error(t('calls.invalid_kind'));
    if (id === undefined || id === null || id === '') throw new Error(t('calls.invalid_id'));
    if (options.autoJoin) pendingAutoJoin.add(`${kind}:${id}`);
    const hash = callHash(kind, id);
    if (window.location.hash !== hash) {
        window.location.hash = hash;
        return;
    }
    // Already on this call route; make sure the route screen mounted it.
    pendingAutoJoin.delete(`${kind}:${id}`);
    if (kind === 'stage') return;
    await openCallCore(kind, id, options);
}

export async function mountCallScreen(kind, id, container, context) {
    const key = `${kind}:${id}`;
    mountedKey = key;
    if (kind === 'stage') {
        try {
            const module = await loadStageModule();
            await module.mountStageRoom(id, container, context);
        } catch (error) {
            if (mountedKey === key) mountedKey = null;
            throw error;
        }
        return;
    }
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
