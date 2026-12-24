// Hand-raise queue. Pure client-side state machine: FIFO by raise time, one
// entry per participant, no size limit. The host approves (promote) or rejects.

let sequence = 0;

export function createHandQueue(initial = []) {
    /** @type {{userId: string, name: string, raisedAt: number, seq: number}[]} */
    let entries = [];

    const toTime = (value, fallback = 0) => {
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        if (typeof value === 'string' && value.trim() !== '') {
            const parsed = Number(value);
            if (Number.isFinite(parsed)) return parsed;
        }
        return fallback;
    };

    const normalize = (entry) => {
        if (entry === null || entry === undefined) return null;
        const rawId = typeof entry === 'object' ? (entry.userId ?? entry.user_id ?? entry.id) : entry;
        if (rawId === null || rawId === undefined || typeof rawId === 'object') return null;
        const userId = String(rawId);
        if (!userId) return null;
        const raisedAt = toTime(entry?.raisedAt, toTime(entry?.at, 0));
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

    const indexOf = (userId) => {
        if (userId === null || userId === undefined) return -1;
        return entries.findIndex((entry) => entry.userId === String(userId));
    };

    const snapshot = () => entries.map((entry) => ({ ...entry }));

    const lower = (userId) => {
        const index = indexOf(userId);
        if (index === -1) return false;
        entries.splice(index, 1);
        return true;
    };

    return {
        /** Adds a hand. Raising again keeps the original place in line. */
        raise(user, at = Date.now()) {
            if (user === null || user === undefined) return snapshot();
            const rawId = typeof user === 'object' ? (user?.userId ?? user?.user_id ?? user?.id ?? '') : user;
            if (typeof rawId === 'object') return snapshot();
            const userId = String(rawId ?? '');
            if (!userId) return snapshot();
            const existing = indexOf(userId);
            if (existing !== -1) {
                if (typeof user === 'object' && user?.name) entries[existing].name = String(user.name);
                return snapshot();
            }
            const raisedAt = toTime(at, Date.now());
            entries.push({ userId, name: String((typeof user === 'object' ? user?.name : '') || ''), raisedAt, seq: ++sequence });
            sort();
            return snapshot();
        },
        lower,
        reject(userId) {
            return lower(userId);
        },
        /** Removes and returns the approved entry (null if not queued). */
        approve(userId) {
            const index = indexOf(userId);
            if (index === -1) return null;
            const [entry] = entries.splice(index, 1);
            return { ...entry };
        },
        remove(userId) {
            return lower(userId);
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
