// Keep audio attached independently of the camera tiles, including during layout changes.
export function createAudioPlayback(container, onBlockedChange, onOutputError = () => {}) {
    const outputs = new Map();
    const life = new AbortController();
    let blocked = false;
    let quiet = false;
    let master = 1;
    let outputId = '';
    function report() {
        const next = [...outputs.values()].some(output => output.blocked && !output.el.muted && output.el.volume > 0);
        if (next === blocked) return;
        blocked = next;
        onBlockedChange(blocked);
    }

    async function play(output) {
        const { el, track } = output;
        if (output.playing || outputs.get(track) !== output || track.readyState === 'ended') return;
        output.playing = true;
        try {
            await el.play();
            output.blocked = el.paused;
        } catch {
            output.blocked = true;
        } finally {
            output.playing = false;
            report();
        }
    }

    function remove(track) {
        const output = outputs.get(track);
        if (!output) return;
        outputs.delete(track);
        output.events.abort();
        output.el.pause();
        output.el.srcObject = null;
        output.el.remove();
        report();
    }

    function setPrefs(output, prefs = output.prefs) {
        output.prefs = prefs || {};
        const { volume = 1, muted = false } = output.prefs;
        const value = master * (Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1);
        output.el.muted = Boolean(muted) || quiet || value === 0;
        // Some mobile browsers only allow hardware volume adjustment.
        try { output.el.volume = value; } catch {}
    }

    function attach(track, userId, prefs) {
        if (life.signal.aborted || track.readyState === 'ended' || outputs.has(track)) return;
        const el = document.createElement('audio');
        el.playsInline = true;
        el.dataset.remoteAudio = String(userId);
        const events = new AbortController();
        const output = { el, track, events, blocked: false, playing: false };
        outputs.set(track, output);
        setPrefs(output, prefs);
        const options = { signal: events.signal };
        const retry = () => { if (el.paused) void play(output); };
        track.addEventListener('ended', () => remove(track), options);
        track.addEventListener('unmute', retry, options);
        el.addEventListener('pause', retry, options);
        el.addEventListener('playing', () => { output.blocked = false; report(); }, options);
        el.srcObject = new MediaStream([track]);
        container.append(el);
        if (outputId && el.setSinkId) {
            void el.setSinkId(outputId).catch(onOutputError).finally(() => play(output));
        } else void play(output);
    }

    function configure(userId, prefs) {
        for (const output of outputs.values()) {
            if (userId != null && output.el.dataset.remoteAudio !== String(userId)) continue;
            setPrefs(output, prefs);
            if (!output.el.muted && output.el.paused) void play(output);
        }
        report();
    }

    function setMaster({ volume = master, muted = quiet }) {
        quiet = muted;
        master = Math.min(1, Math.max(0, volume));
        for (const output of outputs.values()) setPrefs(output);
        report();
        if (!quiet) void resume();
    }

    async function setOutput(id) {
        const previous = outputId;
        outputId = id;
        const results = await Promise.allSettled([...outputs.values()].map(({ el }) => el.setSinkId(id)));
        if (outputId !== id) return;
        const failure = results.find(result => result.status === 'rejected');
        if (failure) {
            outputId = previous;
            await Promise.allSettled([...outputs.values()].map(({ el }) => el.setSinkId(previous)));
            throw failure.reason;
        }
    }

    async function resume() {
        // Start all play() calls within the same user gesture.
        await Promise.all([...outputs.values()].filter(o => o.el.paused || o.blocked).map(play));
        return !blocked;
    }
    const wake = () => { if (!document.hidden) void resume(); };
    document.addEventListener('visibilitychange', wake, { signal: life.signal });
    window.addEventListener('pageshow', wake, { signal: life.signal });

    function destroy() {
        life.abort();
        for (const track of outputs.keys()) remove(track);
    }
    return { attach, configure, remove, resume, setOutput, setMaster, destroy };
}

// removeTrack() on the sender usually removes the track from the remote stream
// without ending the receiver. A temporary mute alone is not a removal.
export function watchRemoteTrack(track, stream, onRemove) {
    const events = new AbortController();
    const options = { signal: events.signal };
    const stop = () => {
        if (events.signal.aborted) return;
        events.abort();
        onRemove();
    };
    track.addEventListener('ended', stop, options);
    stream.addEventListener('removetrack', event => {
        if (event.track === track && !stream.getTracks().includes(track)) stop();
    }, options);
    return stop;
}
