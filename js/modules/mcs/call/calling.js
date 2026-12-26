// Pure state rules for the outgoing calling view: greyed placeholder
// participants and the calling sound last until someone joins, the called
// members decline, or the ~30 second timeout passes.

export const CALLING_TIMEOUT_MS = 30000;

export function callingTargetsFor({ members = [], selfId = null, joinedIds = [], declinedIds = [] } = {}) {
    const joined = new Set((joinedIds || []).map(String));
    const declined = new Set((declinedIds || []).map(String));
    const self = String(selfId);
    const seen = new Set();
    const targets = [];
    for (const member of members || []) {
        if (!member || typeof member !== 'object') continue;
        const id = String(member.id ?? member.user_id ?? '');
        if (!id || id === self || seen.has(id)) continue;
        seen.add(id);
        if (joined.has(id) || declined.has(id)) continue;
        targets.push(id);
    }
    return targets;
}

export function createCallingState({ members, selfId, joinedIds, declinedIds = [], now = Date.now() } = {}) {
    const targets = callingTargetsFor({ members, selfId, joinedIds, declinedIds });
    if (targets.length === 0) return null;
    return {
        active: true,
        targets,
        declined: [...new Set((declinedIds || []).map(String))],
        until: now + CALLING_TIMEOUT_MS,
    };
}

// 誰か1人でも参加したら、呼び出し表示とコール音は終わる。
export function applyJoinedToCalling(state, joinedIds) {
    if (!state?.active) return state;
    const joined = new Set((joinedIds || []).map(String));
    const someoneJoined = state.targets.some((id) => joined.has(String(id)));
    return someoneJoined ? null : state;
}

// 拒否した相手を呼び出し対象から外し、全員に拒否されたら終わる。
export function applyDeclineToCalling(state, userId) {
    if (!state?.active) return state;
    const id = String(userId);
    if (!state.targets.includes(id)) return state;
    const targets = state.targets.filter((target) => target !== id);
    if (targets.length === 0) return null;
    return { ...state, targets, declined: [...new Set([...(state.declined || []), id])] };
}

export function isCallingExpired(state, now = Date.now()) {
    return !state?.active || now >= state.until;
}

// 呼び出し終了時に自分以外が誰も参加していなければ、ローカルのマイク・カメラ等を解放する。
export function shouldReleaseUnansweredMedia({ kind, roster = [], selfId = null } = {}) {
    if (kind !== 'dm') return false;
    const self = String(selfId ?? '');
    return !(roster || []).some((person) => {
        const id = String(person?.user_id ?? person?.id ?? '');
        return Boolean(id) && id !== self;
    });
}
