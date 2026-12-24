const cleanups = new WeakMap();

export function stopModernActionMotion(button) {
    cleanups.get(button)?.();
}

export function playModernActionMotion(button, effect) {
    if (!button?.isConnected || document.documentElement.dataset.uiStyle !== 'modern'
        || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    stopModernActionMotion(button);
    const finish = (event) => {
        if (event.animationName === `modern-action-${effect}`) clear();
    };
    const clear = () => {
        button.removeEventListener('animationend', finish);
        button.removeEventListener('animationcancel', finish);
        button.removeAttribute('data-modern-action');
        cleanups.delete(button);
    };

    cleanups.set(button, clear);
    button.addEventListener('animationend', finish);
    button.addEventListener('animationcancel', finish);
    button.dataset.modernAction = effect;
}
