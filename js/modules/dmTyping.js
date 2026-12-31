export const DM_TYPING_REFRESH_MS = 1400;
export const DM_TYPING_IDLE_MS = 5000;
const DM_TYPING_RENEW_MS = 3000;
const DM_TYPING_LEASE_MS = 4000;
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
    let wanted = false, revision = 0;
    let last = -Infinity, active = false, running = false;

    const clear = (value) => { if (value !== null) clock.clear(value); };
    const send = (payload) => Promise.resolve().then(() => publish(payload)).catch(() => {});
    const stop = () => {
        clear(timer); clear(idle);
        timer = idle = null;
        dirty = '';
        wanted = false;
        generation++;
        if (active) {
            active = false;
            void send({ stream_id: streamId, seq: ++seq, active: false });
        }
    };
    const tick = async () => {
        timer = null;
        if (running || !wanted) return;
        if (!canSend() || mode() === 'none') { stop(); return; }
        const text = dirty;
        const current = generation;
        const update = revision;
        const selectedMode = mode();
        running = true;
        last = clock.now();
        try {
            let preview;
            if (selectedMode === 'content' && text.trim()) {
                const chars = text.length <= 240 ? text : /^.{0,240}/su.exec(text)[0];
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
            if (wanted) schedule(update !== revision || current !== generation
                ? DM_TYPING_REFRESH_MS : DM_TYPING_RENEW_MS);
        }
    };
    const schedule = (interval = DM_TYPING_REFRESH_MS) => {
        if (running) return;
        clear(timer);
        timer = clock.set(() => void tick(), Math.max(0, last + interval - clock.now()));
    };
    return {
        input(text, { composing = false } = {}) {
            if ((!composing && !text?.trim()) || !canSend() || mode() === 'none') { stop(); return; }
            dirty = String(text ?? '');
            wanted = true;
            revision++;
            clear(idle);
            idle = clock.set(stop, DM_TYPING_IDLE_MS);
            schedule();
        },
        stop,
    };
}

// compositionupdate comes before the native input event in some browsers.
export function bindDmTypingInput(editor, { sender, read, selection, signal }) {
    let composition = null;
    editor.addEventListener('compositionstart', () => {
        const { start, end } = selection(editor);
        composition = { source: read(editor), start, end, data: null };
        sender.input(composition.source, { composing: true });
    }, { capture: true, signal });
    editor.addEventListener('compositionupdate', event => {
        if (!composition || typeof event.data !== 'string') return;
        const { source, start, end } = composition;
        composition.data = event.data;
        sender.input(source.slice(0, start) + event.data + source.slice(end), { composing: true });
    }, { signal });
    editor.addEventListener('input', event => {
        // With no compositionupdate, use the editor's current value instead.
        if (composition?.data != null) return;
        sender.input(read(editor), { composing: Boolean(composition || event.isComposing) });
    }, { signal });
    editor.addEventListener('compositionend', () => {
        composition = null;
        sender.input(read(editor));
    }, { signal });
    editor.addEventListener('blur', () => {
        composition = null;
        sender.stop();
    }, { signal });
}

export function dispatchDmTyping(event) {
    activeRoomListeners.get(String(event.dm_id))?.receive(event);
}

export function clearDmTypingSender(dmId, userId) {
    activeRoomListeners.get(String(dmId))?.clear(userId);
}

export function createDmTypingReceiver(dmId, { render, decrypt, signal, allowPlainPreview = false, now = () => globalThis.performance.now() }) {
    const room = String(dmId);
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
            const key = JSON.stringify([event.user_id, event.stream_id]);
            if ((streams.get(key)?.seq ?? 0) >= event.seq) return;
            if (streams.size >= MAX_STREAMS && !streams.has(key)) streams.delete(streams.keys().next().value);
            const previous = streams.get(key);
            const plainAllowed = typeof allowPlainPreview === 'function' ? allowPlainPreview() : allowPlainPreview;
            const state = { userId: event.user_id, seq: event.seq, active: event.active,
                // This stream is live-only. A server wall-clock timestamp cannot measure
                // a four-second timeout on a phone with a different clock.
                at: time, expires: time + DM_TYPING_LEASE_MS, forget: time + KEEP_SEQUENCE_MS,
                text: !event.active ? ''
                    : event.e2e && previous?.active && previous.expires > time ? previous.text
                    : plainAllowed && typeof event.preview === 'string' ? event.preview.slice(0, 480) : '' };
            streams.set(key, state);
            update();
            if (event.active && event.e2e) {
                void Promise.resolve().then(() => decrypt(event.e2e)).catch(() => '').then((text) => {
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
        clearAll() {
            for (const state of streams.values()) {
                state.active = false;
                state.text = '';
            }
            update();
        },
        dispose() {
            stopped = true;
            clearTimeout(expiryTimer);
            streams.clear();
            signal?.removeEventListener('abort', entry.dispose);
        },
    };
    signal?.addEventListener('abort', entry.dispose, { once: true });
    if (signal?.aborted) entry.dispose();
    return entry;
}

// Legacy subscription API uses the same receiver. Mounted threads own local
// receivers so one surface cannot replace another surface's listener.
export function subscribeDmTyping(dmId, options) {
    const room = String(dmId);
    const { signal } = options;
    activeRoomListeners.get(room)?.dispose();
    const receiver = createDmTypingReceiver(room, options);
    const entry = { ...receiver, dispose() {
        receiver.dispose();
        if (activeRoomListeners.get(room) === entry) activeRoomListeners.delete(room);
        signal?.removeEventListener('abort', entry.dispose);
    } };
    if (!signal?.aborted) {
        activeRoomListeners.set(room, entry);
        signal?.addEventListener('abort', entry.dispose, { once: true });
    }
    return entry.dispose;
}
