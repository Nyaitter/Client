// モーダルが開いている間の「戻る」操作は、画面遷移ではなくモーダルを閉じるために使う。
// 開くときに履歴を1つ積み、戻る操作でその履歴が消費されたら最前面のモーダルを閉じる。
// モーダル自身の操作で閉じたときは、積んだ履歴を取り除く。ただし閉じた直後に
// 画面遷移が続く場合は遷移側に任せ、履歴には触らない。
const openModalStack = [];
let modalTokenCounter = 0;
let navigationEpoch = 0;

function currentModalState() {
    try {
        const state = history.state || {};
        return { id: state.nyaitterModal || null, token: state.nyaitterModalToken || null };
    } catch (_) {
        return { id: null, token: null };
    }
}

window.addEventListener('popstate', () => {
    navigationEpoch += 1;
    const { token } = currentModalState();
    while (openModalStack.length > 0) {
        const top = openModalStack[openModalStack.length - 1];
        if (top.token === token) break;
        openModalStack.pop();
        top.close();
    }
});

export function trackModalOpen(id, close) {
    if (openModalStack.some((entry) => entry.id === id)) return;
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
    if (currentModalState().token !== entry.token) return;
    const href = location.href;
    const epoch = navigationEpoch;
    setTimeout(() => {
        // 閉じた直後に画面遷移や別のモーダルの開閉があれば、履歴はそちらに任せる。
        if (navigationEpoch !== epoch) return;
        if (location.href !== href) return;
        if (currentModalState().token !== entry.token) return;
        try {
            history.back();
        } catch (_) {}
    }, 100);
}

// 画面遷移に伴って閉じるときに呼ぶ。履歴は遷移側に任せ、登録だけを外す。
export function trackModalForget(id) {
    const index = openModalStack.findIndex((entry) => entry.id === id);
    if (index !== -1) openModalStack.splice(index, 1);
}
