// Keyed list reconciliation shared by the thread list and the message timeline.
// planKeyedPatch is pure (and unit tested); patchKeyed applies the plan to a DOM
// container so unchanged nodes are left untouched and only moved nodes move.

export function longestIncreasingSubsequence(values) {
    const tails = [];
    const tailIndices = [];
    const previous = new Array(values.length).fill(-1);
    for (let index = 0; index < values.length; index += 1) {
        const value = values[index];
        let low = 0;
        let high = tails.length;
        while (low < high) {
            const mid = (low + high) >> 1;
            if (tails[mid] < value) low = mid + 1;
            else high = mid;
        }
        tails[low] = value;
        tailIndices[low] = index;
        if (low > 0) previous[index] = tailIndices[low - 1];
    }
    const result = new Set();
    let cursor = tailIndices.length ? tailIndices[tailIndices.length - 1] : -1;
    while (cursor >= 0) {
        result.add(cursor);
        cursor = previous[cursor];
    }
    return result;
}

// prevKeys / nextKeys は文字列キーの配列。
// 返り値: { ops: [{type:'keep'|'move'|'create', key}], remove: [key], nextKeys }
export function planKeyedPatch(prevKeys, nextKeys) {
    const previous = (prevKeys || []).map(String);
    const next = (nextKeys || []).map(String);
    const prevIndex = new Map();
    previous.forEach((key, index) => {
        if (!prevIndex.has(key)) prevIndex.set(key, index);
    });
    const nextSet = new Set(next);
    const remove = [];
    const removedSeen = new Set();
    for (const key of previous) {
        if (!nextSet.has(key) && !removedSeen.has(key)) {
            removedSeen.add(key);
            remove.push(key);
        }
    }
    const existing = [];
    next.forEach((key) => {
        if (prevIndex.has(key)) existing.push(key);
    });
    const oldOrderValues = existing.map((key) => prevIndex.get(key));
    const stationary = new Set();
    for (const seqIndex of longestIncreasingSubsequence(oldOrderValues)) {
        stationary.add(existing[seqIndex]);
    }
    const ops = next.map((key) => {
        if (!prevIndex.has(key)) return { type: 'create', key };
        if (!stationary.has(key)) return { type: 'move', key };
        return { type: 'keep', key };
    });
    return { ops, remove, nextKeys: next };
}

// container の子要素は data-key を持つ keyed ノードだけにする。
export function patchKeyed(container, items, {
    keyOf,
    create,
    update = null,
    same = null,
} = {}) {
    const list = Array.isArray(items) ? items : [];
    const byKey = new Map();
    const nextKeys = [];
    for (const item of list) {
        const key = String(keyOf(item));
        if (!byKey.has(key)) {
            byKey.set(key, item);
            nextKeys.push(key);
        }
    }
    const existingNodes = new Map();
    for (const node of [...container.children]) {
        const key = node.dataset ? node.dataset.key : undefined;
        if (key == null) {
            node.remove();
            continue;
        }
        existingNodes.set(String(key), node);
    }
    const prevKeys = [...existingNodes.keys()];
    const plan = planKeyedPatch(prevKeys, nextKeys);
    const stats = { created: 0, moved: 0, kept: 0, removed: 0, updated: 0 };
    for (const key of plan.remove) {
        existingNodes.get(key)?.remove();
        existingNodes.delete(key);
        stats.removed += 1;
    }
    let reference = container.firstElementChild;
    for (const op of plan.ops) {
        const item = byKey.get(op.key);
        let node;
        if (op.type === 'create') {
            node = create(item);
            node.dataset.key = op.key;
            container.insertBefore(node, reference);
            stats.created += 1;
        } else {
            node = existingNodes.get(op.key);
            if (node !== reference) {
                container.insertBefore(node, reference);
                if (op.type === 'move') stats.moved += 1;
            } else {
                reference = reference.nextElementSibling;
            }
            if (op.type === 'keep') stats.kept += 1;
            if (update && !(same && same(node, item, op))) {
                update(node, item, op);
                stats.updated += 1;
            }
        }
    }
    return stats;
}
