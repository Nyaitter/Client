import { detachedPanelHomes } from './sidebar.js';

export function detachPanelToViewport(panel, container = document.body) {
    if (!panel || detachedPanelHomes.has(panel)) return;
    detachedPanelHomes.set(panel, {
        parent: panel.parentNode,
        nextSibling: panel.nextSibling,
    });
    panel.classList.add('nav-overflow-panel-detached');
    container.appendChild(panel);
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

// Both sidebar layouts detach More to avoid clipping by the glass surfaces.
// Keep that attachment until the close motion finishes so it can be reversed.
export function createSidebarOverflowMotion({ panel, toggle, position, restore, signal }) {
    let animation;
    let open = false;
    let origin = '';
    let originX = 0, originY = 0;
    let offset = 0;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const rest = { opacity: 1, transform: 'none' };

    const cancel = () => {
        animation?.cancel();
        animation = undefined;
    };
    const collapse = () => {
        panel.classList.add('hidden');
        panel.style.removeProperty('transform-origin');
        restore();
    };
    const settle = () => {
        cancel();
        if (!open) collapse();
    };
    const currentPose = () => {
        if (!animation) return null;
        const style = getComputedStyle(panel);
        return { opacity: Number(style.opacity), transform: style.transform };
    };
    const measure = () => {
        position();
        const p = panel.getBoundingClientRect(), t = toggle.getBoundingClientRect();
        const anchor = (center, start, length) => Math.max(0, Math.min(length, center - start));
        originX = anchor(t.left + t.width / 2, p.left, p.width);
        originY = anchor(t.top + t.height / 2, p.top, p.height);
        origin = `${originX}px ${originY}px`;
        offset = p.top >= t.bottom ? -6 : p.bottom <= t.top ? 6 : 0;
        panel.style.transformOrigin = origin;
    };
    const shrunk = () => ({ opacity: 0, transform: `translateY(${offset}px) scale(.94)` });
    const play = (from, to, opening) => {
        if (reduced.matches || !panel.animate) { settle(); return; }
        const running = panel.animate([from, to], {
            duration: opening ? 180 : 140,
            easing: opening ? 'cubic-bezier(.16,1,.3,1)' : 'cubic-bezier(.4,0,1,1)',
            fill: 'both',
        });
        animation = running;
        running.finished.then(() => {
            if (animation === running) settle();
        }, () => {});
    };

    function show({ instant = false } = {}) {
        if (signal.aborted || open) return false;
        const pose = currentPose();
        cancel();
        open = true;
        panel.classList.remove('hidden');
        panel.inert = false;
        panel.removeAttribute('aria-hidden');
        toggle.setAttribute('aria-expanded', 'true');
        if (!pose) measure();
        else panel.style.transformOrigin = origin;
        if (!instant) play(pose || shrunk(), rest, true);
        return true;
    }

    function hide({ instant = false } = {}) {
        const wasOpen = open;
        if (!wasOpen && !instant) return false;
        const pose = currentPose();
        cancel();
        open = false;
        toggle.setAttribute('aria-expanded', 'false');
        panel.inert = true;
        panel.setAttribute('aria-hidden', 'true');
        if (instant || !wasOpen) collapse();
        else play(pose || rest, shrunk(), false);
        return wasOpen;
    }

    // If the drawer was still entering, its actual anchor may have moved.
    // Resolve the new resting geometry without changing the painted pose.
    function reposition() {
        if (!open) return;
        const previous = panel.getBoundingClientRect();
        const opacity = currentPose()?.opacity ?? 1;
        cancel();
        measure();
        const target = panel.getBoundingClientRect();
        if (!target.width || !target.height) return;
        const sx = previous.width / target.width, sy = previous.height / target.height;
        const dx = previous.left - target.left - originX * (1 - sx);
        const dy = previous.top - target.top - originY * (1 - sy);
        if (Math.abs(dx) < .5 && Math.abs(dy) < .5 && Math.abs(sx - 1) < .005 && Math.abs(sy - 1) < .005 && opacity === 1) return;
        play({ opacity, transform: `translate(${dx}px,${dy}px) scale(${sx},${sy})` }, rest, true);
    }
    reduced.addEventListener('change', settle, { signal });
    signal.addEventListener('abort', () => hide({ instant: true }), { once: true });
    return { show, hide, reposition };
}
