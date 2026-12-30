export const DEFAULT_HOME_TABS = Object.freeze(['foryou', 'following', 'announce', 'groups']);

export function sanitizeHomeTabs(tabs) {
    return [...new Set(Array.isArray(tabs) ? tabs.filter(tab => DEFAULT_HOME_TABS.includes(tab)) : [])];
}

export function isHomeTimelineTab(tab) {
    return typeof tab === 'string' && (
        ['foryou', 'following', 'announce'].includes(tab) || /^(group|list):.+$/.test(tab)
    );
}

export function isHomeTimelineCacheTab(tab) {
    return isHomeTimelineTab(tab) || tab === 'following:following' || tab === 'following:friends';
}

export function isOfflineTimelineKey(key) {
    try {
        const [tab] = JSON.parse(key);
        return isHomeTimelineTab(tab);
    } catch {
        return false;
    }
}
