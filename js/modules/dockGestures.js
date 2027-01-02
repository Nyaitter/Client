import { watchTransientInput } from '../utils/transientInput.js';
// モバイルの下部メニュー（ドック）のジェスチャ。
//   左スワイプ: 診断ファイルを保存
//   上スワイプ: ドックがその場で縦に広がり、ポストエディタになる
//   下スワイプ・右スワイプ: サイドメニューを開く
//   エディタの操作中でない面から上スワイプ: フルエディタへ展開
//   エディタが開いている間の下スワイプ: ドックへ戻す
// ドックの上では、ページのスクロールも引っ張り更新も起こさない。
// 指の動きは touchmove で受け、キャンセルできる形で登録する。

import { beginDockGlassMorph, finishDockGlassMorph } from './modernGlass.js';
import { openMobileSidebar, closeMobileSidebar } from './mobileSidebarLoader.js';
import { bindDockGestureInput, isDockPillHolding, suppressDockClick } from './dockGestureInput.js';
import { openDockComposer } from './posts.js';
import { detachDockKeyboardInset } from './dockKeyboard.js';
import { prepareDockComposerSurface } from './dockComposerSurface.js';
import { updatePullToRefreshAvailability } from './theme.js';

const MOBILE_QUERY = '(max-width: 544px)';
// 開いているエディタを下へ引いて閉じる距離。
const CLOSE_DISTANCE = 84;
const EXPAND_DISTANCE = 64;

let hooks = null;
let nav = null;
let bound = false;
let composerOpen = false;
let sheetGesture = null;
let unwatchSheet = null;
let sheetRestoreTimer = null;
let suppressSheetClick = false;
let sidebarGesture = null;
let unwatchSidebar = null;

const prefersReducedMotion = () =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// アプリ側の関数は必要になったときだけ読み込む。ハーネスからは
// 差し替えを渡して、同じ動きを単体で確かめられるようにする。
const defaultHooks = () => ({
    // 投稿フォームの部品は posts.js が読み込まれると登録される。
    // postModal.js を直接呼ぶと、起動直後の初回だけで中身が空になる。
    openComposer: (options) => {
        const surface = prepareDockComposerSurface(options);
        if (!surface) throw new Error('Unable to open composer');
        const ready = Promise.resolve(openDockComposer({ ...options, surface }));
        return { surface, ready };
    },
    closeComposer: (isCurrent = () => true) => import('./posts.js').then((module) => {
        if (isCurrent()) return module.closeDockComposer();
    }),
    expandComposer: () => import('./posts.js').then((module) => module.expandDockComposer()),
    openDebug: () => window.dispatchEvent(new Event('nyaitter:request-debug')),
    openSidebar: () => openMobileSidebar(),
    closeSidebar: () => closeMobileSidebar(),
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

export function dispatchDockGestureAction(action) {
    if (!nav || composerOpen) return;
    if (action === 'composer') void openComposerFromDock();
    else if (action === 'sidebar') void hooks.openSidebar?.();
    else if (action === 'debug') void hooks.openDebug?.();
}

function onDockClickCapture(event) {
    if (suppressSheetClick && event.detail !== 0 && event.target.closest?.('.modern-dock-composer')) {
        suppressSheetClick = false;
        event.preventDefault();
        event.stopPropagation();
    }
}

// ---------------------------------------------------------------------------
// ドックをその場で広げて投稿エディタにする / ドックへ戻す
// ---------------------------------------------------------------------------

let dockMorphAnimations = [];
let dockTransitionToken = 0;
// 閉じたドックの高さ。開く前に測っておき、戻すときの終点にする。
let dockRestHeight = 0;

const MORPH_EASING = 'cubic-bezier(0.24, 0.72, 0.32, 1)';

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
        nav.style.removeProperty('--dock-morph-duration');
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
    const style = getComputedStyle(nav);
    return { height: rect.height, radius: readRadiusPx(nav), background: style.backgroundColor,
        composer: currentComposerOpacity(), items: currentItemsOpacity(),
        shift: style.transform === 'none' ? 0 : new DOMMatrixReadOnly(style.transform).m42 };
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
    nav.style.transition = 'none';
    nav.style.transform = 'translateY(0px)';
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
    return Promise.all(animations.map((animation) => animation.finished.catch(() => {}))).then(async () => {
        if (dockMorphAnimations !== animations) return;
        nav.style.height = `${toHeight}px`;
        nav.style.borderRadius = `${toRadius}px`;
        nav.style.backgroundColor = toBackground;
        // Paint the exact endpoint once before removing the animated layout;
        // a reversing gesture can still cancel it during that frame.
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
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
    nav.style.transform = '';
    nav.style.transition = '';
    nav.style.removeProperty('--dock-items-from');
    nav.style.removeProperty('--dock-morph-duration');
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
        const opened = hooks.openComposer({
            reveal: () => {
                root.classList.add('modern-dock-composer-open');
                updatePullToRefreshAvailability();
            },
            requestClose: () => {
                void closeComposerFromDock();
            },
        });
        if (opened?.surface) {
            // The actual input already exists and is focused synchronously;
            // finish the visual opening without waiting for optional tools.
            void opened.ready.catch(() => {
                if (opened.surface.host.isConnected && composerOpen) void closeComposerFromDock();
            });
        } else {
            await opened;
        }
    } catch (_) {
        composerOpen = false;
        detachDockKeyboardInset();
        root.classList.remove('modern-dock-composer-open');
        updatePullToRefreshAvailability();
        return;
    }
    if (!composerOpen) {
        try {
            await hooks.closeComposer(() => !composerOpen);
        } catch (_) {}
        return;
    }
    const token = ++dockTransitionToken;
    cancelDockHeightAnimation();
    nav.style.removeProperty('--dock-drag');
    nav.querySelector(':scope > .modern-dock-composer')
        ?.style.setProperty('--dock-composer-from', String(resuming ? visible.composer : 0));
    nav.style.setProperty('--dock-items-from', String(resuming ? visible.items : 1));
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
    clearTimeout(sheetRestoreTimer);
    cancelDockHeightAnimation();
    nav.style.transition = '';
    nav.style.transform = '';
    root.classList.remove('modern-dock-composer-tracking');
    // 縮み始める前に入力欄からフォーカスを外す。閉じる途中でキーボードが
    // 出たままになったり、縮んだあとにまた出たりしないようにする。
    const pendingHost = nav?.querySelector(':scope > .modern-dock-composer');
    if (pendingHost) {
        if (pendingHost.contains(document.activeElement)) document.activeElement.blur();
        pendingHost.inert = true;
    }
    document.dispatchEvent(new CustomEvent('nyaitter:dock-composer-closing'));
    root.classList.add('modern-dock-composer-closing');
    if (!nav) {
        detachDockKeyboardInset();
        root.classList.remove('modern-dock-composer-animating', 'modern-dock-composer-open');
        try {
            await hooks.closeComposer(() => !composerOpen);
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
    host?.style.setProperty('--dock-composer-from', String(visible.composer));
    nav.style.setProperty('--dock-items-from', String(visible.items));
    beginDockGlassMorph(nav, collapsed || fromHeight);
    root.classList.add('modern-dock-composer-open');
    root.classList.add('modern-dock-composer-animating');
    const toBackground = getComputedStyle(nav).backgroundColor;
    const remaining = Math.max(0, (fromHeight - collapsed) / Math.max(1, (sheetExpandedPose?.height ?? fromHeight) - collapsed));
    const duration = Math.max(80, 280 * Math.min(1, remaining));
    nav.style.setProperty('--dock-morph-duration', duration + 'ms');
    if (collapsed > 0 && (Math.abs(fromHeight - collapsed) > 0.5 || Math.abs(visible.shift) > 0.5)) {
        await animateDockMorph({
            fromHeight,
            toHeight: collapsed,
            fromRadius,
            toRadius: collapsed / 2,
            fromBackground: visible.background,
            toBackground,
            fromShiftPx: visible.shift,
            duration,
        });
        if (token !== dockTransitionToken) return;
    }
    if (token !== dockTransitionToken || composerOpen) return;
    // 縮みきった形のまま、ドックの項目を出した状態へ切り替える。
    nav.style.height = `${collapsed || fromHeight}px`;
    root.classList.remove('modern-dock-composer-animating', 'modern-dock-composer-open', 'modern-dock-composer-tracking');
    sheetExpandedPose = null;
    clearDockMorphStyles();
    finishDockGlassMorph(nav);
    try {
        await hooks.closeComposer(() => !composerOpen);
    } catch (_) {}
    if (token !== dockTransitionToken || composerOpen) return;
    detachDockKeyboardInset();
    if (pendingHost?.inert) pendingHost.remove();
    if (token === dockTransitionToken && !composerOpen) {
        root.classList.remove('modern-dock-composer-closing');
        updatePullToRefreshAvailability();
    }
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

const SHEET_CONTROL = 'button, a, input, select, label, audio, video, [role="menu"], [role="dialog"], .file-preview-container, .post-drafts-menu, #emoji-picker, .markdown-syntax-panel, .post-composer-options';

function sheetHasTextSelection(target) {
    const editable = target.closest('textarea, [contenteditable="true"]');
    if (!editable) return false;
    if (editable instanceof HTMLTextAreaElement) return editable.selectionStart !== editable.selectionEnd;
    const selection = window.getSelection();
    return Boolean(selection && !selection.isCollapsed && editable.contains(selection.anchorNode));
}

let sheetExpandedPose = null;

function onSheetTouchStart(event) {
    if (sheetGesture) endSheetGesture({ type: 'touchcancel' });
    suppressSheetClick = false;
    if (!composerOpen || !nav || event.touches.length !== 1) return;
    const target = event.target;
    // The padding of the sheet itself is a legitimate drag surface as well.
    if (!(target instanceof Element) || !nav.contains(target) || isDockPillHolding(nav)) return;
    const host = nav.querySelector(':scope > .modern-dock-composer');
    if (!host || (target !== nav && !host.contains(target))) return;
    if (target.closest(SHEET_CONTROL) || sheetHasTextSelection(target)) return;
    const scroller = target === nav ? null : findScroller(target, host);
    const touch = event.touches[0];
    const onGrab = Boolean(target.closest('.modern-dock-composer-grab'));
    const editable = target.closest('textarea, [contenteditable="true"]');
    // A long press in an already active, nonempty input may be native text
    // selection. A hold on the grab or an inactive/empty surface is not.
    const textHold = Boolean(editable && document.activeElement === editable
        && (editable.value ?? editable.textContent)?.trim());
    sheetGesture = { id: touch.identifier, y: touch.clientY, x: touch.clientX, dy: 0,
        start: performance.now(), target, action: null, textHold,
        expand: onGrab || !scroller || scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1,
        close: onGrab || !scroller || scroller.scrollTop <= 1 };
    unwatchSheet = watchTransientInput(() => endSheetGesture({ type: 'touchcancel', immediate: true }));
}

function setSheetTrackingPose(pose) {
    nav.style.height = pose.height + 'px';
    nav.style.transform = `translateY(${pose.shift || 0}px)`;
    nav.style.borderRadius = pose.radius + 'px';
    nav.style.backgroundColor = pose.background;
    nav.style.setProperty('--dock-items-from', String(pose.items));
    nav.querySelector(':scope > .modern-dock-composer')?.style.setProperty('--dock-composer-from', String(pose.composer));
}

function beginSheetTracking(gesture) {
    const root = document.documentElement;
    const from = readVisibleShape();
    ++dockTransitionToken;
    cancelDockHeightAnimation();
    root.classList.remove('modern-dock-composer-animating', 'modern-dock-composer-tracking');
    nav.style.transition = 'none';
    nav.style.transform = '';
    // Measure the stable open layout rather than using the height of an
    // interrupted animation as the destination of a cancellation.
    const expanded = readVisibleShape();
    nav.style.backgroundColor = 'var(--nui-glass)';
    const collapsedBackground = getComputedStyle(nav).backgroundColor;
    nav.style.backgroundColor = '';
    gesture.from = from;
    const collapsed = Math.min(dockRestHeight || from.height, expanded.height);
    sheetExpandedPose = { ...expanded, collapsed, collapsedBackground };
    root.classList.add('modern-dock-composer-animating', 'modern-dock-composer-tracking');
    beginDockGlassMorph(nav, collapsed);
    setSheetTrackingPose(from);
}

function interpolatePose(from, to, progress) {
    const blend = (a,b) => a + (b-a)*progress;
    return {
        height: blend(from.height,to.height), radius: blend(from.radius,to.radius),
        shift: blend(from.shift || 0,to.shift || 0),
        composer: blend(from.composer,to.composer), items: blend(from.items,to.items),
        background: `color-mix(in srgb, ${from.background} ${(1-progress)*100}%, ${to.background})`,
    };
}

function trackSheetClose(gesture) {
    const from = gesture.from;
    const expanded = sheetExpandedPose;
    const collapsed = {height:expanded.collapsed,radius:expanded.collapsed/2,
        composer:0,items:1,shift:0,background:expanded.collapsedBackground};
    const to = gesture.dy >= 0 ? collapsed : expanded;
    const span = Math.abs(from.height-to.height);
    const progress = span > 0 ? Math.min(1, Math.abs(gesture.dy)/span) : 1;
    setSheetTrackingPose(interpolatePose(from,to,progress));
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
            || sheetHasTextSelection(sheetGesture.target)
            || (sheetGesture.textHold && performance.now() - sheetGesture.start > 450)) {
            endSheetGesture({ type: 'touchcancel' });
            return;
        }
        sheetGesture.action = action;
        clearTimeout(sheetRestoreTimer);
        if (action === 'close' && !prefersReducedMotion()) beginSheetTracking(sheetGesture);
    }
    if (event.cancelable) event.preventDefault();
    sheetGesture.dy = dy;
    if (sheetGesture.action === 'close') {
        if (sheetGesture.from) trackSheetClose(sheetGesture);
        return;
    }
    if (!prefersReducedMotion()) {
        nav.style.transition = 'none';
        nav.style.transform = `translateY(${Math.min(0, Math.max(-36, dy * 0.35)).toFixed(1)}px)`;
    }
}

function endSheetGesture(event) {
    const drag = sheetGesture;
    if (!drag) return;
    sheetGesture = null;
    unwatchSheet?.();
    unwatchSheet = null;
    if (!nav || !drag.action) return;
    const finished = event?.type !== 'touchcancel' && !event?.touches?.length
        && event?.changedTouches?.[0]?.identifier === drag.id;
    suppressDockClick();
    suppressSheetClick = true;
    if (event?.immediate) {
        clearTimeout(sheetRestoreTimer);
        if (drag.from && composerOpen) {
            ++dockTransitionToken;
            sheetExpandedPose = null;
            clearDockMorphStyles();
            document.documentElement.classList.remove('modern-dock-composer-animating', 'modern-dock-composer-tracking');
            finishDockGlassMorph(nav, true);
        } else {
            nav.style.transform = '';
            nav.style.transition = '';
        }
        return;
    }
    if (finished && drag.action === 'expand' && drag.dy <= -EXPAND_DISTANCE) {
        void expandComposerFromDock();
        return;
    }
    if (drag.action === 'close') {
        const span = sheetExpandedPose ? sheetExpandedPose.height - sheetExpandedPose.collapsed : CLOSE_DISTANCE;
        const threshold = Math.min(CLOSE_DISTANCE, Math.max(44, span * .55));
        if (finished && drag.dy >= threshold) {
            void closeComposerFromDock();
        } else if (drag.from) {
            void restoreTrackedSheet();
        }
        return;
    }
    restoreSheetPosition();
}

async function restoreTrackedSheet() {
    if (!composerOpen || !sheetExpandedPose || !nav) return;
    const root = document.documentElement;
    const visible = readVisibleShape();
    const expanded = sheetExpandedPose;
    const token = ++dockTransitionToken;
    cancelDockHeightAnimation();
    root.classList.remove('modern-dock-composer-tracking');
    const duration = Math.max(80, 240 * Math.min(1, Math.abs(visible.height-expanded.height) / Math.max(1, expanded.height-expanded.collapsed)));
    nav.style.setProperty('--dock-morph-duration', duration + 'ms');
    nav.style.setProperty('--dock-items-from', String(visible.items));
    nav.querySelector(':scope > .modern-dock-composer')?.style.setProperty('--dock-composer-from', String(visible.composer));
    await animateDockMorph({fromHeight:visible.height,toHeight:expanded.height,fromRadius:visible.radius,toRadius:expanded.radius,
        fromBackground:visible.background,toBackground:expanded.background,fromShiftPx:visible.shift,duration});
    if (token !== dockTransitionToken) return;
    sheetExpandedPose = null;
    clearDockMorphStyles();
    root.classList.remove('modern-dock-composer-animating');
    finishDockGlassMorph(nav,true);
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
        'modern-dock-composer-animating', 'modern-dock-composer-closing', 'modern-dock-composer-restoring','modern-dock-composer-tracking');
    sheetExpandedPose = null;
    finishDockGlassMorph(nav);
    updatePullToRefreshAvailability();
}

// ---------------------------------------------------------------------------
// 開いたサイドメニューを下へ引いて閉じる
// ---------------------------------------------------------------------------

function onSidebarTouchStart(event) {
    endSidebarGesture({ type: 'touchcancel' });
    if (!document.body.classList.contains('mobile-sidebar-open') || event.touches.length !== 1) return;
    const overlay = getSidebarOverlay();
    if (!overlay) return;
    const target = event.target;
    if (!(target instanceof Element) || !overlay.contains(target)) return;
    const touch = event.touches[0];
    if (!touch) return;
    const scroller = findScroller(target, overlay);
    if (scroller && scroller.scrollTop > 0) return;
    sidebarGesture = { id: touch.identifier, y: touch.clientY, dy: 0, locked: false, overlay };
    unwatchSidebar = watchTransientInput(() => endSidebarGesture({ type: 'touchcancel' }));
}

function onSidebarTouchMove(event) {
    if (!sidebarGesture) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || touch?.identifier !== sidebarGesture.id
        || !sidebarGesture.overlay.isConnected || !document.body.classList.contains('mobile-sidebar-open')) {
        endSidebarGesture({ type: 'touchcancel' });
        return;
    }
    const dy = touch.clientY - sidebarGesture.y;
    if (!sidebarGesture.locked) {
        if (Math.abs(dy) < 8) return;
        if (dy < 0) {
            endSidebarGesture({ type: 'touchcancel' });
            return;
        }
        sidebarGesture.locked = true;
    }
    if (event.cancelable) event.preventDefault();
    sidebarGesture.dy = dy;
}

function endSidebarGesture(event) {
    const gesture = sidebarGesture;
    if (!gesture) return;
    sidebarGesture = null;
    unwatchSidebar?.();
    unwatchSidebar = null;
    const finished = event?.type === 'touchend' && !event.touches?.length
        && event.changedTouches?.[0]?.identifier === gesture.id
        && gesture.overlay.isConnected && document.body.classList.contains('mobile-sidebar-open');
    if (finished && gesture.dy >= CLOSE_DISTANCE) void hooks.closeSidebar?.();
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
    bindDockGestureInput();
    nav.addEventListener('pointerdown', () => { suppressSheetClick = false; }, { capture: true });
    nav.addEventListener('click', onDockClickCapture, true);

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
        endSheetGesture({ type: 'touchcancel' });
        endSidebarGesture({ type: 'touchcancel' });
        nav?.style.setProperty('--dock-drag', '0px');
        if (composerOpen) void closeComposerFromDock();
    });
}
