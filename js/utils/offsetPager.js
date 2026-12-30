// One request per page, and only the active query can commit results.
export function createOffsetPager({ fetchPage, pageSize = Infinity, initialQuery = '', signal, isCurrent = () => true, onReset, onPage, onState, onError }) {
    let query = initialQuery, offset = 0, loaded = 0, phase = 'idle', request = null;
    let disposed = Boolean(signal?.aborted);
    const usable = () => !disposed && !signal?.aborted && isCurrent();
    const snapshot = () => ({ query, offset, loaded, phase });
    const publish = () => onState?.(snapshot());
    const cancel = () => { const previous = request; request = null; previous?.abort(); };
    const reset = (nextQuery) => {
        if (!usable() || query === nextQuery) return false;
        cancel();
        query = nextQuery;
        offset = loaded = 0;
        phase = 'waiting';
        onReset?.();
        publish();
        return true;
    };
    const normalizePage = (data) => {
        if (Array.isArray(data)) return { items: data, hasMore: data.length >= pageSize, nextOffset: offset + data.length };
        const { items, hasMore, nextOffset } = data || {};
        if (!Array.isArray(items) || items.length > pageSize || typeof hasMore !== 'boolean'
            || (hasMore ? !items.length || nextOffset !== offset + items.length : nextOffset !== null)) {
            throw new Error('Invalid pagination response');
        }
        return { items, hasMore, nextOffset: hasMore ? nextOffset : offset + items.length };
    };
    const load = async () => {
        if (!usable() || phase === 'loading' || phase === 'done') return false;
        const current = new AbortController();
        request = current;
        const active = () => usable() && request === current;
        phase = 'loading';
        publish();
        try {
            const data = await fetchPage(offset, { query, signal: current.signal });
            if (!active()) return false;
            const page = normalizePage(data);
            onPage?.(page.items);
            if (!active()) return false;
            offset = page.nextOffset;
            loaded += page.items.length;
            phase = page.hasMore ? 'more' : 'done';
            return true;
        } catch (error) {
            if (active()) { phase = 'failed'; onError?.(error); }
            return false;
        } finally {
            if (active()) { request = null; publish(); }
        }
    };
    const dispose = () => { disposed = true; cancel(); };
    signal?.addEventListener('abort', dispose, { once: true });
    return { load, reset, snapshot, dispose };
}
