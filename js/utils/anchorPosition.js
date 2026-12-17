// html には zoom: var(--app-scale) が掛かっている (sidebar.js と同じ前提)。
// getBoundingClientRect() や innerWidth は zoom 後の視覚座標を返す一方、
// position: fixed/absolute の top/left は layout 座標として扱われ、描画時に
// 再度 zoom される。視覚座標をそのまま入れないよう、書き込む直前に scale で
// 割り戻す。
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

function getAppScale() {
    if (typeof document === 'undefined') return 1;
    const scale = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--app-scale'),
    );
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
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
        // 置き直しの再帰を1回で止めるための印。呼び出し側は指定しない。
        settled = false,
    } = {},
) {
    if (!element || !anchor) return;

    const scale = getAppScale();
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 360;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 640;
    const scrollX = useFixed ? 0 : (window.scrollX || window.pageXOffset || 0);
    const scrollY = useFixed ? 0 : (window.scrollY || window.pageYOffset || 0);

    const maxAllowedWidth = Math.max(120, viewportWidth - margin * 2);
    const maxAllowedHeight = Math.max(120, viewportHeight - margin * 2);

    // maxWidth/maxHeight も layout 座標なので、視覚サイズの上限を scale で割る。
    element.style.maxWidth = `${maxAllowedWidth / scale}px`;
    // CSS で max-height が指定されている要素は、その上限を優先する。
    element.style.maxHeight = '';
    const cssMaxHeight = Number.parseFloat(getComputedStyle(element).maxHeight);
    const viewportMaxHeight = maxAllowedHeight / scale;
    element.style.maxHeight = `${Number.isFinite(cssMaxHeight) && cssMaxHeight > 0 ? Math.min(viewportMaxHeight, cssMaxHeight) : viewportMaxHeight}px`;
    element.style.position = useFixed ? 'fixed' : 'absolute';

    const anchorRect = anchor.getBoundingClientRect();
    const menuRect = element.getBoundingClientRect();
    const elementScale = getElementScale(element);
    const menuWidth = (menuRect.width || element.offsetWidth || 180) / elementScale;
    const menuHeight = (menuRect.height || element.offsetHeight || 120) / elementScale;

    let top;
    const preferTop = placement.startsWith('top');
    const spaceBelow = viewportHeight - anchorRect.bottom - gap - margin;
    const spaceAbove = anchorRect.top - gap - margin;

    if (preferTop) {
        if (spaceAbove >= menuHeight || spaceAbove >= spaceBelow) {
            top = anchorRect.top - menuHeight - gap;
        } else {
            top = anchorRect.bottom + gap;
        }
    } else {
        if (spaceBelow >= menuHeight || spaceBelow >= spaceAbove) {
            top = anchorRect.bottom + gap;
        } else {
            top = anchorRect.top - menuHeight - gap;
        }
    }

    let left;
    const preferEnd = placement.endsWith('end');
    if (preferEnd) {
        left = anchorRect.right - menuWidth;
        if (left < margin) {
            left = anchorRect.left;
        }
    } else {
        left = anchorRect.left;
        if (left + menuWidth > viewportWidth - margin) {
            left = anchorRect.right - menuWidth;
        }
    }

    const clampedTop = Math.max(margin, Math.min(top, viewportHeight - menuHeight - margin));
    const clampedLeft = Math.max(margin, Math.min(left, viewportWidth - menuWidth - margin));

    // 視覚座標 (スクロール量を足したもの) を layout 座標へ戻してから書き込む。
    // fixed の基準が変形した先祖になっているときは、その枠の分を引いて
    // 先祖の倍率で割る。そうしないと画面の別の場所へ飛ぶ。
    const containingBlock = useFixed ? getFixedContainingBlock(element) : null;
    if (containingBlock) {
        const blockRect = containingBlock.getBoundingClientRect();
        const blockWidth = containingBlock.offsetWidth || blockRect.width;
        const blockScale = blockRect.width && blockWidth ? blockRect.width / blockWidth : scale;
        element.style.top = `${Math.round((clampedTop - blockRect.top) / blockScale)}px`;
        element.style.left = `${Math.round((clampedLeft - blockRect.left) / blockScale)}px`;
    } else {
        element.style.top = `${Math.round((scrollY + clampedTop) / scale)}px`;
        element.style.left = `${Math.round((scrollX + clampedLeft) / scale)}px`;
    }
    element.style.right = 'auto';
    element.style.bottom = 'auto';

    // 中身の折り返しや画像の読み込みで、置いた直後に大きさが変わることがある。
    // そのままだとアンカー行に重なるので、次のフレームで一度だけ測り直し、
    // 大きさが変わっていたら置き直す。
    if (!settled) {
        requestAnimationFrame(() => {
            if (!element.isConnected || element.getClientRects().length === 0) return;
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
                    settled: true,
                });
            }
        });
    }
}

