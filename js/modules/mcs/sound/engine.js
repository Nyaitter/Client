// Single shared AudioContext for call ringtones and sound previews.

let sharedCtx = null;
let unlockInstalled = false;

export function getAudioContext() {
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedCtx || sharedCtx.state === 'closed') sharedCtx = new Ctx();
    return sharedCtx;
}

export async function unlockAudio() {
    const ctx = getAudioContext();
    if (!ctx) return false;
    try {
        if (ctx.state === 'suspended') await ctx.resume();
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
        return ctx.state === 'running';
    } catch (_) {
        return false;
    }
}

/**
 * Installs one-time gesture listeners so the AudioContext starts with the first user interaction.
 */
export function installAudioUnlock() {
    if (unlockInstalled || typeof document === 'undefined') return;
    unlockInstalled = true;
    const unlock = () => {
        void unlockAudio().then((ok) => {
            if (!ok) return;
            document.removeEventListener('pointerdown', unlock, true);
            document.removeEventListener('keydown', unlock, true);
            document.removeEventListener('touchstart', unlock, true);
        });
    };
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    document.addEventListener('touchstart', unlock, true);
}
