// Stage transport adapter contract.
//
// The room controller talks to a transport adapter only through this surface so
// the mesh signaling used today can be replaced by an SFU transport later
// without touching the UI or the room model. The default adapter speaks the
// existing WS `/realtime` `call:*` protocol (host-relay mesh).

export const STAGE_TRANSPORT_METHODS = [
    'join', 'watch', 'leave', 'sendSignal', 'sendState', 'sendModerate',
    'setScreen', 'sendChat', 'deleteChat', 'clearChat', 'raiseHand',
    'sendReaction', 'requestVideoLayer', 'getCapabilities', 'subscribe',
    'handleEvent', 'destroy',
];

// Audience is never capped and audio-only is never forced.
export const STAGE_CAPABILITY_DEFAULTS = Object.freeze({
    unlimitedAudience: true,
    video: true,
    screenShare: true,
    multiSpeaker: true,
    handQueue: false,
    roles: false,           // cohost / moderator roles need server support
    reactions: false,       // native call:reaction; falls back to emoji chat
    qualityNegotiation: false,
    sfu: false,             // set by an SFU adapter
    recording: false,
});

export function normalizeCapabilities(source = {}) {
    const merged = { ...STAGE_CAPABILITY_DEFAULTS };
    try {
        if (source && typeof source === 'object') {
            for (const key of Object.keys(STAGE_CAPABILITY_DEFAULTS)) {
                if (typeof source[key] === 'boolean') merged[key] = source[key];
            }
        }
    } catch (_) {}
    // No audience cap is ever derived from server fields.
    merged.unlimitedAudience = true;
    merged.maxAudience = null;
    return merged;
}

/** Maps a raw WS `call:*`/`stage:*` event into the internal stage event shape. */
export function normalizeStageEvent(raw = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const type = typeof raw.type === 'string' ? raw.type.trim() : '';
    if (!type) return null;
    const text = (value, fallback = '') => (value === null || value === undefined ? fallback : String(value));
    const base = { raw, room: raw.room ?? null };
    switch (type) {
        case 'call:watching': return { ...base, type: 'watching' };
        case 'call:joined':
            return {
                ...base, type: 'joined', role: raw.role, ownerId: raw.owner_id,
                roster: Array.isArray(raw.roster) ? raw.roster : [], requestId: raw.request_id,
            };
        case 'call:roster':
            return {
                ...base, type: 'roster', roster: Array.isArray(raw.roster) ? raw.roster : [],
                revision: raw.revision !== null && raw.revision !== undefined && raw.revision !== '' && Number.isFinite(Number(raw.revision))
                    ? Number(raw.revision)
                    : null,
                changed: raw.changed && typeof raw.changed === 'object' ? raw.changed : null,
            };
        case 'call:signal': return { ...base, type: 'signal', from: raw.from, data: raw.data };
        case 'call:moderated': return { ...base, type: 'moderated', action: text(raw.action), value: raw.value };
        case 'call:kicked': return { ...base, type: 'kicked', message: text(raw.message) };
        case 'call:screen':
            return {
                ...base, type: 'screen', userId: raw.user_id ?? raw.userId, active: Boolean(raw.active),
                streamId: raw.stream_id ?? null, trackId: raw.track_id ?? null, label: raw.label ?? null,
            };
        case 'call:chat':
            return {
                ...base, type: 'chat', id: raw.id, userId: raw.user_id, name: raw.name,
                handle: raw.handle, nyaitterId: raw.nyaitter_id ?? null, handleId: raw.handle_id ?? null,
                guest: Boolean(raw.guest), text: text(raw.text), at: raw.at,
                displayRanks: raw.display_ranks,
            };
        case 'call:chat-delete': return { ...base, type: 'chat-delete', id: raw.id };
        case 'call:chat-clear': return { ...base, type: 'chat-clear' };
        case 'call:transcript': return { ...base, type: 'transcript', userId: raw.user_id, text: text(raw.text) };
        case 'call:stage': return { ...base, type: 'stage', status: typeof raw.status === 'string' ? raw.status : '' };
        case 'call:ended': return { ...base, type: 'ended', message: text(raw.message) };
        case 'call:error': return { ...base, type: 'error', requestId: raw.request_id, message: text(raw.message) };
        case 'call:reaction': return { ...base, type: 'reaction', userId: raw.user_id, emoji: text(raw.emoji ?? raw.text) };
        case 'call:hand':
            return {
                ...base, type: 'hand', userId: raw.user_id, name: raw.name,
                raised: raw.raised !== false, at: raw.at,
            };
        case 'call:hand-queue':
            return { ...base, type: 'hand-queue', queue: Array.isArray(raw.queue) ? raw.queue : [] };
        case 'call:hand-reject':
            return { ...base, type: 'hand-reject', userId: raw.user_id };
        default: return null;
    }
}

export function validateStageTransport(adapter) {
    const missing = STAGE_TRANSPORT_METHODS.filter((name) => typeof adapter?.[name] !== 'function');
    return { valid: missing.length === 0, missing };
}

/**
 * Mesh adapter over the existing WS protocol.
 * @param {{stageId: string, send: (type: string, payload?: object) => void, capabilities?: object}} options
 */
export function createMeshStageTransport({ stageId, send, capabilities = {} } = {}) {
    if (typeof send !== 'function') throw new Error('mesh transport requires a send function');
    const id = String(stageId ?? '');
    const listeners = new Set();
    const caps = normalizeCapabilities(capabilities);
    const sendRoom = (type, data = {}) => send(type, { kind: 'stage', id, ...data });
    const emit = (event) => {
        for (const listener of [...listeners]) {
            try { listener(event); } catch (error) { console.error('[stage] listener failed', error); }
        }
    };

    return {
        kind: 'mesh',
        capabilities: caps,
        subscribe(listener) {
            if (typeof listener !== 'function') return () => {};
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getCapabilities() { return caps; },
        join(payload = {}) { sendRoom('call:join', payload); },
        watch() { sendRoom('call:watch'); },
        leave() { try { sendRoom('call:leave'); } catch (_) {} },
        sendSignal(to, data) { sendRoom('call:signal', { to, data }); },
        sendState(state = {}) { sendRoom('call:state', state); },
        sendModerate(target, action) { sendRoom('call:moderate', { target, action }); },
        setScreen(active, streamId = null, trackId = null) {
            if (active) sendRoom('call:screen', { active: true, stream_id: streamId, track_id: trackId });
            else sendRoom('call:screen', { active: false, stream_id: streamId });
        },
        sendChat(text) { sendRoom('call:chat', { text }); },
        deleteChat(messageId) { sendRoom('call:chat-delete', { message_id: messageId }); },
        clearChat() { sendRoom('call:chat-clear'); },
        raiseHand(raised) { sendRoom('call:hand', { raised: Boolean(raised) }); },
        sendReaction(emoji) {
            if (caps.reactions) {
                sendRoom('call:reaction', { emoji });
                return 'reaction';
            }
            // Current servers have no reaction event: an emoji-only chat line is
            // rendered as a floating reaction by every client.
            sendRoom('call:chat', { text: emoji });
            return 'chat';
        },
        requestVideoLayer(layer) {
            if (!caps.sfu) return false;
            sendRoom('call:quality', { layer });
            return true;
        },
        handleEvent(raw) {
            if (raw?.room && raw.room !== `stage:${id}`) return false;
            let event = null;
            try { event = normalizeStageEvent(raw); } catch (_) { event = null; }
            if (!event) return false;
            emit(event);
            return true;
        },
        destroy() { listeners.clear(); },
    };
}

const transportFactories = new Map([['mesh', createMeshStageTransport]]);

export function registerStageTransport(name, factory) {
    if (typeof name !== 'string' || !name) throw new Error('transport name is required');
    if (typeof factory !== 'function') throw new Error('transport factory must be a function');
    transportFactories.set(name, factory);
}

export function createStageTransport(name = 'mesh', options = {}) {
    const factory = transportFactories.get(name);
    if (!factory) throw new Error(`stage transport "${name}" is not registered`);
    const adapter = factory(options);
    const validation = validateStageTransport(adapter);
    if (!validation.valid) throw new Error(`stage transport "${name}" is missing: ${validation.missing.join(', ')}`);
    return adapter;
}

export function listStageTransports() {
    return [...transportFactories.keys()];
}
