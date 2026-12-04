import { t } from '../../modules/i18n.js';
import { getCurrentUser } from '../../state.js';

export const ALL_HOME_TABS = Object.freeze([
    Object.freeze({ key: 'all', name: t('timeline.tab.all'), description: t('hometabs.desc_all') }),
    Object.freeze({ key: 'foryou', name: t('timeline.tab.foryou'), description: t('hometabs.desc_foryou') }),
    Object.freeze({ key: 'following', name: t('timeline.tab.following'), description: t('hometabs.desc_following') }),
    Object.freeze({ key: 'announce', name: t('timeline.tab.announce_info'), description: t('hometabs.desc_announce') }),
    Object.freeze({ key: 'groups', name: t('nav.groups'), description: t('hometabs.desc_groups') }),
]);

export const DEFAULT_HOME_TABS = Object.freeze(['foryou', 'all', 'following', 'announce', 'groups']);

export function getSavedHomeTabs() {
    const user = getCurrentUser();
    const userId = user?.id ?? 'guest';
    let tabs = null;
    if (Array.isArray(user?.settings?.home_tabs) && user.settings.home_tabs.length > 0) {
        tabs = user.settings.home_tabs;
    } else {
        try {
            const stored = localStorage.getItem(`nyaitter_home_tabs_${userId}`);
            if (stored) {
                const parsed = JSON.parse(stored);
                if (Array.isArray(parsed) && parsed.length > 0) tabs = parsed;
            }
        } catch (_) {}
    }
    if (!tabs) return [...DEFAULT_HOME_TABS];
    const validKeys = ALL_HOME_TABS.map((tab) => tab.key);
    const filtered = tabs.filter((key) => validKeys.includes(key));
    return filtered.length > 0 ? filtered : [...DEFAULT_HOME_TABS];
}

function toGroupIdList(list) {
    if (!Array.isArray(list)) return [];
    return list
        .map((value) => String(value))
        .filter((value, index, array) => value && array.indexOf(value) === index);
}

export function getSavedHomeGroupTabs() {
    const user = getCurrentUser();
    const userId = user?.id ?? 'guest';
    let prefs = null;
    if (user?.settings?.home_group_tabs && typeof user.settings.home_group_tabs === 'object') {
        prefs = user.settings.home_group_tabs;
    } else {
        try {
            const stored = localStorage.getItem(`nyaitter_home_group_tabs_${userId}`);
            if (stored) {
                const parsed = JSON.parse(stored);
                if (parsed && typeof parsed === 'object') prefs = parsed;
            }
        } catch (_) {}
    }
    return { order: toGroupIdList(prefs?.order), hidden: toGroupIdList(prefs?.hidden) };
}

export function sortHomeGroupsByOrder(groups, order) {
    const byId = new Map(groups.map((group) => [String(group.id), group]));
    const sorted = [];
    for (const id of order) {
        const group = byId.get(id);
        if (group) {
            sorted.push(group);
            byId.delete(id);
        }
    }
    for (const group of groups) {
        if (byId.has(String(group.id))) sorted.push(group);
    }
    return sorted;
}

export function applyHomeGroupTabPrefs(groups, prefs) {
    const hidden = new Set(prefs?.hidden ?? []);
    return sortHomeGroupsByOrder(groups, prefs?.order ?? []).filter(
        (group) => !hidden.has(String(group.id)),
    );
}
