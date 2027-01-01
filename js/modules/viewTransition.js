let activeTransition = null;

// テーマ変更を押した位置から円形に広げる。
export function circularViewTransition(origin, update, { durationMs = 500 } = {}) {
    const root = document.documentElement;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (typeof document.startViewTransition !== 'function' || motion.matches) {
        activeTransition?.skipTransition();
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
    activeTransition = transition;
    const onPreference = () => { if (motion.matches) transition.skipTransition(); };
    const cleanup = () => {
        motion.removeEventListener('change', onPreference);
        if (activeTransition !== transition) return;
        activeTransition = null;
        root.classList.remove('modern-vt-root');
        for (const prop of ['--vt-x', '--vt-y', '--vt-duration']) root.style.removeProperty(prop);
    };
    motion.addEventListener('change', onPreference);
    transition.ready.catch(() => {});
    transition.finished.then(cleanup, cleanup);
    return transition;
}

export function centerOf(element) {
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}
