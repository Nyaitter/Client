// Single shared AudioContext for call ringtones and sound previews.

let sharedCtx = null;
let gestureHandler = null;

function attachUnlock() {
    if (gestureHandler || typeof document === 'undefined') return;
    gestureHandler = () => {
        void unlockAudio().then((ok) => {
            if (ok) detachUnlock();
        });
    };
    document.addEventListener('pointerdown', gestureHandler, true);
    document.addEventListener('keydown', gestureHandler, true);
    document.addEventListener('touchstart', gestureHandler, true);
}

function detachUnlock() {
    if (!gestureHandler || typeof document === 'undefined') return;
    document.removeEventListener('pointerdown', gestureHandler, true);
    document.removeEventListener('keydown', gestureHandler, true);
    document.removeEventListener('touchstart', gestureHandler, true);
    gestureHandler = null;
}

export function getAudioContext() {
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedCtx || sharedCtx.state === 'closed') {
        try {
            sharedCtx = new Ctx();
        } catch (_) {
            sharedCtx = null;
            return null;
        }
        attachUnlock();
    }
    return sharedCtx;
}

export async function unlockAudio() {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'running') return true;
    try {
        if (ctx.state === 'suspended') await ctx.resume();
    } catch (_) {}
    if (ctx.state !== 'running') return false;
    try {
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
    } catch (_) {}
    return ctx.state === 'running';
}

/**
 * Installs one-time gesture listeners so the AudioContext starts with the first user interaction.
 */
export function installAudioUnlock() {
    attachUnlock();
}
