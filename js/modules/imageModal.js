import { DOM } from '../dom.js';
import { getSafeHttpUrl } from '../utils/helpers.js';
import { trackModalOpen, trackModalClose } from './modalHistory.js';
import {
    animatePreviewOpen,
    animatePreviewClose,
    resetPreviewAnimation,
} from './imageModalTransition.js';

let imageModalOpen = false;
let imageModalClosing = false;
let currentImageModalList = [];
let currentImageModalIndex = 0;
let imageModalListenersAttached = false;
let originElement = null;
let originIndex = 0;

function showsUrl(element, url) {
    if (!(element instanceof Element)) return false;
    if (element.tagName === 'IMG') {
        return element.currentSrc === url || element.getAttribute('src') === url;
    }
    return false;
}

// 拡大元の要素が渡されなかったときは、同じ画像を出している要素を画面から探す。
function findOriginElement(url) {
    const active = document.activeElement;
    if (showsUrl(active, url)) return active;
    const candidates = document.querySelectorAll(
        'img.attachment-image, img[data-action="open-image"]',
    );
    for (const candidate of candidates) {
        if (showsUrl(candidate, url) || candidate.dataset?.url === url) {
            return candidate;
        }
    }
    return null;
}

function renderImageModalCurrent() {
    if (!DOM.imagePreviewModalContent || currentImageModalList.length === 0) return;
    const url = currentImageModalList[currentImageModalIndex];
    DOM.imagePreviewModalContent.src = url;

    if (DOM.imagePreviewModal) {
        const prevBtn = DOM.imagePreviewModal.querySelector('.image-modal-prev-btn');
        const nextBtn = DOM.imagePreviewModal.querySelector('.image-modal-next-btn');
        const counter = DOM.imagePreviewModal.querySelector('.image-modal-counter');
        const hasMultiple = currentImageModalList.length > 1;

        if (prevBtn) {
            prevBtn.classList.toggle('hidden', !hasMultiple || currentImageModalIndex <= 0);
        }
        if (nextBtn) {
            nextBtn.classList.toggle('hidden', !hasMultiple || currentImageModalIndex >= currentImageModalList.length - 1);
        }
        if (counter) {
            if (hasMultiple) {
                counter.textContent = `${currentImageModalIndex + 1} / ${currentImageModalList.length}`;
                counter.classList.remove('hidden');
            } else {
                counter.classList.add('hidden');
            }
        }
    }
}

export function showPrevModalImage() {
    if (currentImageModalIndex > 0) {
        currentImageModalIndex--;
        renderImageModalCurrent();
    }
}

export function showNextModalImage() {
    if (currentImageModalIndex < currentImageModalList.length - 1) {
        currentImageModalIndex++;
        renderImageModalCurrent();
    }
}

function attachImageModalListeners() {
    if (imageModalListenersAttached || !DOM.imagePreviewModal) return;
    imageModalListenersAttached = true;

    // 画像外の背景をクリックしたときに閉じる
    DOM.imagePreviewModal.addEventListener('click', (e) => {
        if (e.target.closest('.image-modal-nav-btn') || e.target.closest('.modal-close-btn')) return;
        const img = DOM.imagePreviewModalContent;
        if (e.target === img && img?.naturalWidth && img?.naturalHeight) {
            const rect = img.getBoundingClientRect();
            const imgRatio = img.naturalWidth / img.naturalHeight;
            const containerRatio = rect.width / rect.height;
            let renderedWidth, renderedHeight, offsetX, offsetY;
            if (containerRatio > imgRatio) {
                renderedHeight = rect.height;
                renderedWidth = rect.height * imgRatio;
                offsetX = (rect.width - renderedWidth) / 2;
                offsetY = 0;
            } else {
                renderedWidth = rect.width;
                renderedHeight = rect.width / imgRatio;
                offsetX = 0;
                offsetY = (rect.height - renderedHeight) / 2;
            }
            const clickX = e.clientX - rect.left;
            const clickY = e.clientY - rect.top;
            const isInsideImage =
                clickX >= offsetX &&
                clickX <= offsetX + renderedWidth &&
                clickY >= offsetY &&
                clickY <= offsetY + renderedHeight;
            if (isInsideImage) return;
        }
        closeImageModal();
    });

    const closeBtn = DOM.imagePreviewModal.querySelector('.modal-close-btn');
    closeBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeImageModal();
    });

    const prevBtn = DOM.imagePreviewModal.querySelector('.image-modal-prev-btn');
    const nextBtn = DOM.imagePreviewModal.querySelector('.image-modal-next-btn');
    prevBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        showPrevModalImage();
    });
    nextBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        showNextModalImage();
    });

    // スワイプ操作 (タッチ)
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;

    DOM.imagePreviewModal.addEventListener('touchstart', (e) => {
        if (e.touches.length === 1) {
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
            touchStartTime = Date.now();
        }
    }, { passive: true });

    DOM.imagePreviewModal.addEventListener('touchend', (e) => {
        if (e.changedTouches.length === 1 && currentImageModalList.length > 1) {
            const deltaX = e.changedTouches[0].clientX - touchStartX;
            const deltaY = e.changedTouches[0].clientY - touchStartY;
            const deltaTime = Date.now() - touchStartTime;

            if (deltaTime < 500 && Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY) * 1.3) {
                if (deltaX > 0) {
                    showPrevModalImage();
                } else {
                    showNextModalImage();
                }
            }
        }
    }, { passive: true });

    // キーボード操作
    window.addEventListener('keydown', (e) => {
        if (!imageModalOpen) return;
        if (e.key === 'ArrowLeft') {
            e.preventDefault();
            showPrevModalImage();
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            showNextModalImage();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeImageModal();
        }
    });
}

export function openImageModal(sourceUrl, options = {}) {
    let images = [];
    let initialIndex = 0;

    if (Array.isArray(options.images) && options.images.length > 0) {
        images = options.images.map(getSafeHttpUrl).filter(Boolean);
        initialIndex = Number.isInteger(options.index) ? options.index : 0;
    } else if (Array.isArray(sourceUrl)) {
        images = sourceUrl.map(getSafeHttpUrl).filter(Boolean);
        initialIndex = Number.isInteger(options.index) ? options.index : 0;
    } else {
        const safeUrl = getSafeHttpUrl(sourceUrl);
        if (safeUrl) images = [safeUrl];
    }

    if (images.length === 0 || !DOM.imagePreviewModal || !DOM.imagePreviewModalContent) {
        return false;
    }

    currentImageModalList = images;
    currentImageModalIndex = Math.max(0, Math.min(initialIndex, images.length - 1));

    attachImageModalListeners();
    renderImageModalCurrent();
    DOM.imagePreviewModal.classList.remove('hidden');

    const resume = imageModalClosing;
    imageModalClosing = false;
    originElement = options.origin instanceof Element
        ? options.origin
        : findOriginElement(images[currentImageModalIndex]);
    originIndex = currentImageModalIndex;
    animatePreviewOpen(
        DOM.imagePreviewModal,
        DOM.imagePreviewModalContent,
        originElement,
        resume,
    );

    if (!imageModalOpen) {
        imageModalOpen = true;
        trackModalOpen('image-preview', () => closeImageModal({ fromHistory: true }));
    }
    return true;
}

export function closeImageModal({ fromHistory = false } = {}) {
    if (!DOM.imagePreviewModal || !DOM.imagePreviewModalContent) return;
    if (imageModalClosing) return;
    if (DOM.imagePreviewModal.classList.contains('hidden')) return;

    const overlay = DOM.imagePreviewModal;
    const img = DOM.imagePreviewModalContent;
    imageModalClosing = true;

    if (imageModalOpen) {
        imageModalOpen = false;
        if (!fromHistory) trackModalClose('image-preview');
    }

    // 別の画像へ切り替えてから閉じたときは、元のサムネへは戻さない。
    const back = currentImageModalIndex === originIndex ? originElement : null;
    animatePreviewClose(overlay, img, back, () => {
        resetPreviewAnimation(overlay, img);
        overlay.classList.add('hidden');
        img.removeAttribute('src');
        currentImageModalList = [];
        currentImageModalIndex = 0;
        originElement = null;
        originIndex = 0;
        imageModalClosing = false;
    });
}

