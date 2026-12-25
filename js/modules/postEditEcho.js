const maxRecentEdits = 64;
const echoLifetimeMs = 30000;

export function createPostEditEchoes({ now = Date.now, makeId = () => globalThis.crypto?.randomUUID?.() } = {}) {
    const requests = new Map();
    function prune() {
        const time = now();
        for (const [id, entry] of requests) {
            if (entry.expires <= time) requests.delete(id);
        }
    }
    function begin(postId, viewer, client) {
        prune();
        if (requests.size >= maxRecentEdits) return null;
        const id = makeId();
        if (!id || requests.has(id)) return null;
        const entry = { postId: Number(postId), viewer, client, expires: now() + echoLifetimeMs,
            seen: false, superseded: false, saved: false };
        requests.set(id, entry);
        return {
            id,
            canApply: () => !entry.superseded,
            finish(saved) {
                if (requests.get(id) !== entry) return false;
                if (saved) {
                    entry.saved = true;
                    entry.expires = now() + echoLifetimeMs;
                    return false;
                }
                requests.delete(id);
                return entry.seen && !entry.superseded;
            },
        };
    }
    function receive(event, viewer, client) {
        if (requests.size === 0) return false;
        prune();
        const postId = Number(event?.post_id);
        const id = event?.edit_request_id;
        const otherEdit = (entry) => entry.postId === postId && entry.viewer === viewer && entry.client === client;
        const own = requests.get(id);
        // Only a newer notification on this same socket can supersede the HTTP patch.
        for (const [key, entry] of requests) {
            if (key !== id && !entry.saved && entry.seen && otherEdit(entry)) entry.superseded = true;
        }
        if (!own || !otherEdit(own)) return false;
        own.seen = true;
        return true;
    }
    return { begin, receive };
}

export const postEditEchoes = createPostEditEchoes();
