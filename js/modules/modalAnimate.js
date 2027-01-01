// モーダルの出入りは、押したボタンの枠から広がる・縮む一つの動きにする。
// 各モーダルの開閉のしかたには触れず、表示の変化だけを見る。
// 開くときに押したボタンの枠を控え、閉じるときはその枠へ縮む。

const ENTER_MS = 300;
const MOTION_STEPS = 24;

let enabled = false;
let observer = null;
let originRect = null;
let originAt = 0;

const overlayState = new WeakMap();
const overlayOrigin = new WeakMap();
const transitionOrigins = new WeakMap();
const activeAnimations = new Map();
let motionPreference = null;

function prefersReducedMotion() {
    return (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}

// 角丸は、その要素の半分より大きい値は見た目が変わらない。
// 丸ピル（9999px）などをそのまま使わず、実際に見える半径へ丸める。
function readRadius(element) {
    const rect = element.getBoundingClientRect();
    const size = Math.min(rect.width, rect.height);
    const raw = (getComputedStyle(element).borderTopLeftRadius || '').split(' ')[0];
    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed) || size <= 0) return 0;
    const value = raw.endsWith('%') ? (parsed / 100) * size : parsed;
    return Math.max(0, Math.min(value, size / 2));
}

export function setModalTransitionOrigin(overlay, element) {
    if (!overlay || !element || !enabled || prefersReducedMotion()) return;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    transitionOrigins.set(overlay, {
        left: rect.left, top: rect.top, width: rect.width, height: rect.height, radius: readRadius(element),
    });
}

function recordOriginFromElement(element) {
    if (!element || !(element instanceof Element)) return;
    const rect = element.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return;
    originRect = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        radius: readRadius(element),
    };
    originAt = Date.now();
}

function onPointerDown(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const pressable = target.closest(
        'button, a, [role="button"], [role="menuitem"], input, select, [data-action]',
    );
    recordOriginFromElement(pressable || target);
}

function onKeyDown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    recordOriginFromElement(document.activeElement);
}

function takeOrigin() {
    if (originRect && Date.now() - originAt < 3000) return originRect;
    const active = document.activeElement;
    if (active instanceof Element) {
        const rect = active.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            return {
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
                radius: readRadius(active),
            };
        }
    }
    return null;
}

function modalContentOf(overlay) {
    // The restricted sign-in screen is a page, not a popover expanding from a button.
    if (overlay.matches('#login-modal[data-guest-landing]') ||
        (document.documentElement.dataset.guestAccess === 'blocked' &&
            (overlay.id === 'login-modal' ||
             (overlay.id === 'app-dialog-modal' && document.documentElement.dataset.loginPrompt === 'username')))) return null;
    // 本体と幕が分かれているモーダルだけを動かす。エラー画面や画像ビューアで
    // 幕を本体の代わりに使うと、本体の上にぼかしが描かれてしまう。
    return overlay.querySelector(':scope > :is(.modal-content, .nui-modal)');
}

function flipRects(origin, target) {
    const dx = origin.left + origin.width / 2 - (target.left + target.width / 2);
    const dy = origin.top + origin.height / 2 - (target.top + target.height / 2);
    const sx = Math.min(1, Math.max(0.05, origin.width / target.width));
    const sy = Math.min(1, Math.max(0.05, origin.height / target.height));
    return { dx, dy, sx, sy };
}

function centerOrigin(target) {
    const size = Math.min(48, target.width, target.height);
    return {
        left: target.left + (target.width - size) / 2,
        top: target.top + (target.height - size) / 2,
        width: size,
        height: size,
        radius: size / 2,
    };
}

// 開閉の動きは cubic-bezier(0.05, 0.7, 0.1, 1)。進み具合を計算するため、
// 同じ曲線を関数にする。
const easeCurve = (() => {
    const [x1, y1, x2, y2] = [0.05, 0.7, 0.1, 1];
    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;
    const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
    const sampleY = (t) => ((ay * t + by) * t + cy) * t;
    const slopeX = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
        let t = x;
        for (let i = 0; i < 8; i += 1) {
            const dx = sampleX(t) - x;
            if (Math.abs(dx) < 1e-5) break;
            const slope = slopeX(t);
            if (Math.abs(slope) < 1e-5) break;
            t -= dx / slope;
        }
        t = Math.max(0, Math.min(1, t));
        return sampleY(t);
    };
})();

const lerp = (from, to, p) => from + (to - from) * p;

function parseTransform(value) {
    const matrix = value?.match(/^matrix\(([^)]+)\)$/);
    if (!matrix) return { sx: 1, sy: 1, tx: 0, ty: 0 };
    const [a, , , d, e, f] = matrix[1].split(',').map(Number);
    return { sx: a, sy: d, tx: e, ty: f };
}

// 今見えている見た目（途中の動きも含む）を、次の動きの始点にする。
function readPose(content) {
    const style = getComputedStyle(content);
    const { sx, sy, tx, ty } = parseTransform(style.transform);
    const [rxRaw, ryRaw] = (style.borderTopLeftRadius || '0px').split(' ');
    const rx = parseFloat(rxRaw) || 0;
    const ry = parseFloat(ryRaw ?? rxRaw) || rx;
    return {
        tx, ty, sx, sy,
        opacity: Number(style.opacity),
        visualRadius: (rx * sx + ry * sy) / 2,
    };
}

// 拡大・縮小と角丸を同じ進み具合で動かす。角丸は画面に見える半径を揃え、
// 拡大率で割った値を指定する。
function interruptMotion(content) {
    const pose = readPose(content);
    activeAnimations.get(content)?.cancel();
    activeAnimations.delete(content);
    return pose;
}

function playModalMotion(content, start, end, onDone) {
    const frames = [];
    for (let i = 0; i <= MOTION_STEPS; i += 1) {
        const offset = i / MOTION_STEPS;
        const p = easeCurve(offset);
        const sx = lerp(start.sx, end.sx, p);
        const sy = lerp(start.sy, end.sy, p);
        const radius = lerp(start.visualRadius, end.visualRadius, p);
        frames.push({
            offset,
            transform: `translate(${lerp(start.tx, end.tx, p).toFixed(2)}px, ` +
                `${lerp(start.ty, end.ty, p).toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`,
            opacity: lerp(start.opacity, end.opacity, p),
            borderRadius: `${(radius / sx).toFixed(2)}px / ${(radius / sy).toFixed(2)}px`,
        });
    }
    runAnimation(content, frames, 'linear', onDone);
}

function runAnimation(element, frames, easing, onDone) {
    const animation = element.animate(frames, { duration: ENTER_MS, easing, fill: 'both' });
    activeAnimations.set(element, animation);
    animation.finished.then(() => {
        if (activeAnimations.get(element) !== animation) return;
        activeAnimations.delete(element);
        animation.cancel();
        onDone?.();
    }, () => {
        if (activeAnimations.get(element) === animation) activeAnimations.delete(element);
    });
}

const clearBackdrop = { backgroundColor: 'transparent', backdropFilter: 'blur(0px) saturate(100%)' };
function readBackdrop(overlay) {
    const style = getComputedStyle(overlay);
    return { backgroundColor: style.backgroundColor, backdropFilter: style.backdropFilter || 'none' };
}

function animateBackdrop(overlay, opening) {
    if (!overlay.matches('.nui-modal-backdrop')) return;
    const active = activeAnimations.get(overlay);
    const start = active || !opening ? readBackdrop(overlay) : clearBackdrop;
    active?.cancel();
    runAnimation(overlay, [start, opening ? readBackdrop(overlay) : clearBackdrop], 'ease-out');
}

function animateOpen(overlay, content) {
    const state = overlayState.get(overlay) || {};
    if (state.opened || state.closing || activeAnimations.has(content)) return;
    const target = content.getBoundingClientRect();
    if (!(target.width > 0 && target.height > 0)) return;
    const transitionOrigin = transitionOrigins.get(overlay);
    transitionOrigins.delete(overlay);
    const origin = transitionOrigin || takeOrigin() || centerOrigin(target);
    overlayOrigin.set(overlay, origin);
    state.opened = true;
    overlayState.set(overlay, state);
    overlay.classList.add('modal-animate-enter');
    const flip = flipRects(origin, target);
    animateBackdrop(overlay, true);
    playModalMotion(
        content,
        { ...flip, tx: flip.dx, ty: flip.dy, opacity: transitionOrigin ? 1 : 0.35, visualRadius: origin.radius },
        { tx: 0, ty: 0, sx: 1, sy: 1, opacity: 1, visualRadius: readRadius(content) },
        () => overlay.classList.remove('modal-animate-enter'),
    );
}

function animateClose(overlay, content, finish) {
    // Measure the destination in layout coordinates, not the interrupted painted bounds.
    const start = interruptMotion(content);
    const target = content.getBoundingClientRect();
    const origin = overlayOrigin.get(overlay) || takeOrigin() || centerOrigin(target);
    if (!(target.width > 0 && target.height > 0)) {
        finish();
        return;
    }
    overlay.classList.remove('modal-animate-enter');
    overlay.classList.add('modal-animate-leave');
    const flip = flipRects(origin, target);
    animateBackdrop(overlay, false);
    playModalMotion(
        content,
        start,
        { ...flip, tx: flip.dx, ty: flip.dy, opacity: 0, visualRadius: origin.radius },
        () => {
            overlay.classList.remove('modal-animate-leave');
            finish();
        },
    );
}

// A shared dialog can show its next step before the previous close animation ends.
// The old animation must not hide that newly opened step.
export function cancelModalClose(overlay) {
    const state = overlayState.get(overlay);
    if (!state?.closing) return;
    const content = modalContentOf(overlay);
    if (!content) return;
    const start = interruptMotion(content);
    const radius = readRadius(content);
    state.closing = false;
    state.opened = true;
    overlay.classList.remove('modal-animate-leave');
    if (!enabled || prefersReducedMotion()) return;
    overlay.classList.add('modal-animate-enter');
    animateBackdrop(overlay, true);
    playModalMotion(content, start,
        { tx: 0, ty: 0, sx: 1, sy: 1, opacity: 1, visualRadius: radius },
        () => overlay.classList.remove('modal-animate-enter'));
}

function handleOverlayShown(overlay) {
    if (!enabled || prefersReducedMotion()) return;
    const state = overlayState.get(overlay);
    // 閉じる途中で開き直したときは、閉じ終わりに隠す予定を取り消して開いたままにする。
    if (state?.closing) return;
    const content = modalContentOf(overlay);
    if (content) animateOpen(overlay, content);
}

// 閉じ終わりの通知はオブザーバーにも届く。閉じている印を残したまま
// 隠し・取り除きを済ませ、通知が通り過ぎてから印を消す。
function clearClosingGuard(overlay) {
    const clear = () => overlayState.delete(overlay);
    if (typeof queueMicrotask === 'function') queueMicrotask(clear);
    else window.setTimeout(clear, 0);
}

function handleOverlayHidden(overlay) {
    if (!enabled || prefersReducedMotion()) return;
    const content = modalContentOf(overlay);
    if (!content) return;
    const state = overlayState.get(overlay) || {};
    if (state.closing) return;
    state.closing = true;
    overlayState.set(overlay, state);
    // hidden は付けたまま、閉じる動きの間だけ CSS で表示を保つ。
    // こうすると閉じ始めた時点で「開いているモーダル」ではなくなり、
    // 背後のスクロール固定も外れ、途中で開き直したときの hidden の除去も変化として届く。
    overlay.classList.add('modal-animate-leave');
    animateClose(overlay, content, () => {
        overlayOrigin.delete(overlay);
        overlay.classList.remove('modal-animate-leave');
        overlay.classList.add('hidden');
        clearClosingGuard(overlay);
    });
}

function handleOverlayRemoved(overlay) {
    if (!enabled || prefersReducedMotion() || overlay.classList.contains('hidden')) return;
    const content = modalContentOf(overlay);
    if (!content) return;
    const state = overlayState.get(overlay) || {};
    if (state.closing) return;
    state.closing = true;
    overlayState.set(overlay, state);
    document.body.appendChild(overlay);
    animateClose(overlay, content, () => {
        overlayOrigin.delete(overlay);
        overlay.remove();
        clearClosingGuard(overlay);
    });
}

function handleOverlayClassChange(overlay, oldClass) {
    if (overlay.classList.contains('hidden')) {
        handleOverlayHidden(overlay);
        return;
    }
    // 閉じる途中のクラス付け替え（modal-animate-leave など）は開き直しではない。
    // hidden が外れたときだけ、閉じている途中の開き直しとして扱う。
    const wasHidden = typeof oldClass === 'string' && oldClass.split(/\s+/).includes('hidden');
    const state = overlayState.get(overlay);
    if (state?.closing) {
        if (wasHidden && enabled && !prefersReducedMotion()) cancelModalClose(overlay);
        return;
    }
    handleOverlayShown(overlay);
}

function onMutations(records) {
    if (!enabled || prefersReducedMotion()) return;
    for (const record of records) {
        if (record.type === 'childList') {
            for (const node of record.addedNodes) {
                if (!(node instanceof Element)) continue;
                if (node.classList.contains('modal-overlay')) handleOverlayShown(node);
                for (const el of node.querySelectorAll('.modal-overlay')) handleOverlayShown(el);
            }
            for (const node of record.removedNodes) {
                if (!(node instanceof Element)) continue;
                if (node.classList.contains('modal-overlay')) handleOverlayRemoved(node);
                for (const el of node.querySelectorAll('.modal-overlay')) handleOverlayRemoved(el);
            }
        } else if (record.type === 'attributes' && record.attributeName === 'class') {
            const target = record.target;
            if (target instanceof Element && target.classList.contains('modal-overlay')) {
                handleOverlayClassChange(target, record.oldValue);
            }
        }
    }
}

function syncMotionPreference() {
    observer?.disconnect();
    observer = null;
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
    if (!enabled || motionPreference.matches) {
        for (const animation of activeAnimations.values()) animation.finish();
        for (const overlay of document.querySelectorAll('.modal-overlay')) {
            if (!overlayState.get(overlay)?.closing) overlayState.delete(overlay);
        }
        originRect = null;
        return;
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    observer = new MutationObserver(onMutations);
    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
        attributeOldValue: true,
    });
}

export function setModalAnimateEnabled(on) {
    if (on === enabled) return;
    enabled = on;
    if (enabled) {
        motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
        motionPreference.addEventListener('change', syncMotionPreference);
    } else {
        motionPreference?.removeEventListener('change', syncMotionPreference);
    }
    syncMotionPreference();
}
