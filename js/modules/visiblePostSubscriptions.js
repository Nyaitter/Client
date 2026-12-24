// 同じ投稿が複数のカードに表示されても、最後のカードが消えるまでは購読する。
export function createVisiblePostSubscriptions() {
    const elementIds = new WeakMap();
    const visibleIdCounts = new Map();

    function setVisible(element, visible) {
        const previous = elementIds.get(element);
        if (visible === Boolean(previous)) return false;
        let changed = false;
        if (visible) {
            const postId = Number(element.dataset.postId);
            if (!Number.isInteger(postId) || postId <= 0) return false;
            const targetId = Number(element.dataset.actionTargetId);
            const ids = [postId];
            if (Number.isInteger(targetId) && targetId > 0 && targetId !== postId) ids.push(targetId);
            elementIds.set(element, ids);
            for (const id of ids) {
                const count = visibleIdCounts.get(id) ?? 0;
                visibleIdCounts.set(id, count + 1);
                if (!count) changed = true;
            }
        } else {
            elementIds.delete(element);
            for (const id of previous) {
                const count = visibleIdCounts.get(id);
                if (count === 1) {
                    visibleIdCounts.delete(id);
                    changed = true;
                } else {
                    visibleIdCounts.set(id, count - 1);
                }
            }
        }
        return changed;
    }

    function idsWithPins(pinnedIds) {
        const ids = new Set();
        for (const id of visibleIdCounts.keys()) {
            ids.add(id);
            if (ids.size === 300) return ids;
        }
        for (const id of pinnedIds) {
            ids.add(id);
            if (ids.size === 300) break;
        }
        return ids;
    }

    return { setVisible, idsWithPins };
}
