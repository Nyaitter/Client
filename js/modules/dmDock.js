// 画面の広さに合わせる端末ごとの表示設定。サーバーの利用者設定には送らない。
const KEY = 'nyaitter-show-mobile-dm-dock';

export function showMobileDmDock() {
    try {
        return localStorage.getItem(KEY) === 'true';
    } catch {
        return false;
    }
}

export function setShowMobileDmDock(show) {
    try {
        localStorage.setItem(KEY, String(show));
        return true;
    } catch {
        return false;
    }
}
