// 円形の広がりで表示を切り替える。翻訳とカラーテーマの切替で使う。
// origin は円の中心で、root のときは画面上の位置、element のときは
// 切り替える要素の中での位置を渡す。対応していないブラウザや、
// 動きを減らす設定のときは、すぐ切り替える。

export function circularViewTransition(origin, update, { scope = 'root', durationMs = 500 } = {}) {
    const root = document.documentElement;
    const supported =
        typeof document !== 'undefined' &&
        typeof document.startViewTransition === 'function' &&
        root.dataset.uiStyle === 'modern' &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!supported) {
        update();
        return null;
    }
    const scopeClass = scope === 'element' ? 'modern-vt-element' : 'modern-vt-root';
    root.style.setProperty('--vt-x', `${origin.x}px`);
    root.style.setProperty('--vt-y', `${origin.y}px`);
    root.style.setProperty('--vt-duration', `${durationMs}ms`);
    root.classList.add(scopeClass);
    let transition = null;
    try {
        transition = document.startViewTransition(() => {
            update();
        });
    } catch (_) {
        root.classList.remove(scopeClass);
        update();
        return null;
    }
    transition.finished.then(
        () => root.classList.remove(scopeClass),
        () => root.classList.remove(scopeClass),
    );
    return transition;
}

export function centerOf(element) {
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}
