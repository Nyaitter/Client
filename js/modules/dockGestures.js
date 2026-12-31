// モバイルの下部メニュー（ドック）のジェスチャ。
//   左スワイプ: 診断ファイルを保存
//   上スワイプ: ドックがその場で縦に広がり、ポストエディタになる
//   下スワイプ・右スワイプ: サイドメニューを開く
//   エディタの操作中でない面から上スワイプ: フルエディタへ展開
//   エディタが開いている間の下スワイプ: ドックへ戻す
// ドックの上では、ページのスクロールも引っ張り更新も起こさない。
// 指の動きは touchmove で受け、キャンセルできる形で登録する。

import { beginDockGlassMorph, finishDockGlassMorph } from './modernGlass.js';

const MOBILE_QUERY = '(max-width: 544px)';
// これ以上引いたら動作を決める距離（px）。
const SWIPE_DISTANCE = 34;
// 開いているエディタを下へ引いて閉じる距離。
const CLOSE_DISTANCE = 84;
const EXPAND_DISTANCE = 64;
// エディタの上端からこの距離で始まった指だけ、下スワイプで閉じる。
const SHEET_TOP_BAND = 56;

let hooks = null;
let nav = null;
let bound = false;
let gesture = null;
let suppressClickUntil = 0;
let composerOpen = false;
let sheetGesture = null;
let sheetRestoreTimer = null;
let sidebarGesture = null;

const prefersReducedMotion = () =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function isMobile() {
    return window.matchMedia(MOBILE_QUERY).matches;
}

function isEnabled() {
    return isMobile();
}

// ピルを長押しで掴んで引っ張っている間は、ドックのスワイプを始めない。
function isPillHolding() {
    return Boolean(nav?.querySelector('#nav-menu-top.nav-pill-holding'));
}

// アプリ側の関数は必要になったときだけ読み込む。ハーネスからは
// 差し替えを渡して、同じ動きを単体で確かめられるようにする。
const defaultHooks = () => ({
    // 投稿フォームの部品は posts.js が読み込まれると登録される。
    // postModal.js を直接呼ぶと、起動直後の初回だけで中身が空になる。
    openComposer: (options) => import('./posts.js').then((module) => module.openDockComposer(options)),
    closeComposer: () => import('./posts.js').then((module) => module.closeDockComposer()),
    expandComposer: () => import('./posts.js').then((module) => module.expandDockComposer()),
    openDebug: () => window.dispatchEvent(new Event('nyaitter:request-debug')),
    openSidebar: () => import('./sidebarMobile.js').then((module) => module.openMobileSidebar()),
    closeSidebar: () => import('./sidebarMobile.js').then((module) => module.closeMobileSidebar()),
});

function getSidebarOverlay() {
    return document.getElementById('mobile-sidebar-overlay');
}

function resolveNav() {
    nav = document.getElementById('left-nav');
    return Boolean(nav);
}

// ---------------------------------------------------------------------------
// ドックのジェスチャ（上スワイプでエディタ、下・右スワイプでサイドメニュー）
// ---------------------------------------------------------------------------

function onDockTouchStart(event) {
    if (gesture) cancelDockGesture();
    if (!isMobile() || !nav || event.touches.length !== 1) return;
    if (event.target.closest?.('.nav-item-post, .modern-dock-composer')) return;
    if (composerOpen) return;
    if (document.body.classList.contains('mobile-sidebar-open')) return;
    if (isPillHolding()) return;
    const touch = event.touches[0];
    gesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY, dx: 0, dy: 0, axis: null, locked: false };
}

function onDockTouchMove(event) {
    if (!gesture) return;
    const touch = event.touches[0];
    if (isPillHolding() || event.touches.length !== 1 || touch.identifier !== gesture.id) {
        cancelDockGesture();
        return;
    }
    const dx = touch.clientX - gesture.x;
    const dy = touch.clientY - gesture.y;
    gesture.dx = dx;
    gesture.dy = dy;
    if (!gesture.locked) {
        if (Math.hypot(dx, dy) < 8) return;
        gesture.locked = true;
        gesture.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
        document.documentElement.classList.add('modern-dock-dragging');
    }
    // 背後のページは動かさない。スクロールも引っ張り更新もここで止める。
    if (event.cancelable) event.preventDefault();
    if (gesture.axis === 'y') {
        // 上へ引くとドックが指に付いて持ち上がり、下へ引くと少し沈む。
        const pull = dy < 0 ? Math.max(-22, dy * 0.4) : Math.min(16, dy * 0.25);
        nav?.style.setProperty('--dock-drag', `${pull.toFixed(1)}px`);
    }
}

function cancelDockGesture() {
    gesture = null;
    document.documentElement.classList.remove('modern-dock-dragging');
    nav?.style.removeProperty('--dock-drag');
}

function endDockGesture(event) {
    if (!gesture) return;
    const { dx, dy, axis, locked, id } = gesture;
    // 上スワイプでエディタを開くときは、持ち上がった位置を残したまま
    // 開き始め、広がる動きの中で元の高さへ戻す。
    const opensComposer = locked && !event.touches.length && event.changedTouches[0]?.identifier === id
        && !isPillHolding() && isEnabled() && axis !== 'x' && dy <= -SWIPE_DISTANCE;
    if (opensComposer) {
        gesture = null;
        document.documentElement.classList.remove('modern-dock-dragging');
    } else {
        cancelDockGesture();
    }
    if (!locked || event.touches.length || event.changedTouches[0]?.identifier !== id || isPillHolding()) return;
    // スワイプのあとに続くタップで、項目を開かない。
    suppressClickUntil = performance.now() + 400;
    if (axis === 'x' && dx <= -SWIPE_DISTANCE && -dx > Math.abs(dy) * 1.2) {
        if (event.cancelable) event.preventDefault();
        void hooks.openDebug?.();
        return;
    }
    if (!isEnabled()) return;
    if (axis === 'x') {
        if (dx >= SWIPE_DISTANCE) void hooks.openSidebar?.();
        return;
    }
    if (dy <= -SWIPE_DISTANCE) {
        void openComposerFromDock();
    } else if (dy >= SWIPE_DISTANCE) {
        void hooks.openSidebar?.();
    }
}

function onDockClickCapture(event) {
    if (performance.now() > suppressClickUntil) return;
    // スワイプは元のナビ項目から始まる。展開した投稿欄への次のタップは通す。
    if (event.target.closest?.('.modern-dock-composer')) return;
    event.preventDefault();
    event.stopPropagation();
}

// ---------------------------------------------------------------------------
// ドックをその場で広げて投稿エディタにする / ドックへ戻す
// ---------------------------------------------------------------------------

let dockMorphAnimations = [];
let dockTransitionToken = 0;
// 閉じたドックの高さ。開く前に測っておき、戻すときの終点にする。
let dockRestHeight = 0;

const MORPH_EASING = 'cubic-bezier(0.16, 0.9, 0.2, 1)';

function cancelDockHeightAnimation() {
    for (const animation of dockMorphAnimations) {
        try {
            animation.cancel();
        } catch (_) {}
    }
    dockMorphAnimations = [];
    if (nav) {
        nav.style.clipPath = '';
        nav.style.height = '';
        nav.style.borderRadius = '';
        nav.style.backgroundColor = '';
        nav.style.removeProperty('--dock-items-from');
        nav.querySelector(':scope > .modern-dock-composer')?.style.removeProperty('--dock-composer-from');
    }
}

function currentComposerOpacity() {
    const host = nav?.querySelector(':scope > .modern-dock-composer');
    return host ? Number(getComputedStyle(host).opacity) : 1;
}

function currentItemsOpacity() {
    const item = dockItems().find((child) => getComputedStyle(child).display !== 'none');
    return item ? Number(getComputedStyle(item).opacity) : 0;
}

function dockItems() {
    return nav ? [...nav.children].filter((child) => !child.classList.contains('modern-dock-composer')) : [];
}

function readRadiusPx(element) {
    const value = parseFloat(getComputedStyle(element).borderTopLeftRadius);
    return Number.isFinite(value) ? value : 0;
}

// 途中で止めた開閉から続けられるよう、いま見えている高さと角丸を読む。
function readVisibleShape() {
    const rect = nav.getBoundingClientRect();
    return { height: rect.height, radius: readRadiusPx(nav), background: getComputedStyle(nav).backgroundColor };
}

// ドックとエディタの間を、高さ・角丸を一緒に動かす。
// 高さは下端を固定したまま変え、角丸は高さの半分（ピル）と
// エディタの角丸の間を行き来する。中身の濃さは CSS のアニメーションが受け持つ。
function animateDockMorph({
    fromHeight,
    toHeight,
    fromRadius,
    toRadius,
    fromBackground,
    toBackground,
    duration,
    fromShiftPx = 0,
}) {
    if (!nav || typeof nav.animate !== 'function' || prefersReducedMotion()) {
        return Promise.resolve();
    }
    const animations = [];
    nav.style.height = `${fromHeight}px`;
    nav.style.borderRadius = `${fromRadius}px`;
    nav.style.backgroundColor = fromBackground;
    const fromShift = fromShiftPx;
    try {
        animations.push(nav.animate(
            [
                { height: `${fromHeight}px`, borderRadius: `${fromRadius}px`, backgroundColor: fromBackground, transform: `translateY(${fromShift}px)` },
                { height: `${toHeight}px`, borderRadius: `${toRadius}px`, backgroundColor: toBackground, transform: 'translateY(0px)' },
            ],
            { duration, easing: MORPH_EASING, fill: 'forwards' },
        ));
    } catch (_) {
        return Promise.resolve();
    }
    dockMorphAnimations = animations;
    return Promise.all(animations.map((animation) => animation.finished.catch(() => {}))).then(() => {
        if (dockMorphAnimations === animations) {
            // 終点の見た目を、後片付けまでの間そのまま保つ。
            nav.style.height = `${toHeight}px`;
            nav.style.borderRadius = `${toRadius}px`;
            nav.style.backgroundColor = toBackground;
        }
    });
}

function clearDockMorphStyles() {
    for (const animation of dockMorphAnimations) {
        try {
            animation.cancel();
        } catch (_) {}
    }
    dockMorphAnimations = [];
    if (!nav) return;
    nav.style.height = '';
    nav.style.borderRadius = '';
    nav.style.backgroundColor = '';
    nav.style.clipPath = '';
    nav.style.removeProperty('--dock-items-from');
    nav.querySelector(':scope > .modern-dock-composer')?.style.removeProperty('--dock-composer-from');
}

async function openComposerFromDock() {
    if (composerOpen || !nav) return;
    const root = document.documentElement;
    const resuming = root.classList.contains('modern-dock-composer-animating');
    const visible = readVisibleShape();
    if (!resuming && !root.classList.contains('modern-dock-composer-open')) {
        dockRestHeight = nav.getBoundingClientRect().height;
    }
    const fromHeight = visible.height;
    const fromShiftPx = parseFloat(getComputedStyle(nav).transform.split(',')[5]) || 0;
    const pillRadius = (dockRestHeight || fromHeight) / 2;
    const fromRadius = resuming ? visible.radius : pillRadius;
    composerOpen = true;
    // 前回の閉じる途中の状態が残っていたら戻す。
    root.classList.remove('modern-dock-composer-closing', 'modern-dock-composer-restoring');
    try {
        await hooks.openComposer({
            requestClose: () => {
                void closeComposerFromDock();
            },
        });
    } catch (_) {
        composerOpen = false;
        return;
    }
    if (!composerOpen) {
        try {
            await hooks.closeComposer();
        } catch (_) {}
        return;
    }
    const token = ++dockTransitionToken;
    cancelDockHeightAnimation();
    nav.style.removeProperty('--dock-drag');
    nav.querySelector(':scope > .modern-dock-composer')
        ?.style.setProperty('--dock-composer-from', String(resuming ? currentComposerOpacity() : 0));
    nav.style.setProperty('--dock-items-from', String(resuming ? currentItemsOpacity() : 1));
    beginDockGlassMorph(nav, dockRestHeight || fromHeight);
    root.classList.add('modern-dock-composer-animating');
    root.classList.add('modern-dock-composer-open');
    nav.style.height = '';
    nav.style.borderRadius = '';
    const toHeight = nav.offsetHeight;
    const toRadius = readRadiusPx(nav);
    const toBackground = getComputedStyle(nav).backgroundColor;
    await animateDockMorph({
        fromHeight,
        toHeight,
        fromRadius,
        toRadius,
        fromBackground: visible.background,
        toBackground,
        fromShiftPx,
        duration: 300,
    });
    if (token !== dockTransitionToken) return;
    clearDockMorphStyles();
    root.classList.remove('modern-dock-composer-animating');
    finishDockGlassMorph(nav, true);
}

async function closeComposerFromDock() {
    if (!composerOpen) return;
    composerOpen = false;
    const root = document.documentElement;
    const token = ++dockTransitionToken;
    const visible = readVisibleShape();
    cancelDockHeightAnimation();
    // 縮み始める前に入力欄からフォーカスを外す。閉じる途中でキーボードが
    // 出たままになったり、縮んだあとにまた出たりしないようにする。
    document.dispatchEvent(new CustomEvent('nyaitter:dock-composer-closing'));
    root.classList.add('modern-dock-composer-closing');
    if (!nav) {
        root.classList.remove('modern-dock-composer-animating', 'modern-dock-composer-open');
        try {
            await hooks.closeComposer();
        } catch (_) {}
        root.classList.remove('modern-dock-composer-closing');
        return;
    }
    // 縮みきるまではエディタを出したまま、薄くしながら縮める。
    // 閉じたときの高さは、開く前に測ったドックの高さを使う。
    const collapsed = dockRestHeight || 0;
    const fromHeight = visible.height;
    const fromRadius = visible.radius;
    const host = nav.querySelector(':scope > .modern-dock-composer');
    const composerFrom = host ? Number(getComputedStyle(host).opacity) : 1;
    const itemsFrom = currentItemsOpacity();
    host?.style.setProperty('--dock-composer-from', String(composerFrom));
    nav.style.setProperty('--dock-items-from', String(itemsFrom));
    beginDockGlassMorph(nav, collapsed || fromHeight);
    root.classList.add('modern-dock-composer-open');
    root.classList.add('modern-dock-composer-animating');
    const toBackground = getComputedStyle(nav).backgroundColor;
    if (collapsed > 0 && Math.abs(fromHeight - collapsed) > 0.5) {
        await animateDockMorph({
            fromHeight,
            toHeight: collapsed,
            fromRadius,
            toRadius: collapsed / 2,
            fromBackground: visible.background,
            toBackground,
            duration: 280,
        });
        if (token !== dockTransitionToken) return;
    }
    if (token !== dockTransitionToken || composerOpen) return;
    // 縮みきった形のまま、ドックの項目を出した状態へ切り替える。
    nav.style.height = `${collapsed || fromHeight}px`;
    root.classList.remove('modern-dock-composer-animating', 'modern-dock-composer-open');
    clearDockMorphStyles();
    finishDockGlassMorph(nav);
    try {
        await hooks.closeComposer();
    } catch (_) {}
    if (token === dockTransitionToken && !composerOpen) root.classList.remove('modern-dock-composer-closing');
}

// ---------------------------------------------------------------------------
// 開いているエディタを下へ引いて閉じる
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

function hasHorizontalScroller(target, root) {
    for (let node = target; node && node !== root; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (/(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1) return true;
    }
    return false;
}

function canPromoteSheet(target, host) {
    if (target.closest('button, a, input, select, label, audio, video, [role="menu"], [role="dialog"], .file-preview-container, .post-drafts-menu, #emoji-picker, .markdown-syntax-panel, .post-composer-options')) return false;
    if (findScroller(target, host) || hasHorizontalScroller(target, host)) return false;
    const editable = target.closest('textarea, [contenteditable="true"]');
    if (editable instanceof HTMLTextAreaElement && editable.selectionStart !== editable.selectionEnd) return false;
    const selection = window.getSelection();
    if (editable && selection && !selection.isCollapsed && editable.contains(selection.anchorNode)) return false;
    return true;
}

function onSheetTouchStart(event) {
    if (sheetGesture) endSheetGesture({ type: 'touchcancel' });
    if (!composerOpen || !nav || event.touches.length !== 1) return;
    const target = event.target;
    const host = target instanceof Element ? target.closest('.modern-dock-composer') : null;
    if (!host || !nav.contains(host) || isPillHolding()) return;
    const touch = event.touches[0];
    const onGrab = Boolean(target.closest('.modern-dock-composer-grab'));
    const expand = onGrab || canPromoteSheet(target, host);
    // The downward close gesture stays limited to the top band; never steal editing/scroll.
    const close = onGrab || (expand && !target.closest('textarea, [contenteditable="true"]')
        && touch.clientY - nav.getBoundingClientRect().top <= SHEET_TOP_BAND);
    if (!expand && !close) return;
    sheetGesture = { id: touch.identifier, y: touch.clientY, x: touch.clientX, dy: 0,
        start: performance.now(), action: null, expand, close };
}

function onSheetTouchMove(event) {
    if (!sheetGesture || !nav) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || touch?.identifier !== sheetGesture.id) {
        endSheetGesture({ type: 'touchcancel' });
        return;
    }
    const dy = touch.clientY - sheetGesture.y;
    const dx = touch.clientX - sheetGesture.x;
    if (!sheetGesture.action) {
        if (Math.hypot(dx, dy) < 8) return;
        const action = dy < 0 ? 'expand' : 'close';
        if (Math.abs(dx) * 1.2 >= Math.abs(dy) || !sheetGesture[action]
            || performance.now() - sheetGesture.start > 450) {
            sheetGesture = null;
            return;
        }
        sheetGesture.action = action;
        clearTimeout(sheetRestoreTimer);
    }
    if (event.cancelable) event.preventDefault();
    sheetGesture.dy = dy;
    nav.style.transition = 'none';
    const pull = sheetGesture.action === 'expand'
        ? Math.min(0, Math.max(-36, dy * 0.35)) : Math.max(0, dy);
    nav.style.transform = `translateY(${pull.toFixed(1)}px)`;
}

function endSheetGesture(event) {
    if (!sheetGesture) return;
    const { id, dy, action } = sheetGesture;
    sheetGesture = null;
    if (!nav || !action) return;
    const finished = event?.type !== 'touchcancel' && !event?.touches?.length
        && event?.changedTouches?.[0]?.identifier === id;
    suppressClickUntil = performance.now() + 400;
    if (finished && action === 'expand' && dy <= -EXPAND_DISTANCE) {
        void expandComposerFromDock();
        return;
    }
    restoreSheetPosition();
    if (finished && action === 'close' && dy >= CLOSE_DISTANCE) void closeComposerFromDock();
}

function restoreSheetPosition() {
    if (!nav) return;
    clearTimeout(sheetRestoreTimer);
    nav.style.transition = prefersReducedMotion() ? 'none' : 'transform 0.24s cubic-bezier(0.2, 0.9, 0.2, 1)';
    nav.style.transform = '';
    sheetRestoreTimer = window.setTimeout(() => {
        if (nav?.isConnected) nav.style.transition = '';
    }, prefersReducedMotion() ? 0 : 260);
}

async function expandComposerFromDock() {
    if (!composerOpen || !nav) return;
    try {
        if (!await hooks.expandComposer?.()) { restoreSheetPosition(); return; }
    } catch (error) {
        console.error(error);
        restoreSheetPosition();
        return;
    }
    composerOpen = false;
    ++dockTransitionToken;
    cancelDockHeightAnimation();
    clearDockMorphStyles();
    nav.style.transform = '';
    nav.style.transition = '';
    document.documentElement.classList.remove('modern-dock-composer-open',
        'modern-dock-composer-animating', 'modern-dock-composer-closing', 'modern-dock-composer-restoring');
    finishDockGlassMorph(nav);
}

// ---------------------------------------------------------------------------
// 開いたサイドメニューを下へ引いて閉じる
// ---------------------------------------------------------------------------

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
    if (dy >= CLOSE_DISTANCE) void hooks.closeSidebar?.();
}

// ---------------------------------------------------------------------------
// 登録
// ---------------------------------------------------------------------------

export function setupDockGestures(overrides = {}) {
    hooks = { ...defaultHooks(), ...overrides };
    if (bound) {
        resolveNav();
        return;
    }
    if (!resolveNav()) {
        // シェルの描画がまだのときは、次のフレームでやり直す。
        window.requestAnimationFrame(() => setupDockGestures(overrides));
        return;
    }
    bound = true;
    // ドックの上の指は、スワイプだけで使う。ページへは渡さない。
    nav.addEventListener('touchstart', onDockTouchStart, { passive: true });
    nav.addEventListener('touchmove', onDockTouchMove, { passive: false });
    nav.addEventListener('touchend', endDockGesture, { passive: false });
    nav.addEventListener('touchcancel', cancelDockGesture);
    nav.addEventListener('click', onDockClickCapture, true);
    nav.addEventListener('contextmenu', (event) => {
        if (isEnabled() && !event.target.closest?.('textarea,input,[contenteditable=true]')) event.preventDefault();
    });

    document.addEventListener('touchstart', onSheetTouchStart, { passive: true });
    document.addEventListener('touchmove', onSheetTouchMove, { passive: false });
    document.addEventListener('touchend', endSheetGesture);
    document.addEventListener('touchcancel', endSheetGesture);

    document.addEventListener('touchstart', onSidebarTouchStart, { passive: true });
    document.addEventListener('touchmove', onSidebarTouchMove, { passive: false });
    document.addEventListener('touchend', endSidebarGesture);
    document.addEventListener('touchcancel', endSidebarGesture);

    document.addEventListener('nyaitter:close-dock-composer', () => {
        void closeComposerFromDock();
    });
    window.addEventListener('hashchange', () => {
        if (composerOpen) void closeComposerFromDock();
    });

    window.matchMedia(MOBILE_QUERY).addEventListener('change', () => {
        // 幅をまたいだら、引いたままの状態を戻す。
        cancelDockGesture();
        endSheetGesture({ type: 'touchcancel' });
        endSidebarGesture();
        nav?.style.setProperty('--dock-drag', '0px');
        if (composerOpen) void closeComposerFromDock();
    });
}
