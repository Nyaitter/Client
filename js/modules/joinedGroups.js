import { getCurrentUser } from '../state.js';

// 参加グループ一覧は短時間だけ持つ。参加・退出・作成・招待承認で消す。
const JOINED_GROUPS_TTL_MS = 60_000;

let cachedEntry = null;
let inflight = null;

function normalize(data) {
    return {
        groups: Array.isArray(data?.groups) ? data.groups : [],
        home_tab_limit: Math.max(0, Number(data?.home_tab_limit) || 0),
    };
}

function isFresh(entry, viewerId) {
    return Boolean(entry)
        && entry.viewerId === viewerId
        && Date.now() - entry.fetchedAt < JOINED_GROUPS_TTL_MS;
}

export function getJoinedGroups() {
    const viewerId = Number(getCurrentUser()?.id);
    if (!Number.isInteger(viewerId) || viewerId < 0) return Promise.resolve(normalize(null));
    if (isFresh(cachedEntry, viewerId)) {
        const data = cachedEntry.data;
        return Promise.resolve({ ...data, groups: [...data.groups] });
    }
    if (inflight && inflight.viewerId === viewerId) return inflight.promise;
    const promise = globalThis.NyaitterClientInstance.groups.listMine({ limit: 200 })
        .then((data) => {
            const normalized = normalize(data);
            // 参加・退出で無効になった応答をキャッシュへ戻さない。
            if (inflight?.promise === promise) {
                cachedEntry = { viewerId, fetchedAt: Date.now(), data: normalized };
                inflight = null;
            }
            return { ...normalized, groups: [...normalized.groups] };
        })
        .catch((error) => {
            if (inflight?.promise === promise) inflight = null;
            throw error;
        });
    inflight = { viewerId, promise };
    return promise;
}

export function invalidateJoinedGroups() {
    cachedEntry = null;
    inflight = null;
}
