import { lazyModule } from '../utils/lazyModule.js';
import { getCurrentUser } from '../state.js';

const load = lazyModule(() => import('./sidebarMobile.js'));
let intent = 0;

export function preloadMobileSidebar() {
    if (!load.current) void load().catch(() => {});
}

export function openMobileSidebar(options = {}) {
    const ticket = ++intent;
    const opener = options.opener ?? document.activeElement;
    if (load.current) return load.current.openMobileSidebar({ ...options, opener });
    const href = location.href;
    const screen = document.body.dataset.activeScreen;
    const account = getCurrentUser()?.id;
    const client = globalThis.NyaitterClientInstance;
    return load().then(module => {
        // A slow, cold interaction must not open the drawer on a different
        // screen/account after the user has already moved elsewhere.
        if (ticket === intent && href === location.href && screen === document.body.dataset.activeScreen
            && account === getCurrentUser()?.id && client === globalThis.NyaitterClientInstance) {
            return module.openMobileSidebar({ ...options, opener });
        }
    }, () => {});
}

export function closeMobileSidebar(options) {
    ++intent;
    return load.current?.closeMobileSidebar(options);
}
