// Virtual window for the listener list. Pure calculation is separated so the
// boundary can be unit tested without a DOM; createVirtualList adds keyed DOM.

export function computeVirtualWindow({ total = 0, rowHeight = 44, viewportHeight = 0, scrollTop = 0, overscan = 4 } = {}) {
    const count = Math.max(0, Math.floor(Number(total) || 0));
    const rawRow = Number(rowHeight);
    const row = Number.isFinite(rawRow) && rawRow > 0 ? rawRow : 1;
    const rawViewport = Number(viewportHeight);
    const viewport = Number.isFinite(rawViewport) ? Math.max(0, rawViewport) : 0;
    const rawOverscan = Math.floor(Number(overscan));
    const span = Math.max(0, Math.min(Number.isFinite(rawOverscan) ? rawOverscan : 4, 50));
    const totalHeight = count * row;
    const maxScroll = Math.max(0, totalHeight - viewport);
    const rawScroll = Number(scrollTop);
    const top = Math.max(0, Math.min(Number.isFinite(rawScroll) ? rawScroll : 0, maxScroll));
    const firstVisible = Math.min(Math.max(0, Math.floor(top / row)), Math.max(0, count - 1));
    const visibleRows = Math.max(1, Math.ceil(viewport / row) + 1);
    const start = count ? Math.max(0, firstVisible - span) : 0;
    const end = Math.min(count, firstVisible + visibleRows + span);
    return {
        start,
        end,
        count,
        rowHeight: row,
        offsetTop: start * row,
        totalHeight,
        rendered: Math.max(0, end - start),
        firstVisible,
    };
}

/**
 * Keyed virtual list over a fixed-row-height container. Only nodes inside the
 * viewport (+overscan) exist; reusing nodes by key keeps the DOM churn at the
 * changed rows when the roster changes. No upper bound on item count.
 */
export function createVirtualList({ container, rowHeight = 44, overscan = 4, renderRow, emptyText = '' }) {
    if (!container) return null;
    container.classList.add('mcs-vlist');
    const scroller = document.createElement('div');
    scroller.className = 'mcs-vlist-scroller';
    const spacer = document.createElement('div');
    spacer.className = 'mcs-vlist-spacer';
    const layer = document.createElement('div');
    layer.className = 'mcs-vlist-layer';
    spacer.append(layer);
    scroller.append(spacer);
    const empty = document.createElement('p');
    empty.className = 'mcs-stage-empty';
    empty.hidden = true;
    empty.textContent = emptyText;
    container.replaceChildren(scroller, empty);

    let items = [];
    let itemsKey = '';
    const nodes = new Map(); // key -> { node, signature }
    let raf = null;
    let lastWindow = null;
    let lastWindowKey = '';

    const rowStyle = (node, index) => {
        node.style.position = 'absolute';
        node.style.top = `${index * rowHeight}px`;
        node.style.left = '0';
        node.style.right = '0';
        node.style.height = `${rowHeight}px`;
    };

    const sync = () => {
        raf = null;
        const win = computeVirtualWindow({
            total: items.length,
            rowHeight,
            viewportHeight: scroller.clientHeight || 320,
            scrollTop: scroller.scrollTop,
            overscan,
        });
        let windowKey = `${win.start}:${win.end}:${win.totalHeight}`;
        for (let index = win.start; index < win.end; index += 1) {
            const item = items[index];
            windowKey += `\u0003${index}\u0001${item?.key ?? ''}\u0001${item?.signature ?? ''}`;
        }
        if (windowKey === lastWindowKey) {
            lastWindow = win;
            return;
        }
        lastWindowKey = windowKey;
        spacer.style.height = `${win.totalHeight}px`;
        empty.hidden = items.length > 0;
        scroller.hidden = items.length === 0;
        const keep = new Set();
        const fragment = document.createDocumentFragment();
        for (let index = win.start; index < win.end; index += 1) {
            const item = items[index];
            if (!item) continue;
            const key = String(item.key);
            keep.add(key);
            const signature = item.signature ?? '';
            let record = nodes.get(key);
            if (!record || record.signature !== signature) {
                let rendered = null;
                try { rendered = renderRow(item, index); } catch (_) { rendered = null; }
                const node = typeof rendered === 'string'
                    ? (() => { const tpl = document.createElement('template'); tpl.innerHTML = rendered.trim(); return tpl.content.firstElementChild; })()
                    : rendered;
                if (!node) continue;
                record = { node, signature };
                nodes.set(key, record);
            }
            rowStyle(record.node, index);
            fragment.append(record.node);
        }
        for (const [key, record] of [...nodes.entries()]) {
            if (keep.has(key)) continue;
            record.node.remove();
            nodes.delete(key);
        }
        layer.replaceChildren(fragment);
        lastWindow = win;
    };

    const schedule = () => {
        if (raf !== null) return;
        raf = requestAnimationFrame(sync);
    };

    scroller.addEventListener('scroll', schedule, { passive: true });
    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(schedule);
        resizeObserver.observe(scroller);
    }

    const keyOfItems = (list) => {
        let key = String(list.length);
        for (let index = 0; index < list.length; index += 1) {
            const item = list[index];
            key += `\u0002${item?.key ?? ''}\u0001${item?.signature ?? ''}`;
        }
        return key;
    };

    return {
        setItems(nextItems = []) {
            const list = Array.isArray(nextItems) ? nextItems : [];
            const key = keyOfItems(list);
            if (key === itemsKey) return;
            itemsKey = key;
            items = list;
            // Large rosters (500+) coalesce bursts of updates into one frame instead of
            // doing a synchronous DOM pass per incoming event. The first paint stays sync.
            if (items.length > 200 && lastWindow !== null) schedule();
            else sync();
        },
        refresh: sync,
        getWindow: () => lastWindow,
        getNodeCount: () => nodes.size,
        scrollToTop() { scroller.scrollTop = 0; sync(); },
        destroy() {
            if (raf !== null) cancelAnimationFrame(raf);
            raf = null;
            resizeObserver?.disconnect();
            resizeObserver = null;
            scroller.removeEventListener('scroll', schedule);
            nodes.clear();
            lastWindowKey = '';
            container.replaceChildren();
        },
    };
}
