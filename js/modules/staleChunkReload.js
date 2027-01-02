const MODULE_FETCH_ERROR = /(?:fetch|loading) dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk .+ failed/i;

export function reloadAfterChunkFailure(error) {
    if (!MODULE_FETCH_ERROR.test(error?.message || '')) return false;
    if (globalThis.nuiBootRetry?.()) return true;
    if (!globalThis.__nyaitterChunkReloading) globalThis.NyaitterErrorFeedback?.report(error, 'chunk');
    return false;
}

// Explicit lazy-load entry points also report non-network failures, such as a
// malformed module, while normal router/session recovery can handle API errors.
export function reportChunkLoadFailure(error) {
    if (globalThis.__nyaitterChunkReloading || reloadAfterChunkFailure(error)) return true;
    globalThis.NyaitterErrorFeedback?.report(error, 'chunk');
    return false;
}
