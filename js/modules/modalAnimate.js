// モーダルの出入りは、押したボタンの枠から広がる・縮む一つの動きにする。
// 各モーダルの開閉のしかたには触れず、表示の変化だけを見る。
// 開くときに押したボタンの枠を控え、閉じるときはその枠へ縮む。

const ENTER_MS = 300;
const EASE = 'cubic-bezier(0.05, 0.7, 0.1, 1)';

let enabled = false;
let observer = null;
let originRect = null;
let originAt = 0;

// 背景のぼかしを広げる層。開いているモーダルの数を数え、
// 最後のモーダルが閉じたときにだけ片付ける。
let blurLayer = null;
let blurOpenCount = 0;
let blurRemoveTimer = null;

const overlayState = new WeakMap();
const overlayOrigin = new WeakMap();
const flipState = new WeakMap();

function blurCoverRadius(cx, cy) {
    return (
        Math.hypot(
            Math.max(cx, window.innerWidth - cx),
            Math.max(cy, window.innerHeight - cy),
        ) + 1
    );
}

function ensureBlurLayer() {
    if (blurLayer) return blurLayer;
    blurLayer = document.createElement('div');
    blurLayer.className = 'modern-blur-spread';
    blurLayer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(blurLayer);
    return blurLayer;
}

function spreadBlurOpen(origin) {
    if (!origin) return;
    const alreadyCovering = blurOpenCount > 0 && blurLayer;
    blurOpenCount++;
    if (alreadyCovering) return;
    if (blurRemoveTimer !== null) {
        window.clearTimeout(blurRemoveTimer);
        blurRemoveTimer = null;
    }
    const layer = ensureBlurLayer();
    const cx = origin.left + origin.width / 2;
    const cy = origin.top + origin.height / 2;
    const cover =
        `circle(${blurCoverRadius(cx, cy).toFixed(1)}px at ` +
        `${cx.toFixed(1)}px ${cy.toFixed(1)}px)`;
    if (!layer.style.clipPath) {
        layer.style.clipPath = `circle(0px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)`;
        void layer.offsetWidth;
    }
    layer.style.clipPath = cover;
}

function spreadBlurClose(origin) {
    if (blurOpenCount > 0) blurOpenCount--;
    const layer = blurLayer;
    if (!layer || blurOpenCount > 0) return;
    if (origin) {
        const cx = origin.left + origin.width / 2;
        const cy = origin.top + origin.height / 2;
        layer.style.clipPath = `circle(0px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)`;
    }
    if (blurRemoveTimer !== null) window.clearTimeout(blurRemoveTimer);
    blurRemoveTimer = window.setTimeout(() => {
        blurRemoveTimer = null;
        if (blurOpenCount <= 0 && blurLayer) {
            blurLayer.remove();
            blurLayer = null;
        }
    }, ENTER_MS + 80);
}

function removeBlurLayer() {
    if (blurRemoveTimer !== null) {
        window.clearTimeout(blurRemoveTimer);
        blurRemoveTimer = null;
    }
    blurLayer?.remove();
    blurLayer = null;
    blurOpenCount = 0;
}

function getAppScale() {
    if (typeof document === 'undefined') return 1;
    const scale = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--app-scale'),
    );
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

function prefersReducedMotion() {
    return (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}

function readRadius(element) {
    const raw = getComputedStyle(element).borderRadius.split(' ')[0] || '0';
    const value = parseFloat(raw);
    return Number.isFinite(value) ? value : 0;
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
    return overlay.querySelector('.modal-content') || overlay;
}

function flipRects(origin, target) {
    const scale = getAppScale();
    const dx = (origin.left + origin.width / 2 - (target.left + target.width / 2)) / scale;
    const dy = (origin.top + origin.height / 2 - (target.top + target.height / 2)) / scale;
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

function runFlip(content, from, to, onDone) {
    const state = flipState.get(content) || {};
    if (state.flipTimer) window.clearTimeout(state.flipTimer);
    if (state.flipEnd) content.removeEventListener('transitionend', state.flipEnd);
    const prev = {
        transform: content.style.transform,
        transition: content.style.transition,
        opacity: content.style.opacity,
        borderRadius: content.style.borderRadius,
    };
    content.style.transition = 'none';
    content.style.transform =
        `translate(${from.dx.toFixed(2)}px, ${from.dy.toFixed(2)}px) ` +
        `scale(${from.sx.toFixed(3)}, ${from.sy.toFixed(3)})`;
    content.style.opacity = String(from.opacity);
    content.style.borderRadius = `${from.radius}px`;
    void content.offsetWidth;
    content.style.transition =
        `transform ${ENTER_MS}ms ${EASE}, ` +
        `opacity ${ENTER_MS}ms ${EASE}, ` +
        `border-radius ${ENTER_MS}ms ${EASE}`;
    content.style.transform =
        `translate(${to.dx.toFixed(2)}px, ${to.dy.toFixed(2)}px) ` +
        `scale(${to.sx.toFixed(3)}, ${to.sy.toFixed(3)})`;
    content.style.opacity = String(to.opacity);
    content.style.borderRadius = `${to.radius}px`;
    let done = false;
    const finish = () => {
        if (done) return;
        done = true;
        content.removeEventListener('transitionend', finish);
        content.style.transform = prev.transform;
        content.style.transition = prev.transition;
        content.style.opacity = prev.opacity;
        content.style.borderRadius = prev.borderRadius;
        flipState.delete(content);
        onDone();
    };
    state.flipEnd = finish;
    state.flipTimer = window.setTimeout(finish, ENTER_MS + 80);
    flipState.set(content, state);
    content.addEventListener('transitionend', finish);
}

function animateOpen(overlay) {
    const state = overlayState.get(overlay) || {};
    if (state.opened || state.closing) return;
    const content = modalContentOf(overlay);
    const target = content.getBoundingClientRect();
    if (!(target.width > 0 && target.height > 0)) return;
    const origin = takeOrigin() || centerOrigin(target);
    overlayOrigin.set(overlay, origin);
    state.opened = true;
    overlayState.set(overlay, state);
    overlay.classList.add('modal-animate-enter');
    spreadBlurOpen(origin);
    const flip = flipRects(origin, target);
    runFlip(
        content,
        { ...flip, opacity: 0.35, radius: origin.radius },
        { dx: 0, dy: 0, sx: 1, sy: 1, opacity: 1, radius: readRadius(content) },
        () => overlay.classList.remove('modal-animate-enter'),
    );
}

function animateClose(overlay, finish) {
    const content = modalContentOf(overlay);
    const target = content.getBoundingClientRect();
    const origin = overlayOrigin.get(overlay) || takeOrigin() || centerOrigin(target);
    spreadBlurClose(origin);
    if (!(target.width > 0 && target.height > 0)) {
        finish();
        return;
    }
    overlay.classList.remove('modal-animate-enter');
    overlay.classList.add('modal-animate-leave');
    const flip = flipRects(origin, target);
    runFlip(
        content,
        { dx: 0, dy: 0, sx: 1, sy: 1, opacity: 1, radius: readRadius(content) },
        { ...flip, opacity: 0.25, radius: origin.radius },
        () => {
            overlay.classList.remove('modal-animate-leave');
            finish();
        },
    );
}

function handleOverlayShown(overlay) {
    if (!enabled || prefersReducedMotion()) return;
    animateOpen(overlay);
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
    const state = overlayState.get(overlay) || {};
    if (state.closing) return;
    state.closing = true;
    overlayState.set(overlay, state);
    overlay.classList.remove('hidden');
    animateClose(overlay, () => {
        overlayOrigin.delete(overlay);
        overlay.classList.add('hidden');
        clearClosingGuard(overlay);
    });
}

function handleOverlayRemoved(overlay) {
    if (!enabled || prefersReducedMotion()) return;
    if (overlay.classList.contains('hidden')) return;
    const state = overlayState.get(overlay) || {};
    if (state.closing) return;
    state.closing = true;
    overlayState.set(overlay, state);
    document.body.appendChild(overlay);
    animateClose(overlay, () => {
        overlayOrigin.delete(overlay);
        overlay.remove();
        clearClosingGuard(overlay);
    });
}

function handleOverlayClassChange(overlay) {
    if (overlay.classList.contains('hidden')) handleOverlayHidden(overlay);
    else handleOverlayShown(overlay);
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
                handleOverlayClassChange(target);
            }
        }
    }
}

export function setModalAnimateEnabled(on) {
    if (on === enabled) return;
    enabled = on;
    if (!on) {
        observer?.disconnect();
        observer = null;
        document.removeEventListener('pointerdown', onPointerDown, true);
        document.removeEventListener('keydown', onKeyDown, true);
        removeBlurLayer();
        return;
    }
    if (prefersReducedMotion()) return;
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    observer = new MutationObserver(onMutations);
    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
    });
}
