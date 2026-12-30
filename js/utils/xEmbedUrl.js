const hosts = new Set(['x.com','www.x.com','twitter.com','www.twitter.com','mobile.twitter.com']);
const idPattern = /^[1-9][0-9]{0,19}$/;
const bridgeHostPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function parseXPostUrl(raw) {
    if (typeof raw !== 'string') return null;
    try {
        const u = new URL(raw);
        if (u.protocol !== 'https:' || u.username || u.password || u.port || !hosts.has(u.hostname)) return null;
        const match = /^(?:\/([A-Za-z0-9_]{1,15})\/status\/([1-9][0-9]{0,19})|\/i(?:\/web)?\/status\/([1-9][0-9]{0,19}))(?:\/(?:photo|video)\/[1-9][0-9]*)?\/?$/.exec(u.pathname);
        if (!match) return null;
        const id = match[2] || match[3];
        if (!idPattern.test(id) || BigInt(id) > 18446744073709551615n) return null;
        const handle = match[1] && match[1].toLowerCase() !== 'i' ? match[1] : '';
        return { id, handle, url: 'https://x.com/' + (handle || 'i') + '/status/' + id };
    } catch (_) { return null; }
}

// Do not turn API-supplied or same-origin URLs into a third-party execution context.
export function normalizeXEmbedBridgeUrl(raw, currentOrigin) {
    try {
        if (typeof raw !== 'string' || !raw) return null;
        const u = new URL(raw);
        if (u.protocol !== 'https:' || !bridgeHostPattern.test(u.hostname) || u.port
            || u.username || u.password || u.search || u.hash || !/^\/[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*\/x-embed\/$/.test(u.pathname)
            || u.origin === currentOrigin || u.href !== raw) return null;
        return u;
    } catch (_) { return null; }
}
