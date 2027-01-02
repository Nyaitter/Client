import { reloadAfterChunkFailure } from './js/modules/staleChunkReload.js';
import { startAppWhenReady } from './js/main.js';
const config = globalThis.NyaitterClientConfig;
const lt = (key) => globalThis.NyaitterI18n.t(key);

function needsLoginScript() {
    const { searchParams, hash } = new URL(location.href);
    return ['oauth', 'state', 'token', 'code', 'provider', 'server_url', 'login', 'device_login', 'error']
        .some((key) => searchParams.has(key))
        || /login-callback|token=|code=/.test(hash);
}

async function startApp() {
    if (window.nuiBootCheck() === false) return;
    const early = globalThis.NyaitterStartupPreflight;
    const candidate = early && await early.ready;
    if (candidate && early.isCurrent(candidate)) {
        globalThis.NyaitterClientInstance = candidate;
    } else {
        await config.ready;
        const endpoint = new URL(config.apiEndpoint, location.href);
        globalThis.NyaitterClientInstance = new globalThis.Nyaitter.NyaitterClient({
            baseUrl: `${endpoint.origin}${endpoint.pathname.replace(/\/+$/, '')}`,
        });
    }

    if (needsLoginScript()) {
        await import('./login.js');
    }
    startAppWhenReady();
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
retry.onclick = () => location.reload();
startApp().catch((error) => {
    if (reloadAfterChunkFailure(error)) return;

    window.dispatchEvent(new CustomEvent('nyaitter-bootstrap-error', { detail: error }));
    // A bare startup fixture / older boot-globals still has a retry path.
    if (!window.NyaitterErrorFeedback) {
        document.getElementById('boot-status').textContent = lt('error.connection.body');
        retry.hidden = false;
    }
});
