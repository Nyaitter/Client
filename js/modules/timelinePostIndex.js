const indexes = new WeakMap();

function updateCount(counts, id, delta) {
    const count = (counts.get(id) || 0) + delta;
    if (count) counts.set(id, count);
    else counts.delete(id);
}

function createIndex(container) {
    const postIds = new Map();
    const sourceIds = new Map();
    const cards = new WeakMap();

    const add = (node) => {
        if (node.parentElement !== container || node.nodeType !== 1
            || !node.matches('.post[data-post-id]') || cards.has(node)) return;
        const id = Number(node.dataset.postId);
        const sourceId = Number(node.dataset.foryouSourceId);
        cards.set(node, [id, sourceId]);
        updateCount(postIds, id, 1);
        if (Number.isInteger(sourceId)) updateCount(sourceIds, sourceId, 1);
    };
    const update = (records) => {
        for (const record of records) {
            for (const node of record.removedNodes) {
                const ids = cards.get(node);
                if (!ids) continue;
                const [id, sourceId] = ids;
                cards.delete(node);
                updateCount(postIds, id, -1);
                if (Number.isInteger(sourceId)) updateCount(sourceIds, sourceId, -1);
            }
            for (const node of record.addedNodes) add(node);
        }
    };

    // カードのIDは挿入前に決まり、以後はカードごと差し替える。
    const observer = new MutationObserver(update);
    observer.observe(container, { childList: true });
    for (const child of container.children) add(child);
    return { postIds, sourceIds, sync: () => update(observer.takeRecords()) };
}

export function getTimelinePostIndex(container) {
    let index = indexes.get(container);
    if (!index) {
        index = createIndex(container);
        indexes.set(container, index);
    }
    // 同じ処理内で差し込まれたカードも照合の対象にする。
    index.sync();
    return index;
}
