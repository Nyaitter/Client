import { DOM } from '../dom.js';
import { getSafeHttpUrl } from '../utils/helpers.js';
import { t } from './i18n.js';
import { canPreviewVideo, moveVideoToPreview } from './videoPreview.js';
import { trackModalOpen, trackModalClose, trackModalForget } from './modalHistory.js';
import {
    animatePreviewOpen,
    animatePreviewClose,
    cancelPreviewImageMotion,
    resetPreviewAnimation,
} from './imageModalTransition.js';

// 端末内で復号・生成した画像は blob: で表示するため、その URL も受け付ける。
function safeImageUrl(value) {
    const raw = typeof value === 'string' ? value : '';
    if (raw.startsWith('blob:') && !/[\u0000-\u001F\u007F]/.test(raw)) return raw;
    return getSafeHttpUrl(value);
}

let imageModalOpen = false;
let imageModalClosing = false;
let currentImageModalList = [];
let currentImageModalIndex = 0;
let imageModalListenersAttached = false;
let originElement = null;
let originIndex = 0;
let originSrc = '';
let opener = null;
let touchStart = null;
let videoPreview = null;
let backwardVideoTab = false;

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
        if (candidate.getClientRects().length && (showsUrl(candidate, url) || candidate.dataset?.url === url)) {
            return candidate;
        }
    }
    return null;
}

function visibleControls() {
    return [...DOM.imagePreviewModal.querySelectorAll('button:not(.hidden):not([disabled]), video[controls]')];
}

function showOrigin(active) {
    originElement?.classList.toggle('image-preview-origin-hidden', !active);
}

function setPreviewKind(kind) {
    const overlay = DOM.imagePreviewModal;
    if (kind === 'video') overlay.dataset.mediaKind = 'video';
    else delete overlay.dataset.mediaKind;
    const label = kind === 'video' ? 'video.preview' : 'image.preview';
    overlay.dataset.i18nAriaLabel = label;
    overlay.setAttribute('aria-label', t(label));
}
function clearImagePreview() {
    DOM.imagePreviewModalContent.removeAttribute('src');
    currentImageModalList = [];
    currentImageModalIndex = 0;
    showOrigin(true);
    originElement = null;
    originIndex = 0;
    originSrc = '';
}
function clearVideoPreview(options) {
    const previous = videoPreview;
    videoPreview = null;
    previous?.release(options);
}
function beginPreviewOpen(nextOpener) {
    const overlay = DOM.imagePreviewModal;
    overlay.classList.remove('hidden');
    if (!imageModalOpen || nextOpener) opener = nextOpener || document.activeElement;
    if (!imageModalOpen) {
        imageModalOpen = true;
        trackModalOpen('image-preview', () => closeImageModal({ fromHistory: true }), { reuse: true });
    }
    visibleControls()[0]?.focus({ preventScroll: true });
}
function finishPreviewClose({ discardVideo = false } = {}) {
    const overlay = DOM.imagePreviewModal;
    resetPreviewAnimation(overlay, videoPreview?.video || DOM.imagePreviewModalContent);
    overlay.classList.add('hidden');
    clearVideoPreview({ discard: discardVideo });
    clearImagePreview();
    setPreviewKind('image');
    imageModalClosing = false;
}

function renderImageModalCurrent() {
    if (!DOM.imagePreviewModalContent || currentImageModalList.length === 0) return;
    const url = currentImageModalList[currentImageModalIndex];
    if (DOM.imagePreviewModalContent.getAttribute('src') !== url) {
        DOM.imagePreviewModalContent.src = url;
    }

    if (DOM.imagePreviewModal) {
        const prevBtn = DOM.imagePreviewModal.querySelector('.image-modal-prev-btn');
        const nextBtn = DOM.imagePreviewModal.querySelector('.image-modal-next-btn');
        const counter = DOM.imagePreviewModal.querySelector('.image-modal-counter');
        const hasMultiple = currentImageModalList.length > 1;
        const active = document.activeElement;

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
        if ((active === prevBtn || active === nextBtn) && active?.classList.contains('hidden')) {
            const other = active === prevBtn ? nextBtn : prevBtn;
            const target = other && !other.classList.contains('hidden') ? other : visibleControls()[0];
            target?.focus({ preventScroll: true });
        }
    }
}

export function showPrevModalImage() {
    if (!videoPreview && !imageModalClosing && currentImageModalIndex > 0) {
        cancelPreviewImageMotion(DOM.imagePreviewModalContent);
        currentImageModalIndex--;
        showOrigin(currentImageModalIndex !== originIndex);
        renderImageModalCurrent();
    }
}

export function showNextModalImage() {
    if (!videoPreview && !imageModalClosing && currentImageModalIndex < currentImageModalList.length - 1) {
        cancelPreviewImageMotion(DOM.imagePreviewModalContent);
        currentImageModalIndex++;
        showOrigin(currentImageModalIndex !== originIndex);
        renderImageModalCurrent();
    }
}

function attachImageModalListeners() {
    if (imageModalListenersAttached || !DOM.imagePreviewModal) return;
    imageModalListenersAttached = true;

    // 画像外の背景をクリックしたときに閉じる
    DOM.imagePreviewModal.addEventListener('click', (e) => {
        if (e.target.closest('.image-modal-nav-btn') || e.target.closest('.modal-close-btn')) return;
        if (videoPreview && e.target.closest('video')) return;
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

    const modal = DOM.imagePreviewModal;
    modal.addEventListener('touchstart', (event) => {
        touchStart = null;
        if (videoPreview || event.touches.length !== 1 || event.target.closest('button')) return;
        const touch = event.touches[0];
        touchStart = { id: touch.identifier, x: touch.clientX, y: touch.clientY, time: event.timeStamp };
    }, { passive: true });

    modal.addEventListener('touchcancel', () => { touchStart = null; }, { passive: true });
    modal.addEventListener('touchend', (event) => {
        const start = touchStart;
        touchStart = null;
        if (videoPreview || !start || event.touches.length !== 0 || event.changedTouches.length !== 1
            || currentImageModalList.length <= 1) return;
        const touch = event.changedTouches[0];
        if (touch.identifier !== start.id) return;
        const deltaX = touch.clientX - start.x;
        const deltaY = touch.clientY - start.y;
        if (event.timeStamp - start.time >= 500 || Math.abs(deltaX) <= 40
            || Math.abs(deltaX) <= Math.abs(deltaY) * 1.3) return;

        // スワイプの終点を背景タップとして扱わない。
        if (event.cancelable) event.preventDefault();
        if (deltaX > 0) showPrevModalImage();
        else showNextModalImage();
    }, { passive: false });

    document.addEventListener('focusin', event => {
        if (!imageModalOpen || !videoPreview || modal.contains(event.target)) return;
        (backwardVideoTab ? videoPreview.video : closeBtn)?.focus({ preventScroll: true });
        backwardVideoTab = false;
    });
    window.addEventListener('keydown', (event) => {
        if (!imageModalOpen || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        if (videoPreview) {
            if (event.key === 'Tab') { backwardVideoTab = event.shiftKey; return; }
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            if (document.fullscreenElement === videoPreview.video || videoPreview.video.webkitDisplayingFullscreen) return;
            event.preventDefault();
            closeImageModal();
            return;
        }
        if (!['Tab', 'ArrowLeft', 'ArrowRight', 'Escape'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Tab') {
            const controls = visibleControls();
            if (!controls.length) return;
            const index = controls.indexOf(document.activeElement);
            const next = index < 0
                ? (event.shiftKey ? controls.length - 1 : 0)
                : (index + controls.length + (event.shiftKey ? -1 : 1)) % controls.length;
            controls[next].focus({ preventScroll: true });
        } else if (event.key === 'ArrowLeft') {
            showPrevModalImage();
        } else if (event.key === 'ArrowRight') {
            showNextModalImage();
        } else {
            closeImageModal();
        }
    }, true);
}

export function openImageModal(sourceUrl, options = {}) {
    let images = [];
    let initialIndex = 0;

    if (Array.isArray(options.images) && options.images.length > 0) {
        images = options.images.map(safeImageUrl).filter(Boolean);
        initialIndex = Number.isInteger(options.index) ? options.index : 0;
    } else if (Array.isArray(sourceUrl)) {
        images = sourceUrl.map(safeImageUrl).filter(Boolean);
        initialIndex = Number.isInteger(options.index) ? options.index : 0;
    } else {
        const safeUrl = safeImageUrl(sourceUrl);
        if (safeUrl) images = [safeUrl];
    }

    if (images.length === 0 || !DOM.imagePreviewModal || !DOM.imagePreviewModalContent) {
        return false;
    }

    const switchingFromVideo = Boolean(videoPreview);
    if (switchingFromVideo) {
        resetPreviewAnimation(DOM.imagePreviewModal, videoPreview.video);
        clearVideoPreview();
    }
    setPreviewKind('image');
    const previousUrl = currentImageModalList[currentImageModalIndex];
    currentImageModalList = images;
    currentImageModalIndex = Math.max(0, Math.min(initialIndex, images.length - 1));

    attachImageModalListeners();
    renderImageModalCurrent();
    DOM.imagePreviewModal.classList.remove('hidden');

    const reopen = imageModalClosing && !switchingFromVideo;
    imageModalClosing = false;
    showOrigin(true);
    originElement = options.origin instanceof Element
        ? options.origin
        : findOriginElement(images[currentImageModalIndex]);
    originIndex = currentImageModalIndex;
    originSrc = originElement?.getAttribute('src') || '';
    animatePreviewOpen(
        DOM.imagePreviewModal,
        DOM.imagePreviewModalContent,
        originElement,
        { reopen, sameImage: previousUrl === images[currentImageModalIndex] },
    );

    beginPreviewOpen(options.opener || options.origin);
    return true;
}

export function openVideoModal(video, expandButton) {
    const overlay = DOM.imagePreviewModal;
    const img = DOM.imagePreviewModalContent;
    if (!overlay || !img || !canPreviewVideo(video, expandButton)) return false;
    const sameVideo = videoPreview?.video === video;
    if (!sameVideo && !(video.offsetWidth > 0 && video.offsetHeight > 0)) return false;
    const reopen = sameVideo && imageModalClosing;
    imageModalClosing = false;
    touchStart = null;
    backwardVideoTab = false;
    attachImageModalListeners();
    if (!sameVideo) {
        resetPreviewAnimation(overlay, videoPreview?.video || img);
        clearVideoPreview();
        clearImagePreview();
        setPreviewKind('video');
        overlay.classList.remove('hidden');
        videoPreview = moveVideoToPreview(video, expandButton, img.parentElement, ({ navigation, discard }) => {
            closeImageModal({ fromHistory: navigation, discardVideo: discard, immediate: true, returningFocus: false });
        });
    }
    for (const control of overlay.querySelectorAll('.image-modal-nav-btn, .image-modal-counter')) control.classList.add('hidden');
    animatePreviewOpen(overlay, video, null, { reopen, sameImage: sameVideo });
    beginPreviewOpen(expandButton);
    return true;
}

export function closeImageModal({ fromHistory = false, discardVideo = false, immediate = false, returningFocus = true } = {}) {
    if (!DOM.imagePreviewModal || !DOM.imagePreviewModalContent) return;
    if (imageModalClosing && !immediate) return;
    if (DOM.imagePreviewModal.classList.contains('hidden')) return;
    const overlay = DOM.imagePreviewModal;
    const media = videoPreview?.video || DOM.imagePreviewModalContent;
    imageModalClosing = true;
    touchStart = null;
    if (imageModalOpen) {
        imageModalOpen = false;
        if (returningFocus && !discardVideo && opener?.isConnected) opener.focus({ preventScroll: true });
        opener = null;
        if (!fromHistory) trackModalClose('image-preview');
    }
    if (fromHistory) trackModalForget('image-preview');
    if (immediate) { finishPreviewClose({ discardVideo }); return; }
    const back = !videoPreview && currentImageModalIndex === originIndex && originElement?.getAttribute('src') === originSrc ? originElement : null;
    if (!back) showOrigin(true);
    animatePreviewClose(overlay, media, back, () => finishPreviewClose({ discardVideo }));
}
