// 画面の上端に見えている要素を基準に、後から増えた要素や画像の読み込みで
// 高さが変わっても、見ていた場所が動かないようにスクロールを補正する。

let activeSession = null;

export function getActiveScreenRoot() {
    return document.querySelector('.screen:not(.hidden)') || document;
}

// transform の影響を受けない文書内の位置。画面の入場アニメーション中でも
// 同じ基準で測れるように、offsetParent をたどって計算する。
export function getLayoutTop(element) {
    let top = 0;
    let node = element;
    while (node) {
        top += node.offsetTop || 0;
        node = node.offsetParent;
    }
    return top;
}

export function getAnchorViewportTop(element) {
    return getLayoutTop(element) - (window.scrollY || 0);
}

function isNestedPost(element) {
    return Boolean(element.parentElement?.closest('.post'));
}

export function findScrollAnchor(root = null) {
    const scope = root || getActiveScreenRoot();
    if (!scope?.querySelectorAll) return null;
    const scrollY = window.scrollY || 0;
    for (const element of scope.querySelectorAll('.post[data-post-id]')) {
        if (isNestedPost(element)) continue;
        const top = getLayoutTop(element);
        const bottom = top + (element.offsetHeight || 0) - scrollY;
        if (bottom <= 0) continue;
        if (element.offsetWidth === 0 && element.offsetHeight === 0) continue;
        return { element, id: element.dataset.postId || null, top: top - scrollY };
    }
    return null;
}

export function findPostAnchorElement(id, root = null) {
    if (id === null || id === undefined || id === '') return null;
    const scope = root || getActiveScreenRoot();
    if (!scope?.querySelectorAll) return null;
    for (const element of scope.querySelectorAll('.post[data-post-id]')) {
        if (isNestedPost(element)) continue;
        if (String(element.dataset.postId) === String(id)) return element;
    }
    return null;
}

function detachSession(session) {
    session.observer?.disconnect();
    clearTimeout(session.timeoutId);
    window.removeEventListener('scroll', session.onScroll);
}

function releaseSession(session, { adjusted = false } = {}) {
    if (activeSession === session) activeSession = null;
    detachSession(session);
    session.onRelease?.({ adjusted });
}

function stopSession(session) {
    if (!session) return;
    if (activeSession === session) activeSession = null;
    detachSession(session);
}

function correctSession(session) {
    if (activeSession !== session) return;
    const anchor = session.anchor;
    if (!anchor?.isConnected) {
        const wasActive = activeSession === session;
        stopSession(session);
        if (wasActive) session.onRelease?.({ adjusted: false });
        return;
    }
    const currentTop = getAnchorViewportTop(anchor);
    const delta = currentTop - session.anchorTop;
    if (Math.abs(delta) <= 0.5) {
        session.expectedScrollY = window.scrollY || 0;
        return;
    }
    // 補正以外でスクロール位置が動いていたら、利用者の操作を優先して追随を終える。
    if (session.expectedScrollY !== null && Math.abs((window.scrollY || 0) - session.expectedScrollY) > 1) {
        const wasActive = activeSession === session;
        stopSession(session);
        if (wasActive) session.onRelease?.({ adjusted: false });
        return;
    }
    window.scrollBy(0, delta);
    session.expectedScrollY = window.scrollY || 0;
    session.onAdjust?.(session.expectedScrollY);
}

/**
 * 画面上端の要素の表示位置を、高さの変化に合わせて保つ。
 * anchorTop は getAnchorViewportTop で測った画面内の位置。
 */
export function startScrollAnchorSession(anchor, anchorTop, {
    watch = [],
    timeoutMs = 10000,
    onRelease = null,
    onAdjust = null,
} = {}) {
    if (!(anchor instanceof Element) || !anchor.isConnected) return null;
    if (!Number.isFinite(anchorTop)) return null;
    stopScrollAnchorSession();
    const session = {
        anchor,
        anchorTop,
        expectedScrollY: window.scrollY || 0,
        observer: null,
        timeoutId: null,
        onRelease,
        onAdjust,
        onScroll: null,
    };
    session.onScroll = () => {
        if (activeSession !== session) return;
        const currentY = window.scrollY || 0;
        if (session.expectedScrollY !== null && Math.abs(currentY - session.expectedScrollY) > 1) {
            // 補正以外のスクロールは利用者の操作として追随を終える。
            releaseSession(session, { adjusted: false });
        }
    };
    window.addEventListener('scroll', session.onScroll, { passive: true });
    activeSession = session;
    if (typeof ResizeObserver !== 'undefined') {
        session.observer = new ResizeObserver(() => correctSession(session));
        const targets = new Set([document.documentElement, document.body]);
        for (const target of watch) {
            if (target instanceof Element) targets.add(target);
        }
        const screen = anchor.closest('.screen');
        if (screen) targets.add(screen);
        for (const target of targets) session.observer.observe(target);
    }
    correctSession(session);
    session.timeoutId = setTimeout(() => {
        if (activeSession === session) releaseSession(session);
    }, timeoutMs);
    return session;
}

export function stopScrollAnchorSession() {
    // 呼び出し元が補正の終了だけを望む場合も、通知は行わない。
    if (!activeSession) return;
    stopSession(activeSession);
}

export function isScrollAnchorSessionActive() {
    return Boolean(activeSession);
}

/**
 * DOM を書き換える間に、画面の上端に見えている要素の位置を保つ。
 * 書き換え直後にずれを直し、続く計測のやり直しにも備えて見張る。
 */
export function preserveViewportAround(node, mutate, { timeoutMs = 1500 } = {}) {
    if (typeof mutate !== 'function') return;
    const root = getActiveScreenRoot();
    const connected = node instanceof Element ? node.isConnected : true;
    const anchor = (window.scrollY || 0) > 0 && connected ? findScrollAnchor(root) : null;
    const anchorTop = anchor ? anchor.top : null;
    mutate();
    if (!anchor || !anchor.element.isConnected) return;
    const delta = getAnchorViewportTop(anchor.element) - anchorTop;
    if (Math.abs(delta) > 0.5) window.scrollBy(0, delta);
    startScrollAnchorSession(anchor.element, anchorTop, { timeoutMs, watch: [document.body, root] });
}
