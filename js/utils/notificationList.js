// ページ取得とリアルタイム受信で共有する。削除やアカウント切り替えでは配列が置き換わる。
const indexes = new WeakMap();

export function insertNotification(list, notification, { prepend = false } = {}) {
    let index = indexes.get(list);
    if (!index || index.length !== list.length) {
        index = { ids: new Set(list.map(item => Number(item.id))), length: list.length };
        indexes.set(list, index);
    }
    const id = Number(notification.id);
    if (index.ids.has(id)) return false;
    if (prepend) list.unshift(notification);
    else list.push(notification);
    index.ids.add(id);
    index.length = list.length;
    return true;
}
