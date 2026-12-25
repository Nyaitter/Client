import { t } from './i18n.js';
import { getCurrentUser } from '../state.js';
import { findRouteDefinition } from '../routeTable.js';
import { openHash, replaceHash } from './hashNav.js';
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

// Stage rooms are a separate zero-based module (js/modules/mcs/stage/) mounted
// for `stage` calls, while DM calls continue through callsCore.

let nextCall = null;
let mounted = null;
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

const callHash = (kind, id) => `#call/${kind === 'stage' ? 'stage' : 'dm'}/${encodeURIComponent(String(id))}`;

// 通話中に別の画面を開いていた場合、退出でその画面を奪わない。
export function currentCallRoute(kind, id) {
    const hash = location.hash;
    const route = findRouteDefinition(hash);
    if (route?.name !== `call-${kind}` || route.params[`${kind}Id`] !== id) return null;
    const room = `#${kind}/${encodeURIComponent(id)}`;
    return {
        kind, id, hash, room,
        show() { location.hash = hash; },
        back() { if (location.hash === hash) location.hash = room; },
    };
}

// 通知からの参加条件は次の遷移だけに渡す。履歴から戻ったときには使わない。
window.addEventListener('hashchange', () => {
    if (nextCall?.hash !== location.hash) nextCall = null;
});

async function showCall(screen, options) {
    if (screen.opening) {
        Object.assign(screen.opening, options);
        return;
    }
    screen.opening = { ...options };
    try {
        await openCallCore(screen.route.kind, screen.route.id, screen.opening);
    } finally {
        screen.opening = null;
    }
}

export async function openCall(kind, id, options = {}) {
    if (kind !== 'stage' && kind !== 'dm') throw new Error(t('calls.invalid_kind'));
    if (id === undefined || id === null || id === '') throw new Error(t('calls.invalid_id'));
    const hash = callHash(kind, String(id));
    if (kind === 'stage') {
        const room = `#stage/${encodeURIComponent(String(id))}`;
        openHash(hash, { replaceCurrent: location.hash === room });
        return;
    }
    if (mounted?.route.hash === hash && mounted.isCurrent()) return showCall(mounted, options);
    nextCall = { hash, options, userId: getCurrentUser()?.id };
    // 会話画面から始めた通話は、その履歴の位置を通話に置き換える。退出時に
    // 会話へ置き換え戻すので、通話の履歴が残って Back で戻るループにならない。
    const room = `#dm/${encodeURIComponent(String(id))}`;
    openHash(hash, { replaceCurrent: location.hash === room });
}

export async function mountCallScreen(route, container, context) {
    const { kind, id, hash } = route;
    const userId = getCurrentUser()?.id;
    const options = nextCall?.hash === hash && nextCall.userId === userId ? nextCall.options : {};
    nextCall = null;
    const screen = {
        route, container,
        isCurrent: () => mounted === screen && !context.signal.aborted
            && location.hash === hash && getCurrentUser()?.id === userId,
    };
    mounted = screen;
    context.addCleanup(() => {
        if (mounted !== screen) return;
        mounted = null;
        backgroundCall(kind, id);
    });
    if (kind === 'stage') {
        try {
            const module = await loadStageModule();
            await module.mountStageRoom(id, container, context);
        } catch (error) {
            if (mounted === screen) mounted = null;
            throw error;
        }
        return;
    }
    await showCall(screen, options);
    if (mounted === screen && screen.isCurrent()) foregroundCall(kind, id);
}
