// ICE can stay connected after media has stopped. Check incoming packets per
// publisher, never microphone level (a quiet speaker is a healthy stream).
export function createRecovery() {
    const samples = new Map();
    let stalledAt = null;
    let recovering = false;
    let healthyAt = null;
    let retries = 0;
    let retryAt = 0;
    let previous = null;
    let lastTime = 0;

    function check({ pc, report, expected = [], received = [], now = performance.now() }) {
        const failed = [pc.connectionState, pc.iceConnectionState].some(value => value === 'failed' || value === 'disconnected');
        const stable = pc.signalingState === 'stable';
        const connected = pc.connectionState === 'connected' || (!pc.connectionState && ['completed', 'connected'].includes(pc.iceConnectionState));
        if (previous !== pc || now - lastTime > 15000) {
            previous = pc;
            samples.clear();
            stalledAt = null;
            healthyAt = null;
        }
        lastTime = now;
        let missing = false;
        let progressing = true;
        if (stable && connected && report) {
            const audio = [...report.values()].filter(stat => stat.type === 'inbound-rtp' && (stat.kind || stat.mediaType) === 'audio');
            const total = audio.reduce((n, stat) => n + Number(stat.packetsReceived || 0), 0);
            for (const id of samples.keys()) if (!expected.includes(id)) samples.delete(id);
            for (const id of expected) {
                const track = received.find(item => item.userId === id)?.track;
                const matching = track && audio.find(stat => stat.trackIdentifier === track.id);
                // Some WebKit versions only expose per-connection audio totals.
                const packets = !track ? 0 : matching ? matching.packetsReceived
                    : audio.some(stat => stat.trackIdentifier) ? 0 : total;
                const old = samples.get(id);
                const trackKey = track?.id ?? track;
                if (!old || packets !== old.packets || trackKey !== old.trackKey) samples.set(id, { packets, trackKey, since: now });
                if (!packets || !old || packets === old.packets) progressing = false;
                if (now - samples.get(id).since >= 6500) missing = true;
            }
        } else samples.clear();

        if (failed || !connected || !stable) {
            stalledAt ??= now;
            healthyAt = null;
            const threshold = failed ? 2800 : !stable ? 8000 : 12000;
            if (now - stalledAt < threshold) return;
        } else {
            stalledAt = null;
            if (!missing) {
                if (!progressing) return;
                healthyAt ??= now;
                if (now - healthyAt >= 12000) retries = 0;
                if (recovering) {
                    recovering = false;
                    return 'recovered';
                }
                return;
            }
        }
        healthyAt = null;
        if (now < retryAt || retries > 3) return;
        recovering = true;
        retryAt = now + 9000;
        retries++;
        if (retries > 3) return 'failed';
        if (retries === 1 && stable && !missing && typeof pc.restartIce === 'function') return 'ice';
        return 'reset';
    }

    return { check, get recovering() { return recovering; } };
}

export function pendingSenders(pc) {
    return pc.getTransceivers().some(t => t.sender.track?.readyState === 'live'
        && (t.currentDirection !== 'sendonly' && t.currentDirection !== 'sendrecv'));
}
