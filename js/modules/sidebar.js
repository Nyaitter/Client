import { lazyModule } from '../utils/lazyModule.js';
import { openMobileSidebar, preloadMobileSidebar } from './mobileSidebarLoader.js';
import { DOM } from '../dom.js';
import { ICONS, renderNyaitterLogo } from '../icons.js';
// Initial navigation itself uses extra icons. Do not rely on loading the
// optional mobile drawer to populate a shared icon registry.
import '../iconsExtra.js';

import { rankAvatarAttributes } from './rankAvatarIntegration.js';
import { getCurrentUser } from '../state.js';
import { getEmoji } from './nyarkdown.js';

import { t } from './i18n.js';
import { openPostModal } from './posts.js';
import { openAccountSwitcherModal } from './auth.js';
import { userAvatarAttributes } from '../utils/userAvatar.js';
import {
    escapeHTML,
    getUserDisplayId,
    matchesMedia,
    scheduleNextFrame,
} from '../utils/helpers.js';

let lastNavStructureKey = null;
let lastActiveNavHref = null;

export function isMobileSidebarViewport() {
    return matchesMedia('(max-width: 544px)');
}

let accountButtonMediaBound = false;

// モバイルではアカウントボタンをヘッダーの先頭に置き、場所を取らせる。
// DM会話画面でアカウントボタンの代わりに出す戻るボタンも同じ位置へ置く。
function placeAccountButton() {
    const buttons = [
        document.getElementById('dm-conversation-back-button'),
        document.getElementById('account-button'),
    ].filter(Boolean);
    if (buttons.length === 0) return;
    if (isMobileSidebarViewport()) {
        buttons.forEach((button) => {
            if (button.parentElement !== DOM.pageHeader) {
                DOM.pageHeader?.insertBefore(button, DOM.pageHeaderMain);
            }
        });
    } else {
        buttons.forEach((button) => {
            if (button.parentElement !== DOM.navMenuBottom) {
                DOM.navMenuBottom?.appendChild(button);
            }
        });
    }
    if (!accountButtonMediaBound) {
        accountButtonMediaBound = true;
        window
            .matchMedia('(max-width: 544px)')
            .addEventListener('change', placeAccountButton);
    }
}

// メニュー内の現在の項目を示すピルの位置を、メニュー基準のレイアウト座標で返す
function navRectInMenu(menu, el) {
    const menuRect = menu.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return {
        left: rect.left - menuRect.left,
        top: rect.top - menuRect.top,
        width: rect.width,
        height: rect.height,
    };
}

// ピルの見た目の枠。変形中の位置で控え、飛んでいる最中の行き先変更で
// 置き直して跳ぶのを防ぐ。
function visualRectInMenu(menu, indicator) {
    const menuRect = menu.getBoundingClientRect();
    const rect = indicator.getBoundingClientRect();
    return {
        left: rect.left - menuRect.left,
        top: rect.top - menuRect.top,
        width: rect.width,
        height: rect.height,
    };
}

function setNavIndicatorRect(indicator, rect) {
    indicator.style.left = `${rect.left}px`;
    indicator.style.top = `${rect.top}px`;
    indicator.style.width = `${rect.width}px`;
    indicator.style.height = `${rect.height}px`;
}

const liquidTimers = new WeakMap();
const liquidTargets = new WeakMap();
const LIQUID_MOVE_MS = 360;
const LIQUID_BULGE = 1.1;

function prefersReducedMotion() {
    return (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}

function clearLiquidTimers(indicator) {
    const timers = liquidTimers.get(indicator);
    if (timers) for (const id of timers) clearTimeout(id);
    liquidTimers.delete(indicator);
    liquidTargets.delete(indicator);
}

function liquidScales(base, rect, bulgeScale, horizontal) {
    return {
        scaleX: (rect.width / base.width) * (horizontal ? 1 : bulgeScale),
        scaleY: (rect.height / base.height) * (horizontal ? bulgeScale : 1),
    };
}

// 目標の形を中心に、伸びた形へ写す変形。中心基準で計算する。
function liquidTransform(base, rect, bulgeScale, horizontal) {
    const { scaleX, scaleY } = liquidScales(base, rect, bulgeScale, horizontal);
    const dx = rect.left + rect.width / 2 - (base.left + base.width / 2);
    const dy = rect.top + rect.height / 2 - (base.top + base.height / 2);
    return `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`;
}

// 伸ばしたピルの端は、角丸も一緒に伸びて直線に見える。変形分だけ
// 角丸を戻し、端を半円に保つ。
function liquidBorderRadius(base, scaleX, scaleY, horizontal) {
    if (horizontal) {
        const rx = Math.max(2, (base.height * scaleY) / (2 * scaleX));
        return `${rx.toFixed(1)}px / ${(base.height / 2).toFixed(1)}px`;
    }
    const ry = Math.max(2, (base.width * scaleX) / (2 * scaleY));
    return `${(base.width / 2).toFixed(1)}px / ${ry.toFixed(1)}px`;
}

function setLiquidTransform(indicator, base, rect, bulgeScale, horizontal) {
    const { scaleX, scaleY } = liquidScales(base, rect, bulgeScale, horizontal);
    indicator.style.transform = liquidTransform(base, rect, bulgeScale, horizontal);
    indicator.style.borderRadius = liquidBorderRadius(base, scaleX, scaleY, horizontal);
}

function clearLiquidTransform(indicator) {
    indicator.style.transform = '';
    indicator.style.borderRadius = '';
}

// ピルの見た目の枠の中にある項目を光らせる。枠の中心では弱く、
// 縁に近いほどアイコンの歪みを強くする。
function updatePillOverHighlight(menu, indicator) {
    if (!menu || !indicator || prefersReducedMotion()) return;
    const pillRect = indicator.getBoundingClientRect();
    if (pillRect.width === 0 && pillRect.height === 0) return;
    const menuRect = menu.getBoundingClientRect();
    const horizontal = menuRect.width >= menuRect.height;
    const pillCenter = horizontal
        ? pillRect.left + pillRect.width / 2
        : pillRect.top + pillRect.height / 2;
    const pillHalf = Math.max(1, (horizontal ? pillRect.width : pillRect.height) / 2);
    for (const item of menu.querySelectorAll(':scope > a.nav-item:not(.nav-item-post)')) {
        const container = item.querySelector('.nav-item-icon-container');
        if (!container) continue;
        const rect = container.getBoundingClientRect();
        const center = horizontal
            ? rect.left + rect.width / 2
            : rect.top + rect.height / 2;
        const inside = horizontal
            ? center >= pillRect.left && center <= pillRect.right
            : center >= pillRect.top && center <= pillRect.bottom;
        item.classList.toggle('nav-item-pill-over', inside);
        const k = inside ? Math.min(1, Math.abs(center - pillCenter) / pillHalf) : 0;
        const offset = (center >= pillCenter ? 1 : -1) * k * 2;
        container.style.setProperty('--liquid-dx', horizontal ? `${offset.toFixed(2)}px` : '0px');
        container.style.setProperty('--liquid-dy', horizontal ? '0px' : `${offset.toFixed(2)}px`);
        container.style.setProperty('--liquid-s', (1 + k * 0.06).toFixed(3));
    }
}

const pillSweepTimers = new WeakMap();

// ピルが通過する項目のアイコンを、通過のタイミングに合わせて一度だけ弾ませる。
// 位置は測った瞬間に決めて、動きは CSS のアニメーションに任せる。
function playPillSweep(menu, indicator, from, to) {
    if (!menu || !indicator) return;
    const previousTimer = pillSweepTimers.get(indicator);
    if (previousTimer) clearTimeout(previousTimer);
    const menuRect = menu.getBoundingClientRect();
    const horizontal = menuRect.width >= menuRect.height;
    const fromCenter = horizontal ? from.left + from.width / 2 : from.top + from.height / 2;
    const toCenter = horizontal ? to.left + to.width / 2 : to.top + to.height / 2;
    const span = toCenter - fromCenter;
    if (Math.abs(span) < 1) return;
    const lo = Math.min(fromCenter, toCenter);
    const hi = Math.max(fromCenter, toCenter);
    const swept = [];
    for (const item of menu.querySelectorAll(':scope > a.nav-item:not(.nav-item-post)')) {
        const container = item.querySelector('.nav-item-icon-container');
        if (!container || item.offsetParent === null) continue;
        const rect = navRectInMenu(menu, item);
        const center = horizontal ? rect.left + rect.width / 2 : rect.top + rect.height / 2;
        if (center < lo - 1 || center > hi + 1) continue;
        const delay = Math.max(0, Math.min(1, (center - fromCenter) / span)) * LIQUID_MOVE_MS;
        item.classList.add('nav-item-pill-over');
        container.style.setProperty('--liquid-sweep-axis-x', horizontal ? '1' : '0');
        container.style.setProperty('--liquid-sweep-axis-y', horizontal ? '0' : '1');
        container.style.setProperty('--liquid-sweep-dir', span >= 0 ? '1' : '-1');
        container.style.setProperty('--liquid-sweep-delay', `${delay.toFixed(0)}ms`);
        container.classList.remove('is-liquid-sweeping');
        void container.offsetWidth;
        container.classList.add('is-liquid-sweeping');
        swept.push(item);
    }
    pillSweepTimers.set(indicator, setTimeout(() => {
        for (const item of swept) {
            item.classList.remove('nav-item-pill-over');
            item.querySelector('.nav-item-icon-container')?.classList.remove('is-liquid-sweeping');
        }
        pillSweepTimers.delete(indicator);
    }, LIQUID_MOVE_MS + 120));
}

// ピルは1段階で動く。旧位置から目標へ、直交方向に少し膨らんだまま
// 1回のスプリングで収まる。
// 位置と大きさは目標の形に置いたまま、見た目だけ transform で動かす。
// left/top/width/height を毎フレーム変えると配置計算が走ってカクつくため。
// 角丸も変形と同じ時間で補間する。角丸だけ先に目標値へ跳ぶと、伸びの
// 途中で端が尖ったり平たくなったりして、半円から外れて見える。
function animateLiquidIndicator(indicator, from, to) {
    clearLiquidTimers(indicator);
    const horizontal = Math.abs(to.left - from.left) >= Math.abs(to.top - from.top);
    const moveTransition =
        `transform ${LIQUID_MOVE_MS}ms cubic-bezier(0.05, 0.7, 0.1, 1), border-radius ${LIQUID_MOVE_MS}ms cubic-bezier(0.05, 0.7, 0.1, 1)`;
    indicator.style.transition = 'none';
    setNavIndicatorRect(indicator, to);
    setLiquidTransform(indicator, to, from, LIQUID_BULGE, horizontal);
    void indicator.offsetWidth;
    indicator.style.transition = moveTransition;
    clearLiquidTransform(indicator);
    const timers = [];
    timers.push(setTimeout(() => {
        if (!indicator.isConnected) return;
        indicator.style.transition = '';
        clearLiquidTransform(indicator);
        liquidTargets.delete(indicator);
    }, LIQUID_MOVE_MS + 50));
    liquidTimers.set(indicator, timers);
    liquidTargets.set(indicator, { ...to });
    playPillSweep(indicator.parentElement, indicator, from, to);
}

const HOLD_DRAG_PX = 10;
const HOLD_GROW = 1.35;
// 掴むまで押し続ける時間。これより先に指が動いたら掴まず、スライドと
// してそのまま流す。滑っただけでピルが付いてくるのを防ぐ。
const HOLD_PRESS_MS = 320;
// 掴んだことが分かるように、ピルを少し持ち上げる倍率。
const HOLD_ARM_GROW = 1.1;

// ピルを持って引っ張る。長押しで掴むとピルが持ち上がって指の位置へ付き、
// 離すと一番近い項目へスプリングで収まる。掴む前に動いた指と、
// 動かなかったタップはそのまま通す。
export function bindHoldableNav(menu) {
    if (!menu || menu.dataset.holdableBound) return;
    menu.dataset.holdableBound = 'true';
    let drag = null;
    let suppressNextClick = false;
    let suppressTimer = null;
    const clearSuppress = () => {
        suppressNextClick = false;
        if (suppressTimer) {
            clearTimeout(suppressTimer);
            suppressTimer = null;
        }
    };
    // タッチのドラッグは、離した後にクリックを生まない。次のクリック
    // だけではフラグが消えず、次のタップを 1 回分食うため、時間でも消す。
    const armSuppress = () => {
        suppressNextClick = true;
        if (suppressTimer) clearTimeout(suppressTimer);
        suppressTimer = window.setTimeout(() => {
            suppressNextClick = false;
            suppressTimer = null;
        }, 500);
    };

    menu.addEventListener('pointerdown', (event) => {
        // 新しい指の動きが始まるときは、前のドラッグの抑制は終わりである。
        // ドラッグ直後のクリックは、pointerdown より先に届くため消えない。
        clearSuppress();
        menu.classList.remove('nav-pill-holding');
        if (prefersReducedMotion() || event.button !== 0) return;
        const item = event.target.closest('a.nav-item');
        if (!item || item.classList.contains('nav-item-post')) return;
        const indicator = menu.querySelector(':scope > .nav-active-indicator');
        const active = menu.querySelector(':scope > a.nav-item.active');
        if (!indicator || !active) return;
        const from = navRectInMenu(menu, active);
        drag = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            fingerX: event.clientX,
            fingerY: event.clientY,
            from,
            moved: false,
            armed: false,
            timer: null,
        };
        // 長押しが成立したら掴む。指が動いたら下の pointermove で外す。
        const current = drag;
        drag.timer = window.setTimeout(() => {
            if (drag !== current || current.moved) return;
            current.armed = true;
            // 掴んでいる間は、ドックのスワイプを始めない。
            menu.classList.add('nav-pill-holding');
            const indicator = menu.querySelector(':scope > .nav-active-indicator');
            if (!indicator) return;
            const menuRect = menu.getBoundingClientRect();
            const horizontal = menuRect.width >= menuRect.height;
            const grown = {
                left: from.left + from.width / 2 - (from.width * HOLD_ARM_GROW) / 2,
                top: from.top + from.height / 2 - (from.height * HOLD_ARM_GROW) / 2,
                width: from.width * HOLD_ARM_GROW,
                height: from.height * HOLD_ARM_GROW,
            };
            clearLiquidTimers(indicator);
            indicator.style.transition =
                'transform 0.16s ease-out, border-radius 0.16s ease-out';
            setLiquidTransform(indicator, from, grown, 1, horizontal);
        }, HOLD_PRESS_MS);
    });

    // リンクの素のドラッグが始まるとポインタの移動が届かなくなるため止める。
    menu.addEventListener('dragstart', (event) => {
        if (prefersReducedMotion()) return;
        event.preventDefault();
    });

    // 掴んだ見た目（少し持ち上がったピル）を元へ戻す。
    const resetArmedVisual = () => {
        menu.classList.remove('nav-pill-holding');
        const indicator = menu.querySelector(':scope > .nav-active-indicator');
        if (!indicator) return;
        indicator.style.transition = 'transform 0.16s ease-out, border-radius 0.16s ease-out';
        clearLiquidTransform(indicator);
        window.setTimeout(() => {
            if (indicator.isConnected) indicator.style.transition = '';
        }, 180);
    };

    const releaseHold = () => {
        if (!drag) return;
        if (drag.timer) clearTimeout(drag.timer);
        drag = null;
        resetArmedVisual();
    };

    menu.addEventListener('pointermove', (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        drag.fingerX = event.clientX;
        drag.fingerY = event.clientY;
        if (!drag.armed) {
            // 掴む前に指が動いた。これはスライドなので、掴まない。
            if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= HOLD_DRAG_PX) {
                releaseHold();
            }
            return;
        }
        if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < HOLD_DRAG_PX) return;
        const indicator = menu.querySelector(':scope > .nav-active-indicator');
        if (!indicator) {
            drag = null;
            return;
        }
        if (!drag.moved) {
            drag.moved = true;
            try {
                menu.setPointerCapture(event.pointerId);
            } catch (_) {}
            clearLiquidTimers(indicator);
            indicator.style.transition = 'none';
            setNavIndicatorRect(indicator, drag.from);
        }
        const menuRect = menu.getBoundingClientRect();
        const fx = event.clientX - menuRect.left;
        const fy = event.clientY - menuRect.top;
        const horizontal = menuRect.width >= menuRect.height;
        const from = drag.from;
        // 掴んだピルは、指を中心に大きくなる。大きくなったピルが
        // 指に付いて動く。
        const grown = {
            left: (horizontal ? fx : from.left + from.width / 2) - (from.width * HOLD_GROW) / 2,
            top: (horizontal ? from.top + from.height / 2 : fy) - (from.height * HOLD_GROW) / 2,
            width: from.width * HOLD_GROW,
            height: from.height * HOLD_GROW,
        };
        setLiquidTransform(indicator, from, grown, 1, horizontal);
        updatePillOverHighlight(menu, indicator);
    });

    const finishDrag = (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        const wasDrag = drag.moved;
        const fingerX = drag.fingerX;
        const fingerY = drag.fingerY;
        drag = null;
        menu.classList.remove('nav-pill-holding');
        if (!wasDrag) {
            // 長押ししたまま離した。掴んだ見た目だけ戻す。
            resetArmedVisual();
            return;
        }
        const indicator = menu.querySelector(':scope > .nav-active-indicator');
        const menuRect = menu.getBoundingClientRect();
        const horizontal = menuRect.width >= menuRect.height;
        const finger = horizontal
            ? fingerX - menuRect.left
            : fingerY - menuRect.top;
        let nearest = null;
        let nearestDistance = Infinity;
        for (const item of menu.querySelectorAll(':scope > a.nav-item:not(.nav-item-post)')) {
            if (item.offsetParent === null) continue;
            const rect = navRectInMenu(menu, item);
            const center = horizontal ? rect.left + rect.width / 2 : rect.top + rect.height / 2;
            const distance = Math.abs(center - finger);
            if (distance < nearestDistance) {
                nearestDistance = distance;
                nearest = item;
            }
        }
        const active = menu.querySelector(':scope > a.nav-item.active');
        if (nearest && nearest !== active) {
            nearest.click();
            armSuppress();
        } else if (indicator) {
            const sweepFrom = visualRectInMenu(menu, indicator);
            indicator.style.transition =
                'transform 0.28s cubic-bezier(0.05, 0.7, 0.1, 1), border-radius 0.28s cubic-bezier(0.05, 0.7, 0.1, 1)';
            clearLiquidTransform(indicator);
            if (active) playPillSweep(menu, indicator, sweepFrom, navRectInMenu(menu, active));
            window.setTimeout(() => {
                if (indicator.isConnected) indicator.style.transition = '';
            }, 350);
            armSuppress();
        } else {
            armSuppress();
        }
    };

    // キャンセルは移動の取り消しで、項目を開かない。スクロールに
    // 取られた指で画面が変わると、持ったつもりのない移動になる。
    const cancelDrag = (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        const wasDrag = drag.moved;
        const from = drag.from;
        if (drag.timer) clearTimeout(drag.timer);
        drag = null;
        menu.classList.remove('nav-pill-holding');
        if (!wasDrag) {
            resetArmedVisual();
            return;
        }
        const indicator = menu.querySelector(':scope > .nav-active-indicator');
        if (!indicator) return;
        const sweepFrom = visualRectInMenu(menu, indicator);
        indicator.style.transition =
            'transform 0.28s cubic-bezier(0.05, 0.7, 0.1, 1), border-radius 0.28s cubic-bezier(0.05, 0.7, 0.1, 1)';
        setNavIndicatorRect(indicator, from);
        clearLiquidTransform(indicator);
        playPillSweep(menu, indicator, sweepFrom, from);
        window.setTimeout(() => {
            if (indicator.isConnected) indicator.style.transition = '';
        }, 350);
    };

    menu.addEventListener('pointerup', finishDrag);
    menu.addEventListener('pointercancel', cancelDrag);
    menu.addEventListener(
        'click',
        (event) => {
            if (!suppressNextClick) return;
            clearSuppress();
            event.stopPropagation();
            event.preventDefault();
        },
        true,
    );

    // 下部メニューの項目を押し直しても、サイドメニューは開かない。
    // サイドメニューは画面や下部メニューの右スワイプ、下部メニューの
    // 下スワイプから開く。
}

// ガラスの内側にあると position:fixed の座標がずれるため、一時的に外へ移す。
// 閉じたときは元の位置へ戻す。
const detachedPanelHomes = new Map();

export function detachPanelToViewport(panel, container = document.body) {
    if (!panel || detachedPanelHomes.has(panel)) return;
    detachedPanelHomes.set(panel, {
        parent: panel.parentNode,
        nextSibling: panel.nextSibling,
    });
    panel.classList.add('nav-overflow-panel-detached');
    container.appendChild(panel);
}

export function restoreDetachedPanel(panel) {
    const home = detachedPanelHomes.get(panel);
    if (!home) return;
    detachedPanelHomes.delete(panel);
    panel.classList.remove('nav-overflow-panel-detached');
    panel.style.top = '';
    panel.style.left = '';
    panel.style.width = '';
    panel.style.maxHeight = '';
    if (home.parent && home.parent.isConnected) {
        home.parent.insertBefore(panel, home.nextSibling);
    } else {
        panel.remove();
    }
}

export function restoreDetachedPanelsIn(root) {
    if (!root) return;
    for (const [panel, home] of [...detachedPanelHomes]) {
        if (!home.parent?.isConnected || root.contains(home.parent)) {
            restoreDetachedPanel(panel);
        }
    }
}

// パネルを切替ボタンのそばに置き、画面内に収める。配置は一度置いて
// から実測で確かめ、はみ出しがあれば直す。倍率や座標系の違いに
// 依存しない。
export function positionPanelInViewport(panel, toggle) {
    if (!panel || !toggle || panel.classList.contains('hidden')) return;
    const edgeMargin = 8;
    const gap = 6;
    const viewport = window.visualViewport;
    const viewScale = viewport?.scale || 1;
    const viewWidth = viewport?.width || window.innerWidth;
    const viewHeight = viewport?.height || window.innerHeight;
    const toggleRect = toggle.getBoundingClientRect();
    const panelWidth = Math.min(240, Math.max(0, viewWidth - edgeMargin * 2));
    panel.style.width = `${panelWidth}px`;
    panel.style.maxHeight = `${Math.max(0, viewHeight - edgeMargin * 2)}px`;
    const rect = panel.getBoundingClientRect();
    let top = toggleRect.bottom + gap;
    const postButton = toggle.closest('#left-nav, #mobile-sidebar-overlay')?.querySelector('.nav-item-post');
    const postRect = postButton?.getBoundingClientRect();
    const coversPost = postRect && top < postRect.bottom && top + rect.height > postRect.top;
    if (top + rect.height > viewHeight - edgeMargin || coversPost) {
        top = toggleRect.top - rect.height - gap;
    }
    top = Math.max(edgeMargin, Math.min(top, viewHeight - rect.height - edgeMargin));
    const left = Math.max(
        edgeMargin,
        Math.min(toggleRect.left, viewWidth - rect.width - edgeMargin),
    );
    panel.style.top = `${top}px`;
    panel.style.left = `${left}px`;
    // パネルの枠と内側余白のぶん、項目のアイコンが切替ボタンより右へずれる。
    // 切替ボタンのアイコン位置へ寄せて、サイドバーの縦軸に揃える。
    const toggleIcon = toggle.querySelector('.nav-item-icon-container') || toggle.querySelector('svg');
    const panelIcon = panel.querySelector('.nav-item-icon-container') || panel.querySelector('svg');
    if (toggleIcon && panelIcon) {
        const shiftX = toggleIcon.getBoundingClientRect().left - panelIcon.getBoundingClientRect().left;
        if (shiftX) {
            const currentLeft = Number.parseFloat(panel.style.left) || 0;
            panel.style.left = `${currentLeft + shiftX}px`;
        }
    }
    for (let i = 0; i < 2; i++) {
        const placed = panel.getBoundingClientRect();
        const overflowRight = placed.right - viewWidth + edgeMargin;
        const overflowBottom = placed.bottom - viewHeight + edgeMargin;
        // 軸合わせで左余白が 8px を下回っても、画面外へは出さない。
        const overflowLeft = 0 - placed.left;
        const overflowTop = edgeMargin - placed.top;
        if (
            overflowRight <= 0 && overflowBottom <= 0 &&
            overflowLeft <= 0 && overflowTop <= 0
        ) {
            break;
        }
        const currentTop = Number.parseFloat(panel.style.top) || 0;
        const currentLeft = Number.parseFloat(panel.style.left) || 0;
        const shift = viewScale;
        if (overflowRight > 0) {
            panel.style.left = `${currentLeft - overflowRight / shift}px`;
        } else if (overflowLeft > 0) {
            panel.style.left = `${currentLeft + overflowLeft / shift}px`;
        }
        if (overflowBottom > 0) {
            panel.style.top = `${currentTop - overflowBottom / shift}px`;
        } else if (overflowTop > 0) {
            panel.style.top = `${currentTop + overflowTop / shift}px`;
        }
    }
}

function placeNavIndicator(menu, rect) {
    let indicator = menu.querySelector(':scope > .nav-active-indicator');
    if (!indicator) {
        indicator = document.createElement('div');
        indicator.className = 'nav-active-indicator';
        indicator.setAttribute('aria-hidden', 'true');
        menu.prepend(indicator);
    }
    clearLiquidTimers(indicator);
    // タイマーだけ消すと、伸びたままの変形が残ってピルが固まる。
    // あふれメニューの組み直しが液体アニメーションの途中で走ると
    // そのままになるため、置き直すときは変形も戻す。
    indicator.style.transform = '';
    indicator.style.borderRadius = '';
    indicator.style.transition = '';
    menu.classList.add('has-nav-indicator');
    indicator.classList.add('is-instant');
    setNavIndicatorRect(indicator, rect);
    void indicator.offsetWidth;
    indicator.classList.remove('is-instant');
    return indicator;
}

// 現在の項目へピルを合わせる。slideFromRect があればその位置から滑らせる
export function syncNavIndicator(menu, slideFromRect = null) {
    if (!menu) return;
    let targetEl = menu.querySelector(':scope > a.nav-item.active');
    let onToggle = false;
    if (!targetEl) {
        // Active の項目があふれパネル内にあるときは、切替ボタンの位置に置く
        const panelActive = menu.querySelector('.nav-overflow-panel a.nav-item.active');
        const toggle = menu.querySelector('.nav-overflow-toggle');
        if (panelActive && toggle) {
            targetEl = toggle;
            onToggle = true;
        }
    }
    if (!targetEl) {
        const indicator = menu.querySelector(':scope > .nav-active-indicator');
        if (indicator) clearLiquidTimers(indicator);
        indicator?.remove();
        menu.classList.remove('has-nav-indicator');
        menu.classList.remove('has-nav-indicator-on-overflow');
        return;
    }
    menu.classList.toggle('has-nav-indicator-on-overflow', onToggle);
    if (targetEl.offsetParent === null) {
        // 隠れている項目が Active のときは、ピルを今の位置に保つ
        return;
    }
    const target = navRectInMenu(menu, targetEl);
    const targetKey = onToggle ? 'overflow-toggle' : (targetEl.getAttribute('href') || '');
    const indicator = menu.querySelector(':scope > .nav-active-indicator');
    const flyingTo = indicator ? liquidTargets.get(indicator) : null;
    if (
        flyingTo &&
        Math.abs(flyingTo.left - target.left) <= 1 &&
        Math.abs(flyingTo.top - target.top) <= 1 &&
        Math.abs(flyingTo.width - target.width) <= 1 &&
        Math.abs(flyingTo.height - target.height) <= 1
    ) {
        // 同じ行き先へ飛んでいる最中の再呼び出しでは、ピルを置き直して
        // アニメーションを切らない。
        return;
    }
    if (indicator && flyingTo) {
        // 飛んでいる最中の行き先変更は、見た目の位置から滑らせる。
        // 置き直すとピルが跳んで引っかかる。
        animateLiquidIndicator(indicator, visualRectInMenu(menu, indicator), target);
        indicator.dataset.navKey = targetKey;
        return;
    }
    if (slideFromRect) {
        // 変形中の見た目の位置を起点にする。配置の座標から始めると
        // ピルが前の項目へ跳び戻って引っかかる。
        const from =
            indicator && indicator.style.transform
                ? visualRectInMenu(menu, indicator)
                : slideFromRect;
        const moved = Math.hypot(target.left - from.left, target.top - from.top);
        if (!prefersReducedMotion() && moved > 4) {
            const nextIndicator = placeNavIndicator(menu, target);
            nextIndicator.dataset.navKey = targetKey;
            animateLiquidIndicator(nextIndicator, from, target);
        } else {
            const nextIndicator = placeNavIndicator(menu, slideFromRect);
            void nextIndicator.offsetWidth;
            nextIndicator.classList.remove('is-instant');
            setNavIndicatorRect(nextIndicator, target);
            nextIndicator.dataset.navKey = targetKey;
        }
    } else if (
        indicator &&
        indicator.dataset.navKey !== targetKey &&
        indicator.style.width &&
        !prefersReducedMotion()
    ) {
        // 項目が変わったときは、置き直しではなく今の見た目の位置から
        // 滑らせる。同じ項目のときは置き直すだけで、配置の揺れで
        // 動かさない。
        const current = {
            left: parseFloat(indicator.style.left) || 0,
            top: parseFloat(indicator.style.top) || 0,
            width: parseFloat(indicator.style.width) || 0,
            height: parseFloat(indicator.style.height) || 0,
        };
        const moved = Math.hypot(target.left - current.left, target.top - current.top);
        if (moved > 4) {
            animateLiquidIndicator(indicator, visualRectInMenu(menu, indicator), target);
            indicator.dataset.navKey = targetKey;
            return;
        }
        const nextIndicator = placeNavIndicator(menu, target);
        nextIndicator.dataset.navKey = targetKey;
    } else {
        const nextIndicator = placeNavIndicator(menu, target);
        nextIndicator.dataset.navKey = targetKey;
    }
}

// 再描画前のピルの位置と現在の項目を控える。配置の座標で控え、
// 変形中の見た目の位置は使わない
function captureNavIndicatorState(menu) {
    const indicator = menu?.querySelector(':scope > .nav-active-indicator');
    const activeItem = menu?.querySelector(':scope > a.nav-item.active');
    if (!indicator || !activeItem) return null;
    return {
        key: activeItem.getAttribute('href') || '',
        rect: {
            left: indicator.offsetLeft,
            top: indicator.offsetTop,
            width: indicator.offsetWidth,
            height: indicator.offsetHeight,
        },
    };
}

window.addEventListener('resize', () => {
    syncNavIndicator(DOM.navMenuTop);
}, { passive: true });

// 右サイドバーとあふれメニューはナビ表示のあとに読み込む。

const loadSidebarDeferred = lazyModule(() => import('./sidebarDeferred.js'));
const rightSidebarHidden = window.matchMedia?.('(max-width: 880px)');
rightSidebarHidden?.addEventListener?.('change', ({ matches }) => {
    if (!matches) void loadRightSidebar();
});
window.matchMedia?.('(max-width: 544px)')?.addEventListener?.('change', ({ matches }) => {
    if (!matches && !loadSidebarDeferred.current && lastNavStructureKey !== null) setupSidebarOverflowMenu();
});

export async function loadRightSidebar() {
    // Do not load a desktop-only sidebar on an initial narrow viewport.
    if (rightSidebarHidden?.matches && !loadSidebarDeferred.current) return;
    const module = loadSidebarDeferred.current || (await loadSidebarDeferred());
    return module.loadRightSidebar();
}

export function setupSidebarOverflowMenu(options) {
    if (loadSidebarDeferred.current) {
        loadSidebarDeferred.current.setupSidebarOverflowMenu(options);
        return;
    }
    if (isMobileSidebarViewport()) return;
    void loadSidebarDeferred().then(
        (module) => module.setupSidebarOverflowMenu(options),
        (error) => console.error(error),
    );
}

function navItemHref(item) {
    return item.dynamicHash ? `#profile/${getCurrentUser()?.id}` : item.hash;
}

function isNavItemActive(href, hash) {
    if (href === '#') return hash === '#' || hash === '';
    if (href === '#bookmarks') return hash === href || hash === '#stars';
    if (href === '#lists') return hash === href || hash.startsWith('#lists/');
    if (href === '#settings') return hash === '#settings' || hash.startsWith('#settings/');
    return hash.startsWith(href);
}

// 現在の項目とバッジを除いた、メニューの描画内容を決める要素
function navEntryStructureKey(entry) {
    const item = entry.item;
    return [
        navItemHref(item),
        item.name,
        item.icon,
        entry.overflow ? 1 : 0,
        entry.mobileOrder ?? '',
        entry.mobileHidden ? 1 : 0,
    ];
}

function navItemIconMarkup(item, isActive) {
    return isActive && item.iconFill ? item.iconFill : item.icon;
}

function replaceNavItemIcon(itemEl, item, isActive) {
    const container = itemEl.querySelector('.nav-item-icon-container');
    const current = container?.querySelector('svg');
    if (!container || !current) return;
    const holder = document.createElement('template');
    holder.innerHTML = navItemIconMarkup(item, isActive);
    const next = holder.content.firstElementChild;
    if (next) current.replaceWith(next);
}

function updateNavItemBadge(itemEl, badge) {
    const container = itemEl.querySelector('.nav-item-icon-container');
    if (!container) return;
    let badgeEl = container.querySelector('.notification-badge');
    if (badge && badge > 0) {
        if (!badgeEl) {
            badgeEl = document.createElement('span');
            badgeEl.className = 'notification-badge';
            container.appendChild(badgeEl);
        }
        const text = badge > 99 ? '99+' : String(badge);
        if (badgeEl.textContent !== text) badgeEl.textContent = text;
    } else {
        badgeEl?.remove();
    }
}

export async function updateNavAndSidebars({ badgesOnly = false } = {}) {
    // Desktop needs overflow geometry before its first visible route. Keep
    // the module out of mobile boot without adding a late desktop reflow.
    const initialDesktop = lastNavStructureKey === null && !isMobileSidebarViewport();
    if (initialDesktop) await loadSidebarDeferred().catch(error => console.error(error));
    const hash = window.location.hash || '#';
    const currentUser = getCurrentUser();
    const totalUnreadDmCount = currentUser
        ? Number(currentUser.unreadDmTotal ?? currentUser.dm_unread_count ?? 0)
        : 0;
    // 項目の定義は ALL_SIDEBAR_ITEMS に一元化し、ここでは表示可否とバッジだけを付ける。
    const menuItems = ALL_SIDEBAR_ITEMS
        .filter((item) => (!item.auth || currentUser)
            && (item.key !== 'admin_reports' || canAccessAdminReports()))
        .map((item) => ({
            key: item.key,
            name: t(item.labelKey),
            hash: item.hash,
            ...(item.dynamicHash ? { dynamicHash: true } : {}),
            icon: item.icon,
            ...(item.iconFill ? { iconFill: item.iconFill } : {}),
            ...(item.key === 'notifications'
                ? { badge: currentUser.notification_unread_count }
                : item.key === 'dm'
                    ? { badge: totalUnreadDmCount }
                    : {}),
        }));

    const sideMenu = getSavedSideMenu();
    const pcZones = applySideMenuZones(menuItems, sideMenu.pc);
    const mobileZones = applySideMenuZones(menuItems, sideMenu.mobile);
    const mobileHiddenKeys = new Set(mobileZones.moreItems.map((item) => item.key));
    // モバイルでは下段バーがPCのDOMをCSSのorderで並べ替えるため、並び順を項目に焼き付ける。
    const mobileOrderOf = new Map(
        [...mobileZones.barItems, ...mobileZones.moreItems].map((item, index) => [
            item.key,
            index,
        ]),
    );
    const toPcEntries = (items, overflow) =>
        items.map((item) => ({
            item,
            overflow,
            mobileOrder: mobileOrderOf.get(item.key) ?? 0,
            mobileHidden: mobileHiddenKeys.has(item.key),
        }));
    const toDrawerEntries = (items, overflow) =>
        items.map((item) => ({ item, overflow }));

    // どの項目にも当てはまらない画面（ポスト詳細・検索など）では、直前の項目の
    // アクティブ表示を保つ。当てはまる項目があるときだけ切り替える。
    const allEntries = [
        ...pcZones.barItems,
        ...pcZones.moreItems,
    ].map((item) => ({ item }));
    const matchedEntry = allEntries.find((entry) =>
        isNavItemActive(navItemHref(entry.item), hash),
    );
    // ドックに項目のない画面（ルール・ドキュメント・管理など）は、
    // 前の画面の項目を点けたままにしない。
    const standaloneScreen = /^#(?:stages|stage\/|rule|docs|admin)/.test(hash);
    if (matchedEntry) lastActiveNavHref = navItemHref(matchedEntry.item);
    else if (standaloneScreen) lastActiveNavHref = null;
    const entryHrefs = new Set(
        allEntries.map((entry) => navItemHref(entry.item)),
    );
    const effectiveActiveHref =
        lastActiveNavHref && entryHrefs.has(lastActiveNavHref)
            ? lastActiveNavHref
            : null;
    const isEntryActive = (href) => href === effectiveActiveHref;

    const renderMenuMarkup = (entries) => `${entries
        .map((entry) => {
            const item = entry.item;
            // プロフィールのみIDを要するため解決してから既存のactive判定を行う
            const href = navItemHref(item);
            const isActive = isEntryActive(href);
            const mobileOrderStyle = Number.isInteger(entry.mobileOrder)
                ? ` style="--mord:${entry.mobileOrder}"`
                : '';
            return `
                <a href="${href}" class="nav-item nui-nav-item ${href === '#admin/reports' ? 'nav-item-request' : ''} ${isActive ? 'active' : ''}" aria-label="${escapeHTML(item.name)}"${
                    isActive ? ' aria-current="page"' : ''
                }${
                    entry.overflow ? ' data-menu-overflow="1"' : ''
                }${mobileOrderStyle}${entry.mobileHidden ? ' data-mobile-hidden="1"' : ''}>
                    <div class="nav-item-icon-container">
                        ${navItemIconMarkup(item, isActive)}
                        ${item.badge && item.badge > 0 ? `<span class="notification-badge">${item.badge > 99 ? '99+' : item.badge}</span>` : ''}
                    </div>
                    <span class="nav-item-text">${item.name}</span>
                </a>`;
        })
        .join('')}${
            getCurrentUser()
                ? `<button class="nav-item nav-item-post"><span class="nav-item-text">${t('composer.submit')}</span><span class="nav-item-icon">${ICONS.send}</span></button>`
                : ''
        }`;

    const pcEntries = [
        ...toPcEntries(pcZones.barItems, false),
        ...toPcEntries(pcZones.moreItems, true),
    ];
    const drawerEntries = [
        ...toDrawerEntries(pcZones.barItems, false),
        ...toDrawerEntries(pcZones.moreItems, true),
    ];
    // ドロワーはPCのサイドメニューと同じ項目・並び・格納で描く
    const mobileMenuMarkup = renderMenuMarkup(drawerEntries);
    const user = getCurrentUser();
    const dmConversationBackButtonMarkup = user
        ? `<button id="dm-conversation-back-button" class="nav-item dm-conversation-back-button nui-nav-item" data-action="history-back" data-back-fallback="#dm" aria-label="${t('common.back')}">
            <span class="nav-item-icon-container">${ICONS.back}</span>
            <span class="nav-item-text">${t('common.back')}</span>
        </button>`
        : '';
    const accountButtonMarkup = user
        ? `<button id="account-button" class="nav-item account-button nui-nav-item">
            <img ${rankAvatarAttributes(user)} ${userAvatarAttributes(user)} class="user-icon" alt="${escapeHTML(user.name)}'s icon">
            <div class="account-info">
                <span class="name">${getEmoji(escapeHTML(user.name))}</span>
                <span class="id">${escapeHTML(getUserDisplayId(user))}</span>
            </div>
        </button>`
        : '';
    // 現在の項目とバッジだけが変わったときは、項目を作り直さず今の要素を更新する
    const navStructureKey = JSON.stringify([
        ...pcEntries.map(navEntryStructureKey),
        ...drawerEntries.map(navEntryStructureKey),
        dmConversationBackButtonMarkup,
        accountButtonMarkup,
    ]);
    let inPlaceItems = null;
    if (navStructureKey === lastNavStructureKey) {
        const itemsByHref = new Map();
        const collect = root => root.querySelectorAll('a.nav-item')
            .forEach(el => itemsByHref.set(el.getAttribute('href'), el));
        collect(DOM.navMenuTop);
        for (const [panel, home] of detachedPanelHomes) {
            if (DOM.navMenuTop.contains(home.parent)) collect(panel);
        }
        if (
            pcEntries.every((entry) => itemsByHref.has(navItemHref(entry.item)))
        ) {
            inPlaceItems = itemsByHref;
        }
    }
    const prevNavIndicator = badgesOnly && inPlaceItems ? null : captureNavIndicatorState(DOM.navMenuTop);
    const restoreMoreFocus = !inPlaceItems && Boolean(document.activeElement?.closest('#nav-menu-top .nav-overflow-toggle, #nav-overflow-panel'));
    if (inPlaceItems) {
        let activeChanged = false;
        for (const entry of pcEntries) {
            const href = navItemHref(entry.item);
            const itemEl = inPlaceItems.get(href);
            const isActive = isEntryActive(href);
            if (itemEl.classList.contains('active') !== isActive) {
                activeChanged = true;
                itemEl.classList.toggle('active', isActive);
                if (isActive) itemEl.setAttribute('aria-current', 'page');
                else itemEl.removeAttribute('aria-current');
                if (entry.item.iconFill) replaceNavItemIcon(itemEl, entry.item, isActive);
            }
            if (entry.item.key === 'notifications' || entry.item.key === 'dm') {
                updateNavItemBadge(itemEl, entry.item.badge);
            }
        }
        if (DOM.navMenuTop.dataset.mobileMenuMarkup !== mobileMenuMarkup) {
            DOM.navMenuTop.dataset.mobileMenuMarkup = mobileMenuMarkup;
        }
        if (badgesOnly && !activeChanged) return;
    } else {
        restoreDetachedPanelsIn(DOM.navMenuTop);
        DOM.navLogo.innerHTML = `<a href="#" class="nav-logo-img">${renderNyaitterLogo('sidebar')}</a>`;
        DOM.navMenuTop.innerHTML = renderMenuMarkup(pcEntries);
        DOM.navMenuTop.dataset.mobileMenuMarkup = mobileMenuMarkup;

        // ヘッダーへ移した旧ボタンが残っていると ID が重複するため、先に取り除く。
        DOM.pageHeader?.querySelector(':scope > #dm-conversation-back-button')?.remove();
        DOM.pageHeader?.querySelector(':scope > #account-button')?.remove();
        DOM.navMenuBottom.innerHTML =
            dmConversationBackButtonMarkup + accountButtonMarkup;
        const accountButton = DOM.navMenuBottom.querySelector('#account-button');
        accountButton?.addEventListener('pointerdown', () => {
            if (isMobileSidebarViewport()) preloadMobileSidebar();
        }, { passive: true });
        accountButton?.addEventListener('click', (event) => {
            if (isMobileSidebarViewport()) {
                void openMobileSidebar({ opener: event.currentTarget });
            } else void openAccountSwitcherModal();
        });
        DOM.navMenuTop
            .querySelector('.nav-item-post')
            ?.addEventListener('click', () => openPostModal());
    }
    lastNavStructureKey = navStructureKey;

    DOM.loginBanner?.classList.toggle('hidden', !!user);
    placeAccountButton();

    const postButton = document.getElementsByClassName('nav-item-post')[0];
    if (postButton) {
        // DMでは送信フォームと重なるため、右下のポストボタンだけを隠す。
        postButton.classList.toggle(
            'hidden',
            matchesMedia('(max-width: 544px)') && location.hash.startsWith('#dm'),
        );
    }

    const activeNavKey = DOM.navMenuTop
        .querySelector(':scope > a.nav-item.active')
        ?.getAttribute('href') || '';
    syncNavIndicator(
        DOM.navMenuTop,
        prevNavIndicator && prevNavIndicator.key !== activeNavKey
            ? prevNavIndicator.rect
            : null,
    );
    bindHoldableNav(DOM.navMenuTop);

    // Badge and active-route updates keep both the existing nav and its
    // anchored overflow lifecycle. Only structure or viewport changes
    // require redistributing items.
    if (!inPlaceItems) {
        const options = { restoreMoreFocus };
        if (initialDesktop && loadSidebarDeferred.current) setupSidebarOverflowMenu(options);
        else scheduleNextFrame(() => setupSidebarOverflowMenu(options));
    }
    // おすすめユーザーの取得は画面遷移を止めない。届いた時点で右側へ出す。
    void loadRightSidebar();
}

// リクエストはサイト管理者とグループのモデレーターが担当分を見るための項目。
export function canAccessAdminReports() {
    const user = getCurrentUser();
    return Boolean(user && (user.admin || user.group_moderator));
}

export function isSidebarItemAvailable(key) {
    if (key === 'admin_reports') return canAccessAdminReports();
    return true;
}

// サイドメニュー項目の一元定義。この並び順がPC既定の表示順になる。
export const ALL_SIDEBAR_ITEMS = Object.freeze([
    Object.freeze({
        key: 'home',
        name: t('nav.home'),
        labelKey: 'nav.home',
        hash: '#',
        icon: ICONS.home,
        iconFill: ICONS.home_fill,
        auth: false,
        admin: false,
        mobileBarDefault: true,
    }),
    Object.freeze({
        key: 'explore',
        name: t('nav.explore'),
        labelKey: 'nav.explore',
        hash: '#explore',
        icon: ICONS.explore,
        iconFill: ICONS.explore_fill,
        auth: false,
        admin: false,
        mobileBarDefault: true,
    }),
    Object.freeze({
        key: 'notifications',
        name: t('nav.notifications'),
        labelKey: 'nav.notifications',
        hash: '#notifications',
        icon: ICONS.notifications,
        iconFill: ICONS.notifications_fill,
        auth: true,
        admin: false,
        mobileBarDefault: true,
    }),
    Object.freeze({
        key: 'likes',
        name: t('nav.likes'),
        labelKey: 'nav.likes',
        hash: '#likes',
        icon: ICONS.likes,
        iconFill: ICONS.likes_fill,
        auth: true,
        admin: false,
        mobileBarDefault: false,
    }),
    Object.freeze({
        key: 'stars',
        name: t('nav.stars'),
        labelKey: 'nav.stars',
        hash: '#bookmarks',
        icon: ICONS.stars,
        iconFill: ICONS.stars_fill,
        auth: true,
        admin: false,
        mobileBarDefault: false,
    }),
    Object.freeze({
        key: 'lists',
        name: t('nav.lists'),
        labelKey: 'nav.lists',
        hash: '#lists',
        icon: ICONS.lists,
        iconFill: ICONS.lists_fill,
        auth: true,
        admin: false,
        mobileBarDefault: false,
    }),
    Object.freeze({
        key: 'analytics',
        name: t('nav.analytics'),
        labelKey: 'nav.analytics',
        hash: '#analytics',
        icon: ICONS.analytics,
        iconFill: ICONS.analytics_fill,
        auth: true,
        admin: false,
        mobileBarDefault: false,
    }),
    Object.freeze({
        key: 'ranking',
        name: t('nav.ranking'),
        labelKey: 'nav.ranking',
        hash: '#ranking',
        icon: ICONS.poll,
        iconFill: ICONS.poll_fill,
        auth: true,
        admin: false,
        mobileBarDefault: false,
    }),
    Object.freeze({
        key: 'dm',
        name: t('dm.fallback_title'),
        labelKey: 'nav.dm',
        hash: '#dm',
        icon: ICONS.dm,
        iconFill: ICONS.dm_fill,
        auth: true,
        admin: false,
        mobileBarDefault: true,
    }),
    Object.freeze({
        // 実際のhrefはログインユーザーIDが必要なので sidebar.js 側で解決する。
        key: 'profile',
        name: t('nav.profile'),
        labelKey: 'nav.profile',
        hash: '#profile/',
        dynamicHash: true,
        icon: ICONS.profile,
        iconFill: ICONS.profile_fill,
        auth: true,
        admin: false,
        mobileBarDefault: true,
    }),
    Object.freeze({
        key: 'settings',
        name: t('nav.settings'),
        labelKey: 'nav.settings',
        hash: '#settings',
        icon: ICONS.settings,
        iconFill: ICONS.settings_fill,
        auth: true,
        admin: false,
        mobileBarDefault: true,
    }),
    Object.freeze({
        key: 'spaces',
        name: t('nav.spaces'),
        labelKey: 'nav.spaces',
        hash: '#stages',
        icon: ICONS.megaphone,
        iconFill: ICONS.megaphone_fill,
        auth: true,
        admin: false,
        mobileBarDefault: false,
    }),
    Object.freeze({
        key: 'groups',
        name: t('nav.groups'),
        labelKey: 'nav.groups',
        hash: '#groups',
        icon: ICONS.group,
        iconFill: ICONS.group_fill,
        auth: true,
        admin: false,
        mobileBarDefault: false,
    }),
    Object.freeze({
        key: 'hub',
        name: t('nav.hub'),
        labelKey: 'nav.hub',
        hash: '#hub',
        icon: ICONS.hub,
        auth: true,
        admin: false,
        mobileBarDefault: false,
    }),
    Object.freeze({
        key: 'admin_reports',
        name: t('dm.request_suffix'),
        labelKey: 'nav.admin_reports',
        hash: '#admin/reports',
        icon: ICONS.inbox,
        iconFill: ICONS.inbox_fill,
        auth: true,
        admin: false,
        mobileBarDefault: false,
    }),
]);

export const SIDEBAR_ITEM_KEYS = Object.freeze(
    ALL_SIDEBAR_ITEMS.map((item) => item.key),
);

const KNOWN_KEYS = new Set(SIDEBAR_ITEM_KEYS);
const OUTLETS = Object.freeze(['pc', 'mobile']);

const MOBILE_BAR_KEYS = Object.freeze(
    ALL_SIDEBAR_ITEMS.filter((item) => item.mobileBarDefault).map((item) => item.key),
);
const MOBILE_MORE_KEYS = Object.freeze(
    ALL_SIDEBAR_ITEMS.filter((item) => !item.mobileBarDefault).map((item) => item.key),
);

export const DEFAULT_SIDEBAR = Object.freeze({
    pc: Object.freeze({
        bar: Object.freeze(SIDEBAR_ITEM_KEYS.filter((key) => !['lists', 'analytics', 'hub'].includes(key))),
        more: Object.freeze(['lists', 'analytics', 'hub']),
    }),
    mobile: Object.freeze({
        bar: Object.freeze([...MOBILE_BAR_KEYS]),
        more: Object.freeze([...MOBILE_MORE_KEYS]),
    }),
});

function knownKeyList(value) {
    if (!Array.isArray(value)) return [];
    const seen = [];
    const seenSet = new Set();
    value.forEach((entry) => {
        if (typeof entry !== 'string') return;
        if (!KNOWN_KEYS.has(entry)) return;
        if (seenSet.has(entry)) return;
        seenSet.add(entry);
        seen.push(entry);
    });
    return seen;
}

function defaultZone(outlet) {
    return {
        bar: [...DEFAULT_SIDEBAR[outlet].bar],
        more: [...DEFAULT_SIDEBAR[outlet].more],
    };
}

function readZoneLists(source) {
    if (!source || typeof source !== 'object') return { bar: [], more: [] };
    return { bar: knownKeyList(source.bar), more: knownKeyList(source.more) };
}

function normalizeZone(lists, outlet) {
    const { bar, more: listedMore } = lists;
    if (bar.length === 0 && listedMore.length === 0) return defaultZone(outlet);
    const placed = new Set(bar);
    // 両ゾーンに同じキーが来た場合はbar側を優先し、重複を落とす
    const more = listedMore.filter((key) => {
        if (placed.has(key)) return false;
        placed.add(key);
        return true;
    });
    // 設定に載っていない項目は、その出口の既定のゾーン末尾に補完する
    const defaultBar = new Set(DEFAULT_SIDEBAR[outlet].bar);
    const missingBar = [];
    const missingMore = [];
    SIDEBAR_ITEM_KEYS.filter((key) => !placed.has(key)).forEach((key) => {
        (defaultBar.has(key) ? missingBar : missingMore).push(key);
    });
    return { bar: [...bar, ...missingBar], more: [...more, ...missingMore] };
}

export function normalizeSideMenu(raw) {
    const result = {};
    OUTLETS.forEach((outlet) => {
        result[outlet] = normalizeZone(readZoneLists(raw?.[outlet]), outlet);
    });
    return result;
}

function hasSideMenu(saved) {
    return OUTLETS.some((outlet) => {
        const lists = readZoneLists(saved?.[outlet]);
        return lists.bar.length > 0 || lists.more.length > 0;
    });
}

function isDefaultZone(outlet, zone) {
    const fallback = DEFAULT_SIDEBAR[outlet];
    return (
        zone.bar.length === fallback.bar.length &&
        zone.bar.every((key, index) => key === fallback.bar[index]) &&
        zone.more.length === fallback.more.length &&
        zone.more.every((key, index) => key === fallback.more[index])
    );
}

function isDefaultSideMenu(menu) {
    return OUTLETS.every((outlet) => isDefaultZone(outlet, menu[outlet]));
}

function mirrorKey(userId) {
    return `nyaitter_side_menu_${userId}`;
}

export function readSideMenuMirror(userId) {
    try {
        const stored = localStorage.getItem(mirrorKey(userId));
        if (!stored) return null;
        return JSON.parse(stored);
    } catch (_) {
        return null;
    }
}

export function writeSideMenuMirror(userId, value) {
    try {
        localStorage.setItem(mirrorKey(userId), JSON.stringify(value));
    } catch (_) {}
}

export function getSavedSideMenu() {
    const user = getCurrentUser();
    const userId = user?.id ?? 'guest';
    const saved = user?.settings?.side_menu;
    if (hasSideMenu(saved)) {
        // サーバー設定が最優先。認識できるなら既定と同一でも採用する。
        return normalizeSideMenu(saved);
    }
    const mirrored = normalizeSideMenu(readSideMenuMirror(userId));
    if (!isDefaultSideMenu(mirrored)) return mirrored;
    return normalizeSideMenu(DEFAULT_SIDEBAR);
}

export function applySideMenuZones(candidates, zones) {
    const items = Array.isArray(candidates) ? candidates : [];
    const barKeys = Array.isArray(zones?.bar) ? zones.bar : [];
    const moreKeys = Array.isArray(zones?.more) ? zones.more : [];

    const indexQueues = new Map();
    items.forEach((item, index) => {
        const key = item?.key;
        if (typeof key !== 'string') return;
        if (!indexQueues.has(key)) indexQueues.set(key, []);
        indexQueues.get(key).push(index);
    });

    const barItems = [];
    const moreItems = [];
    const used = new Set();
    const pull = (key, target) => {
        const queue = indexQueues.get(key);
        if (!Array.isArray(queue)) return;
        while (queue.length > 0) {
            const index = queue.shift();
            if (used.has(index)) continue;
            used.add(index);
            target.push(items[index]);
            return;
        }
    };

    barKeys.forEach((key) => pull(key, barItems));
    moreKeys.forEach((key) => pull(key, moreItems));
    // どちらのゾーンにも無いキーの候補はbar末尾に残し、項目を落とさない
    items.forEach((item, index) => {
        if (!used.has(index)) barItems.push(item);
    });

    return { barItems, moreItems };
}
