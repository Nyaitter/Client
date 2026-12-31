// 並行中の別の投稿は巻き戻さず、この投稿の所属と並びだけを復元する。
export function restoreReactionId(ids, originalIds, postId) {
    const id = Number(postId);
    const originalIndex = originalIds.findIndex((value) => Number(value) === id);
    const hasId = ids.some((value) => Number(value) === id);
    if (originalIndex < 0) return hasId ? ids.filter((value) => Number(value) !== id) : ids;
    return hasId ? ids : insertOriginalId(ids, originalIds, originalIndex);
}

function insertOriginalId(ids, originalIds, originalIndex) {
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
    // 直前の操作で追加したIDは末尾にある。
    if (Number(ids.at(-1)) === id || ids.some((value) => Number(value) === id)) return ids;
    if (ids !== originalIds) {
        const originalIndex = originalIds.findIndex((value) => Number(value) === id);
        if (originalIndex >= 0) return insertOriginalId(ids, originalIds, originalIndex);
    }
    return [...ids, id];
}
