import {
    getCurrentUser,
    getRecommendedUsersCache,
    setRecommendedUsersCache,
} from '../state.js';

const viewerId = () => String(getCurrentUser()?.id ?? '');
const makeScope = () => ({
    viewer: viewerId(),
    client: globalThis.NyaitterClientInstance,
    pending: null,
    failed: false,
});
let scope = makeScope();

function syncScope() {
    if (scope.viewer === viewerId() && scope.client === globalThis.NyaitterClientInstance) return;
    scope = makeScope();
    setRecommendedUsersCache(null);
}
document.addEventListener('current-user-change', syncScope);
window.addEventListener('online', () => {
    // オフラインから認証を確認し直す場合も、確定後の初回描画で再試行できる。
    syncScope();
    scope.failed = false;
});

export async function loadRecommendedUsers({ background = false, retry = false } = {}) {
    syncScope();
    const cached = getRecommendedUsersCache();
    if (cached !== null) return cached;

    const requestScope = scope;
    if (!requestScope.pending) {
        // 常設の右欄は一度失敗しても、画面移動のたびに再試行しない。
        // 表示の再開や接続復帰、ユーザー検索では改めて取得できる。
        if (background && ((requestScope.failed && !retry) || navigator.onLine === false
            || document.documentElement.dataset.guestAccess !== 'ready'
            || document.documentElement.dataset.offlineSession === 'true')) return [];
        requestScope.pending = Promise.resolve().then(async () => {
            if (requestScope !== scope) return null;
            const { users } = await requestScope.client.users.getRecommended();
            if (requestScope !== scope || requestScope.client !== globalThis.NyaitterClientInstance) return null;
            requestScope.failed = false;
            return setRecommendedUsersCache(Array.isArray(users) ? users : []);
        }).catch(error => {
            if (requestScope !== scope || requestScope.client !== globalThis.NyaitterClientInstance) return null;
            requestScope.failed = true;
            throw error;
        }).finally(() => { requestScope.pending = null; });
    }
    return requestScope.pending;
}
