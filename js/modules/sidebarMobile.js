import { DOM } from '../dom.js';
import { ICONS } from '../icons.js';
import { t } from './i18n.js';
import { openPostModal } from './posts.js';
import { openAccountSwitcherModal } from './auth.js';
import {
    bindHoldableNav,
    detachPanelToViewport,
    isMobileSidebarViewport,
    positionPanelInViewport,
    restoreDetachedPanel,
    syncNavIndicator,
} from './sidebar.js';
import '../iconsExtra.js';

let mobileSidebarOpen = false;
let mobileSidebarHistoryEntry = false;
let mobileSidebarAbortController = null;
let isMobileSidebarClosing = false;
let sidebarOpener = null;

const FOCUSABLE = 'a[href], button:not([disabled])';

function canFocus(element) {
    return element instanceof HTMLElement && element.tabIndex >= 0 && element.getClientRects().length > 0;
}

export function closeMobileSidebar({ fromHistory = false, restoreFocus = true } = {}) {
    const overlay = document.getElementById('mobile-sidebar-overlay');
    if (!mobileSidebarOpen && !overlay) return;
    if (isMobileSidebarClosing) return;

    isMobileSidebarClosing = true;
    mobileSidebarOpen = false;
    document.body.classList.remove('mobile-sidebar-open');
    mobileSidebarAbortController?.abort();
    mobileSidebarAbortController = null;

    if (restoreFocus && canFocus(sidebarOpener)) {
        sidebarOpener.focus({ preventScroll: true });
    }
    sidebarOpener = null;
    if (overlay) {
        if (overlay.contains(document.activeElement)) document.activeElement.blur();
        overlay.inert = true;
        overlay.setAttribute('aria-hidden', 'true');
        const finishClose = () => {
            overlay.remove();
            isMobileSidebarClosing = false;
        };
        overlay.classList.add('is-closing');
        // パネルと暗転は別レイヤー。両方が終わったら外す（動かない場合は即時）。
        const animations = [...overlay.children].flatMap(node => node.getAnimations());
        if (animations.length) {
            void Promise.allSettled(animations.map(motion => motion.finished)).then(finishClose);
        } else {
            finishClose();
        }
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

function setupMobileSidebarOverflow(overlay, signal, navigate) {
    const menu = overlay.querySelector('.mobile-sidebar-menu');
    const menuLinks = menu
        ? [...menu.querySelectorAll(':scope > a.nav-item')]
        : [];
    if (!menu || menuLinks.length === 0) return null;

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
        <div id="mobile-nav-overflow-panel" class="nav-overflow-panel hidden"></div>`;
    const toggle = overflow.querySelector('.nav-overflow-toggle');
    const panel = overflow.querySelector('.nav-overflow-panel');

    const closeOverflow = ({ restoreFocus = false } = {}) => {
        const wasOpen = overflow.classList.contains('is-open');
        if (restoreFocus && wasOpen && canFocus(toggle)) toggle.focus({ preventScroll: true });
        overflow.classList.remove('is-open');
        panel.classList.add('hidden');
        restoreDetachedPanel(panel);
        toggle?.setAttribute('aria-expanded', 'false');
        return wasOpen;
    };
    const positionOverflowPanel = () => {
        if (!toggle || panel.classList.contains('hidden')) return;
        detachPanelToViewport(panel, overlay);
        positionPanelInViewport(panel, toggle);
    };
    const toggleOverflow = () => {
        if (closeOverflow({ restoreFocus: true })) return;
        overflow.classList.add('is-open');
        panel.classList.remove('hidden');
        toggle.setAttribute('aria-expanded', 'true');
        positionOverflowPanel();
        const motion = overlay.querySelector('.mobile-sidebar-panel')?.getAnimations() || [];
        if (motion.length) void Promise.allSettled(motion.map(animation => animation.finished)).then(() => {
            if (!signal.aborted) positionOverflowPanel();
        });
        panel.querySelector(FOCUSABLE)?.focus();
    };
    function applyOverflow() {
        if (!menu.isConnected || signal.aborted) return;
        const focused = document.activeElement;
        const focusWasInMenu = menu.contains(focused) || panel.contains(focused);
        const wasOpen = overflow.classList.contains('is-open');
        closeOverflow();
        menu.append(...flexLinks);
        panel.replaceChildren(...pinnedLinks);
        overflow.remove();
        const menuRect = menu.getBoundingClientRect();
        const style = getComputedStyle(menu);
        const bottom = menuRect.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom);
        if (pinnedLinks.length || flexLinks.at(-1)?.getBoundingClientRect().bottom > bottom) {
            menu.append(overflow);
            const toggleRect = toggle.getBoundingClientRect();
            if (toggleRect.bottom > bottom) {
                const split = flexLinks.findLastIndex(item => item.getBoundingClientRect().top + toggleRect.height <= bottom);
                panel.prepend(...flexLinks.slice(Math.max(0, split)));
            }
            if (wasOpen) {
                overflow.classList.add('is-open');
                panel.classList.remove('hidden');
                toggle?.setAttribute('aria-expanded', 'true');
                positionOverflowPanel();
            }
        }
        syncNavIndicator(menu);
        if (focusWasInMenu) {
            const target = [focused, toggle, overlay.querySelector('.mobile-sidebar-menu a.nav-item')].find(canFocus);
            target?.focus({ preventScroll: true });
        }
    }

    applyOverflow();
    let resizeFrame = 0;
    let menuSize = menu.getBoundingClientRect();
    const scheduleOverflow = () => {
        if (resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => {
            resizeFrame = 0;
            applyOverflow();
        });
    };
    const menuObserver = new ResizeObserver(() => {
        const nextSize = menu.getBoundingClientRect();
        if (nextSize.width === menuSize.width && nextSize.height === menuSize.height) return;
        menuSize = nextSize;
        scheduleOverflow();
    });
    menuObserver.observe(menu);
    window.addEventListener('resize', scheduleOverflow, { passive: true, signal });
    signal.addEventListener('abort', () => {
        menuObserver.disconnect();
        cancelAnimationFrame(resizeFrame);
        closeOverflow();
    }, { once: true });
    toggle?.addEventListener('click', (event) => {
        event.stopPropagation();
        toggleOverflow();
    }, { signal });
    // パネルはオーバーレイ直下へ移すため、項目のタップはここで受ける。
    panel.addEventListener('click', (event) => {
        const navigationItem = event.target.closest('a.nav-item');
        if (!navigationItem) return;
        event.preventDefault();
        event.stopPropagation();
        navigate?.(navigationItem.getAttribute('href') || '#');
    }, { signal });
    document.addEventListener('click', (event) => {
        if (!overflow.contains(event.target) && !panel.contains(event.target)) closeOverflow();
    }, { signal });
    return { close: closeOverflow, panel, toggle };
}

export function openMobileSidebar({ opener = document.activeElement } = {}) {
    if (!isMobileSidebarViewport()) return;
    if (mobileSidebarOpen || isMobileSidebarClosing) return;
    // 下部メニューが投稿エディタになっているときは、ドックへ戻す。
    document.dispatchEvent(new CustomEvent('nyaitter:close-dock-composer'));

    const overlay = document.createElement('div');
    overlay.id = 'mobile-sidebar-overlay';
    overlay.className = 'mobile-sidebar-overlay is-entering';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', t('nav.menu'));
    const accountButton = document.getElementById('account-button');
    const mobileAccountMarkup = (accountButton?.outerHTML || '')
        .replace(
            'id="account-button" class="nav-item account-button nui-nav-item"',
            'class="nav-item account-button nui-nav-item mobile-sidebar-account-button"',
        );
    overlay.innerHTML = `
        <div class="mobile-sidebar-scrim" aria-hidden="true"></div>
        <aside class="mobile-sidebar-panel">
            <div class="mobile-sidebar-content">
                <div class="mobile-sidebar-logo">
                    ${DOM.navLogo.innerHTML}
                </div>
                <nav class="mobile-sidebar-menu">${DOM.navMenuTop.dataset.mobileMenuMarkup || DOM.navMenuTop.innerHTML}</nav>
                <div class="mobile-sidebar-bottom">${mobileAccountMarkup}</div>
            </div>
        </aside>`;
    document.body.appendChild(overlay);
    mobileSidebarOpen = true;
    sidebarOpener = [opener, accountButton, DOM.navMenuTop.querySelector('a.active')].find(canFocus) || null;
    document.body.classList.add('mobile-sidebar-open');
    mobileSidebarAbortController = new AbortController();
    const { signal } = mobileSidebarAbortController;
    // 履歴からフォームのフォーカスが戻っても、背面のアプリには移さない。
    const app = document.getElementById('app-root');
    if (app && !app.inert) {
        app.inert = true;
        signal.addEventListener('abort', () => { app.inert = false; }, { once: true });
    }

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
    const consumeSidebarHistoryEntry = ({ restoreFocus = false } = {}) => {
        closeMobileSidebar({ fromHistory: true, restoreFocus });
        window.history.replaceState(
            { ...(window.history.state || {}), nyaitterMobileSidebar: false },
            '',
            window.location.href,
        );
    };

    overlay.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target === overlay || target.classList.contains('mobile-sidebar-scrim')) {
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
            navigateTo(destinationHash);
        }
    }, { signal });
    function navigateTo(destinationHash) {
        const change = destinationHash !== (window.location.hash || '#');
        consumeSidebarHistoryEntry({ restoreFocus: !change });
        if (change) window.location.hash = destinationHash;
    }
    const sidebarMenu = overlay.querySelector('.mobile-sidebar-menu');
    const sidebarPost = sidebarMenu?.querySelector('.nav-item-post');
    if (sidebarMenu && sidebarPost) sidebarMenu.after(sidebarPost);
    const overflow = setupMobileSidebarOverflow(overlay, signal, navigateTo);
    bindHoldableNav(sidebarMenu);
    [...overlay.querySelectorAll(FOCUSABLE)].find(canFocus)?.focus({ preventScroll: true });
    // 確定した初期位置からCSSで動かす。アニメーション中にDOMの配置は変えない。
    overlay.classList.remove('is-entering');

    window.addEventListener('keydown', (event) => {
        if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (!overflow?.close({ restoreFocus: true })) closeMobileSidebar();
        } else if (event.key === 'Tab') {
            const controls = [...overlay.querySelectorAll(FOCUSABLE)]
                .filter((element) => canFocus(element) && !overflow?.panel.contains(element));
            if (overflow && !overflow.panel.classList.contains('hidden')) {
                const links = [...overflow.panel.querySelectorAll(FOCUSABLE)].filter(canFocus);
                controls.splice(controls.indexOf(overflow.toggle) + 1, 0, ...links);
            }
            if (controls.length === 0) return;
            event.preventDefault();
            event.stopPropagation();
            const index = controls.indexOf(document.activeElement);
            const next = index < 0
                ? (event.shiftKey ? controls.length - 1 : 0)
                : (index + controls.length + (event.shiftKey ? -1 : 1)) % controls.length;
            controls[next].focus();
        }
    }, { capture: true, signal });

    let swipe = null;
    let suppressClick = false;
    let suppressClickTimer = 0;
    const swallowDismissClick = (event) => {
        if (!suppressClick) return;
        suppressClick = false;
        window.clearTimeout(suppressClickTimer);
        event.preventDefault();
        event.stopPropagation();
    };
    const armDismissClickSuppression = () => {
        suppressClick = true;
        window.clearTimeout(suppressClickTimer);
        // touchend はキャンセルできないことがあり、続く click が下のリンクを開く。
        document.addEventListener('click', swallowDismissClick, true);
        suppressClickTimer = window.setTimeout(() => {
            suppressClick = false;
            document.removeEventListener('click', swallowDismissClick, true);
        }, 400);
    };
    overlay.addEventListener('touchstart', (event) => {
        swipe = null;
        if (event.touches.length !== 1 || overflow?.panel.contains(event.target)) return;
        const touch = event.touches[0];
        swipe = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
    }, { passive: true, signal });
    overlay.addEventListener('touchmove', (event) => {
        if (!swipe || event.touches.length !== 1) return;
        const touch = event.touches[0];
        if (touch.identifier !== swipe.id) return;
        const dx = touch.clientX - swipe.x;
        const dy = touch.clientY - swipe.y;
        if (dx < -10 && -dx > Math.abs(dy) * 1.3 && event.cancelable) event.preventDefault();
    }, { passive: false, signal });
    overlay.addEventListener('touchend', (event) => {
        const start = swipe;
        swipe = null;
        if (!start || event.touches.length !== 0 || event.changedTouches.length !== 1) return;
        const touch = event.changedTouches[0];
        if (touch.identifier !== start.id) return;
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (dx <= -40 && -dx > Math.abs(dy) * 1.3) {
            if (event.cancelable) event.preventDefault();
            armDismissClickSuppression();
            closeMobileSidebar();
        }
    }, { passive: false, signal });
    overlay.addEventListener('touchcancel', () => { swipe = null; }, { passive: true, signal });
    window.addEventListener('resize', () => {
        if (!isMobileSidebarViewport()) closeMobileSidebar();
    }, { passive: true, signal });
}

window.addEventListener('popstate', () => {
    if (mobileSidebarOpen) closeMobileSidebar({ fromHistory: true });
});

