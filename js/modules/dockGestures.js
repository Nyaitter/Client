// モバイルの下部メニュー（ドック）のジェスチャ。
//   上スワイプ: ドックがポストエディタへ広がる
//   エディタやサイドメニューが開いている間の下スワイプ: 閉じる
// サイドメニューは、これまでどおり画面の右スワイプ（tabSwipe）で開く。
// ドックの上では、ページのスクロールも引っ張り更新も起こさない。
// 指の動きは touchmove で受け、キャンセルできる形で登録する。

import { t } from './i18n.js';

const MOBILE_QUERY = '(max-width: 544px)';
// これ以上引いたら動作を決める距離（px）。
const SWIPE_DISTANCE = 34;
// 開いている面を下へ引いて閉じる距離。
const CLOSE_DISTANCE = 84;
// エディタの上端からこの距離で始まった指だけ、下スワイプで閉じる。
const SHEET_TOP_BAND = 56;

let hooks = null;
let nav = null;
let bound = false;
let gesture = null;
let suppressClickUntil = 0;
let composerOpen = false;
let composerObserver = null;
let sheetGesture = null;
let sidebarGesture = null;

const prefersReducedMotion = () =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function isModern() {
    return document.documentElement.dataset.uiStyle === 'modern';
}

function isMobile() {
    return window.matchMedia(MOBILE_QUERY).matches;
}

function isEnabled() {
    return isModern() && isMobile();
}

// アプリ側の関数は必要になったときだけ読み込む。ハーネスからは
// 差し替えを渡して、同じ動きを単体で確かめられるようにする。
const defaultHooks = () => ({
    openComposer: () => import('./posts.js').then((module) => module.openPostModal()),
    closeComposer: () => import('./postModal.js').then((module) => module.closePostModal()),
    closeSidebar: () => import('./sidebarMobile.js').then((module) => module.closeMobileSidebar()),
});

function nextFrame() {
    return new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
}

function getComposerSheet() {
    return document.querySelector('#post-modal:not(.hidden) .modal-content');
}

function getSidebarOverlay() {
    return document.getElementById('mobile-sidebar-overlay');
}

function ensureGrabHandle() {
    nav = document.getElementById('left-nav');
    if (!nav) return false;
    if (nav.querySelector(':scope > .modern-dock-grab')) return true;
    const grab = document.createElement('button');
    grab.type = 'button';
    grab.className = 'modern-dock-grab';
    grab.setAttribute('aria-label', t('composer.create'));
    const bar = document.createElement('span');
    grab.appendChild(bar);
    grab.addEventListener('click', () => {
        if (!isEnabled()) return;
        void openComposerFromDock();
    });
    nav.insertBefore(grab, nav.firstChild);
    return true;
}

// ---------------------------------------------------------------------------
// ドックの上スワイプ / 下スワイン
// ---------------------------------------------------------------------------

function onDockTouchStart(event) {
    if (!isEnabled() || !nav) return;
    if (event.touches.length !== 1) return;
    if (composerOpen) return;
    if (document.body.classList.contains('mobile-sidebar-open')) return;
    const touch = event.touches[0];
    gesture = { x: touch.clientX, y: touch.clientY, dy: 0, dx: 0, locked: false };
}

function onDockTouchMove(event) {
    if (!gesture) return;
    const touch = event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - gesture.x;
    const dy = touch.clientY - gesture.y;
    gesture.dx = dx;
    gesture.dy = dy;
    if (!gesture.locked) {
        if (Math.hypot(dx, dy) < 8) return;
        // 横に流れる指は、ピルを引っ張る操作に譲る。
        if (Math.abs(dx) > Math.abs(dy) * 1.2) {
            gesture = null;
            return;
        }
        gesture.locked = true;
        document.documentElement.classList.add('modern-dock-dragging');
    }
    // 背後のページは動かさない。スクロールも引っ張り更新もここで止める。
    if (event.cancelable) event.preventDefault();
    // 上へ引くと、ドックが指に付いて持ち上がる。
    const pull = dy < 0 ? Math.max(-22, dy * 0.4) : 0;
    nav?.style.setProperty('--dock-drag', `${pull.toFixed(1)}px`);
}

function endDockGesture() {
    if (!gesture) return;
    const { dy, locked } = gesture;
    gesture = null;
    document.documentElement.classList.remove('modern-dock-dragging');
    nav?.style.setProperty('--dock-drag', '0px');
    if (!locked) return;
    // スワイプのあとに続くタップで、項目を開かない。
    suppressClickUntil = performance.now() + 400;
    if (dy <= -SWIPE_DISTANCE) void openComposerFromDock();
}

function onDockClickCapture(event) {
    if (performance.now() > suppressClickUntil) return;
    event.preventDefault();
    event.stopPropagation();
}

// ---------------------------------------------------------------------------
// ポストエディタへ広げる / ドックへ戻す
// ---------------------------------------------------------------------------

function sheetMorphFrames(sheet, dockRect) {
    const end = sheet.getBoundingClientRect();
    if (!end.width || !end.height || !dockRect || !dockRect.width) return null;
    const sx = Math.max(0.25, Math.min(1, dockRect.width / end.width));
    const sy = Math.max(0.06, Math.min(1, dockRect.height / end.height));
    const dx = dockRect.left + dockRect.width / 2 - (end.left + end.width / 2);
    const dy = dockRect.top + dockRect.height / 2 - (end.top + end.height / 2);
    return { sx, sy, dx, dy };
}

function animateSheetIn(sheet, dockRect) {
    if (typeof sheet.animate !== 'function' || prefersReducedMotion()) return;
    const frames = sheetMorphFrames(sheet, dockRect);
    if (!frames) return;
    sheet.animate(
        [
            {
                transform: `translate(${frames.dx.toFixed(1)}px, ${frames.dy.toFixed(1)}px) scale(${frames.sx.toFixed(3)}, ${frames.sy.toFixed(3)})`,
                opacity: 0.45,
                borderRadius: '26px',
            },
            { transform: 'none', opacity: 1, borderRadius: '20px' },
        ],
        { duration: 360, easing: 'cubic-bezier(0.16, 0.9, 0.2, 1)' },
    );
}

function ensureSheetGrab(sheet) {
    const container = sheet.querySelector('.post-form-container-modal');
    if (!container || container.querySelector(':scope > .modern-sheet-grab')) return;
    const grab = document.createElement('div');
    grab.className = 'modern-sheet-grab';
    grab.setAttribute('aria-hidden', 'true');
    grab.appendChild(document.createElement('span'));
    container.insertBefore(grab, container.firstChild);
}

function watchComposerClose() {
    const modal = document.getElementById('post-modal');
    if (!modal || composerObserver) return;
    composerObserver = new MutationObserver(() => {
        if (!composerOpen) return;
        if (modal.classList.contains('hidden')) {
            composerOpen = false;
            document.documentElement.classList.remove('modern-dock-composer-open');
        }
    });
    composerObserver.observe(modal, { attributes: true, attributeFilter: ['class'] });
}

async function openComposerFromDock() {
    if (composerOpen) return;
    const dockRect = nav?.getBoundingClientRect() || null;
    composerOpen = true;
    document.documentElement.classList.add('modern-dock-composer-open');
    try {
        await hooks.openComposer();
    } catch (_) {
        composerOpen = false;
        document.documentElement.classList.remove('modern-dock-composer-open');
        return;
    }
    await nextFrame();
    const sheet = getComposerSheet();
    if (!sheet) return;
    ensureSheetGrab(sheet);
    animateSheetIn(sheet, dockRect);
    watchComposerClose();
}

async function closeComposerFromSheet() {
    const sheet = getComposerSheet();
    const dockRect = nav?.getBoundingClientRect() || null;
    composerOpen = false;
    if (sheet && typeof sheet.animate === 'function' && !prefersReducedMotion()) {
        const frames = sheetMorphFrames(sheet, dockRect);
        if (frames) {
            const animation = sheet.animate(
                [
                    { transform: 'none', opacity: 1 },
                    {
                        transform: `translate(${frames.dx.toFixed(1)}px, ${frames.dy.toFixed(1)}px) scale(${frames.sx.toFixed(3)}, ${frames.sy.toFixed(3)})`,
                        opacity: 0.35,
                    },
                ],
                {
                    duration: 240,
                    easing: 'cubic-bezier(0.4, 0, 0.7, 0.4)',
                    fill: 'forwards',
                },
            );
            await animation.finished.catch(() => {});
            animation.cancel();
        }
    }
    document.documentElement.classList.remove('modern-dock-composer-open');
    await hooks.closeComposer();
}

// ---------------------------------------------------------------------------
// 開いている面を下へ引いて閉じる
// ---------------------------------------------------------------------------

function findScroller(target, root) {
    let node = target instanceof Element ? target : null;
    while (node && node !== root) {
        const style = getComputedStyle(node);
        const scrollable = /(auto|scroll)/.test(`${style.overflowY}`);
        if (scrollable && node.scrollHeight > node.clientHeight + 1) return node;
        node = node.parentElement;
    }
    return null;
}

function onSheetTouchStart(event) {
    if (!composerOpen) return;
    const sheet = getComposerSheet();
    if (!sheet) return;
    const target = event.target;
    if (!(target instanceof Element) || !sheet.contains(target)) return;
    const touch = event.touches[0];
    if (!touch) return;
    const onGrab = Boolean(target.closest('.modern-sheet-grab'));
    const rect = sheet.getBoundingClientRect();
    if (!onGrab && touch.clientY - rect.top > SHEET_TOP_BAND) return;
    // 中身を下から読んでいる途中の指は、閉じる操作に使わない。
    const scroller = findScroller(target, sheet);
    if (!onGrab && scroller && scroller.scrollTop > 0) return;
    sheetGesture = { y: touch.clientY, dy: 0, locked: false, sheet };
}

function onSheetTouchMove(event) {
    if (!sheetGesture) return;
    const touch = event.touches[0];
    if (!touch) return;
    const dy = touch.clientY - sheetGesture.y;
    if (!sheetGesture.locked) {
        if (Math.abs(dy) < 8) return;
        if (dy < 0) {
            sheetGesture = null;
            return;
        }
        sheetGesture.locked = true;
    }
    if (event.cancelable) event.preventDefault();
    sheetGesture.dy = dy;
    sheetGesture.sheet.style.transition = 'none';
    sheetGesture.sheet.style.transform = `translateY(${Math.max(0, dy).toFixed(1)}px)`;
}

function endSheetGesture() {
    if (!sheetGesture) return;
    const { dy, sheet } = sheetGesture;
    sheetGesture = null;
    sheet.style.transition = 'transform 0.24s cubic-bezier(0.2, 0.9, 0.2, 1)';
    sheet.style.transform = '';
    window.setTimeout(() => {
        if (sheet.isConnected) sheet.style.transition = '';
    }, 260);
    if (dy >= CLOSE_DISTANCE) void closeComposerFromSheet();
}

function onSidebarTouchStart(event) {
    if (!document.body.classList.contains('mobile-sidebar-open')) return;
    const overlay = getSidebarOverlay();
    if (!overlay) return;
    const target = event.target;
    if (!(target instanceof Element) || !overlay.contains(target)) return;
    const touch = event.touches[0];
    if (!touch) return;
    const scroller = findScroller(target, overlay);
    if (scroller && scroller.scrollTop > 0) return;
    sidebarGesture = { y: touch.clientY, dy: 0, locked: false };
}

function onSidebarTouchMove(event) {
    if (!sidebarGesture) return;
    const touch = event.touches[0];
    if (!touch) return;
    const dy = touch.clientY - sidebarGesture.y;
    if (!sidebarGesture.locked) {
        if (Math.abs(dy) < 8) return;
        if (dy < 0) {
            sidebarGesture = null;
            return;
        }
        sidebarGesture.locked = true;
    }
    if (event.cancelable) event.preventDefault();
    sidebarGesture.dy = dy;
}

function endSidebarGesture() {
    if (!sidebarGesture) return;
    const { dy } = sidebarGesture;
    sidebarGesture = null;
    if (dy >= CLOSE_DISTANCE) void hooks.closeSidebar();
}

// ---------------------------------------------------------------------------
// 登録
// ---------------------------------------------------------------------------

export function setupDockGestures(overrides = {}) {
    hooks = { ...defaultHooks(), ...overrides };
    if (bound) {
        ensureGrabHandle();
        return;
    }
    if (!ensureGrabHandle()) {
        // シェルの描画がまだのときは、次のフレームでやり直す。
        window.requestAnimationFrame(() => setupDockGestures(overrides));
        return;
    }
    bound = true;
    // ドックの上の指は、上スワイプだけで使う。ページへは渡さない。
    nav.addEventListener('touchstart', onDockTouchStart, { passive: true });
    nav.addEventListener('touchmove', onDockTouchMove, { passive: false });
    nav.addEventListener('touchend', endDockGesture);
    nav.addEventListener('touchcancel', endDockGesture);
    nav.addEventListener('click', onDockClickCapture, true);

    document.addEventListener('touchstart', onSheetTouchStart, { passive: true });
    document.addEventListener('touchmove', onSheetTouchMove, { passive: false });
    document.addEventListener('touchend', endSheetGesture);
    document.addEventListener('touchcancel', endSheetGesture);

    document.addEventListener('touchstart', onSidebarTouchStart, { passive: true });
    document.addEventListener('touchmove', onSidebarTouchMove, { passive: false });
    document.addEventListener('touchend', endSidebarGesture);
    document.addEventListener('touchcancel', endSidebarGesture);

    window.matchMedia(MOBILE_QUERY).addEventListener('change', () => {
        // 幅をまたいだら、引いたままの状態を戻す。
        endDockGesture();
        endSheetGesture();
        endSidebarGesture();
        nav?.style.setProperty('--dock-drag', '0px');
    });
}
