// Stage role model. Server roles are host / speaker / audience; the client adds
// the transient "requested" state (hand raised, waiting for the host).

const ROLE_EVENTS = {
    listener: { 'raise-hand': 'requested', promote: 'speaker', 'grant-host': 'host' },
    requested: { 'cancel-hand': 'listener', 'hand-rejected': 'listener', promote: 'speaker', 'grant-host': 'host' },
    speaker: { demote: 'listener', 'lower-hand': 'speaker', 'grant-host': 'host' },
    host: { 'keep-host': 'host' },
};

export const PERMISSIONS = {
    host: {
        watchOnly: false, publish: true, camera: true, screenShare: true, chat: true, react: true,
        raiseHand: false, moderate: true, promote: true, demote: true, kick: true, pin: true,
        invite: true, endStage: true, manage: true, setPreset: true, shareAudio: true,
    },
    speaker: {
        watchOnly: false, publish: true, camera: true, screenShare: true, chat: true, react: true,
        raiseHand: false, moderate: false, promote: false, demote: false, kick: false, pin: false,
        invite: false, endStage: false, manage: false, setPreset: true, shareAudio: true,
    },
    requested: {
        watchOnly: true, publish: false, camera: false, screenShare: false, chat: true, react: true,
        raiseHand: true, moderate: false, promote: false, demote: false, kick: false, pin: false,
        invite: false, endStage: false, manage: false, setPreset: false, shareAudio: false,
    },
    listener: {
        watchOnly: true, publish: false, camera: false, screenShare: false, chat: true, react: true,
        raiseHand: true, moderate: false, promote: false, demote: false, kick: false, pin: false,
        invite: false, endStage: false, manage: false, setPreset: false, shareAudio: false,
    },
};

export function normalizeServerRole(role) {
    const value = typeof role === 'string' ? role.trim().toLowerCase() : '';
    if (value === 'host') return 'host';
    if (value === 'speaker') return 'speaker';
    return 'listener';
}

export function serverRoleOf(entry) {
    if (!entry) return 'listener';
    const role = String(entry.role || '').toLowerCase();
    if (role === 'host') return 'host';
    if (role === 'speaker') return 'speaker';
    return 'listener';
}

/** Client-facing role: listener / requested / speaker / host. */
export function clientRole({ serverRole = 'listener', handRaised = false } = {}) {
    const base = normalizeServerRole(serverRole);
    if (base === 'host' || base === 'speaker') return base;
    return handRaised ? 'requested' : 'listener';
}

/** Applies a role event and returns the next role (or the same role when the event is not allowed). */
export function nextRole(role, event) {
    const transitions = ROLE_EVENTS[role] || {};
    return transitions[event] || role;
}

export function permissionsFor(role) {
    return PERMISSIONS[role] || PERMISSIONS.listener;
}

export function can(role, action) {
    return Boolean(permissionsFor(role)[action]);
}

export function canModerate(role) {
    return can(role, 'moderate');
}

export function roleLabelKey(role) {
    return ({
        host: 'dm.host_badge',
        speaker: 'callview.role_speaker',
        requested: 'callview.role_requested',
        listener: 'callview.role_audience',
    })[role] || 'callview.role_audience';
}
