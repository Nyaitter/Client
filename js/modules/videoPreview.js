import { getCurrentUser } from '../state.js';

// A virtualized surface can survive the disappearance of its rendered row.
const sources = new WeakMap();
export function registerVideoPreviewSource(video, source) {
    sources.set(video, source);
}
const unavailable = '.hidden, [hidden], .attachment-item-masked';

export function canPreviewVideo(video, opener) {
    return video instanceof HTMLVideoElement && video.controls && video.isConnected
        && opener instanceof Element && opener.isConnected && !opener.closest(unavailable);
}

function resumePlayback(video, playing) {
    if (!playing || !video.isConnected) return;
    void video.play().catch(error => {
        if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') console.warn(error);
    });
}

export function moveVideoToPreview(video, opener, frame, onInvalid) {
    const owner = getCurrentUser()?.id ?? null;
    const client = globalThis.NyaitterClientInstance;
    const href = location.href;
    const lifetime = new AbortController();
    const source = sources.get(video);
    sources.delete(video);
    const slotParent = video.parentElement;
    const placeholder = document.createElement('div');
    placeholder.className = 'attachment-video-placeholder';
    placeholder.dataset.previewSrc = video.getAttribute('src') || '';
    placeholder.setAttribute('aria-hidden', 'true');
    placeholder.style.width = `${video.offsetWidth}px`;
    placeholder.style.aspectRatio = `${video.offsetWidth} / ${video.offsetHeight}`;
    const wasPlaying = !video.paused && !video.ended;
    video.replaceWith(placeholder);
    video.classList.add('video-preview-player');
    frame.appendChild(video);

    const updateRatio = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
            frame.style.setProperty('--video-preview-ratio', video.videoWidth / video.videoHeight);
        }
    };
    updateRatio();
    video.addEventListener('loadedmetadata', updateRatio, { signal: lifetime.signal });
    video.addEventListener('resize', updateRatio, { signal: lifetime.signal });
    resumePlayback(video, wasPlaying);

    // A detached timeline may still be cached. Restore a paused player to
    // its real original slot on navigation instead of corrupting that cache.
    const sameOwner = () => owner === (getCurrentUser()?.id ?? null)
        && client === globalThis.NyaitterClientInstance;
    const canRestore = () => sameOwner() && placeholder.parentElement === slotParent
        && opener.parentElement === slotParent;
    const valid = () => sameOwner() && href === location.href && (source
        ? source.valid()
        : canRestore() && placeholder.isConnected && !placeholder.closest(unavailable)
            && opener.isConnected && !opener.closest(unavailable));
    const chain = () => {
        const nodes = [];
        for (let node = slotParent; node; node = node.parentElement) nodes.push(node);
        return nodes;
    };
    let observed = [];
    const observe = () => {
        const current = chain();
        if (current.length === observed.length && current.every((node, i) => node === observed[i])) return;
        observer.disconnect();
        observed = current;
        for (const node of current) observer.observe(node, { childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    };
    const check = () => {
        if (!valid()) onInvalid({ navigation: href !== location.href, discard: source ? !source.valid() || !sameOwner() : !canRestore() });
        else observe();
    };
    const observer = new MutationObserver(check);
    observe();
    source?.root.addEventListener('video-source-change', check, { signal: lifetime.signal });
    window.addEventListener('hashchange', check, { capture: true, signal: lifetime.signal });
    document.addEventListener('current-user-change', check, { capture: true, signal: lifetime.signal });

    return { video, opener, valid, release({ discard = false } = {}) {
        observer.disconnect();
        lifetime.abort();
        const target = !discard && sameOwner() && (source
            ? source.valid() && (canRestore() && placeholder.isConnected ? placeholder : source.locate())
            : canRestore() && placeholder);
        const playing = target && valid() && !video.paused && !video.ended;
        if (document.fullscreenElement === video) void document.exitFullscreen().catch(() => {});
        if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.();
        video.classList.remove('video-preview-player');
        frame.style.removeProperty('--video-preview-ratio');
        if (target) {
            if (!playing) video.pause();
            if (target !== placeholder) placeholder.remove();
            target.replaceWith(video);
            resumePlayback(video, playing);
        } else {
            placeholder.remove();
            if (opener.isConnected) opener.disabled = true;
            video.pause();
            if (document.pictureInPictureElement === video) void document.exitPictureInPicture().catch(() => {});
            video.removeAttribute('src');
            video.load();
            video.remove();
        }
    } };
}
