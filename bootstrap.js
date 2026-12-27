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
    const embed = window !== window.top
        || new URLSearchParams(location.search).get('quickspace') === '1';
    if (embed) document.documentElement.dataset.quickspaceEmbed = '1';
    else if (localStorage.getItem('nyaitter-quickspace') === '1') {
        document.documentElement.dataset.quickspace = 'on';
    }
} catch {
    /* 保存領域が使えなくても通常表示のままにする */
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
