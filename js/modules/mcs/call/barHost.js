let container;
let slot;

export function callBarContainer() {
    if (!container) {
        container = document.createElement('div');
        container.id = 'call-floating-bars';
        container.className = 'call-floating-bars';
    }
    const host = slot || document.body;
    if (container.parentNode !== host) host.append(container);
    return container;
}

// スレッドの切り替え中は、直近に開いたスレッドがバーを引き継ぐ。
export function setCallBarSlot(element) {
    slot = element;
    if (container) callBarContainer();
    return () => {
        if (slot !== element) return;
        slot = null;
        if (container) callBarContainer();
    };
}
