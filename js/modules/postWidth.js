// 端末ごとのポスト幅。サーバーの利用者設定には送らない。
const KEY = 'nyaitter-post-width';

export function isFullPostWidth() {
    try {
        return localStorage.getItem(KEY) === 'full';
    } catch {
        return false;
    }
}

export function applyPostWidth(full = isFullPostWidth()) {
    const enabled = Boolean(full);
    document.documentElement.dataset.postWidth = enabled ? 'full' : 'standard';
    return enabled;
}

export function setFullPostWidth(full) {
    try {
        localStorage.setItem(KEY, full ? 'full' : 'standard');
        applyPostWidth(full);
        return true;
    } catch {
        return false;
    }
}
