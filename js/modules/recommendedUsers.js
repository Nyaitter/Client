import {
    getCurrentUser,
    getRecommendedUsersCache,
    setRecommendedUsersCache,
} from '../state.js';

const viewerId = () => String(getCurrentUser()?.id ?? '');
let scope = { viewer: viewerId(), pending: null };

document.addEventListener('current-user-change', () => {
    const viewer = viewerId();
    if (scope.viewer === viewer) return;
    scope = { viewer, pending: null };
    setRecommendedUsersCache(null);
});

export async function loadRecommendedUsers() {
    const cached = getRecommendedUsersCache();
    if (cached !== null) return cached;

    const requestScope = scope;
    if (!requestScope.pending) {
        requestScope.pending = Promise.resolve().then(async () => {
            if (requestScope !== scope) return null;
            const { users } = await globalThis.NyaitterClientInstance.users.getRecommended();
            if (requestScope !== scope) return null;
            return setRecommendedUsersCache(Array.isArray(users) ? users : []);
        }).finally(() => { requestScope.pending = null; });
    }
    try {
        return await requestScope.pending;
    } catch (error) {
        if (requestScope !== scope) return null;
        throw error;
    }
}
