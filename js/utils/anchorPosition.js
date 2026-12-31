// position: fixed は、transform / filter / backdrop-filter を持つ先祖があると
// その先祖を基準に置かれる（モーダルの開閉アニメなど）。見つけたら、その
// 先祖の枠と倍率で視覚座標を割り戻す。持たないときは null。
function getFixedContainingBlock(element) {
    let node = element.parentElement;
    while (node && node !== document.documentElement) {
        const style = getComputedStyle(node);
        if (
            style.transform !== 'none' ||
            style.filter !== 'none' ||
            style.perspective !== 'none' ||
            (style.backdropFilter && style.backdropFilter !== 'none') ||
            /transform|filter|perspective/.test(style.willChange || '')
        ) {
            return node;
        }
        node = node.parentElement;
    }
    return null;
}

// 出てくるときの scale アニメーションが乗った大きさで測ると、実際より
// 小さく見える。置くときに使う大きさは、変形を外した値にする。
function getElementScale(element) {
    const transform = getComputedStyle(element).transform;
    if (!transform || transform === 'none') return 1;
    const match = transform.match(/^matrix\(([^)]+)\)$/);
    if (!match) return 1;
    const parts = match[1].split(',').map((value) => Number.parseFloat(value));
    const scale = Math.hypot(parts[0] || 1, parts[1] || 0);
    return Number.isFinite(scale) && scale > 0.01 ? scale : 1;
}

/**
 * トリガー要素に相対してメニューを画面内に配置する。
 * 上下左右の反転と画面外へのクランプを自動で行う。
 */
export function positionElementRelativeToAnchor(
    element,
    anchor,
    {
        placement = 'bottom-end', // 'bottom-end' | 'bottom-start' | 'top-end' | 'top-start'
        margin = 8,
        gap = 6,
        useFixed = false,
        avoidAnchor = false,
        signal = null,
        // 置き直しの再帰を1回で止めるための印。呼び出し側は指定しない。
        settled = false,
    } = {},
) {
    if (!element || !anchor || signal?.aborted) return;

    const inTopLayer = element.showPopover && element.matches(':popover-open');
    const inFullComposer = useFixed && element.closest('#post-modal')
        && window.matchMedia('(max-width: 544px)').matches;
    const viewport = inTopLayer || inFullComposer ? window.visualViewport : null;
    const viewportWidth = viewport?.width || window.innerWidth || document.documentElement.clientWidth || 360;
    const viewportHeight = viewport?.height || window.innerHeight || document.documentElement.clientHeight || 640;
    const viewportLeft = viewport?.offsetLeft ?? 0;
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportRight = viewportLeft + viewportWidth;
    const viewportBottom = viewportTop + viewportHeight;
    const scrollX = useFixed ? 0 : (window.scrollX || window.pageXOffset || 0);
    const scrollY = useFixed ? 0 : (window.scrollY || window.pageYOffset || 0);

    const maxAllowedWidth = Math.max(120, viewportWidth - margin * 2);
    const maxAllowedHeight = Math.max(120, viewportHeight - margin * 2);

    element.style.maxWidth = `${maxAllowedWidth}px`;
    // CSS で max-height が指定されている要素は、その上限を優先する。
    element.style.maxHeight = '';
    const cssMaxHeight = Number.parseFloat(getComputedStyle(element).maxHeight);
    const viewportMaxHeight = maxAllowedHeight;
    element.style.maxHeight = `${Number.isFinite(cssMaxHeight) && cssMaxHeight > 0 ? Math.min(viewportMaxHeight, cssMaxHeight) : viewportMaxHeight}px`;
    element.style.position = useFixed ? 'fixed' : 'absolute';

    const anchorRect = anchor.getBoundingClientRect();
    const menuRect = element.getBoundingClientRect();
    const elementScale = getElementScale(element);
    const menuWidth = (menuRect.width || element.offsetWidth || 180) / elementScale;
    let menuHeight = (menuRect.height || element.offsetHeight || 120) / elementScale;

    const preferTop = placement.startsWith('top');
    const spaceBelow = viewportBottom - anchorRect.bottom - gap - margin;
    const spaceAbove = anchorRect.top - viewportTop - gap - margin;

    const placeAbove = preferTop
        ? spaceAbove >= menuHeight || spaceAbove >= spaceBelow
        : spaceBelow < menuHeight && spaceAbove > spaceBelow;
    const availableHeight = placeAbove ? spaceAbove : spaceBelow;
    if (avoidAnchor && availableHeight > 0 && menuHeight > availableHeight) {
        element.style.maxHeight = `${availableHeight}px`;
        menuHeight = availableHeight;
    }
    const top = placeAbove ? anchorRect.top - menuHeight - gap : anchorRect.bottom + gap;

    let left;
    const preferEnd = placement.endsWith('end');
    if (preferEnd) {
        left = anchorRect.right - menuWidth;
        if (left < viewportLeft + margin) {
            left = anchorRect.left;
        }
    } else {
        left = anchorRect.left;
        if (left + menuWidth > viewportRight - margin) {
            left = anchorRect.right - menuWidth;
        }
    }

    const clampedTop = Math.max(viewportTop + margin, Math.min(top, viewportBottom - menuHeight - margin));
    const clampedLeft = Math.max(viewportLeft + margin, Math.min(left, viewportRight - menuWidth - margin));

    // fixed の基準が変形した先祖になっているときは、その枠の分を引いて
    // 先祖の倍率で割る。そうしないと画面の別の場所へ飛ぶ。
    const containingBlock = useFixed && !inTopLayer ? getFixedContainingBlock(element) : null;
    if (containingBlock) {
        const blockRect = containingBlock.getBoundingClientRect();
        const blockWidth = containingBlock.offsetWidth || blockRect.width;
        const blockScale = blockRect.width && blockWidth ? blockRect.width / blockWidth : 1;
        element.style.top = `${Math.round((clampedTop - blockRect.top) / blockScale)}px`;
        element.style.left = `${Math.round((clampedLeft - blockRect.left) / blockScale)}px`;
    } else {
        element.style.top = `${Math.round(scrollY + clampedTop)}px`;
        element.style.left = `${Math.round(scrollX + clampedLeft)}px`;
    }
    element.style.right = 'auto';
    element.style.bottom = 'auto';

    // 中身の折り返しや画像の読み込みで、置いた直後に大きさが変わることがある。
    // そのままだとアンカー行に重なるので、次のフレームで一度だけ測り直し、
    // 大きさが変わっていたら置き直す。
    if (!settled) {
        requestAnimationFrame(() => {
            if (signal?.aborted || !element.isConnected || element.getClientRects().length === 0) return;
            const rect = element.getBoundingClientRect();
            const scale = getElementScale(element);
            if (
                Math.abs(rect.height / scale - menuHeight) > 0.5 ||
                Math.abs(rect.width / scale - menuWidth) > 0.5
            ) {
                positionElementRelativeToAnchor(element, anchor, {
                    placement,
                    margin,
                    gap,
                    useFixed,
                    avoidAnchor,
                    signal,
                    settled: true,
                });
            }
        });
    }
}

export function trackAnchoredElement(position, signal) {
    position();
    window.addEventListener('resize', position, { signal });
    window.visualViewport?.addEventListener('resize', position, { signal });
    window.visualViewport?.addEventListener('scroll', position, { signal });
    window.addEventListener('scroll', position, { capture: true, signal });
}

// A surface can move from an anchored popover back to normal document flow.
export function clearAnchoredElementPosition(element) {
    for (const name of ['position', 'top', 'right', 'bottom', 'left', 'max-width', 'max-height']) {
        element.style.removeProperty(name);
    }
}
