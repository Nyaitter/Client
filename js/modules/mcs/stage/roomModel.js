// Pure stage room state machine. No DOM, no WebRTC: the room runtime feeds
// normalized transport events in and executes the returned effects.

import {
    clientRole, normalizeServerRole, serverRoleOf, canModerate as roleCanModerate,
    permissionsFor,
} from './roles.js';
import { createHandQueue } from './handQueue.js';
import {
    normalizeRoster, rosterMap, diffRoster, applyRosterPatch, partitionRoster, findRosterEntry,
} from './roster.js';
import { normalizeCapabilities } from './transport.js';

const CHAT_LIMIT = 300;

export function createRoomState(info = {}, { selfId = null, capabilities = {} } = {}) {
    const stage = info?.stage || {};
    const serverRole = normalizeServerRole(info?.role || 'audience');
    const roster = normalizeRoster(info?.participants || []);
    const partition = partitionRoster(roster);
    const caps = normalizeCapabilities({ ...(stage.capabilities || {}), ...(capabilities || {}) });
    const hostEntry = partition.host || null;
    const ownerId = stage.owner_id !== null && stage.owner_id !== undefined && Number.isFinite(Number(stage.owner_id))
        ? Number(stage.owner_id) : (info?.host?.id ?? null);
    const guest = Boolean(info?.guest);
    const state = {
        stageId: String(stage.id ?? info?.id ?? ''),
        title: String(stage.name ?? ''),
        description: String(stage.description ?? ''),
        status: String(stage.status || 'live'),
        visibility: String(stage.visibility || 'public'),
        allowGuestJoin: Boolean(stage.allow_guest_join),
        selfId: selfId === null || selfId === undefined ? null : String(selfId),
        hostId: hostEntry ? hostEntry.user_id : ownerId,
        guest,
        guestHost: guest && serverRole === 'host',
        serverRole,
        handRaised: false,
        role: clientRole({ serverRole, handRaised: false }),
        joined: false,
        watching: false,
        ended: state_isEnded(stage),
        connection: 'idle',
        roster,
        rosterMap: rosterMap(roster),
        host: partition.host,
        speakers: partition.speakers,
        listeners: partition.listeners,
        rosterRevision: 0,
        serverRevision: null,
        rosterDiff: { added: [], removed: [], updated: [], unchanged: roster.length, total: roster.length },
        screens: Object.create(null),
        localPinnedId: null,
        chat: [],
        chatDisabled: false,
        forceMuted: false,
        forceCameraOff: false,
        handQueue: [],
        capabilities: caps,
        error: null,
        lastReaction: null,
    };
    syncScreensFromRoster(state, roster);
    return state;
}

function state_isEnded(stage) {
    return String(stage?.status || '') === 'ended';
}

function syncScreensFromRoster(state, roster) {
    const next = { ...state.screens };
    for (const entry of roster) {
        const key = String(entry.user_id);
        if (entry.screen_stream_id) {
            next[key] = {
                streamId: String(entry.screen_stream_id),
                trackId: entry.screen_track_id ?? null,
                label: entry.screen_label || '',
            };
        } else if (next[key] && !next[key].streamId) {
            delete next[key];
        }
    }
    for (const [key, screen] of Object.entries(next)) {
        if (!screen?.streamId) delete next[key];
    }
    return next;
}

function withRoster(state, roster, diff) {
    const partition = partitionRoster(roster);
    return {
        ...state,
        roster,
        rosterMap: rosterMap(roster),
        host: partition.host,
        hostId: partition.host ? partition.host.user_id : state.hostId,
        speakers: partition.speakers,
        listeners: partition.listeners,
        rosterDiff: diff,
        screens: syncScreensFromRoster(state, roster),
    };
}

function applySelfEntry(state, entry, effects) {
    if (!entry) return state;
    const prevServerRole = state.serverRole;
    const prevRole = state.role;
    const nextServerRole = serverRoleOf(entry);
    let handRaised = state.handRaised;
    if (nextServerRole === 'speaker' || nextServerRole === 'host') handRaised = false;
    const nextRole = clientRole({ serverRole: nextServerRole, handRaised });
    if (prevRole !== nextRole) effects.push({ type: 'role-changed', from: prevRole, to: nextRole, serverRole: nextServerRole });
    return {
        ...state,
        serverRole: nextServerRole,
        guestHost: Boolean(state.guest) && nextServerRole === 'host',
        handRaised,
        role: nextRole,
        forceMuted: Boolean(entry.force_muted),
        forceCameraOff: Boolean(entry.force_camera_off),
        chatDisabled: Boolean(entry.chat_disabled),
    };
}

/**
 * Applies one normalized transport event.
 * @returns {{ state: object, effects: object[] }}
 */
export function reduceRoom(prev, event = {}) {
    const effects = [];
    if (!prev || typeof prev !== 'object') return { state: prev, effects };
    let state = prev;
    if (!event || typeof event !== 'object' || Array.isArray(event)) return { state, effects };
    const type = typeof event.type === 'string' ? event.type : '';
    const safeText = (value, fallback = '') => (value === null || value === undefined ? fallback : String(value));

    switch (type) {
        case 'watching': {
            state = { ...state, watching: true, connection: 'watching' };
            break;
        }
        case 'joined': {
            const roster = normalizeRoster(event.roster);
            const diff = diffRoster(state.roster, roster);
            const serverRole = normalizeServerRole(event.role || state.serverRole);
            const ownerId = event.ownerId !== undefined && event.ownerId !== null ? event.ownerId : state.hostId;
            state = {
                ...withRoster(state, roster, diff),
                joined: true, watching: false, connection: 'connected', error: null,
                serverRole, hostId: ownerId,
            };
            // Always take the role from the join response (not from the optimistic value).
            state = {
                ...state,
                handRaised: serverRole === 'speaker' || serverRole === 'host' ? false : Boolean(state.handRaised),
                role: clientRole({ serverRole, handRaised: serverRole === 'audience' || serverRole === 'listener' ? Boolean(state.handRaised) : false }),
            };
            const selfEntry = findRosterEntry(roster, state.selfId);
            if (selfEntry) state = applySelfEntry(state, selfEntry, effects);
            break;
        }
        case 'roster': {
            // Out-of-order / duplicate additive patches are dropped using the server revision.
            const rawRevision = event.revision;
            const incomingRevision = rawRevision !== null && rawRevision !== undefined && rawRevision !== '' && Number.isFinite(Number(rawRevision))
                ? Number(rawRevision)
                : null;
            if (incomingRevision !== null && state.serverRevision !== null && incomingRevision <= state.serverRevision) break;
            const hasPatch = Boolean(event.changed && typeof event.changed === 'object');
            const incomingRoster = hasPatch
                ? applyRosterPatch(state.roster, event)
                : (Array.isArray(event.roster) ? event.roster : state.roster);
            const incoming = normalizeRoster(incomingRoster);
            const diff = diffRoster(state.roster, incoming);
            const changedCount = diff.added.length + diff.removed.length + diff.updated.length;
            const revision = state.rosterRevision + (changedCount ? 1 : 0);
            state = {
                ...withRoster(state, incoming, diff),
                rosterRevision: revision,
                serverRevision: incomingRevision !== null
                    ? Math.max(incomingRevision, state.serverRevision ?? incomingRevision)
                    : state.serverRevision,
            };
            const selfEntry = findRosterEntry(incoming, state.selfId);
            if (!selfEntry && state.joined && state.selfId !== null) {
                effects.push({ type: 'left', reason: 'removed-from-roster' });
                state = { ...state, joined: false, connection: 'ended' };
                break;
            }
            if (selfEntry) state = applySelfEntry(state, selfEntry, effects);
            break;
        }
        case 'moderated': {
            const action = typeof event.action === 'string' ? event.action : '';
            const value = event.value === undefined ? true : Boolean(event.value);
            if (action === 'mute') state = { ...state, forceMuted: value };
            else if (action === 'camera') state = { ...state, forceCameraOff: value };
            else if (action === 'chat') state = { ...state, chatDisabled: value };
            if (action) effects.push({ type: 'enforce-moderation', action, value });
            break;
        }
        case 'stage': {
            const status = typeof event.status === 'string' && event.status ? event.status : state.status;
            state = { ...state, status };
            if (status === 'ended') {
                state = { ...state, ended: true, joined: false, connection: 'ended' };
                effects.push({ type: 'stage-ended' });
            } else if (status === 'live' && state.watching && !state.joined) {
                effects.push({ type: 'auto-join' });
            }
            break;
        }
        case 'screen': {
            const rawUserId = event.userId ?? event.user_id;
            if (rawUserId === null || rawUserId === undefined || rawUserId === '') break;
            const key = String(rawUserId);
            const screens = { ...(state.screens || {}) };
            const rawStream = event.streamId ?? event.stream_id;
            if (event.active && rawStream !== null && rawStream !== undefined && rawStream !== '') {
                screens[key] = { streamId: String(rawStream), trackId: event.trackId ?? event.track_id ?? null, label: safeText(event.label) };
            } else {
                delete screens[key];
            }
            state = { ...state, screens };
            break;
        }
        case 'chat': {
            const baseChat = Array.isArray(state.chat) ? state.chat : [];
            const message = {
                id: safeText(event.id, `${safeText(event.userId, '')}:${safeText(event.at, '')}:${baseChat.length}`),
                userId: event.userId ?? null,
                name: safeText(event.name),
                handle: safeText(event.handle ?? event.name),
                nyaitterId: event.nyaitterId ?? null,
                handleId: event.handleId ?? null,
                guest: Boolean(event.guest),
                text: safeText(event.text),
                at: event.at ?? null,
                displayRanks: event.displayRanks,
            };
            const existing = baseChat.findIndex((item) => String(item?.id) === String(message.id));
            if (existing !== -1) {
                const chat = baseChat.slice();
                chat[existing] = message;
                state = { ...state, chat };
            } else {
                const chat = [...baseChat, message];
                if (chat.length > CHAT_LIMIT) chat.splice(0, chat.length - CHAT_LIMIT);
                state = { ...state, chat };
            }
            break;
        }
        case 'chat-delete':
            if (event.id === null || event.id === undefined) break;
            state = { ...state, chat: (Array.isArray(state.chat) ? state.chat : []).filter((item) => String(item?.id) !== String(event.id)) };
            break;
        case 'chat-clear':
            state = { ...state, chat: [] };
            break;
        case 'reaction': {
            const emoji = safeText(event.emoji);
            if (!emoji) break;
            state = { ...state, lastReaction: { userId: event.userId ?? null, emoji, at: Date.now() } };
            break;
        }
        case 'hand': {
            const rawUserId = event.userId ?? event.user_id;
            const userId = safeText(rawUserId);
            if (!userId) break;
            state = applyHandEvent(state, { userId, name: event.name, raised: event.raised !== false, at: Number(event.at) });
            if (userId === state.selfId) {
                const handRaised = event.raised !== false;
                const role = clientRole({ serverRole: state.serverRole, handRaised });
                state = { ...state, handRaised, role };
            }
            break;
        }
        case 'hand-queue': {
            const queue = createHandQueue(Array.isArray(event.queue) ? event.queue : (Array.isArray(state.handQueue) ? state.handQueue : []));
            state = { ...state, handQueue: queue.list() };
            break;
        }
        case 'hand-reject': {
            const userId = safeText(event.userId ?? event.user_id);
            if (!userId) break;
            state = { ...state, handQueue: (Array.isArray(state.handQueue) ? state.handQueue : []).filter((entry) => entry.userId !== userId) };
            if (userId === state.selfId && state.handRaised) {
                state = { ...state, handRaised: false, role: clientRole({ serverRole: state.serverRole, handRaised: false }) };
            }
            break;
        }
        case 'kicked': {
            const message = safeText(event.message);
            state = { ...state, joined: false, connection: 'ended', error: message };
            effects.push({ type: 'kicked', message });
            break;
        }
        case 'ended': {
            const message = safeText(event.message);
            state = { ...state, joined: false, ended: true, connection: 'ended', error: message };
            effects.push({ type: 'ended', message });
            break;
        }
        case 'error': {
            const message = safeText(event.message);
            state = { ...state, error: message };
            effects.push({ type: 'toast', message });
            break;
        }
        case 'connection': {
            if (typeof event.value === 'string' && event.value) state = { ...state, connection: event.value };
            break;
        }
        default:
            break;
    }
    return { state, effects };
}

function applyHandEvent(state, { userId, name, raised, at }) {
    const queue = createHandQueue(Array.isArray(state.handQueue) ? state.handQueue : []);
    if (raised) queue.raise({ userId, name: name || findRosterEntry(state.roster, userId)?.name || '' }, Number.isFinite(at) ? at : Date.now());
    else queue.lower(userId);
    return { ...state, handQueue: queue.list() };
}

/** Listener raises a hand (listener → requested). */
export function raiseHand(state) {
    if (state?.selfId === null || state?.selfId === undefined) return { state, effects: [] };
    if (!permissionsFor(state.role).raiseHand || !['listener', 'speaker'].includes(state.role)) return { state, effects: [] };
    const role = state.role === 'listener' ? 'requested' : state.role;
    const queue = createHandQueue(state.handQueue);
    queue.raise({ userId: state.selfId, name: findRosterEntry(state.roster, state.selfId)?.name || '' }, Date.now());
    return {
        state: { ...state, handRaised: true, role, handQueue: queue.list() },
        effects: [{ type: 'send-hand', raised: true }],
    };
}

/** Requested/listener lowers their hand (requested → listener). */
export function cancelHand(state) {
    if (state?.selfId === null || state?.selfId === undefined) return { state, effects: [] };
    if (!state.handRaised && state.role !== 'requested') return { state, effects: [] };
    const queue = createHandQueue(state.handQueue);
    queue.lower(state.selfId);
    return {
        state: {
            ...state,
            handRaised: false,
            role: clientRole({ serverRole: state.serverRole, handRaised: false }),
            handQueue: queue.list(),
        },
        effects: [{ type: 'send-hand', raised: false }],
    };
}

/** Host approves a queued hand: removes it and promotes the listener. */
export function approveHand(state, userId) {
    if (!roleCanModerate(state.role)) return { state, effects: [] };
    const queue = createHandQueue(state.handQueue);
    const entry = queue.approve(userId);
    if (!entry) return { state, effects: [] };
    const roster = state.roster.map((item) => (String(item.user_id) === entry.userId && item.role === 'listener' ? { ...item, role: 'speaker' } : item));
    const next = withRoster({ ...state, handQueue: queue.list() }, roster, diffRoster(state.roster, roster));
    return { state: next, effects: [{ type: 'moderate', target: entry.userId, action: 'promote' }] };
}

/** Host rejects a queued hand (no promotion). */
export function rejectHand(state, userId) {
    if (!roleCanModerate(state.role)) return { state, effects: [] };
    const queue = createHandQueue(state.handQueue);
    if (!queue.lower(userId)) return { state, effects: [] };
    return { state: { ...state, handQueue: queue.list() }, effects: [{ type: 'hand-reject', target: String(userId) }] };
}

/** Host demotes a speaker back to listener (降壇). */
export function demoteUser(state, userId) {
    if (!roleCanModerate(state.role)) return { state, effects: [] };
    const target = findRosterEntry(state.roster, userId);
    if (!target || target.role !== 'speaker') return { state, effects: [] };
    const roster = state.roster.map((item) => (String(item.user_id) === String(userId) ? { ...item, role: 'listener', muted: true, camera: false } : item));
    const screens = { ...state.screens };
    delete screens[String(userId)];
    const next = { ...withRoster(state, roster, diffRoster(state.roster, roster)), screens };
    return { state: next, effects: [{ type: 'moderate', target: String(userId), action: 'demote' }] };
}

/** Host promotes a listener directly (e.g. invite acceptance). */
export function promoteUser(state, userId) {
    if (!roleCanModerate(state.role)) return { state, effects: [] };
    const target = findRosterEntry(state.roster, userId);
    if (!target || target.role !== 'listener') return { state, effects: [] };
    const roster = state.roster.map((item) => (String(item.user_id) === String(userId) ? { ...item, role: 'speaker' } : item));
    return { state: withRoster(state, roster, diffRoster(state.roster, roster)), effects: [{ type: 'moderate', target: String(userId), action: 'promote' }] };
}

export function setLocalPin(state, userId) {
    const next = userId === null || userId === undefined || String(userId) === String(state.localPinnedId) ? null : String(userId);
    return { ...state, localPinnedId: next };
}

/** Send a reaction through the transport (native reaction or emoji chat fallback). */
export function sendReaction(state, emoji) {
    const value = String(emoji || '').trim();
    if (!value || !permissionsFor(state.role).react) return { state, effects: [] };
    return { state, effects: [{ type: 'reaction', emoji: value }] };
}

export function selfEntry(state) {
    return findRosterEntry(state.roster, state.selfId);
}

export function canModerate(state) {
    return roleCanModerate(state.role);
}

// ゲストの参加者は従来どおり発言・画面共有・コメントができない。
// ゲストのホストはホストとしての機能をすべて使える。
export function isRestrictedGuest(state) {
    return Boolean(state?.guest) && state.role !== 'host';
}

export function viewerCount(state) {
    return state.roster.length;
}

export function pickMainTile(state) {
    const speakers = state.speakers || [];
    const hasSpeaker = (userId) => speakers.some((entry) => String(entry.user_id) === String(userId));
    const local = state.localPinnedId && hasSpeaker(state.localPinnedId) ? String(state.localPinnedId) : null;
    if (local) {
        return state.screens[local]?.streamId ? { kind: 'screen', userId: local } : { kind: 'speaker', userId: local };
    }
    const screenOwner = Object.keys(state.screens).find((userId) => state.screens[userId]?.streamId && hasSpeaker(userId));
    if (screenOwner) return { kind: 'screen', userId: screenOwner };
    const forced = speakers.find((entry) => entry.force_pinned);
    if (forced) return { kind: 'speaker', userId: String(forced.user_id) };
    const first = speakers[0];
    return first ? { kind: 'speaker', userId: String(first.user_id) } : null;
}

/** Stable key for a roster row (used by the keyed tile/list rendering). */
export function tileKey(entry) {
    return String(entry.user_id);
}
