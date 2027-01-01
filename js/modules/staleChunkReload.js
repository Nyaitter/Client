const RELOAD_KEY = 'nyaitter_stale_chunk_reloaded';
const MODULE_FETCH_ERROR = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk .+ failed/i;

// いま表示しているビルドの版。版が変わると遅延読み込みのチャンクも新しい版に替わるため、
// 再読み込みの記録と照らして同じ失敗を繰り返すときだけ止める。
function currentBuildId() {
    try {
        const source = document.getElementById?.('boot-module')?.src || '';
        const match = /\/dist\/([a-f0-9]{16})\//.exec(source);
        if (match) return match[1];
    } catch {
        /* DOM がまだ無い環境では import.meta.url から見る */
    }
    try {
        return new URL('.', import.meta.url).pathname;
    } catch {
        return '';
    }
}

export function reloadAfterChunkFailure(error) {
    if (!MODULE_FETCH_ERROR.test(error?.message || '')) return false;
    const report = () => {
        if (!globalThis.__nyaitterChunkReloading) globalThis.NyaitterErrorFeedback?.report(error, 'chunk');
        return false;
    };
    if (navigator.onLine === false) return report();
    const build = currentBuildId();
    try {
        if (sessionStorage.getItem(RELOAD_KEY) === build) return report();
        sessionStorage.setItem(RELOAD_KEY, build);
    } catch {
        return report();
    }
    globalThis.__nyaitterChunkReloading = true;
    location.reload();
    return true;
}

// Explicit lazy-load entry points also report non-network failures, such as a
// malformed module, while normal router/session recovery can handle API errors.
export function reportChunkLoadFailure(error) {
    if (globalThis.__nyaitterChunkReloading || reloadAfterChunkFailure(error)) return true;
    globalThis.NyaitterErrorFeedback?.report(error, 'chunk');
    return false;
}
