const RELOAD_KEY = 'nyaitter_stale_chunk_reloaded';
const MODULE_FETCH_ERROR = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk .+ failed/i;

export function reloadAfterChunkFailure(error) {
    if (navigator.onLine === false || !MODULE_FETCH_ERROR.test(error?.message || '')) return false;
    try {
        if (sessionStorage.getItem(RELOAD_KEY)) return false;
        sessionStorage.setItem(RELOAD_KEY, '1');
    } catch {
        return false;
    }
    location.reload();
    return true;
}
