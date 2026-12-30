// 枠と絵を別々に補間し、サムネイルの切り抜きから全体へ広げる。
const OPEN_MS = 220;
const CLOSE_MS = 185;
const FADE_MS = 125;
const OPEN_EASE = 'cubic-bezier(0.2, 0.75, 0.25, 1)';
const CLOSE_EASE = 'cubic-bezier(0.36, 0, 0.42, 1)';

let generation = 0;
let pictureAnimations = [];
let scrimAnimation = null;

function canAnimate(element) {
    return typeof element?.animate === 'function'
        && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// getBoundingClientRect は viewport 座標。アプリの zoom を除いて枠の座標へ戻す。
function frameCoordinates(overlay) {
    const rect = overlay.getBoundingClientRect();
    const style = getComputedStyle(overlay);
    const sx = rect.width / parseFloat(style.width) || 1;
    const sy = rect.height / parseFloat(style.height) || 1;
    return (box) => ({
        x: (box.left - rect.left) / sx,
        y: (box.top - rect.top) / sy,
        width: box.width / sx,
        height: box.height / sy,
    });
}

function viewportBox(element) {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect : null;
}

function usableOrigin(element) {
    if (element?.tagName !== 'IMG' || !element.isConnected) return null;
    const box = viewportBox(element);
    if (!box) return null;
    const width = Math.min(box.right, window.innerWidth) - Math.max(box.left, 0);
    const height = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0);
    if (width <= 0 || height <= 0 || width * height < box.width * box.height * 0.3) return null;
    return box;
}

function positionOffset(value, spare) {
    if (value?.endsWith('%')) return spare * parseFloat(value) / 100;
    if (value?.endsWith('px')) return parseFloat(value);
    return spare / 2;
}

function displayedPhoto(box, img, fit, position = '50% 50%') {
    const contain = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
    const scale = ({
        cover: Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight),
        contain,
        'scale-down': Math.min(1, contain),
        none: 1,
    })[fit];
    const width = scale == null ? box.width : img.naturalWidth * scale;
    const height = scale == null ? box.height : img.naturalHeight * scale;
    const [x, y] = position.split(/\s+/);
    return {
        x: positionOffset(x, box.width - width),
        y: positionOffset(y, box.height - height),
        width,
        height,
    };
}

function originPose(overlay, img, origin) {
    const rect = usableOrigin(origin);
    if (!rect) return null;
    const box = frameCoordinates(overlay)(rect);
    const style = getComputedStyle(origin);
    if (style.visibility !== 'visible') return null;
    return {
        box,
        photo: displayedPhoto(box, img, style.objectFit, style.objectPosition),
        radius: style.borderRadius,
    };
}

function expandedPose(overlay, img) {
    const rect = viewportBox(img);
    if (!rect) return null;
    const area = frameCoordinates(overlay)(rect);
    const photo = displayedPhoto(area, img, 'contain');
    return {
        box: { ...photo, x: area.x + photo.x, y: area.y + photo.y },
        photo: { ...photo, x: 0, y: 0 },
        radius: '0px',
    };
}

function currentPose(overlay, frame, img) {
    if (!frame.classList.contains('is-moving')) return null;
    const coordinates = frameCoordinates(overlay);
    const box = coordinates(frame.getBoundingClientRect());
    const photo = coordinates(img.getBoundingClientRect());
    return {
        box,
        photo: { ...photo, x: photo.x - box.x, y: photo.y - box.y },
        radius: getComputedStyle(frame).borderRadius,
    };
}

function geometry({ x, y, width, height }) {
    return { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` };
}

function opacity(element) {
    return Number(getComputedStyle(element).opacity);
}

export function cancelPreviewImageMotion(img) {
    generation++;
    for (const animation of pictureAnimations) animation.cancel();
    pictureAnimations = [];
    img?.parentElement?.classList.remove('is-moving', 'is-waiting');
}

export function resetPreviewAnimation(overlay, img) {
    cancelPreviewImageMotion(img);
    scrimAnimation?.cancel();
    scrimAnimation = null;
    overlay?.style.removeProperty('pointer-events');
    overlay?.classList.remove('modal-closing');
}

function animateScrim(overlay, from, to) {
    const scrim = overlay.querySelector('.image-preview-scrim');
    scrimAnimation?.cancel();
    const animation = scrim.animate([{ opacity: from }, { opacity: to }], {
        duration: 150,
        easing: 'ease-out',
        fill: 'both',
    });
    scrimAnimation = animation;
    animation.finished.then(() => {
        if (to === 1 && scrimAnimation === animation) {
            scrimAnimation = null;
            animation.cancel();
        }
    }, () => {});
    return animation.finished;
}

function playPicture(frame, img, from, to, fromOpacity, toOpacity, duration, easing) {
    const timing = { duration, easing, fill: 'both' };
    if (from && to) {
        frame.classList.add('is-moving');
        pictureAnimations.push(frame.animate([
            { ...geometry(from.box), borderRadius: from.radius },
            { ...geometry(to.box), borderRadius: to.radius },
        ], timing));
    }
    const frames = from && to
        ? [{ ...geometry(from.photo), opacity: fromOpacity },
            { ...geometry(to.photo), opacity: toOpacity }]
        : [{ opacity: fromOpacity }, { opacity: toOpacity }];
    pictureAnimations.push(img.animate(frames, timing));
    return Promise.allSettled(pictureAnimations.map((animation) => animation.finished));
}

export function animatePreviewOpen(overlay, img, origin, { reopen = false, sameImage = false } = {}) {
    const frame = img.parentElement;
    const scrim = overlay.querySelector('.image-preview-scrim');
    const resumePicture = reopen && sameImage;
    const heldPose = resumePicture ? currentPose(overlay, frame, img) : null;
    const heldOpacity = resumePicture ? opacity(img) : null;
    const scrimFrom = reopen ? opacity(scrim) : 0;
    resetPreviewAnimation(overlay, img);
    if (!canAnimate(img)) return;

    const ticket = generation;
    animateScrim(overlay, scrimFrom, 1);
    if (img.tagName === 'VIDEO') {
        void playPicture(frame, img, null, null, heldOpacity ?? 0, 1, FADE_MS, OPEN_EASE).then(() => {
            if (ticket === generation) cancelPreviewImageMotion(img);
        });
        return;
    }
    const begin = () => {
        if (ticket !== generation) return;
        frame.classList.remove('is-waiting');
        if (!img.naturalWidth || !img.naturalHeight) return;

        const from = resumePicture ? heldPose : originPose(overlay, img, origin);
        const to = from ? expandedPose(overlay, img) : null;
        const move = Boolean(from && to);
        if (move) origin?.classList.add('image-preview-origin-hidden');
        void playPicture(frame, img, from, to, heldOpacity ?? (move ? 1 : 0), 1,
            move ? OPEN_MS : FADE_MS, OPEN_EASE).then(() => {
            if (ticket === generation) cancelPreviewImageMotion(img);
        });
    };
    if (img.complete || typeof img.decode !== 'function') {
        begin();
    } else {
        frame.classList.add('is-waiting');
        void img.decode().then(begin, begin);
    }
}

export function animatePreviewClose(overlay, img, origin, done) {
    if (!canAnimate(img)) {
        resetPreviewAnimation(overlay, img);
        done();
        return;
    }

    const frame = img.parentElement;
    const scrim = overlay.querySelector('.image-preview-scrim');
    const heldPose = currentPose(overlay, frame, img);
    const fromOpacity = frame.classList.contains('is-waiting') ? 0 : opacity(img);
    const scrimFrom = opacity(scrim);
    resetPreviewAnimation(overlay, img);
    const ticket = generation;
    overlay.style.pointerEvents = 'none';
    overlay.classList.add('modal-closing');

    const to = img.naturalWidth && img.naturalHeight ? originPose(overlay, img, origin) : null;
    const from = heldPose ?? (to ? expandedPose(overlay, img) : null);
    const move = Boolean(from && to);
    if (move) origin.classList.add('image-preview-origin-hidden');
    const picture = playPicture(frame, img, from, to ?? heldPose, fromOpacity, move ? 1 : 0,
        move ? CLOSE_MS : FADE_MS, CLOSE_EASE);
    const backdrop = animateScrim(overlay, scrimFrom, 0);
    void Promise.allSettled([picture, backdrop]).then(() => {
        if (ticket === generation) done();
    });
}
