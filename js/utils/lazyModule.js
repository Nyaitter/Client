import { reportChunkLoadFailure } from '../modules/staleChunkReload.js';

export function lazyModule(importer) {
    let pending;
    function load() {
        pending ??= importer().then(module => {
            load.current = module;
            return module;
        }, error => {
            pending = null;
            reportChunkLoadFailure(error);
            throw error;
        });
        return pending;
    }
    load.current = null;
    return load;
}

export const lazyAction = (load, name) => async (...args) => (await load())[name](...args);

export function dispatchLazy(load, name, ...args) {
    if (load.current) return load.current[name](...args);
    return load().then(module => module[name](...args), error => {
        if (!reportChunkLoadFailure(error)) console.error(error);
    });
}
