import { getCurrentUser } from './state.js';
import { reloadAfterChunkFailure, reportChunkLoadFailure } from './modules/staleChunkReload.js';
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
    postModal: document.getElementById('post-modal'),
    editPostModal: document.getElementById('edit-post-modal'),
    editPostModalContent: document.getElementById('edit-post-modal-content'),
    dmManageModal: document.getElementById('dm-manage-modal'),
    dmManageModalContent: document.getElementById('dm-manage-modal-content'),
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

let previewRequest = 0;
function requestPreview(method, args, valid = () => true) {
    const ticket = ++previewRequest;
    void import('./modules/imageModal.js').then(module => {
        if (ticket === previewRequest && valid()) module[method](...args);
    }).catch(error => { if (!reportChunkLoadFailure(error)) console.error(error); });
}
export function openImageModal(...args) { requestPreview('openImageModal', args); }
export function openVideoModal(video, opener) {
    const href = location.href;
    const owner = getCurrentUser()?.id ?? null;
    const client = globalThis.NyaitterClientInstance;
    requestPreview('openVideoModal', [video, opener], () => video.isConnected && opener.isConnected
        && href === location.href && owner === (getCurrentUser()?.id ?? null) && client === globalThis.NyaitterClientInstance);
}
export function closeImageModal(...args) {
    const ticket = ++previewRequest;
    if (!DOM.imagePreviewModal || DOM.imagePreviewModal.classList.contains('hidden')) return;
    void import('./modules/imageModal.js').then(module => {
        if (ticket === previewRequest) module.closeImageModal(...args);
    }).catch(error => { if (!reportChunkLoadFailure(error)) console.error(error); });
}

window.NyaitterErrorFeedback?.configure({
    recover: reloadAfterChunkFailure,
    toast: (onClick, allowed) => import('./utils/appFeedback.js').then(({ showErrorToast }) => {
        if (allowed()) showErrorToast(onClick);
    }),
});

// Escapeキーで閉じる
window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && DOM.imagePreviewModal && !DOM.imagePreviewModal.classList.contains('hidden')) {
        closeImageModal();
    }
});
