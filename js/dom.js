import { t } from './modules/i18n.js';
import { mountAppShell } from './appShell.js';

// DOM がまだ生成されていない場合は自動的にシェルをマウント
mountAppShell();

export const DOM = {
    mainContent: document.getElementById('main-content'),
    navMenuTop: document.getElementById('nav-menu-top'),
    navMenuBottom: document.getElementById('nav-menu-bottom'),
    navLogo: document.getElementById('nav-logo'),
    pageHeader: document.getElementById('page-header'),
    pageHeaderMain: document.getElementById('page-header-main'),
    screens: document.querySelectorAll('.screen'),
    postFormContainer: document.querySelector('.post-form-container'),
    postModal: document.getElementById('post-modal'),
    editPostModal: document.getElementById('edit-post-modal'),
    editPostModalContent: document.getElementById('edit-post-modal-content'),
    createDmModal: document.getElementById('create-dm-modal'),
    createDmModalContent: document.getElementById('create-dm-modal-content'),
    dmManageModal: document.getElementById('dm-manage-modal'),
    dmManageModalContent: document.getElementById('dm-manage-modal-content'),
    editDmMessageModal: document.getElementById('edit-dm-message-modal'),
    editDmMessageModalContent: document.getElementById(
        'edit-dm-message-modal-content',
    ),
    connectionErrorOverlay: document.getElementById('connection-error-overlay'),
    retryConnectionBtn: document.getElementById('retry-connection-btn'),
    freezeOverlay: document.getElementById('freeze-overlay'),
    freezeReason: document.getElementById('freeze-reason'),
    imagePreviewModal: document.getElementById('image-preview-modal'),
    imagePreviewModalContent: document.getElementById(
        'image-preview-modal-content',
    ),
    timeline: document.getElementById('timeline'),
    exploreContent: document.getElementById('explore-content'),
    notificationsContent: document.getElementById('notifications-content'),
    likesContent: document.getElementById('likes-content'),
    starsContent: document.getElementById('stars-content'),
    postDetailContent: document.getElementById('post-detail-content'),
    postActivityScreen: document.getElementById('post-activity-screen'),
    postActivityContent: document.getElementById('post-activity-content'),
    searchResultsScreen: document.getElementById('search-results-screen'),
    searchResultsContent: document.getElementById('search-results-content'),
    ruleScreen: document.getElementById('rule-screen'),
    ruleContent: document.getElementById('rule-content'),
    nyaitterAuthScreen: document.getElementById('nyaitter-auth-screen'),
    nyaitterAuthContent: document.getElementById('nyaitter-auth-content'),
    dmScreen: document.getElementById('dm-screen'),
    dmContent: document.getElementById('dm-content'),
    loadingOverlay: document.getElementById('loading-overlay'),
    loginBanner: document.getElementById('login-banner'),
    rightSidebar: {
        recommendations: document.getElementById(
            'recommendations-widget-container',
        ),
        searchWidget: document.getElementById(
            'right-sidebar-search-widget-container',
        ),
        links: document.getElementById('right-sidebar-links-container'),
    },
};

export function openImageModal(...args) {
    void import('./modules/imageModal.js').then((module) => {
        module.openImageModal(...args);
    });
}

export function closeImageModal(...args) {
    if (!DOM.imagePreviewModal || DOM.imagePreviewModal.classList.contains('hidden')) return;
    void import('./modules/imageModal.js').then((module) => {
        module.closeImageModal(...args);
    });
}

export function showMainJsError(message) {
    const overlay = document.getElementById('mainjs-error-overlay');
    const text = document.getElementById('mainjs-error-text');
    if (!overlay || !text) return;
    text.textContent = String(message || t('post.unknown_error')).slice(0, 2000);
    overlay.classList.remove('hidden');
}

function isThirdPartyError(event) {
    const filename = String(event?.filename || '');
    const message = String(event?.message || '');
    if (
        filename.includes('extension://') ||
        filename.includes('challenges.cloudflare.com') ||
        filename.includes('cloudflareinsights.com') ||
        filename.includes('beacon.min.js') ||
        message.includes('startTime') ||
        message.includes('reportAllChanges') ||
        message.includes('ResizeObserver loop')
    ) {
        return true;
    }
    return false;
}

window.addEventListener('error', (event) => {
    if (isThirdPartyError(event)) {
        console.warn('[nyaitter] Ignored third-party / non-fatal error:', event.message);
        return;
    }
    showMainJsError(t('dom.js_error', { message: event.message || t('post.unknown_error') }));
});
window.addEventListener('unhandledrejection', (event) => {
    const reason =
        event.reason instanceof Error
            ? event.reason.message
            : String(event.reason || t('post.unknown_error'));
    if (
        reason.includes('startTime') ||
        reason.includes('reportAllChanges') ||
        reason.includes('extension://') ||
        reason.includes('ResizeObserver')
    ) {
        console.warn('[nyaitter] Ignored third-party unhandled rejection:', event.reason);
        return;
    }
    console.error('[nyaitter] Unhandled promise rejection:', event.reason);
    showMainJsError(t('dom.unhandled_promise', { reason }));
});
document
    .getElementById('mainjs-error-reload-btn')
    ?.addEventListener('click', () => window.location.reload());


// Escapeキーで閉じる
window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && DOM.imagePreviewModal && !DOM.imagePreviewModal.classList.contains('hidden')) {
        closeImageModal();
    }
});
