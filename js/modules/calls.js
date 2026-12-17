import { t } from './i18n.js';
import { getCurrentUser } from '../state.js';
import { findRouteDefinition } from '../routeTable.js';
import { openCall as openCallCore, backgroundCall } from './callsCore.js';

export { handleCallEvent, leaveCall, callConnectionClosed, callConnectionInterrupted, callConnectionRestored } from './callsCore.js';

let nextCall = null;
let mounted = null;

const callHash = (kind, id) => `#call/${kind}/${encodeURIComponent(id)}`;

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
        await openCallCore(screen, screen.opening);
    } finally {
        screen.opening = null;
    }
}

export async function openCall(kind, id, options = {}) {
    if (kind !== 'stage' && kind !== 'dm') throw new Error(t('calls.invalid_kind'));
    if (id === undefined || id === null || id === '') throw new Error(t('calls.invalid_id'));
    const hash = callHash(kind, String(id));
    if (mounted?.route.hash === hash && mounted.isCurrent()) return showCall(mounted, options);
    nextCall = { hash, options, userId: getCurrentUser()?.id };
    if (location.hash !== hash) location.hash = hash;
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
    await showCall(screen, options);
}
