export function postDraftsKey(accountId) {
    return `nyaitter-composer-drafts:${accountId}`;
}

export function readPostDrafts(accountId, storage = globalThis.localStorage) {
    const key = postDraftsKey(accountId);
    let drafts;
    try {
        drafts = JSON.parse(storage.getItem(key) || '[]');
    } catch (_) {
        return [];
    }
    if (!Array.isArray(drafts)) return [];

    const valid = (entry) => entry && typeof entry.id === 'string' && entry.id;
    const result = drafts.filter(valid);
    const recoveryKey = `nyaitter-composer-draft:${accountId}`;
    try {
        const original = storage.getItem(recoveryKey);
        if (!original) return result;
        const previous = JSON.parse(original);
        if (!previous || typeof previous.content !== 'string'
            || !Array.isArray(previous.files) || !Array.isArray(previous.polls)) return result;
        if (!previous.content && !previous.files.length && !previous.polls.length) return result;
        let index = 0;
        let id;
        let existing;
        do {
            id = `recovered-${index++}`;
            existing = result.find(entry => entry.id === id);
        } while (existing && JSON.stringify([existing.content, existing.files, existing.polls])
            !== JSON.stringify([previous.content, previous.files, previous.polls]));
        if (existing) {
            if (storage.getItem(recoveryKey) === original) storage.removeItem(recoveryKey);
            return result;
        }
        const recovered = { ...previous, id, savedAt: Date.now() };
        const updated = JSON.stringify([recovered, ...drafts]);
        // 元の下書きは保存先の内容を確認するまで残す。
        try {
            storage.setItem(key, updated);
            if (storage.getItem(key) === updated && storage.getItem(recoveryKey) === original) {
                storage.removeItem(recoveryKey);
            }
        } catch (_) {}
        return [recovered, ...result];
    } catch (_) {
        return result;
    }
}
