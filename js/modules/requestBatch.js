import { getCurrentUser } from '../state.js';

let activeScope;
let nextScopeId = 0;

// 予約中・通信中のアカウント切替で、旧アカウントの依頼を送信・表示しない。
export function getRequestScope() {
    const client = globalThis.NyaitterClientInstance;
    const viewer = Number(getCurrentUser()?.id) || 0;
    const token = client?.getToken?.();
    if (!activeScope || activeScope.client !== client || activeScope.viewer !== viewer || activeScope.token !== token) {
        activeScope = { id: ++nextScopeId, client, viewer, token };
    }
    return activeScope;
}

export function isCurrentRequestScope(scope) {
    return scope === getRequestScope();
}

if (typeof document !== 'undefined') {
    document.addEventListener('current-user-change', getRequestScope);
}

// 同一条件の可視化要求を短時間だけまとめ、結果は元の順序で返す。
export function createBatchedRequest({ delay = 32, limit = 20 } = {}) {
    const pending = new Map();
    return (scope, key, value, fetchMany) => new Promise((resolve, reject) => {
        const batchKey = JSON.stringify([scope.id, key]);
        let batch = pending.get(batchKey);
        if (!batch) {
            batch = [];
            pending.set(batchKey, batch);
            setTimeout(async () => {
                pending.delete(batchKey);
                for (let i = 0; i < batch.length; i += limit) {
                    const chunk = batch.slice(i, i + limit);
                    if (!isCurrentRequestScope(scope)) {
                        chunk.forEach(job => job.resolve(null));
                        continue;
                    }
                    try {
                        const results = await fetchMany(chunk.map(job => job.value));
                        chunk.forEach((job, index) => job.resolve(isCurrentRequestScope(scope) ? results[index] ?? null : null));
                    } catch (error) {
                        chunk.forEach(job => job.reject(error));
                    }
                }
            }, delay);
        }
        batch.push({ value, resolve, reject });
    });
}
