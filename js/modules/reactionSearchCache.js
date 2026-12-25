// 反応で絞った検索は直前の履歴項目だけ、画面を離れてから短時間だけ復元する。
// 個人の反応を含むため、永続化対象のページキャッシュには登録しない。
const RETURN_WINDOW_MS = 120_000;
let retained = null;
const pendingMutations = new Map();

export function getReactionSearchPageCache(viewerId, entry) {
    if (pendingMutations.has(viewerId)) return { pages: new Map() };
    if (!retained || retained.viewerId !== viewerId || retained.entry !== entry || retained.expiresAt <= Date.now()) {
        retained = { viewerId, entry, pages: new Map(), expiresAt: Infinity };
    }
    retained.expiresAt = Infinity;
    return retained;
}

export function retireReactionSearchPageCache(viewerId, entry) {
    if (retained && retained.viewerId === viewerId && retained.entry === entry) {
        retained.expiresAt = Date.now() + RETURN_WINDOW_MS;
    }
}

export function clearReactionSearchPageCache(viewerId, entry) {
    if (retained && retained.viewerId === viewerId && (entry === undefined || retained.entry === entry)) {
        retained = null;
    }
}

// 詳細で反応を押してすぐ戻った場合は、サーバーが受理/拒否した後の結果を一度だけ読む。
export function waitForReactionSearchMutation(viewerId, signal) {
    const pending = pendingMutations.get(viewerId);
    if (!pending || signal?.aborted) return;
    return new Promise(resolve => {
        const finish = () => {
            signal?.removeEventListener('abort', finish);
            resolve();
        };
        signal?.addEventListener('abort', finish, { once: true });
        pending.done.then(finish);
    }).then(() => waitForReactionSearchMutation(viewerId, signal));
}

export function beginReactionSearchMutation(viewerId) {
    clearReactionSearchPageCache(viewerId);
    let pending = pendingMutations.get(viewerId);
    if (!pending) {
        pending = { count: 0 };
        pending.done = new Promise(resolve => { pending.finish = resolve; });
        pendingMutations.set(viewerId, pending);
    }
    pending.count++;
    return () => {
        clearReactionSearchPageCache(viewerId);
        if (--pending.count === 0) {
            pendingMutations.delete(viewerId);
            pending.finish();
        }
    };
}
