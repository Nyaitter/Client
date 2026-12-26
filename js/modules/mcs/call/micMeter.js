// Lightweight local microphone level meter.

export function createMicLevelMonitor(stream, onLevel) {
    if (!stream || typeof onLevel !== 'function') return () => {};
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return () => {};
    let ctx;
    let rafId = null;
    let stopped = false;
    try {
        ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.65;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        let lastEmit = 0;
        const tick = (now) => {
            if (stopped) return;
            if (now - lastEmit >= 75) {
                lastEmit = now;
                analyser.getByteFrequencyData(data);
                let sum = 0;
                for (let i = 0; i < data.length; i++) sum += data[i];
                const avg = sum / (data.length * 255);
                onLevel(Math.min(1, avg * 2.2));
            }
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
    } catch (_) {
        return () => {};
    }
    return () => {
        stopped = true;
        if (rafId !== null) cancelAnimationFrame(rafId);
        try { ctx?.close(); } catch (_) {}
    };
}
