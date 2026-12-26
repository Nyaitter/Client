// Keep pending messages available when the user moves between conversations.
export function createMessageOutbox() {
    const rooms = new Map();

    return function getRoom(userId, dmId) {
        const key = JSON.stringify([String(userId), String(dmId)]);
        if (rooms.has(key)) return rooms.get(key);
        const entries = new Map();
        const listeners = new Set();
        let delivery = Promise.resolve();

        function releaseRoom() {
            if (!entries.size && !listeners.size) rooms.delete(key);
        }

        function emit(change) {
            for (const listener of listeners) listener(change);
            releaseRoom();
        }

        function confirm(message) {
            const entry = entries.get(message?.request_id);
            if (!entry || Number(message.userid) !== Number(userId) || !message.id) return false;
            entries.delete(entry.requestId);
            emit({ entry, message });
            return true;
        }

        function deliver(entry) {
            entry.status = 'pending';
            emit({ entry });
            // Start preparation immediately and commit in composer order.
            const prepared = Promise.resolve().then(async () => {
                entry.envelope ??= await entry.prepare();
            }).then(() => null, (error) => error);
            delivery = delivery.then(async () => {
                try {
                    const error = await prepared;
                    if (error) throw error;
                    if (!entries.has(entry.requestId)) return;
                    const result = await entry.send(entry.envelope);
                    if (!result?.message?.id) throw new Error('Invalid message response');
                    confirm({ ...result.message, request_id: entry.requestId });
                } catch (error) {
                    if (!entries.has(entry.requestId)) return;
                    entry.status = 'failed';
                    emit({ entry, error });
                }
            });
            return delivery;
        }

        const room = {
            getEntries: () => [...entries.values()],
            subscribe(listener) {
                listeners.add(listener);
                return () => {
                    listeners.delete(listener);
                    releaseRoom();
                };
            },
            enqueue(entry) {
                entries.set(entry.requestId, entry);
                return deliver(entry);
            },
            retry(requestId) {
                const entry = entries.get(requestId);
                if (entry?.status === 'failed') return deliver(entry);
            },
            discard(requestId) {
                const entry = entries.get(requestId);
                if (entry?.status !== 'failed') return;
                entries.delete(requestId);
                emit({ entry, discarded: true });
            },
            confirm,
        };
        rooms.set(key, room);
        return room;
    };
}

export const getMessageOutbox = createMessageOutbox();
