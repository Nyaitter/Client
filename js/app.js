/**
 * app.js — Application entry module.
 *
 * Responsibilities:
 *   1. Load server client limits (connectivity check).
 *   2. Register the Service Worker.
 *   3. Bootstrap event listeners.
 *   4. Trigger session check → router.
 *
 * All screen logic is delegated to modules under ./modules/ and ./screens/.
 */

import { reloadAfterChunkFailure } from './modules/staleChunkReload.js';
import { DOM } from './dom.js';
import { setupGlobalEventListeners } from './events.js';
import { router } from './router.js';
import { checkSession } from './modules/auth.js';
import { i18nReady } from './modules/i18n.js';
import { ensureNyarkDownReady } from './modules/nyarkdown.js';
import { getCurrentUser } from './state.js';
import { bindDockGestureInput } from './modules/dockGestureInput.js';
import { applyInterfaceTheme } from './modules/theme.js';
import { loadServerClientLimits, scheduleNextFrame } from './utils/helpers.js';
import { hideConnectionErrorOverlay, showConnectionErrorOverlay } from './appShell.js';

export { loadServerClientLimits };

function queueOptionalFontStyles() {
    const template = document.getElementById('deferred-font-styles');
    if (!template || !DOM.loadingOverlay?.classList.contains('hidden')) return;
    const styles = template.content;
    template.remove();
    // Startup's actual screen (or offline/error fallback) is readable with
    // system fonts. Start optional typography only after its first paint.
    scheduleNextFrame(() => scheduleNextFrame(() => document.head.append(styles)));
}

// ---------------------------------------------------------------------------
// Application bootstrap
// ---------------------------------------------------------------------------

/**
 * Main entry-point called by main.js after the DOM is ready.
 */
export function initApp() {
    // ── Initial theme (prevents flash before user prefs are loaded) ─────────
    applyInterfaceTheme('auto');
    if (document.documentElement.dataset.quickspace === 'on'
        && document.documentElement.dataset.quickspaceEmbed !== '1') {
        void import('./modules/quickspace.js').then(({ initQuickSpace }) => {
            initQuickSpace();
        });
    }

    // ── Global event listeners (delegated — attached only once) ─────────────
    setupGlobalEventListeners();
    bindDockGestureInput();

    window.addEventListener('online', () => {
        if (document.documentElement.dataset.offlineSession !== 'true') return;
        void Promise.all([loadServerClientLimits(), checkSession({ route: false })]).then(([ok]) => {
            if (ok || document.documentElement.dataset.offlineSession === 'true') {
                hideConnectionErrorOverlay();
                if (!getCurrentUser()?.freeze) return router();
            }
        }).catch(console.error);
    });

    // ── Primary startup sequence ─────────────────────────────────────────────
    void (async () => {
        try {
            // サーバー状態とセッション確認は並行に進め、両方そろってから描画する。
            // プッシュ通知からのディープリンク(push_open_type など)は router() 内で
            // セッション確定後に処理する。ここで先に処理すると getCurrentUser() が
            // まだ null のため、コール通知が通話参加前画面ではなくDMへ飛んでしまう。
            const [ok] = await Promise.all([
                navigator.onLine !== false && loadServerClientLimits({ startup: true }),
                checkSession({ route: false, startup: true }),
            ]);
            await i18nReady;
            if (document.documentElement.dataset.offlineSession === 'true') {
                hideConnectionErrorOverlay();
                await router();
                return;
            }
            if (!ok) {
                showConnectionErrorOverlay();
                DOM.loadingOverlay?.classList.add('hidden');
                return;
            }
            if (document.documentElement.dataset.guestAccess !== 'ready') return;
            if (getCurrentUser()) {
                await ensureNyarkDownReady();
            }
            if (!getCurrentUser()?.freeze) await router();
        } catch (err) {
            if (reloadAfterChunkFailure(err)) return;
            console.error('[startup] app initialization failed:', err);
            if (window.NyaitterErrorFeedback) window.NyaitterErrorFeedback.report(err, 'startup');
            else {
                DOM.loadingOverlay?.classList.add('hidden');
                showConnectionErrorOverlay();
            }
        } finally {
            queueOptionalFontStyles();
            void import('./modules/pwa.js')
                .then(async module => module.cachePwaStartupAssets(await module.registerPwaServiceWorker()))
                .catch((error) => console.warn('Offline startup setup failed:', error));
        }
    })();
}
