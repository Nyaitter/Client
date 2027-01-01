/**
 * Shared lifecycle manager for screens.
 *
 * Each navigation gets an AbortSignal and a cleanup bucket so controllers can
 * cancel requests and unsubscribe listeners consistently.
 */

import { interruptDetailHandoff, prepareDetailHandoff } from './modules/detailHandoff.js';

let activeScreenId = null;
let activeContext = null;

function createContext(screenId) {
    const controller = new AbortController();
    const cleanups = new Set();

    return {
        screenId,
        signal: controller.signal,
        addCleanup(cleanup) {
            if (typeof cleanup !== 'function') return () => {};
            cleanups.add(cleanup);
            return () => cleanups.delete(cleanup);
        },
        abort() {
            controller.abort();
            for (const cleanup of cleanups) {
                try {
                    cleanup();
                } catch (error) {
                    console.warn(`[screen:${screenId}] cleanup failed`, error);
                }
            }
            cleanups.clear();
        },
    };
}

const DETAIL_UNDERLAY_TABS = {
    'main-screen': '.timeline-tabs-sticky-container',
    'profile-screen': '#profile-tabs',
};

function detailUnderlayTabs(screen) {
    return screen?.querySelector(DETAIL_UNDERLAY_TABS[screen.id]) || null;
}

const SCREEN_ENTER_CLASSES = ['screen-enter', 'screen-enter-peer', 'screen-enter-peer-push', 'screen-enter-peer-push-v', 'screen-enter-zoom', 'screen-enter-zoom-out', 'screen-enter-back'];

function clearPeerExit(screen) {
    screen.style.top = '';
    for (const prop of ['exit', 'exit-left', 'exit-width', 'exit-height', 'exit-tabs-top', 'clip-left', 'clip-right']) {
        screen.style.removeProperty(`--modern-peer-${prop}`);
    }
}

function positionPeerExitInViewport(screen, rect, left, direction, tabsTop) {
    screen.style.top = `${rect.top}px`;
    screen.style.setProperty('--modern-peer-exit-left', `${left}px`);
    screen.style.setProperty('--modern-peer-exit-width', `${rect.width}px`);
    screen.style.setProperty('--modern-peer-exit-height', `${rect.height}px`);
    if (Number.isFinite(tabsTop)) {
        screen.style.setProperty('--modern-peer-exit-tabs-top', `${tabsTop - rect.top}px`);
    }
    screen.style.setProperty(direction > 0 ? '--modern-peer-clip-left' : '--modern-peer-clip-right', '100%');
}

// 並列の行き先の並び順。ALL_SIDEBAR_ITEMS の並びと同じにする。
// 左右のスクロールは、この順で進む向きに流れる。
const PEER_SCREEN_ORDER = [
    'main-screen',
    'explore-screen',
    'notifications-screen',
    'likes-screen',
    'stars-screen',
    'lists-screen',
    'analytics-screen',
    'ranking-screen',
    'dm-screen',
    'profile-screen',
    'settings-screen',
    'stages-screen',
    'groups-screen',
    'hub-screen',
    'admin-reports-screen',
];

// 画面とドックの項目の対応。プロフィールは ID 付きの href になるため、
// 前方一致で探す。
const SCREEN_HASH = {
    'main-screen': '#',
    'explore-screen': '#explore',
    'notifications-screen': '#notifications',
    'likes-screen': '#likes',
    'stars-screen': '#bookmarks',
    'lists-screen': '#lists',
    'analytics-screen': '#analytics',
    'ranking-screen': '#ranking',
    'dm-screen': '#dm',
    'profile-screen': '#profile/',
    'settings-screen': '#settings',
    'stages-screen': '#stages',
    'groups-screen': '#groups',
    'hub-screen': '#hub',
    'admin-reports-screen': '#admin/reports',
};

// 押したナビ項目の入ったメニューの向き。サイドメニューは縦に並び、
// 下部メニューは横に並ぶ。画面の流れの向きは、押したメニューの向きに従う。
let lastNavClick = null;

// あふれパネルは body 直下へ移してあるため、項目はメニューの子ではない。
// パネルの項目を押したときも、持ち主のメニューの向きで測れるようにする。
function owningNavMenu(item) {
    const menu = item.closest('#nav-menu-top, .mobile-sidebar-menu');
    if (menu) return menu;
    const panel = item.closest('#nav-overflow-panel, #mobile-nav-overflow-panel');
    if (!panel) return null;
    return panel.id === 'nav-overflow-panel'
        ? document.getElementById('nav-menu-top')
        : document.querySelector('.mobile-sidebar-menu');
}

function recordNavClick(event) {
    const item = event.target instanceof Element ? event.target.closest('a.nav-item') : null;
    if (!item) return;
    const menu = owningNavMenu(item);
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    lastNavClick = {
        axis: rect.height > rect.width ? 'y' : 'x',
        menu: item.closest('#nav-menu-top, .mobile-sidebar-menu, #nav-overflow-panel, #mobile-nav-overflow-panel'),
        href: item.getAttribute('href') || '',
        at: Date.now(),
    };
}

// 行き先の項目を押した記録を取り出す。取り出した記録は消す。
// 行き先が違う記録は使わない。読み込みが遅れても向きが変わらないよう、
// 時間切れは短くしない。
function takeNavClick(screenId) {
    const click = lastNavClick;
    lastNavClick = null;
    if (!click) return null;
    const hash = SCREEN_HASH[screenId];
    if (hash && click.href) {
        const matches = hash.endsWith('/')
            ? click.href.startsWith(hash)
            : click.href === hash;
        if (!matches) return null;
    }
    return Date.now() - click.at < 8000 ? click : null;
}

document.addEventListener('click', recordNavClick, true);

// 押したメニューに並んでいる見た目の順で、画面の移動の向きを決める。
// 押したのがドロワーなら縦の並びで測り、下部メニューなら横の並びで測る。
// 並び順が変わっても、ピルの動きと画面の流れが同じ向きになる。項目が
// 見えていないときは null を返し、並び順の既定に任せる。
function navVisualMove(fromId, toId, menuEl) {
    const menu = menuEl || document.getElementById('nav-menu-top');
    if (!menu) return null;
    const findItem = (screenId) => {
        const hash = SCREEN_HASH[screenId];
        if (!hash) return null;
        const exact = menu.querySelector(`:scope > a.nav-item[href="${hash}"]`);
        if (exact) return exact;
        if (hash.endsWith('/')) {
            return menu.querySelector(`:scope > a.nav-item[href^="${hash}"]`);
        }
        return null;
    };
    const fromEl = findItem(fromId);
    const toEl = findItem(toId);
    if (!fromEl || !toEl) return null;
    const menuRect = menu.getBoundingClientRect();
    const horizontal = menuRect.width >= menuRect.height;
    const fromRect = fromEl.getBoundingClientRect();
    const toRect = toEl.getBoundingClientRect();
    if (fromRect.width === 0 || toRect.width === 0) return null;
    const fromCenter = horizontal
        ? fromRect.left + fromRect.width / 2
        : fromRect.top + fromRect.height / 2;
    const toCenter = horizontal
        ? toRect.left + toRect.width / 2
        : toRect.top + toRect.height / 2;
    const diff = toCenter - fromCenter;
    if (Math.abs(diff) < 4) return null;
    return { axis: horizontal ? 'x' : 'y', dir: diff > 0 ? 1 : -1 };
}

function prefersReducedMotion() {
    return (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}

// ドック分の余白は、ドックに隠れる内容があるときだけ取る。内容が
// 短い画面では余白を取らず、画面の下に空きを作らない。余白を付けた
// まま測ると余白の分だけ常にスクロールできてしまうため、付いている
// 余白を足し戻して「余白が無いとき」の下端で判定する。クラスを外して
// 測り直すと画面全体のスタイル再計算とレイアウトが何度も走るため、
// クラスは結果が変わるときだけ切り替える。
const DOCK_SPACE_MIN_INTERVAL_MS = 120;
let dockSpaceFrame = null;
let dockSpaceTimer = null;
let dockSpaceObserver = null;
let dockSpaceLastRun = 0;

function computeDockSpaceNeeds() {
    const area = document.getElementById('content-area');
    const dock = document.getElementById('left-nav');
    if (
        !window.matchMedia('(max-width: 544px)').matches ||
        !area ||
        !dock
    ) {
        return false;
    }
    // メッセージ画面（一覧・会話）は画面側でドックぶんの余白を管理する。
    // ここで #content-area に余白を足すと一覧が 60px 縮んでドック上に空白ができる。
    if (document.body?.dataset?.activeScreen === 'dm-screen') return false;
    const dockRect = dock.getBoundingClientRect();
    if (dockRect.height === 0) return false;
    const dockTop = dockRect.top;
    const hasSpace = document.documentElement.classList.contains('modern-dock-space');
    const appliedPad = hasSpace ? (Number.parseFloat(getComputedStyle(area).paddingBottom) || 0) : 0;
    const hiddenByDock = (element) => {
        if (element.scrollHeight - appliedPad <= element.clientHeight + 1) return false;
        const overflowY = getComputedStyle(element).overflowY;
        if (overflowY !== 'auto' && overflowY !== 'scroll') return false;
        return element.getBoundingClientRect().bottom + appliedPad > dockTop + 1;
    };
    let needs = hiddenByDock(area);
    if (!needs) {
        // 文書ごとスクロールする画面では、文書がスクロールできて
        // 内容の下端がドックの下に入るときに余白が要る。
        needs =
            document.documentElement.scrollHeight - appliedPad > window.innerHeight + 1 &&
            area.getBoundingClientRect().bottom + appliedPad > dockTop + 1;
    }
    if (!needs) {
        const screen = area.querySelector('.screen:not(.hidden):not([inert])');
        if (screen) {
            // 画面の中でスクロールする要素も見る。DM の一覧のように、
            // 中でスクロールする画面ではそちらがドックに隠れる。
            const walker = document.createTreeWalker(screen, NodeFilter.SHOW_ELEMENT);
            let checked = 0;
            let node = walker.nextNode();
            while (node && checked < 800) {
                checked++;
                // はみ出している要素だけを詳しく調べる（読み取り回数を減らす）。
                if (node !== screen && node.clientHeight > 0 && node.scrollHeight > node.clientHeight + 1 && hiddenByDock(node)) {
                    needs = true;
                    break;
                }
                node = walker.nextNode();
            }
        }
    }
    return needs;
}

export function syncPageHeaderHeight() {
    const header = document.getElementById('page-header');
    if (!header) return;
    const height = header.offsetHeight || header.getBoundingClientRect().height || 49.6;
    document.documentElement.style.setProperty('--page-header-height', `${height}px`);
}

function syncDockSpace() {
    dockSpaceLastRun = performance.now();
    const root = document.documentElement;
    const needs = computeDockSpaceNeeds();
    if (root.classList.contains('modern-dock-space') === needs) return;
    root.classList.toggle('modern-dock-space', needs);
}

function scheduleDockSpaceSync() {
    const area = document.getElementById('content-area');
    if (area && !dockSpaceObserver && typeof MutationObserver === 'function') {
        dockSpaceObserver = new MutationObserver(scheduleDockSpaceSync);
        dockSpaceObserver.observe(area, { childList: true, subtree: true });
    }
    if (dockSpaceFrame !== null || dockSpaceTimer !== null) return;
    const run = () => {
        dockSpaceTimer = null;
        const elapsed = performance.now() - dockSpaceLastRun;
        if (elapsed < DOCK_SPACE_MIN_INTERVAL_MS) {
            dockSpaceTimer = window.setTimeout(run, DOCK_SPACE_MIN_INTERVAL_MS - elapsed);
            return;
        }
        syncDockSpace();
    };
    dockSpaceFrame = requestAnimationFrame(() => {
        dockSpaceFrame = null;
        run();
    });
}

if (typeof window !== 'undefined') {
    window.addEventListener('resize', scheduleDockSpaceSync, { passive: true });
}

// 押した投稿の画面上の枠。詳細へズームするときの起点にする。
// 戻るときも同じ起点へ縮む。投稿以外からの詳細表示では空のまま。
// 詳細の上にさらに詳細を開いたときは、前の段の起点を積んでおき、
// 戻るたびに一つずつ戻す。
let zoomOrigin = null;
const zoomOriginStack = [];

export function setZoomOrigin(rect) {
    if (!rect || !(rect.width > 0 && rect.height > 0)) {
        zoomOrigin = null;
        return;
    }
    zoomOrigin = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
    };
}

// animationend は子要素の動きの終わりにも伝わる。画面そのものの
// 動きが終わったときだけ片付ける。
function onScreenAnimationEnd(element, handler) {
    const listener = (event) => {
        if (event.target !== element) return;
        element.removeEventListener('animationend', listener);
        handler();
    };
    element.addEventListener('animationend', listener);
    return listener;
}

let enterGeneration = 0;

// ズームの起点を、押した要素の画面上の枠から決める。起点がなければ
// 画面の中心から広がる。
function applyZoomOrigin(next, kind, outgoingRect) {
    if (!zoomOrigin) return;
    const screenRect = next.getBoundingClientRect();
    // 画面がまだ組まれていないときは、ビューポートを基準にする。
    const baseLeft = screenRect.width > 0 ? screenRect.left : 0;
    const baseTop = screenRect.height > 0 ? screenRect.top : 0;
    // 長い画面（スクロールする一覧・プロフィール）でも押した位置から広がる
    // ように、割合ではなくこの画面の中の px で指定する。
    const cx = zoomOrigin.left + zoomOrigin.width / 2 - baseLeft;
    const cy = zoomOrigin.top + zoomOrigin.height / 2 - baseTop;
    next.style.transformOrigin = `${cx.toFixed(1)}px ${cy.toFixed(1)}px`;
    if (kind === 'zoom') {
        const scale = Math.min(
            0.95,
            Math.max(0.6, zoomOrigin.width / (screenRect.width || outgoingRect?.width || window.innerWidth || 1)),
        );
        next.style.setProperty('--modern-zoom-scale', scale.toFixed(2));
    }
}

// 同じ画面の中で項目を開くときのズーム。画面の切り替えではないため、
// 画面のライフサイクルには触れず、入場の動きだけを付ける。
export function playScreenZoom(screenId, originRect = null) {
    if (prefersReducedMotion()) return;
    const next = document.getElementById(screenId);
    if (!next || next.classList.contains('hidden')) return;
    setZoomOrigin(originRect);
    const generation = ++enterGeneration;
    // 進行中のプッシュで出ていく途中の画面が残っていたら、ここで隠す。
    document.querySelectorAll('.screen.screen-leaving, .screen.screen-leaving-v, .screen.screen-leaving-zoom').forEach((screen) => {
        if (screen.id !== screenId) {
            screen.classList.add('hidden');
            screen.classList.remove('screen-leaving', 'screen-leaving-v', 'screen-leaving-zoom');
            clearPeerExit(screen);
            screen.style.transformOrigin = '';
            screen.style.removeProperty('--modern-zoom-scale');
        }
    });
    document.body.classList.remove('modern-peer-scrolling', 'modern-peer-pending');
    document.body.classList.remove('modern-zoom-leaving');
    const clearEnter = () => {
        if (generation !== enterGeneration) return;
        next.classList.remove(...SCREEN_ENTER_CLASSES);
        next.classList.remove('screen-leaving', 'screen-leaving-v');
        clearPeerExit(next);
        next.style.transformOrigin = '';
        next.style.removeProperty('--modern-zoom-scale');
    };
    applyZoomOrigin(next, 'zoom', null);
    next.classList.remove(...SCREEN_ENTER_CLASSES);
    void next.offsetWidth;
    next.classList.add('screen-enter', 'screen-enter-zoom');
    onScreenAnimationEnd(next, clearEnter);
    window.setTimeout(clearEnter, 400);
}

// 画面の種類で動きを分ける。peer は並列の行き先、zoom は詳細への
// 潜り込み、zoom-out は詳細からの戻り、back はそれ以外の戻る動き。
// 種類はルーターが決めて渡す。
export function activateScreen(screenId, { restart = false, transition = 'peer' } = {}) {
    const changed = restart || activeScreenId !== screenId;
    const interrupted = changed ? interruptDetailHandoff() : null;
    const outgoing =
        changed && activeScreenId ? document.getElementById(activeScreenId) : null;
    // 入る画面は描画前で高さ 0 のことがある。ズームの基準は、出る画面の枠を
    // 隠す前に控える。
    const outgoingRect =
        changed && activeScreenId
            ? (document.getElementById(activeScreenId)?.getBoundingClientRect() ?? null)
            : null;
    const outgoingDetailTabs = outgoing && DETAIL_UNDERLAY_TABS[outgoing.id]
        ? detailUnderlayTabs(outgoing) : null;
    const outgoingDetailTabsTop = outgoingDetailTabs?.getClientRects().length
        ? outgoingDetailTabs.getBoundingClientRect().top : null;
    // 前の遷移で出ていく途中の画面が残っていたら、ここで隠す。
    document.querySelectorAll('.screen.screen-leaving, .screen.screen-leaving-v, .screen.screen-leaving-zoom').forEach((screen) => {
        if (screen.id !== screenId) {
            screen.classList.add('hidden');
            screen.classList.remove('screen-leaving', 'screen-leaving-v', 'screen-leaving-zoom');
            clearPeerExit(screen);
            screen.style.transformOrigin = '';
            screen.style.removeProperty('--modern-zoom-scale');
        }
    });
    document.body.classList.remove('modern-peer-scrolling', 'modern-peer-pending');
    document.body.classList.remove('modern-zoom-leaving');
    if (changed) {
        activeContext?.abort();
        activeContext = createContext(screenId);
        activeScreenId = screenId;
    }

    // forward は残していない。詳細への潜り込みは zoom にする。
    let kind = transition === 'forward' ? 'zoom' : transition;
    if (kind === 'zoom-out' || (kind === 'back' && (zoomOrigin || zoomOriginStack.length > 0))) kind = 'zoom-out';
    if (kind === 'peer') {
        zoomOrigin = null;
        zoomOriginStack.length = 0;
    }
    // 並列の行き先と履歴の戻りは、左右のスクロールにする。両画面が
    // 見える押し出しで、入る画面と出る画面が同じ向きに同じ速さで
    // 流れる。スライドやフェードは使わない。並び順が分からない
    // 画面では、従来のフェード／スライドのままにする。
    const fromIndex = outgoing ? PEER_SCREEN_ORDER.indexOf(outgoing.id) : -1;
    const toIndex = PEER_SCREEN_ORDER.indexOf(screenId);
    const push =
        changed &&
        outgoing &&
        document.getElementById(screenId) &&
        (kind === 'peer' || kind === 'back') &&
        !prefersReducedMotion() &&
        fromIndex >= 0 &&
        toIndex >= 0 &&
        fromIndex !== toIndex;
    const freshNavClick = push ? takeNavClick(screenId) : null;
    const visualMove = push ? navVisualMove(outgoing.id, screenId, freshNavClick?.menu) : null;
    const pushAxis = push
        ? (visualMove?.axis || freshNavClick?.axis || 'x')
        : 'x';
    const pushDir = push ? (visualMove?.dir ?? (toIndex > fromIndex ? 1 : -1)) : 0;
    const incoming = document.getElementById(screenId);
    const peerLeft = push && pushAxis === 'x'
        ? outgoing.parentElement.getBoundingClientRect().left
        : 0;
    const peerTabsTop = push && pushAxis === 'x' && outgoing.id === 'main-screen'
        ? outgoing.querySelector(':scope > .timeline-tabs-sticky-container')?.getBoundingClientRect().top
        : null;
    // 詳細からの戻りで起点が残っているときは、詳細の画面がその起点へ
    // 縮む。入る一覧はそのまま現れる。詳細から詳細へ戻るときは、出る
    // 画面と入る画面が同じ要素なので縮めない（縮めると自分の画面が
    // 消えて、中身が届くまで白いままになる）。
    const zoomOutLeaving =
        kind === 'zoom-out' &&
        outgoing &&
        outgoing !== incoming &&
        !prefersReducedMotion();

    // 潜り込みで画面を進めるたびに、その段へ入る起点を積む。
    if (changed && kind === 'zoom') {
        zoomOriginStack.push(zoomOrigin ? { ...zoomOrigin } : null);
    }

    const openingDetail = kind === 'zoom' && DETAIL_UNDERLAY_TABS[outgoing?.id] && incoming?.id === 'post-detail-screen';
    const closingDetail = kind === 'zoom-out' && outgoing?.id === 'post-detail-screen' && Boolean(DETAIL_UNDERLAY_TABS[incoming?.id]);
    if (changed && (openingDetail || closingDetail)) {
        ++enterGeneration;
        for (const screen of document.querySelectorAll('.screen')) {
            screen.classList.toggle('hidden', screen !== incoming && screen !== outgoing);
            screen.classList.remove(...SCREEN_ENTER_CLASSES);
        }
        document.body.dataset.activeScreen = screenId;
        if (outgoing.id === 'profile-screen' || incoming.id === 'profile-screen') syncPageHeaderHeight();
        activeContext.present = prepareDetailHandoff({
            from: outgoing, to: incoming, rect: outgoingRect, tabs: openingDetail ? outgoingDetailTabs : null,
            tabsTop: openingDetail ? outgoingDetailTabsTop : null, origin: zoomOrigin,
            opening: openingDetail, interrupted, reduced: prefersReducedMotion(),
        });
        if (closingDetail) {
            zoomOriginStack.pop();
            zoomOrigin = zoomOriginStack.at(-1) || null;
        }
        scheduleDockSpaceSync();
        return activeContext;
    }

    document.querySelectorAll('.screen').forEach((screen) => {
        if ((push || zoomOutLeaving) && screen === outgoing) return;
        screen.classList.toggle('hidden', screen.id !== screenId);
    });
    document.body.dataset.activeScreen = screenId;
    if (changed && (outgoing?.id === 'profile-screen' || incoming?.id === 'profile-screen')) syncPageHeaderHeight();

    if (changed) {
        const next = incoming;
        if (next) {
            // 入る画面に前の退出の名残が残っていると、退出のアニメーションが
            // 入場より勝って画面が透けたり止まったりする。入場の前に剥がす。
            next.classList.remove('screen-leaving', 'screen-leaving-v', 'screen-leaving-zoom');
            clearPeerExit(next);
            const enterClass =
                kind === 'zoom'
                    ? 'screen-enter-zoom'
                    : kind === 'zoom-out'
                        ? 'screen-enter-zoom-out'
                        : kind === 'back' && !push
                            ? 'screen-enter-back'
                            : push
                                ? (pushAxis === 'y' ? 'screen-enter-peer-push-v' : 'screen-enter-peer-push')
                                : 'screen-enter-peer';
            const generation = ++enterGeneration;
            const clearEnter = () => {
                if (generation !== enterGeneration) return;
                next.classList.remove(...SCREEN_ENTER_CLASSES);
                next.classList.remove('screen-leaving', 'screen-leaving-v', 'screen-leaving-zoom');
                clearPeerExit(next);
                next.style.transformOrigin = '';
                next.style.removeProperty('--modern-zoom-scale');
                next.style.removeProperty('--modern-peer-enter');
            };
            const clearLeaving = () => {
                if (generation !== enterGeneration) return;
                outgoing.classList.add('hidden');
                outgoing.classList.remove('screen-leaving', 'screen-leaving-v');
                clearPeerExit(outgoing);
                document.body.classList.remove('modern-peer-scrolling', 'modern-peer-pending');
            };
            const clearZoomLeaving = () => {
                if (generation !== enterGeneration) return;
                outgoing.classList.add('hidden');
                outgoing.classList.remove('screen-leaving-zoom');
                outgoing.style.top = '';
                outgoing.style.transformOrigin = '';
                outgoing.style.removeProperty('--modern-zoom-scale');
                document.body.classList.remove('modern-zoom-leaving');
            };
            if (zoomOutLeaving) {
                // 戻るときは、詳細の画面が元のポストの枠へ縮む。動きは
                // 出る画面だけが持ち、入る一覧はそのまま現れる。
                // 入る一覧を表示すると出る画面の位置がずれるので、先に
                // 画面から外してから起点を測る。
                document.body.classList.add('modern-zoom-leaving');
                outgoing.classList.remove(...SCREEN_ENTER_CLASSES);
                outgoing.classList.add('screen-leaving-zoom');
                applyZoomOrigin(outgoing, 'zoom', outgoingRect);
                const contentArea = document.getElementById('content-area');
                if (contentArea) {
                    const areaRect = contentArea.getBoundingClientRect();
                    const nextRect = next.getBoundingClientRect();
                    outgoing.style.top = `${Math.max(0, nextRect.top - areaRect.top)}px`;
                }
                onScreenAnimationEnd(outgoing, clearZoomLeaving);
                zoomOriginStack.pop();
                zoomOrigin = zoomOriginStack.length ? zoomOriginStack[zoomOriginStack.length - 1] : null;
            } else if (kind === 'zoom' || kind === 'zoom-out') {
                applyZoomOrigin(next, kind, outgoingRect);
                if (kind === 'zoom-out') {
                    zoomOriginStack.pop();
                    zoomOrigin = zoomOriginStack.length ? zoomOriginStack[zoomOriginStack.length - 1] : null;
                }
            }
            // 退出画面をすぐにレイアウトから外す。DM の高さ制限が残ると、
            // ホームがこの直後にスクロール位置を復元できない。
            if (push) {
                // 出る画面は、入る画面の上に重ねて置き、同じ速さで
                // 反対側へ流す。横に流すときは切替前の位置に固定し、
                // 入る画面でスクロール位置やヘッダーが変わっても追随させない。
                document.body.classList.add('modern-peer-scrolling', 'modern-peer-pending');
                next.style.setProperty('--modern-peer-enter', pushDir > 0 ? '100%' : '-100%');
                outgoing.classList.remove(...SCREEN_ENTER_CLASSES);
                outgoing.classList.add(pushAxis === 'y' ? 'screen-leaving-v' : 'screen-leaving');
                outgoing.style.setProperty('--modern-peer-exit', pushDir > 0 ? '-100%' : '100%');
                const contentArea = document.getElementById('content-area');
                if (pushAxis === 'x' && outgoingRect) {
                    positionPeerExitInViewport(outgoing, outgoingRect, peerLeft, pushDir, peerTabsTop);
                } else if (contentArea) {
                    const areaRect = contentArea.getBoundingClientRect();
                    const nextRect = next.getBoundingClientRect();
                    outgoing.style.top = `${Math.max(0, nextRect.top - areaRect.top)}px`;
                }
                onScreenAnimationEnd(outgoing, clearLeaving);
            }
            next.classList.remove(...SCREEN_ENTER_CLASSES);
            void next.offsetWidth;
            // 設定の項目の切替は画面の動きなし。右の表示だけが切り替わる。
            // 詳細から戻るときは、入る一覧に動きを付けない。縮むのは出る詳細だけ。
            // 起動直後の最初の画面は、出る画面がないので動きを付けない。
            if (kind !== 'settings-group' && !zoomOutLeaving && outgoing) {
                next.classList.add('screen-enter', enterClass);
                onScreenAnimationEnd(next, clearEnter);
            }
            if (push) {
                // 移動先の初回描画までは、両画面のアニメーションだけを止める。
                const startMotion = () => {
                    if (generation !== enterGeneration) return;
                    document.body.classList.remove('modern-peer-pending');
                };
                requestAnimationFrame(() => requestAnimationFrame(startMotion));
                window.setTimeout(startMotion, 120);
            }
            // animation がないときは animationend が来ないため、時間でも外す。
            window.setTimeout(() => {
                clearEnter();
                if (push) clearLeaving();
                if (zoomOutLeaving) clearZoomLeaving();
            }, 400);
        }
    }

    scheduleDockSpaceSync();
    return activeContext;
}

export function showScreenCompat(screenId, showScreenFn) {
    if (typeof showScreenFn === 'function') return showScreenFn(screenId);
    return activateScreen(screenId);
}

export function getActiveScreenContext() {
    return activeContext;
}

export function onScreenCleanup(cleanup) {
    return activeContext?.addCleanup(cleanup) || (() => {});
}
