// The small boot bundle can start the same configured SDK work before the
// larger UI entry evaluates. Only the untouched normal landing path opts in.
(() => {
    const config = globalThis.NyaitterClientConfig;
    const pending = new Map();
    let client, endpoint;
    const isCurrent = candidate => {
        try { return candidate === client && new URL(config.apiEndpoint, location.href).href === endpoint; }
        catch { return false; }
    };
    const settle = request => Promise.resolve().then(request).then(
        data => ({data, error: null}), error => ({data: null, error}),
    );
    const ready = config.ready.then(() => {
        endpoint = new URL(config.apiEndpoint, location.href).href;
        const url = new URL(endpoint);
        client = new globalThis.Nyaitter.NyaitterClient({
            baseUrl: url.origin + url.pathname.replace(/\/+$/, ''),
        });
        if (window !== window.top || navigator.onLine === false || location.search || location.hash
            || !/^https?:$/.test(url.protocol)) return client;
        // A restored fixed-version entry may reload itself. Do not start
        // provisional session traffic when that independent bridge is active.
        try { if (localStorage.getItem('nyaitter-always-latest') === '0') return client; }
        catch { return client; }
        pending.set('status', settle(() => client.system.getStatus()));
        pending.set('session', settle(() => client.auth.getMe()).then(result => {
            if (isCurrent(client) && navigator.onLine !== false
                && (!result.error || result.error.status === 401) && !result.data?.user)
                pending.set('providers', settle(() => client.auth.getProvidersResponse()));
            return result;
        }));
        return client;
    });
    ready.catch(() => {});
    globalThis.NyaitterStartupPreflight = {
        ready, isCurrent,
        take(name, candidate) {
            if (!isCurrent(candidate)) { pending.clear(); return null; }
            const request = pending.get(name);
            pending.delete(name);
            return request;
        },
    };
})();
