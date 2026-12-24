// テーマ変更を押した位置から円形に広げる。
export function circularViewTransition(origin, update, { durationMs = 500 } = {}) {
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
    root.style.setProperty('--vt-x', `${origin.x}px`);
    root.style.setProperty('--vt-y', `${origin.y}px`);
    root.style.setProperty('--vt-duration', `${durationMs}ms`);
    root.classList.add('modern-vt-root');
    let transition = null;
    try {
        transition = document.startViewTransition(() => {
            update();
        });
    } catch (_) {
        root.classList.remove('modern-vt-root');
        update();
        return null;
    }
    transition.finished.then(
        () => root.classList.remove('modern-vt-root'),
        () => root.classList.remove('modern-vt-root'),
    );
    return transition;
}

export function centerOf(element) {
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}
