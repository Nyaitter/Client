import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { t } from './i18n.js';
import { openPostModal } from './posts.js';
import { openAccountSwitcherModal } from './auth.js';
import {
    bindHoldableNav,
    fixedPanelOrigin,
    getAppScale,
    getVisualViewportSize,
    isMobileSidebarViewport,
    syncNavIndicator,
} from './sidebar.js';
import '../iconsExtra.js';

let mobileSidebarOpen = false;
let mobileSidebarHistoryEntry = false;
let mobileSidebarAbortController = null;
let isMobileSidebarClosing = false;

export function closeMobileSidebar({ fromHistory = false } = {}) {
    const overlay = document.getElementById('mobile-sidebar-overlay');
    if (!mobileSidebarOpen && !overlay) return;
    if (isMobileSidebarClosing) return;

    isMobileSidebarClosing = true;
    mobileSidebarOpen = false;
    document.body.classList.remove('mobile-sidebar-open');
    mobileSidebarAbortController?.abort();
    mobileSidebarAbortController = null;

    if (overlay) {
        overlay.classList.add('is-closing');
        const finishClose = () => {
            overlay.remove();
            isMobileSidebarClosing = false;
        };
        const timer = setTimeout(finishClose, 210);
        overlay.addEventListener('animationend', () => {
            clearTimeout(timer);
            finishClose();
        }, { once: true });
    } else {
        isMobileSidebarClosing = false;
    }

    if (mobileSidebarHistoryEntry && !fromHistory) {
        mobileSidebarHistoryEntry = false;
        window.history.back();
    } else {
        mobileSidebarHistoryEntry = false;
    }
}

function setupMobileSidebarOverflow(overlay, signal) {
    const menu = overlay.querySelector('.mobile-sidebar-menu');
    const postButton = menu?.querySelector('.nav-item-post');
    const menuLinks = menu
        ? [...menu.querySelectorAll(':scope > a.nav-item')]
        : [];
    if (!menu || menuLinks.length === 0) return () => false;

    // PCと同じ基準: 固定格納はPCの「その他」ゾーンの項目だけに適用する
    const pinnedLinks = menuLinks.filter((item) =>
        item.hasAttribute('data-menu-overflow'),
    );
    const flexLinks = menuLinks.filter((item) =>
        !item.hasAttribute('data-menu-overflow'),
    );

    const overflow = document.createElement('div');
    overflow.className = 'nav-overflow-menu mobile-nav-overflow-menu nui-nav';
    overflow.innerHTML = `
        <button type="button" class="nav-item nav-overflow-toggle nui-nav-item" aria-expanded="false" aria-controls="mobile-nav-overflow-panel">
            <span class="nav-item-icon-container">${ICONS.more}</span>
            <span class="nav-item-text">${t('nav.more')}</span>
        </button>
        <div id="mobile-nav-overflow-panel" class="nav-overflow-panel hidden" role="menu"></div>`;
    const toggle = overflow.querySelector('.nav-overflow-toggle');
    const panel = overflow.querySelector('.nav-overflow-panel');
    let scheduled = false;

    const closeOverflow = () => {
        const wasOpen = overflow.classList.contains('is-open');
        overflow.classList.remove('is-open');
        panel.classList.add('hidden');
        toggle?.setAttribute('aria-expanded', 'false');
        return wasOpen;
    };
    const positionOverflowPanel = () => {
        if (!toggle || panel.classList.contains('hidden')) return;
        const edgeMargin = 8;
        const gap = 6;
        const scale = getAppScale();
        const viewport = getVisualViewportSize();
        const toggleRect = toggle.getBoundingClientRect();
        const panelWidth = Math.min(240, Math.max(0, viewport.width - edgeMargin * 2));
        panel.style.width = `${panelWidth / scale}px`;
        panel.style.maxHeight = `${Math.max(0, viewport.height - edgeMargin * 2) / scale}px`;

        // rect は視覚座標。判定は視覚座標に揃える。
        // ガラスのメニュー内では position:fixed の基準がメニューになるため、
        // style.top/left へ入れるときはメニューの位置を差し引いてから scale で割り戻す。
        const panelRect = panel.getBoundingClientRect();
        const panelHeight = panelRect.height;
        const panelWidthAfterLayout = panelRect.width;
        const origin = fixedPanelOrigin(panel);
        const originTop = origin ? origin.top : 0;
        const originLeft = origin ? origin.left : 0;
        let top = toggleRect.bottom + gap;
        if (top + panelHeight > viewport.height - edgeMargin) {
            top = toggleRect.top - panelHeight - gap;
        }
        top = Math.max(edgeMargin, Math.min(top, viewport.height - panelHeight - edgeMargin));
        const left = Math.max(
            edgeMargin,
            Math.min(toggleRect.left, viewport.width - panelWidthAfterLayout - edgeMargin),
        );
        panel.style.top = `${(top - originTop) / scale}px`;
        panel.style.left = `${(left - originLeft) / scale}px`;
    };
    const toggleOverflow = () => {
        const isOpen = overflow.classList.toggle('is-open');
        panel.classList.toggle('hidden', !isOpen);
        toggle?.setAttribute('aria-expanded', String(isOpen));
        if (isOpen) positionOverflowPanel();
    };
    const applyOverflow = () => {
        scheduled = false;
        if (!menu.isConnected) return;
        menuLinks.forEach((item) => menu.insertBefore(item, postButton || null));
        panel.replaceChildren();
        closeOverflow();
        overflow.remove();
        // 切り替えボタンを除いて収まるなら、項目は隠さない
        if (!pinnedLinks.length && menu.scrollHeight <= menu.clientHeight) return;
        menu.insertBefore(overflow, postButton || null);
        // replaceChildren() で panel から外れるため、固定項目を必ず戻す
        pinnedLinks.forEach((item) => panel.append(item));
        let visibleCount = flexLinks.length;
        while (menu.scrollHeight > menu.clientHeight && visibleCount > 0) {
            visibleCount -= 1;
            panel.prepend(flexLinks[visibleCount]);
        }
        if (!pinnedLinks.length && visibleCount === flexLinks.length) overflow.remove();
        // 項目の移動で Active の位置が変わるため、ピルを合わせ直す
        syncNavIndicator(menu);
    };
    const scheduleOverflow = () => {
        if (scheduled) return;
        scheduled = true;
        window.requestAnimationFrame(applyOverflow);
    };

    scheduleOverflow();
    window.addEventListener('resize', scheduleOverflow, { passive: true, signal });
    toggle?.addEventListener('click', (event) => {
        event.stopPropagation();
        toggleOverflow();
    }, { signal });
    document.addEventListener('click', (event) => {
        if (!overflow.contains(event.target)) closeOverflow();
    }, { signal });
    return closeOverflow;
}

export function openMobileSidebar() {
    if (!isMobileSidebarViewport()) return;
    if (mobileSidebarOpen || isMobileSidebarClosing) return;

    const overlay = document.createElement('div');
    overlay.id = 'mobile-sidebar-overlay';
    overlay.className = 'mobile-sidebar-overlay';
    const accountButton = document.getElementById('account-button');
    const mobileAccountMarkup = (accountButton?.outerHTML || '')
        .replace(
            'id="account-button" class="nav-item account-button nui-nav-item"',
            'class="nav-item account-button nui-nav-item mobile-sidebar-account-button"',
        );
    overlay.innerHTML = `
        <aside class="mobile-sidebar-panel" aria-label="${t('nav.menu')}" role="dialog" aria-modal="true">
            <div class="mobile-sidebar-content">
                <div class="mobile-sidebar-logo">${DOM.navLogo.innerHTML}</div>
                <nav class="mobile-sidebar-menu">${DOM.navMenuTop.dataset.mobileMenuMarkup || DOM.navMenuTop.innerHTML}</nav>
                <div class="mobile-sidebar-bottom">${mobileAccountMarkup}</div>
            </div>
        </aside>`;
    document.body.appendChild(overlay);
    mobileSidebarOpen = true;
    document.body.classList.add('mobile-sidebar-open');
    mobileSidebarAbortController = new AbortController();
    const { signal } = mobileSidebarAbortController;

    mobileSidebarHistoryEntry = true;
    const sidebarState = { ...(window.history.state || {}) };
    delete sidebarState.nyaitterModal;
    delete sidebarState.nyaitterModalToken;
    window.history.pushState(
        { ...sidebarState, nyaitterMobileSidebar: true },
        '',
        window.location.href,
    );

    // サイドバーの履歴は back() で戻さず、その場で消費済みにして次へ渡す。
    const consumeSidebarHistoryEntry = () => {
        closeMobileSidebar({ fromHistory: true });
        window.history.replaceState(
            { ...(window.history.state || {}), nyaitterMobileSidebar: false },
            '',
            window.location.href,
        );
    };

    overlay.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target === overlay) {
            closeMobileSidebar();
            return;
        }

        if (target.closest('.nav-item-post')) {
            event.preventDefault();
            consumeSidebarHistoryEntry();
            openPostModal();
            return;
        }
        if (target.closest('.mobile-sidebar-account-button')) {
            event.preventDefault();
            consumeSidebarHistoryEntry();
            void openAccountSwitcherModal();
            return;
        }
        const navigationItem = target.closest('a.nav-item');
        if (navigationItem) {
            event.preventDefault();
            event.stopPropagation();
            const destinationHash = navigationItem.getAttribute('href') || '#';
            consumeSidebarHistoryEntry();
            if (destinationHash !== (window.location.hash || '#')) {
                window.location.hash = destinationHash;
            }
        }
    }, { signal });
    const closeMobileSidebarOverflow = setupMobileSidebarOverflow(overlay, signal);
    const sidebarMenu = overlay.querySelector('.mobile-sidebar-menu');
    // 開くときは滑らせず、現在の項目へ即時に合わせる
    syncNavIndicator(sidebarMenu);
    bindHoldableNav(sidebarMenu);
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        if (!closeMobileSidebarOverflow()) closeMobileSidebar();
    }, { signal });

    // ポインタ側のキャンセルがタッチ側の追跡を消さないよう、入力の種類ごとに分けて扱う
    let startX = null;
    let startY = null;
    let startTime = 0;
    let swipeInput = null;
    const beginSwipe = (x, y, input) => {
        startX = x;
        startY = y;
        startTime = Date.now();
        swipeInput = input;
    };
    const finishSwipe = (x, y, input) => {
        if (startX === null || startY === null || swipeInput !== input) return;
        const horizontalDistance = x - startX;
        const verticalDistance = y - startY;
        const elapsed = Date.now() - startTime;
        startX = null;
        startY = null;
        swipeInput = null;
        // 左スワイプ時にサイドバーを閉じる
        if (horizontalDistance <= -40 && (Math.abs(horizontalDistance) > Math.abs(verticalDistance) * 1.1 || elapsed < 500)) {
            closeMobileSidebar();
        }
    };
    const cancelSwipe = (input) => {
        if (swipeInput !== input) return;
        startX = null;
        startY = null;
        swipeInput = null;
    };

    // オーバーレイおよびサイドバーパネル内のどこからでも左スワイプで閉じられるようdocument全体で監視
    document.addEventListener('pointerdown', (event) => {
        if (!mobileSidebarOpen) return;
        beginSwipe(event.clientX, event.clientY, 'pointer');
    }, { signal });
    document.addEventListener('pointerup', (event) => {
        if (!mobileSidebarOpen) return;
        finishSwipe(event.clientX, event.clientY, 'pointer');
    }, { signal });
    document.addEventListener('pointercancel', () => {
        cancelSwipe('pointer');
    }, { signal });

    document.addEventListener('touchstart', (event) => {
        if (!mobileSidebarOpen) return;
        const touch = event.touches[0];
        if (touch) beginSwipe(touch.clientX, touch.clientY, 'touch');
    }, { passive: true, signal });
    document.addEventListener('touchend', (event) => {
        if (!mobileSidebarOpen) return;
        const touch = event.changedTouches[0];
        if (touch) finishSwipe(touch.clientX, touch.clientY, 'touch');
    }, { passive: true, signal });
    document.addEventListener('touchcancel', () => {
        cancelSwipe('touch');
    }, { passive: true, signal });
}

window.addEventListener('popstate', () => {
    if (mobileSidebarOpen) closeMobileSidebar({ fromHistory: true });
});

