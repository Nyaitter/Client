// モーダルの出入りは、押したボタンの枠から広がる・縮む一つの動きにする。
// 各モーダルの開閉のしかたには触れず、表示の変化だけを見る。
// 開くときに押したボタンの枠を控え、閉じるときはその枠へ縮む。

const ENTER_MS = 300;
const EASE = 'cubic-bezier(0.05, 0.7, 0.1, 1)';

let enabled = false;
let observer = null;
let originRect = null;
let originAt = 0;

const overlayState = new WeakMap();
const overlayOrigin = new WeakMap();
const flipState = new WeakMap();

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

function runFlip(content, from, to, onDone) {
    const state = flipState.get(content) || {};
    if (state.flipTimer) window.clearTimeout(state.flipTimer);
    if (state.flipEnd) content.removeEventListener('transitionend', state.flipEnd);
    // 途中で閉じるときも、最後は動きを付ける前の見た目へ戻す。
    // 途中の値を控えてしまうと、その場で止まった見た目が後へ残る。
    const prev = state.base || {
        transform: content.style.transform,
        transition: content.style.transition,
        opacity: content.style.opacity,
        borderRadius: content.style.borderRadius,
    };
    state.base = prev;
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
    const finish = (event) => {
        // 中身のボタンなどの遷移が先に終わっても、モーダルの動きは止めない。
        if (event && event.target !== content) return;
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

function animateOpen(overlay, content) {
    const state = overlayState.get(overlay) || {};
    if (state.opened || state.closing) return;
    const target = content.getBoundingClientRect();
    if (!(target.width > 0 && target.height > 0)) return;
    const origin = takeOrigin() || centerOrigin(target);
    overlayOrigin.set(overlay, origin);
    state.opened = true;
    overlayState.set(overlay, state);
    overlay.classList.add('modal-animate-enter');
    const flip = flipRects(origin, target);
    runFlip(
        content,
        { ...flip, opacity: 0.35, radius: origin.radius },
        { dx: 0, dy: 0, sx: 1, sy: 1, opacity: 1, radius: readRadius(content) },
        () => overlay.classList.remove('modal-animate-enter'),
    );
}

function animateClose(overlay, content, finish) {
    const target = content.getBoundingClientRect();
    const origin = overlayOrigin.get(overlay) || takeOrigin() || centerOrigin(target);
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

// A shared dialog can show its next step before the previous close animation ends.
// The old animation must not hide that newly opened step.
export function cancelModalClose(overlay) {
    const state = overlayState.get(overlay);
    if (!state?.closing) return;
    const content = modalContentOf(overlay);
    if (!content) return;
    const flip = flipState.get(content);
    if (flip) {
        window.clearTimeout(flip.flipTimer);
        content.removeEventListener('transitionend', flip.flipEnd);
        Object.assign(content.style, flip.base);
        flipState.delete(content);
    }
    state.closing = false;
    state.opened = true;
    overlay.classList.remove('modal-animate-leave', 'modal-animate-enter');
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

export function setModalAnimateEnabled(on) {
    if (on === enabled) return;
    enabled = on;
    if (!on) {
        observer?.disconnect();
        observer = null;
        document.removeEventListener('pointerdown', onPointerDown, true);
        document.removeEventListener('keydown', onKeyDown, true);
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
        attributeOldValue: true,
    });
}
