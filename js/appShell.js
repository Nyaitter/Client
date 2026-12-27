/**
 * appShell.js — アプリケーションのUIシェルを動的に構築・マウントします。
 */

import { t } from './modules/i18n.js';

export function renderAppShellHTML() {
    return `
        <div class="app-container">
            <!-- 左側ナビゲーションメニュー -->
            <nav id="left-nav" class="nui-nav" data-nui="nav">
                <div id="nav-logo"></div>
                <div id="nav-menu-top"></div>
                <div id="nav-menu-bottom"></div>
            </nav>
            <!-- 中央メインコンテンツ -->
            <main id="main-content">
                <header id="page-header">
                    <div id="page-header-main">
                        <!-- ヘッダー内容はJSで動的に生成されます -->
                    </div>
                    <div id="route-sync-status" role="status" aria-atomic="true"><span></span></div>
                </header>
                <div id="login-banner" class="hidden">
                    <div class="login-banner-content">
                        <h2 data-i18n="login.banner.title">${t('login.banner.title')}</h2>
                        <h4 data-i18n="login.banner.subtitle">${t('login.banner.subtitle')}</h4>
                    </div>
                    <div class="login-banner-actions">
                        <button id="banner-login-button" class="nui-button" data-i18n="login.login">${t('login.login')}</button>
                        <button id="banner-signup-button" class="nui-button-secondary" data-i18n="login.signup">${t('login.signup')}</button>
                    </div>
                </div>
                <div id="content-area">
                    <div id="pull-to-refresh-indicator" class="pull-to-refresh-indicator" role="status" aria-live="polite" aria-hidden="true">
                        <svg class="pull-to-refresh-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 4.4v14.4M6.2 12.8 12 18.6l5.8-5.8" /></svg>
                        <span class="pull-to-refresh-label" data-i18n="timeline.pull_to_refresh">${t('timeline.pull_to_refresh')}</span>
                    </div>
                    <div id="main-screen" class="screen hidden">
                        <div class="timeline-tabs-sticky-container" hidden>
                            <div class="timeline-tabs"></div>
                        </div>
                        <div id="new-posts-indicator" class="new-posts-indicator hidden" aria-live="polite">
                            <button type="button" data-action="refresh-realtime-timeline" data-i18n="timeline.new_posts">${t('timeline.new_posts')}</button>
                        </div>
                        <p id="timeline-offline-status" class="nui-help-text" role="status" hidden></p>
                        <div class="post-form-sticky-container">
                            <div class="post-form-container"></div>
                        </div>
                        <div id="timeline"></div>
                    </div>
                    <div id="explore-screen" class="screen hidden">
                        <div id="explore-content"></div>
                    </div>
                    <div id="notifications-screen" class="screen hidden">
                        <div id="notifications-content"></div>
                    </div>
                    <div id="likes-screen" class="screen hidden">
                        <div id="likes-content"></div>
                    </div>
                    <div id="hub-screen" class="screen hidden">
                        <div id="hub-content"></div>
                    </div>
                    <div id="ranking-screen" class="screen hidden"></div>
                    <div id="lists-screen" class="screen hidden"></div>
                    <div id="analytics-screen" class="screen hidden"></div>
                    <div id="stars-screen" class="screen hidden">
                        <div id="stars-content"></div>
                    </div>
                    <div id="profile-screen" class="screen hidden">
                        <div id="profile-header"></div>
                        <div id="profile-tabs"></div>
                        <div id="profile-content"></div>
                    </div>
                    <div id="stages-screen" class="screen hidden"><div id="stages-content"></div></div>
                    <div id="call-screen" class="screen hidden"><div id="call-content"></div></div>
                    <div id="groups-screen" class="screen hidden">
                        <div id="groups-content"></div>
                    </div>
                    <div id="settings-screen" class="screen hidden"></div>
                    <div id="post-detail-screen" class="screen hidden">
                        <div id="post-detail-content"></div>
                    </div>
                    <div id="post-activity-screen" class="screen hidden">
                        <div id="post-activity-content"></div>
                    </div>
                    <div id="search-results-screen" class="screen hidden">
                        <div id="search-results-content"></div>
                    </div>
                    <div id="dm-screen" class="screen hidden">
                        <div id="dm-content"></div>
                    </div>
                    <div id="admin-logs-screen" class="screen hidden">
                        <div id="admin-logs-content"></div>
                    </div>
                    <div id="admin-reports-screen" class="screen hidden">
                        <div id="admin-reports-content"></div>
                    </div>
                    <div id="rule-screen" class="screen hidden">
                        <div id="rule-content" class="rule-content-container"></div>
                    </div>
                    <div id="nyaitter-auth-screen" class="screen hidden">
                        <div id="nyaitter-auth-content" class="nyaitter-auth-content-container"></div>
                    </div>
                    <div id="docs-portal-screen" class="screen hidden">
                        <div id="docs-portal-content" class="docs-portal-container"></div>
                    </div>
                    <div id="docs-api-screen" class="screen hidden">
                        <div id="docs-api-content" class="docs-api-container"></div>
                    </div>
                    <div id="doc-detail-screen" class="screen hidden">
                        <div id="doc-detail-content" class="doc-detail-container"></div>
                    </div>
                </div>
            </main>
            <aside id="quickspace" data-source="empty" data-i18n-aria-label="quickspace.title" aria-label="${t('quickspace.title')}">
                <div class="quickspace-empty">
                    <div class="quickspace-mascot" aria-hidden="true"></div>
                    <div class="quickspace-toggles">
                        <label class="quickspace-toggle">
                            <span data-i18n="settings.quickspace.detail">${t('settings.quickspace.detail')}</span>
                            <input type="checkbox" id="quickspace-detail-toggle" role="switch">
                            <span class="quickspace-toggle-track" aria-hidden="true"></span>
                        </label>
                        <label class="quickspace-toggle">
                            <span data-i18n="settings.quickspace.mmb">${t('settings.quickspace.mmb')}</span>
                            <input type="checkbox" id="quickspace-mmb-toggle" role="switch">
                            <span class="quickspace-toggle-track" aria-hidden="true"></span>
                        </label>
                    </div>
                </div>
                <div class="quickspace-loaded" hidden>
                    <div class="quickspace-bar">
                        <h2 class="quickspace-title" data-i18n="quickspace.title">${t('quickspace.title')}</h2>
                        <button type="button" class="quickspace-open-main" data-i18n="quickspace.open_main">${t('quickspace.open_main')}</button>
                        <button type="button" class="quickspace-close" data-i18n-aria-label="common.close" aria-label="${t('common.close')}">×</button>
                    </div>
                    <div class="quickspace-frame-host"></div>
                </div>
            </aside>
            <!-- 右側サイドバー -->
            <aside id="right-sidebar">
                <div id="right-sidebar-search-widget-container"></div>
                <div id="recommendations-widget-container"></div>
                <div id="right-sidebar-links-container"></div>
            </aside>
        </div>

        <template data-shell-slot="login"></template>

        <div id="post-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" data-i18n-aria-label="composer.create" aria-label="${t('composer.create')}">
            <div class="modal-content" style="width: min(480px, calc(100% - 2rem));">
                <div class="post-form-container-modal"></div>
            </div>
        </div>

        <div id="image-preview-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" data-i18n-aria-label="image.preview" aria-label="${t('image.preview')}">
            <div class="image-preview-scrim" aria-hidden="true"></div>
            <button type="button" class="modal-close-btn" data-i18n-aria-label="common.close" aria-label="${t('common.close')}">×</button>
            <button type="button" class="image-modal-nav-btn image-modal-prev-btn hidden" data-i18n-aria-label="image.prev" aria-label="${t('image.prev')}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14.8 18.2 8.6 12l6.2-6.2"/></svg>
            </button>
            <div class="image-preview-wrapper">
                <div class="image-preview-frame">
                    <img id="image-preview-modal-content" alt="${t('image.enlarged')}" />
                </div>
            </div>
            <button type="button" class="image-modal-nav-btn image-modal-next-btn hidden" data-i18n-aria-label="image.next" aria-label="${t('image.next')}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.2 18.2 15.4 12 9.2 5.8"/></svg>
            </button>
            <div class="image-modal-counter hidden" role="status" aria-atomic="true"></div>
        </div>

        <div id="edit-post-modal" class="modal-overlay nui-modal-backdrop hidden">
            <div class="modal-content" style="width: min(480px, calc(100% - 2rem));">
                <div id="edit-post-modal-content"></div>
            </div>
        </div>

        <div id="create-dm-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="create-dm-modal-title">
            <div class="modal-content dm-modal-content nui-modal" style="width: min(416px, calc(100% - 2rem)); padding: 1.5rem;">
                <button type="button" class="modal-close-btn" data-i18n-aria-label="common.close" aria-label="${t('common.close')}">×</button>
                <div id="create-dm-modal-content"></div>
            </div>
        </div>

        <div id="dm-manage-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="dm-manage-modal-title">
            <div class="modal-content dm-modal-content nui-modal" style="width: min(416px, calc(100% - 2rem)); padding: 1.5rem;">
                <button type="button" class="modal-close-btn" data-i18n-aria-label="common.close" aria-label="${t('common.close')}">×</button>
                <div id="dm-manage-modal-content"></div>
            </div>
        </div>

        <template data-shell-slot="modals"></template>

        <div id="edit-dm-message-modal" class="modal-overlay nui-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="edit-dm-modal-title">
            <div class="modal-content dm-modal-content nui-modal" style="width: min(416px, calc(100% - 2rem)); padding: 1.5rem;">
                <button type="button" class="modal-close-btn" data-i18n-aria-label="common.close" aria-label="${t('common.close')}">×</button>
                <div id="edit-dm-message-modal-content"></div>
            </div>
        </div>
    `;
}

// 接続エラー・アプリエラーの面は、本当に出る時だけ DOM に置く。
// 起動時に置いておくと、読み込みの途中で一瞬見えることがある。
const CONNECTION_ERROR_OVERLAY_HTML = () => `
    <div id="connection-error-overlay" class="modal-overlay nui-modal-backdrop" style="z-index: 2000">
        <div class="nui-card" style="background: var(--nui-bg); color: var(--nui-text); padding: 2rem; border-radius: var(--nui-radius); text-align: center;">
            <h2 style="margin-top: 0" data-i18n="error.connection.title">${t('error.connection.title')}</h2>
            <p data-i18n="error.connection.body">${t('error.connection.body')}</p>
            <button id="retry-connection-btn" class="nui-button" style="padding: 0.6rem 1.2rem; border-radius: 9999px; border: none; background-color: var(--nui-accent); color: white; font-weight: 700;">
                <span data-i18n="common.retry">${t('common.retry')}</span>
            </button>
        </div>
    </div>`;

const MAINJS_ERROR_OVERLAY_HTML = () => `
    <div id="mainjs-error-overlay" class="modal-overlay nui-modal-backdrop" style="z-index: 3001">
        <div class="nui-card" style="background: var(--nui-bg); color: var(--nui-text); padding: 2rem; border-radius: var(--nui-radius); text-align: center; max-width: 320px; margin: 2rem auto;">
            <h2 style="margin-top: 0; color: var(--nui-danger)" data-i18n="common.error">${t('common.error')}</h2>
            <div id="mainjs-error-text" style="color: var(--nui-danger); margin: 1em 0; word-break: break-all"></div>
            <p style="color: var(--nui-muted); font-size: 0.96em" data-i18n="error.app.body">${t('error.app.body')}</p>
            <ul style="text-align: left; color: var(--nui-muted); margin: 1.2em 0 1.5em 0; font-size: 0.98em">
                <li data-i18n="error.app.hint_cache">${t('error.app.hint_cache')}</li>
                <li data-i18n="error.app.hint_contact">${t('error.app.hint_contact')}</li>
            </ul>
            <button id="mainjs-error-reload-btn" class="nui-button" style="padding: 0.7em 1.5em; font-size: 1em; border-radius: 9999px; background: var(--nui-accent); color: white; border: none; font-weight: 700;">
                <span data-i18n="common.reload">${t('common.reload')}</span>
            </button>
        </div>
    </div>`;

function ensureBodyOverlay(id, html) {
    const existing = document.getElementById(id);
    if (existing) return existing;
    const holder = document.createElement('div');
    holder.innerHTML = html();
    const element = holder.firstElementChild;
    if (element) document.body.appendChild(element);
    return element;
}

export function showConnectionErrorOverlay() {
    return ensureBodyOverlay('connection-error-overlay', CONNECTION_ERROR_OVERLAY_HTML);
}

export function hideConnectionErrorOverlay() {
    document.getElementById('connection-error-overlay')?.remove();
}

export function ensureMainJsErrorOverlay() {
    const overlay = ensureBodyOverlay('mainjs-error-overlay', MAINJS_ERROR_OVERLAY_HTML);
    if (overlay && !overlay.dataset.reloadBound) {
        overlay.dataset.reloadBound = '1';
        overlay.querySelector('#mainjs-error-reload-btn')?.addEventListener('click', () => window.location.reload());
    }
    return overlay;
}

let isAppShellMounted = false;

// ログイン画面と各種モーダルは、使う時点で元の位置へ差し込む。
function insertShellHTML(slotName, html) {
    const slot = document.querySelector(`template[data-shell-slot="${slotName}"]`);
    if (!slot) return;
    const holder = document.createElement('template');
    holder.innerHTML = html;
    slot.replaceWith(holder.content);
}

let loginShellPromise = null;
export function ensureLoginShell() {
    if (document.getElementById('login-modal')) return Promise.resolve();
    if (!loginShellPromise) {
        loginShellPromise = (async () => {
            mountAppShell();
            const module = await import('./appShellLogin.js');
            insertShellHTML('login', module.renderLoginShellHTML());
        })().catch((error) => {
            loginShellPromise = null;
            throw error;
        });
    }
    return loginShellPromise;
}

let modalsShellPromise = null;
export function ensureModalsShell() {
    if (document.getElementById('app-dialog-modal')) return Promise.resolve();
    if (!modalsShellPromise) {
        modalsShellPromise = (async () => {
            mountAppShell();
            const module = await import('./appShellModals.js');
            insertShellHTML('modals', module.renderModalsShellHTML());
        })().catch((error) => {
            modalsShellPromise = null;
            throw error;
        });
    }
    return modalsShellPromise;
}

export function mountAppShell() {
    if (isAppShellMounted) return;
    const root = document.getElementById('app-root') || document.body;
    const container = document.getElementById('app-root');
    if (container) {
        container.innerHTML = renderAppShellHTML();
    } else {
        const div = document.createElement('div');
        div.id = 'app-root';
        div.innerHTML = renderAppShellHTML();
        root.appendChild(div);
    }
    isAppShellMounted = true;
    if (typeof globalThis.initNyaitterLoginModal === 'function') {
        globalThis.initNyaitterLoginModal();
    }
    window.addEventListener('nyaitter:debug-export', event => {
        event.preventDefault();
        void import('./modules/debugExport.js')
            .then(({ showDebugExport }) => showDebugExport())
            .catch(() => window.alert(t('debug.failed')));
    });
}
