import { reloadAfterChunkFailure } from './js/modules/staleChunkReload.js';
import { startAppWhenReady } from './js/main.js';
import { loadStylesheets } from './js/modules/stylesheets.js';
const config = globalThis.NyaitterClientConfig;
const lt = (key) => globalThis.NyaitterI18n.t(key);

function needsLoginScript() {
    const { searchParams, hash } = new URL(location.href);
    return ['oauth', 'state', 'token', 'code', 'provider', 'server_url', 'login', 'device_login', 'error']
        .some((key) => searchParams.has(key))
        || /login-callback|token=|code=/.test(hash);
}

async function startApp() {
    await config.ready;
    const endpoint = new URL(config.apiEndpoint, location.href);
    globalThis.NyaitterClientInstance = new globalThis.Nyaitter.NyaitterClient({
        baseUrl: `${endpoint.origin}${endpoint.pathname.replace(/\/+$/, '')}`,
    });

    if (needsLoginScript()) {
        await loadStylesheets('auth');
        await import('./login.js');
    }
    startAppWhenReady();
}

try {
    document.documentElement.dataset.uiStyle =
        localStorage.getItem('nyaitter-ui-style') === 'nyax' ? 'nyax' : 'modern';
} catch {
    document.documentElement.dataset.uiStyle = 'modern';
}

try {
    document.documentElement.dataset.postWidth =
        localStorage.getItem('nyaitter-post-width') === 'full' ? 'full' : 'standard';
} catch {
    document.documentElement.dataset.postWidth = 'standard';
}

const retry = document.getElementById('boot-retry-btn');
retry.addEventListener('click', () => location.reload());
window.addEventListener('unhandledrejection', (event) => {
    if (reloadAfterChunkFailure(event.reason)) event.preventDefault();
});
startApp().catch((error) => {
    if (reloadAfterChunkFailure(error)) return;
    window.dispatchEvent(new CustomEvent('nyaitter-bootstrap-error', { detail: error }));
    document.getElementById('boot-status').textContent = lt('error.connection.body');
    retry.hidden = false;
});
