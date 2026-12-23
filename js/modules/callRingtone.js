// Web Audio API ringtone synthesizer & preference store. Zero external assets.

const STORAGE_KEY = 'nyaitter_call_ringtone';

export const RINGTONES = [
    { id: 'classic', name: 'クラシック', desc: '温かみのある標準コール' },
    { id: 'chime', name: 'チャイム', desc: '透明感のある明るい和音' },
    { id: 'soft', name: 'ソフト', desc: '控えめで穏やかな響き' },
    { id: 'pulse', name: 'パルス', desc: '軽快なモダンリズム' },
    { id: 'retro', name: 'レトロ', desc: '懐かしい電子ベル' },
    { id: 'mute', name: 'サイレント', desc: '着信音を鳴らさない' },
];

export function getSelectedRingtone() {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored && RINGTONES.some((r) => r.id === stored)) return stored;
    } catch (_) {}
    return 'classic';
}

export function setSelectedRingtone(id) {
    const valid = RINGTONES.some((r) => r.id === id) ? id : 'classic';
    try { localStorage.setItem(STORAGE_KEY, valid); } catch (_) {}
    return valid;
}

let sharedCtx = null;
function getAudioContext() {
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedCtx || sharedCtx.state === 'closed') sharedCtx = new Ctx();
    if (sharedCtx.state === 'suspended') void sharedCtx.resume().catch(() => {});
    return sharedCtx;
}

function playTone(ctx, freq, startOffset, duration, { type = 'sine', gain = 0.14, attack = 0.012, release = 0.12 } = {}) {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(attack + 0.02, duration + release));
    osc.connect(env);
    env.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + release + 0.03);
}

const PATTERNS = {
    classic(ctx) {
        playTone(ctx, 523.25, 0.00, 0.18, { type: 'triangle', gain: 0.16 });
        playTone(ctx, 659.25, 0.16, 0.18, { type: 'triangle', gain: 0.16 });
        playTone(ctx, 783.99, 0.32, 0.28, { type: 'triangle', gain: 0.16 });
        playTone(ctx, 1046.5, 0.48, 0.45, { type: 'sine', gain: 0.12, release: 0.25 });
    },
    chime(ctx) {
        [587.33, 880.0, 1174.66, 1318.51].forEach((freq, i) => {
            playTone(ctx, freq, i * 0.11, 0.38, { type: 'sine', gain: 0.12, attack: 0.008, release: 0.3 });
        });
    },
    soft(ctx) {
        playTone(ctx, 440.0, 0.00, 0.24, { type: 'sine', gain: 0.10, attack: 0.04, release: 0.22 });
        playTone(ctx, 554.37, 0.22, 0.32, { type: 'sine', gain: 0.10, attack: 0.04, release: 0.25 });
        playTone(ctx, 659.25, 0.46, 0.36, { type: 'sine', gain: 0.09, attack: 0.04, release: 0.3 });
    },
    pulse(ctx) {
        [0, 0.14, 0.36, 0.50].forEach((t, i) => {
            playTone(ctx, i >= 2 ? 784.0 : 587.33, t, 0.10, { type: 'triangle', gain: 0.14, attack: 0.006, release: 0.08 });
        });
    },
    retro(ctx) {
        for (let i = 0; i < 4; i++) {
            playTone(ctx, i % 2 === 0 ? 960 : 720, i * 0.12, 0.09, { type: 'square', gain: 0.05, attack: 0.004, release: 0.04 });
        }
    },
};

export function previewRingtone(id = getSelectedRingtone()) {
    if (id === 'mute') return false;
    const fn = PATTERNS[id] || PATTERNS.classic;
    const ctx = getAudioContext();
    if (!ctx) return false;
    try {
        fn(ctx);
        return true;
    } catch (_) {
        return false;
    }
}

let activeLoopTimer = null;

export function startIncomingRingtone() {
    stopIncomingRingtone();
    const id = getSelectedRingtone();
    if (id === 'mute') return;
    previewRingtone(id);
    activeLoopTimer = setInterval(() => previewRingtone(id), 2400);
}

export function stopIncomingRingtone() {
    if (activeLoopTimer !== null) {
        clearInterval(activeLoopTimer);
        activeLoopTimer = null;
    }
}
