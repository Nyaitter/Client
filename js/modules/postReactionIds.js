// 並行中の別の投稿は巻き戻さず、この投稿の所属と並びだけを復元する。
export function restoreReactionId(ids, originalIds, postId) {
    const id = Number(postId);
    const originalIndex = originalIds.findIndex((value) => Number(value) === id);
    const hasId = ids.some((value) => Number(value) === id);
    if (originalIndex < 0) return hasId ? ids.filter((value) => Number(value) !== id) : ids;
    if (hasId) return ids;

    const previous = new Set(originalIds.slice(0, originalIndex).map(Number));
    const following = new Set(originalIds.slice(originalIndex + 1).map(Number));
    let at = 0;
    for (let i = 0; i < ids.length; i++) {
        const other = Number(ids[i]);
        if (following.has(other)) { at = i; break; }
        if (previous.has(other)) at = i + 1;
    }
    return [...ids.slice(0, at), originalIds[originalIndex], ...ids.slice(at)];
}

export function confirmReactionId(ids, originalIds, postId, active) {
    const id = Number(postId);
    if (!active) return ids.some((value) => Number(value) === id)
        ? ids.filter((value) => Number(value) !== id) : ids;
    if (ids.some((value) => Number(value) === id)) return ids;
    return originalIds.some((value) => Number(value) === id)
        ? restoreReactionId(ids, originalIds, id)
        : [...ids, id];
}
