// Hand-raise queue. Pure client-side state machine: FIFO by raise time, one
// entry per participant, no size limit. The host approves (promote) or rejects.

let sequence = 0;

export function createHandQueue(initial = []) {
    /** @type {{userId: string, name: string, raisedAt: number, seq: number}[]} */
    let entries = [];

    const normalize = (entry) => {
        const userId = String(entry?.userId ?? entry?.user_id ?? entry?.id ?? '');
        if (!userId) return null;
        const raisedAt = Number.isFinite(entry?.raisedAt) ? entry.raisedAt : Number(entry?.at) || 0;
        return {
            userId,
            name: String(entry?.name ?? ''),
            raisedAt,
            seq: Number.isFinite(entry?.seq) ? entry.seq : ++sequence,
        };
    };

    const sort = () => {
        entries.sort((a, b) => (a.raisedAt - b.raisedAt) || (a.seq - b.seq));
    };

    if (Array.isArray(initial)) {
        for (const raw of initial) {
            const entry = normalize(raw);
            if (entry && !entries.some((item) => item.userId === entry.userId)) entries.push(entry);
        }
        sort();
    }

    const indexOf = (userId) => entries.findIndex((entry) => entry.userId === String(userId));

    const snapshot = () => entries.map((entry) => ({ ...entry }));

    return {
        /** Adds a hand. Raising again keeps the original place in line. */
        raise(user, at = Date.now()) {
            const userId = String(typeof user === 'object' ? (user?.userId ?? user?.user_id ?? user?.id ?? '') : user);
            if (!userId) return snapshot();
            const existing = indexOf(userId);
            if (existing !== -1) {
                if (typeof user === 'object' && user?.name) entries[existing].name = String(user.name);
                return snapshot();
            }
            const raisedAt = Number.isFinite(at) ? at : Date.now();
            entries.push({ userId, name: String((typeof user === 'object' ? user?.name : '') || ''), raisedAt, seq: ++sequence });
            sort();
            return snapshot();
        },
        lower(userId) {
            const index = indexOf(userId);
            if (index === -1) return false;
            entries.splice(index, 1);
            return true;
        },
        reject(userId) {
            return this.lower(userId);
        },
        /** Removes and returns the approved entry (null if not queued). */
        approve(userId) {
            const index = indexOf(userId);
            if (index === -1) return null;
            const [entry] = entries.splice(index, 1);
            return { ...entry };
        },
        remove(userId) {
            return this.lower(userId);
        },
        has(userId) {
            return indexOf(userId) !== -1;
        },
        position(userId) {
            return indexOf(userId);
        },
        clear() {
            entries = [];
        },
        size() {
            return entries.length;
        },
        list() {
            return snapshot();
        },
    };
}
