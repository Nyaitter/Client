// モーダルが開いている間の「戻る」操作は、画面遷移ではなくモーダルを閉じるために使う。
// 開くときに履歴を1つ積み、戻る操作でその履歴が消費されたら最前面のモーダルを閉じる。
// モーダル自身の操作で閉じたときは、積んだ履歴を取り除く。ただし閉じた直後に
// 画面遷移が続く場合は遷移側に任せ、履歴には触らない。
const openModalStack = [];
let modalTokenCounter = 0;
let pendingModalBack = null;

function currentModalState() {
    try {
        const state = history.state || {};
        return { id: state.nyaitterModal || null, token: state.nyaitterModalToken || null };
    } catch (_) {
        return { id: null, token: null };
    }
}

function requestModalBack(pending) {
    if (pendingModalBack !== pending) return;
    if (location.href !== pending.href || currentModalState().token !== pending.token) {
        pendingModalBack = null;
        return;
    }
    pending.started = true;
    try {
        history.back();
    } catch (_) {
        if (pendingModalBack === pending) pendingModalBack = null;
    }
}

window.addEventListener('popstate', () => {
    const { token } = currentModalState();
    const pending = pendingModalBack;
    pendingModalBack = null;
    const top = openModalStack.at(-1);
    // history.back() is asynchronous. If a preview was explicitly reopened
    // after the previous close's back already started, preserve the new open
    // instead of treating that old navigation as a user's second close.
    if (pending?.reopened && location.href === pending.href && token !== pending.token
        && top?.id === pending.id && top.token === pending.token) {
        const reopenedToken = ++modalTokenCounter;
        try {
            history.pushState({ ...(history.state || {}), nyaitterModal: top.id, nyaitterModalToken: reopenedToken }, '');
            top.token = reopenedToken;
            return;
        } catch (_) {}
    }
    // A parent explicitly closed while its child's asynchronous Back was
    // pending is not a Forward/reopen. Consume that exact entry as well,
    // without restoring the parent between the two traversals.
    if (pending?.started && location.href === pending.href && pending.queued[0]?.token === token) {
        pending.id = pending.queued.shift().id;
        pending.token = token;
        pending.reopened = false;
        pendingModalBack = pending;
        requestModalBack(pending);
        return;
    }
    while (openModalStack.length > 0) {
        const top = openModalStack[openModalStack.length - 1];
        if (top.token === token) break;
        openModalStack.pop();
        top.close();
    }
});

// 進む・再表示で同じ画面のモーダルに戻ったときだけ、履歴を積み直さずに開く。
export function restoreModalOnNavigation(id, open, signal) {
    const href = location.href;
    const restore = () => {
        const current = currentModalState();
        if (location.href === href && current.id === id
            && !(pendingModalBack?.token === current.token && pendingModalBack.href === href)) open();
    };
    window.addEventListener('popstate', restore, { signal });
    restore();
}

export function trackModalOpen(id, close, { reuse = false } = {}) {
    if (openModalStack.some((entry) => entry.id === id)) return;
    const current = currentModalState();
    // Opening is a new intent; cancel a Back that has not been issued yet.
    if (!pendingModalBack?.started) pendingModalBack = null;
    if (reuse && current.id === id && Number.isSafeInteger(current.token)) {
        // 閉じてすぐ開き直した場合、前回の back() を取り消す。
        if (pendingModalBack?.id === id && pendingModalBack.token === current.token && pendingModalBack.href === location.href)
            pendingModalBack.reopened = true;
        modalTokenCounter = Math.max(modalTokenCounter, current.token);
        openModalStack.push({ id, token: current.token, close });
        return;
    }
    const token = ++modalTokenCounter;
    openModalStack.push({ id, token, close });
    try {
        history.pushState(
            { ...(history.state || {}), nyaitterModal: id, nyaitterModalToken: token },
            '',
        );
    } catch (_) {}
}

// モーダル自身の操作で閉じたときに呼ぶ。積んだ履歴が現在の履歴なら取り除く。
export function trackModalClose(id) {
    const index = openModalStack.findIndex((entry) => entry.id === id);
    if (index === -1) return;
    const entry = openModalStack[index];
    const wasTop = index === openModalStack.length - 1;
    openModalStack.splice(index, 1);
    if (!wasTop) return;
    const { token } = currentModalState();
    const href = location.href;
    if (pendingModalBack?.token === token && pendingModalBack.href === href) {
        if (token !== entry.token) {
            pendingModalBack.queued.push(entry);
            return;
        }
        if (pendingModalBack.started) {
            // Reopened and closed once more before the browser delivered the
            // original Back. That navigation still owns the close intent.
            pendingModalBack.reopened = false;
            return;
        }
    }
    if (token !== entry.token) return;
    const pending = { id, token, href, queued: [] };
    pendingModalBack = pending;
    // Defer to an immediately following screen navigation or explicit reopen.
    setTimeout(() => requestModalBack(pending), 100);
}

// モーダルからの遷移先でその履歴を置き換え、戻ると元の画面に戻れるようにする。
export function navigateFromModal(id, hash) {
    if (hash === location.hash) return;
    const top = openModalStack.at(-1);
    const replace = top?.id === id && currentModalState().token === top.token;
    trackModalForget(id);
    if (replace) {
        // WebKit の location.replace はハッシュだけの変更で元の state を引き継ぐ。
        try {
            history.replaceState(null, '');
            location.replace(hash);
            return;
        } catch (_) {
            // 履歴を置き換えられない場合も、通常の画面遷移は行う。
        }
    }
    location.hash = hash;
}

// 画面遷移に伴って閉じるときに呼ぶ。履歴は遷移側に任せ、登録だけを外す。
export function trackModalForget(id) {
    const index = openModalStack.findIndex((entry) => entry.id === id);
    if (index !== -1) openModalStack.splice(index, 1);
}
