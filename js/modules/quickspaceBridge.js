function ensureQuickSpace() {
    if (globalThis.NyaitterQuickSpace) return;
    if (document.documentElement.dataset.quickspace !== 'on') return;
    if (document.documentElement.dataset.quickspaceEmbed === '1') return;
    void import('./quickspace.js').then(({ initQuickSpace }) => {
        initQuickSpace();
    });
}

export function tryOpenQuickSpaceDetail(hash) {
    ensureQuickSpace();
    return globalThis.NyaitterQuickSpace?.tryOpenDetail?.(hash) === true;
}

export function beginQuickSpaceToastNavigation() {
    document.documentElement.dataset.quickspaceToastNav = '1';
}

export function endQuickSpaceToastNavigation() {
    delete document.documentElement.dataset.quickspaceToastNav;
}
