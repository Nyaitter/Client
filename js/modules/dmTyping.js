export const DM_TYPING_REFRESH_MS = 1400;
export const DM_TYPING_IDLE_MS = 2800;
const KEEP_SEQUENCE_MS = 12000;
const MAX_STREAMS = 64;
const activeRoomListeners = new Map();

export function normalizeDmRealtimeSend(value) {
    if (value === undefined || value === null) return 'content';
    return ['content', 'typing', 'none'].includes(value) ? value : 'none';
}

// One stream per open composer; no networking while idle or a draft is protected.
export function createDmTypingSender({ streamId, mode, canSend, encodePreview, publish,
    clock = {
        now: () => Date.now(),
        // Some browsers reject Window timer methods called with a clock object as their receiver.
        set: (fn, ms) => globalThis.setTimeout(fn, ms),
        clear: (id) => globalThis.clearTimeout(id),
    } }) {
    let seq = 0, dirty = '', timer = null, idle = null, generation = 0;
    let last = -Infinity, active = false, running = false;

    const clear = (value) => { if (value !== null) clock.clear(value); };
    const send = (payload) => Promise.resolve().then(() => publish(payload)).catch(() => {});
    const stop = () => {
        clear(timer); clear(idle);
        timer = idle = null;
        dirty = '';
        generation++;
        if (active) {
            active = false;
            void send({ stream_id: streamId, seq: ++seq, active: false });
        }
    };
    const tick = async () => {
        timer = null;
        if (running || !dirty) return;
        if (!canSend() || mode() === 'none') { stop(); return; }
        const text = dirty;
        const current = generation;
        const selectedMode = mode();
        const chars = Array.from(text).slice(0, 240).join('');
        running = true;
        last = clock.now();
        try {
            let preview;
            if (selectedMode === 'content') {
                try { preview = await encodePreview(chars); } catch (_) { /* dots only */ }
            }
            if (current !== generation || !canSend() || mode() === 'none') return;
            active = true;
            await send({
                ...(mode() === selectedMode && preview ? preview : {}),
                stream_id: streamId, seq: ++seq, active: true,
            });
        } finally {
            running = false;
            if (dirty && (dirty !== text || current !== generation)) schedule();
        }
    };
    const schedule = () => {
        if (timer !== null || running) return;
        timer = clock.set(() => void tick(), Math.max(0, last + DM_TYPING_REFRESH_MS - clock.now()));
    };
    return {
        input(text) {
            if (!text?.trim() || !canSend() || mode() === 'none') { stop(); return; }
            dirty = text;
            clear(idle);
            idle = clock.set(stop, DM_TYPING_IDLE_MS);
            schedule();
        },
        stop,
    };
}

export function dispatchDmTyping(event) {
    activeRoomListeners.get(String(event.dm_id))?.receive(event);
}

export function clearDmTypingSender(dmId, userId) {
    activeRoomListeners.get(String(dmId))?.clear(userId);
}

export function subscribeDmTyping(dmId, { render, decrypt, signal, allowPlainPreview = false, now = Date.now }) {
    const room = String(dmId);
    activeRoomListeners.get(room)?.dispose();
    const streams = new Map();
    let expiryTimer;
    let stopped = false;

    function update() {
        clearTimeout(expiryTimer);
        if (stopped) return;
        const time = now();
        const people = new Map();
        let next = Infinity;
        for (const [key, state] of streams) {
            if (!state.active || state.expires <= time) {
                state.active = false;
                state.text = '';
                if (state.forget <= time) streams.delete(key);
                else next = Math.min(next, state.forget);
                continue;
            }
            const previous = people.get(state.userId);
            if (!previous || previous.at <= state.at) people.set(state.userId, state);
            next = Math.min(next, state.expires);
        }
        render(Array.from(people.values(), (state) => ({ userId: state.userId, text: state.text })));
        if (Number.isFinite(next)) expiryTimer = setTimeout(update, Math.max(1, next - now()));
    }
    const entry = {
        receive(event) {
            if (stopped || signal?.aborted || String(event.dm_id) !== room
                || !Number.isInteger(event.user_id) || typeof event.stream_id !== 'string'
                || event.stream_id.length > 36 || !Number.isSafeInteger(event.seq)
                || typeof event.active !== 'boolean' || !Number.isFinite(event.expires_at)) return;
            const time = now();
            if (event.active && event.expires_at <= time) return;
            const key = JSON.stringify([event.user_id, event.stream_id]);
            if ((streams.get(key)?.seq ?? 0) >= event.seq) return;
            if (streams.size >= MAX_STREAMS && !streams.has(key)) streams.delete(streams.keys().next().value);
            const state = { userId: event.user_id, seq: event.seq, active: event.active,
                at: time, expires: Math.min(event.expires_at, time + 4000), forget: time + KEEP_SEQUENCE_MS,
                text: allowPlainPreview && event.active && typeof event.preview === 'string' ? event.preview.slice(0, 480) : '' };
            streams.set(key, state);
            update();
            if (event.active && event.e2e) {
                void Promise.resolve().then(() => decrypt(event.e2e)).then((text) => {
                    if (stopped || streams.get(key) !== state || !state.active || state.expires <= now()) return;
                    state.text = typeof text === 'string' ? text.slice(0, 480) : '';
                    update();
                }).catch(() => {});
            }
        },
        clear(userId) {
            for (const state of streams.values()) {
                if (state.userId !== Number(userId)) continue;
                state.active = false;
                state.text = '';
            }
            update();
        },
        dispose() {
            stopped = true;
            clearTimeout(expiryTimer);
            streams.clear();
            if (activeRoomListeners.get(room) === entry) activeRoomListeners.delete(room);
            signal?.removeEventListener('abort', entry.dispose);
        },
    };
    activeRoomListeners.set(room, entry);
    signal?.addEventListener('abort', entry.dispose, { once: true });
    if (signal?.aborted) entry.dispose();
    return entry.dispose;
}
