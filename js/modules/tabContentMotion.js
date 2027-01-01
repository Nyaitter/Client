import { markPresentationSnapshot } from '../utils/presentationSnapshot.js';
import { resetFollowElement, finishFollowForSwitch } from './tabSwipe.js';

// Profile and other multi-pane screens own this transition. Home has its own
// compositor and must not download these snapshot/strip routines at startup.
/**
 * Trigger animated swipe visual feedback on a content container
 * @param {Element|string} container
 * @param {number} direction 1 for left swipe (moving to next), -1 for right swipe (moving to prev)
 */
export function triggerTabSwipeAnimation(container, direction) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el) return;
    el.classList.remove('tab-swipe-left', 'tab-swipe-right');
    void el.offsetWidth; // Force DOM reflow
    el.classList.add(direction > 0 ? 'tab-swipe-left' : 'tab-swipe-right');
    setTimeout(() => {
        el.classList.remove('tab-swipe-left', 'tab-swipe-right');
    }, 250);
}

// タブの切替は、旧一覧と新一覧を横に並べた一枚の面を滑らせる。
// 指の動きにもそのまま付いて動く。重ねた二層の押し出しでは、
// 移動先が別々に滑り込んでスライドに見える。
const tabScrollTokens = new WeakMap();

export function beginTabScroll(container, direction, fromOffset = null) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (
        !el ||
        !el.parentElement ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
        return null;
    }
    // 引いていた変形は面の位置へ写すので、面に入れる前に本体から外す。
    if (fromOffset !== null || el.style.transform) resetFollowElement(el);
    // 前の切替の帯が残っていることがある。中に入っている要素は外へ
    // 戻してから、帯を片付ける。中に残したまま測ると幅が半分になり、
    // 一覧が細い列のまま崩れる。
    const enclosing = el.parentElement.closest('.modern-tab-scroll-strip');
    if (enclosing) {
        const outer = enclosing.parentElement;
        if (outer) outer.insertBefore(el, enclosing);
        enclosing.remove();
    }
    const parent = el.parentElement;
    parent.querySelectorAll(':scope > .modern-tab-scroll-strip').forEach((stale) => stale.remove());
    const width = el.offsetWidth;
    if (!(width > 0)) return null;
    const oldPane = el.cloneNode(true);
    oldPane.classList.remove('tab-swipe-left', 'tab-swipe-right');
    oldPane.removeAttribute('id');
    markPresentationSnapshot(oldPane);
    oldPane.style.pointerEvents = 'none';
    for (const node of oldPane.querySelectorAll('[id]')) node.removeAttribute('id');
    for (const node of oldPane.querySelectorAll('iframe, video, audio')) node.remove();
    const strip = document.createElement('div');
    strip.className = 'modern-tab-scroll-strip';
    // 面の幅を実寸で固定する。親の幅から計算させると、囲みの余白や
    // 端数で1画面分ずれ、滑らせた先に白い帯が残る。
    strip.style.width = `${width * 2}px`;
    parent.insertBefore(strip, el);
    if (direction > 0) strip.append(oldPane, el);
    else strip.append(el, oldPane);
    // 指で引いていた分の変形は、面の位置へ写したので本体からは外す。
    el.style.transition = '';
    el.style.transform = '';
    const startOffset = fromOffset || 0;
    strip.style.transition = 'none';
    strip.style.transform = direction > 0
        ? `translateX(${startOffset}px)`
        : `translateX(${-width + startOffset}px)`;
    const token = (tabScrollTokens.get(el) || 0) + 1;
    tabScrollTokens.set(el, token);
    return { container: el, strip, token, width };
}

// タブの中身の切替は、ここを通す。Modern は新旧を並べた一枚の面の
// スクロール、それ以外は従来の小さな動きになる。change は中身の
// 入れ替えで、Promise を返してもよい。終わったら面を片付ける。
export function animateTabContentSwitch(container, direction, change) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el || !direction) {
        return Promise.resolve(change?.());
    }
    // 指で引いていた一覧なら、その位置から続ける。
    const fromOffset = finishFollowForSwitch(el);
    const handle = beginTabScroll(el, direction, fromOffset);
    if (!handle) {
        triggerTabSwipeAnimation(el, direction);
        return Promise.resolve(change?.());
    }
    const width = handle.width;
    const startOffset = fromOffset || 0;
    // 行き先の一覧が描かれるまでは、今の一覧の面を見せたままにする。
    // 描かれる前の空の面を指の位置へ動かすと、画面の半分が白くなる。
    handle.strip.style.transition = 'none';
    handle.strip.style.transform = `translateX(${direction > 0 ? startOffset : -width + startOffset}px)`;
    void handle.strip.offsetWidth;
    // 行き先の面には、中身が描かれるまで読み込み中の目印を重ねる。
    // ただし、切替と同時に読み込み済みの中身が置かれた場合は、その中身を
    // 目印で隠さない。
    const childrenBefore = el.childElementCount;
    let result;
    try {
        result = change?.();
    } catch (error) {
        endTabScroll(el, direction, handle);
        throw error;
    }
    const childrenAfter = el.childElementCount;
    const hasPreviewContent = childrenAfter > 1 && childrenAfter !== childrenBefore;
    const loadingPane = hasPreviewContent ? null : document.createElement('div');
    if (loadingPane) {
        loadingPane.className = 'modern-tab-loading-pane';
        loadingPane.dataset.side = direction > 0 ? 'right' : 'left';
        loadingPane.innerHTML = '<div class="spinner" aria-hidden="true"></div>';
        handle.strip.appendChild(loadingPane);
    }
    // 中身の入れ替えが終わっても、新しい面がまだ描かれていないことがある。
    // 描かれる前に滑らせると、行き先が白いまま流れて見える。2フレーム
    // 待ってから滑らせる。
    return Promise.resolve(result)
        .then(() => {
            loadingPane?.remove();
            return new Promise((resolve) => {
                requestAnimationFrame(() => requestAnimationFrame(resolve));
            });
        })
        .finally(() => {
            loadingPane?.remove();
            endTabScroll(el, direction, handle);
        });
}

export function endTabScroll(container, direction, handle) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el || !handle || handle.container !== el) return;
    const strip = handle.strip;
    if (!strip.isConnected) return;
    // 要素を帯の外へ戻す。帯がまだ他の帯の中にあるときは、外側の
    // 帯のさらに外へ出す。
    const releaseElement = () => {
        if (!strip.contains(el)) return;
        let outer = strip;
        while (outer.parentElement?.closest('.modern-tab-scroll-strip')) {
            outer = outer.parentElement.closest('.modern-tab-scroll-strip');
        }
        outer.parentElement?.insertBefore(el, outer);
    };
    if (tabScrollTokens.get(el) !== handle.token) {
        releaseElement();
        strip.remove();
        return;
    }
    const width = handle.width;
    strip.style.transition = 'transform 0.3s cubic-bezier(0.05, 0.7, 0.1, 1)';
    strip.style.transform = `translateX(${direction > 0 ? -width : 0}px)`;
    const clear = () => {
        const current = tabScrollTokens.get(el) === handle.token;
        releaseElement();
        if (current) {
            strip.style.width = '';
            el.style.transition = '';
            el.style.transform = '';
        }
        strip.remove();
    };
    strip.addEventListener('transitionend', clear, { once: true });
    window.setTimeout(clear, 400);
}
