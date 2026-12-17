// 拡大表示は押したサムネの枠から広がり、閉じるとその枠へ縮んで戻る。
// 動かすのは画像の transform と暗幕の濃さだけで、画像そのものには手を加えない。

const OPEN_MS = 340;
const CLOSE_MS = 300;
// 暗幕は画像より先に暗くする。広がる途中の画像が透けて見えないように。
const SCRIM_OPEN_MS = 170;
const SETTLE_MS = 80;
const EASE_OPEN = 'cubic-bezier(0.16, 0.86, 0.24, 1.02)';
const EASE_CLOSE = 'cubic-bezier(0.4, 0, 0.7, 1)';
const CENTER_SCALE = 0.88;
const MIN_SCALE = 0.02;
// 起点が画面の端で切れているときは、この割合より見えていれば戻り先に使う。
const MIN_VISIBLE_RATIO = 0.3;

let step = 0;
let openTimer = 0;
let closeTimer = 0;
let closeDone = null;

function prefersReducedMotion() {
    return (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}

function hasSize(rect) {
    return Boolean(rect) && rect.width > 0 && rect.height > 0;
}

// 要素の枠のうち、画面内に見えている割合を返す。
function visibleRatio(rect) {
    const left = Math.max(rect.left, 0);
    const top = Math.max(rect.top, 0);
    const right = Math.min(rect.right, window.innerWidth);
    const bottom = Math.min(rect.bottom, window.innerHeight);
    if (right <= left || bottom <= top) return 0;
    return ((right - left) * (bottom - top)) / (rect.width * rect.height);
}

function visibleRect(element) {
    if (!element || !element.isConnected) return null;
    const rect = element.getBoundingClientRect();
    if (!hasSize(rect) || visibleRatio(rect) < MIN_VISIBLE_RATIO) return null;
    return rect;
}

// 画像は object-fit: contain で枠の中央に収まる。表示上の絵の範囲を出す。
function pictureRect(img, aspect) {
    const box = img.getBoundingClientRect();
    if (!(aspect > 0) || !hasSize(box)) return box;
    const boxRatio = box.width / box.height;
    if (boxRatio > aspect) {
        const height = box.height;
        const width = height * aspect;
        return {
            left: box.left + (box.width - width) / 2,
            top: box.top,
            right: box.left + (box.width + width) / 2,
            bottom: box.bottom,
            width,
            height,
        };
    }
    const width = box.width;
    const height = width / aspect;
    return {
        left: box.left,
        top: box.top + (box.height - height) / 2,
        right: box.right,
        bottom: box.top + (box.height + height) / 2,
        width,
        height,
    };
}

// 変形の付いていない状態の枠を測り、元の見た目へ戻す。
function measurePictureRect(img, aspect) {
    const transform = img.style.transform;
    const transition = img.style.transition;
    img.style.transition = 'none';
    img.style.transform = 'none';
    const rect = pictureRect(img, aspect);
    img.style.transform = transform;
    img.style.transition = transition;
    return rect;
}

function currentTransform(img) {
    const value = getComputedStyle(img).transform;
    return value && value !== 'none' ? value : '';
}

function currentNumber(element, property) {
    const value = Number(getComputedStyle(element)[property]);
    return Number.isFinite(value) ? value : 1;
}

function setScrim(overlay, opacity, ms) {
    overlay.style.setProperty('--image-preview-scrim-ms', `${ms}ms`);
    overlay.style.setProperty('--image-preview-scrim', String(opacity));
}

function aspectOf(img, originElement) {
    if (img?.naturalWidth > 0 && img?.naturalHeight > 0) {
        return img.naturalWidth / img.naturalHeight;
    }
    if (originElement?.naturalWidth > 0 && originElement?.naturalHeight > 0) {
        return originElement.naturalWidth / originElement.naturalHeight;
    }
    return 0;
}

// 表示位置 target から起点 origin へ移るための translate と scale。
// 画像の縦横比は変えない。
function flipTo(origin, target) {
    const scale = Math.min(origin.width / target.width, origin.height / target.height);
    return {
        dx: origin.left + origin.width / 2 - (target.left + target.width / 2),
        dy: origin.top + origin.height / 2 - (target.top + target.height / 2),
        scale,
    };
}

function transformOf({ dx, dy, scale }) {
    const x = Math.round(dx * 100) / 100;
    const y = Math.round(dy * 100) / 100;
    const s = Math.min(1.6, Math.max(MIN_SCALE, scale));
    return `translate(${x}px, ${y}px) scale(${s.toFixed(3)})`;
}

function clearTimers() {
    if (openTimer) window.clearTimeout(openTimer);
    if (closeTimer) window.clearTimeout(closeTimer);
    openTimer = 0;
    closeTimer = 0;
}

export function resetPreviewAnimation(overlay, img) {
    clearTimers();
    closeDone = null;
    if (img) {
        img.style.removeProperty('transform');
        img.style.removeProperty('transition');
        img.style.removeProperty('will-change');
        img.style.removeProperty('opacity');
    }
    if (overlay) {
        overlay.style.removeProperty('--image-preview-scrim');
        overlay.style.removeProperty('--image-preview-scrim-ms');
        overlay.style.removeProperty('pointer-events');
    }
}

function settle(overlay, img) {
    img.style.removeProperty('transition');
    img.style.removeProperty('transform');
    img.style.removeProperty('will-change');
    img.style.removeProperty('opacity');
    overlay.style.removeProperty('--image-preview-scrim');
    overlay.style.removeProperty('--image-preview-scrim-ms');
}

// resume は閉じる途中から開き直したとき。今の見た目からそのまま広げる。
export function animatePreviewOpen(overlay, img, originElement, resume = false) {
    clearTimers();
    if (!overlay || !img || prefersReducedMotion()) {
        resetPreviewAnimation(overlay, img);
        return;
    }

    const current = ++step;
    const origin = visibleRect(originElement);
    const target = measurePictureRect(img, aspectOf(img, originElement));
    // 起点が分かるときは画像を濃さで隠さない。暗幕だけを重ねる。
    const fade = !origin || resume;
    const fadeFrom = resume ? currentNumber(img, 'opacity') : 0;
    const start = (resume && currentTransform(img))
        || transformOf(origin ? flipTo(origin, target) : { dx: 0, dy: 0, scale: CENTER_SCALE });

    img.style.willChange = 'transform';
    img.style.transition = 'none';
    img.style.transform = start;
    img.style.opacity = String(fade ? fadeFrom : 1);
    setScrim(overlay, 0, 0);
    void img.offsetWidth;

    img.style.transition = fade
        ? `transform ${OPEN_MS}ms ${EASE_OPEN}, opacity ${SCRIM_OPEN_MS}ms ease-out`
        : `transform ${OPEN_MS}ms ${EASE_OPEN}`;
    img.style.transform = 'none';
    img.style.opacity = '1';
    setScrim(overlay, 1, SCRIM_OPEN_MS);

    openTimer = window.setTimeout(() => {
        openTimer = 0;
        if (current !== step) return;
        settle(overlay, img);
    }, OPEN_MS + SETTLE_MS);
}

// 縮んで消えるまでを始め、終わったら done を呼ぶ。
export function animatePreviewClose(overlay, img, originElement, done) {
    clearTimers();
    if (!overlay || !img || prefersReducedMotion()) {
        resetPreviewAnimation(overlay, img);
        done();
        return;
    }

    const current = ++step;
    const from = currentTransform(img);
    const origin = visibleRect(originElement);
    const target = measurePictureRect(img, aspectOf(img, originElement));
    // 戻り先が分からないときは、その場で縮みながら消える。
    const fade = !origin;
    const to = origin ? flipTo(origin, target) : { dx: 0, dy: 0, scale: CENTER_SCALE };

    closeDone = done;
    overlay.style.pointerEvents = 'none';
    img.style.willChange = 'transform';
    img.style.transition = 'none';
    if (from) img.style.transform = from;
    void img.offsetWidth;

    img.style.transition = fade
        ? `transform ${CLOSE_MS}ms ${EASE_CLOSE}, opacity ${CLOSE_MS}ms ease-in`
        : `transform ${CLOSE_MS}ms ${EASE_CLOSE}`;
    img.style.transform = transformOf(to);
    if (fade) img.style.opacity = '0';
    setScrim(overlay, 0, CLOSE_MS);

    closeTimer = window.setTimeout(() => {
        closeTimer = 0;
        if (current !== step) return;
        const finish = closeDone;
        closeDone = null;
        finish?.();
    }, CLOSE_MS + SETTLE_MS);
}
