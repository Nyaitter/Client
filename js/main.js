import { initApp } from './app.js';
import { startNetworkUsageMeter } from './modules/networkUsage.js';


function showInitialLoadingScreen() {
    const loadingOverlay = document.getElementById('loading-overlay');
    if (!loadingOverlay) return;

    loadingOverlay.classList.remove('hidden');
    loadingOverlay.setAttribute('aria-hidden', 'false');
    loadingOverlay.setAttribute('aria-busy', 'true');
}

function startApp() {
    // 認証状態の取得より前にローディング画面を確実に描画する。
    showInitialLoadingScreen();

    window.setTimeout(() => {
        try { initApp(); } catch (error) {
            if (!window.NyaitterErrorFeedback) throw error;
            window.NyaitterErrorFeedback.report(error, 'startup');
        }
    }, 0);
}

let started = false;
const startWhenReady = () => {
    if (started) return;
    started = true;
    startApp();
};

export function startAppWhenReady() {
    startNetworkUsageMeter();
    if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', startWhenReady, { once: true });
        window.addEventListener('load', startWhenReady, { once: true });
        window.setTimeout(startWhenReady, 0);
    } else {
        startWhenReady();
    }
}
