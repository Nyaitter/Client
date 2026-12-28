import { getCurrentUser } from '../../state.js';

export const DEFAULT_HOME_TABS = Object.freeze(['foryou', 'following', 'announce', 'groups']);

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
    const validKeys = ['all', 'foryou', 'following', 'announce', 'groups'];
    const filtered = tabs.filter((key) => validKeys.includes(key));
    return filtered;
}

export function toHomeTabIds(list) {
    if (!Array.isArray(list)) return [];
    return [...new Set(list
        .filter((value) => typeof value === 'string' || typeof value === 'number')
        .map(String)
        .filter(Boolean))];
}

function getSavedCollectionTabPrefs(key, visibility) {
    const user = getCurrentUser();
    let prefs = user?.settings?.[key];
    if (!prefs || typeof prefs !== 'object') {
        try {
            prefs = JSON.parse(localStorage.getItem(`nyaitter_${key}_${user?.id ?? 'guest'}`));
        } catch (_) {}
    }
    return { order: toHomeTabIds(prefs?.order), [visibility]: toHomeTabIds(prefs?.[visibility]) };
}

export function getSavedHomeGroupTabs() {
    return getSavedCollectionTabPrefs('home_group_tabs', 'hidden');
}

export function getSavedHomeListTabs() {
    return getSavedCollectionTabPrefs('home_list_tabs', 'visible');
}

export function sortHomeTabItemsByOrder(items, order) {
    const byId = new Map(items.map((item) => [String(item.id), item]));
    const sorted = [];
    for (const id of order) {
        const item = byId.get(id);
        if (item) {
            sorted.push(item);
            byId.delete(id);
        }
    }
    return [...sorted, ...byId.values()];
}

export function sortHomeGroupsByOrder(groups, order) {
    return sortHomeTabItemsByOrder(groups, order);
}

export function applyHomeGroupTabPrefs(groups, prefs) {
    const hidden = new Set(prefs?.hidden ?? []);
    return sortHomeTabItemsByOrder(groups, prefs?.order ?? []).filter(
        (group) => !hidden.has(String(group.id)),
    );
}

export function applyHomeListTabPrefs(lists, prefs) {
    const visible = new Set(prefs?.visible ?? []);
    return sortHomeTabItemsByOrder(lists, prefs?.order ?? []).filter(
        (list) => visible.has(String(list.id)),
    );
}

export async function getHomeLists(signal) {
    const listsApi = globalThis.NyaitterClientInstance?.lists;
    if (!listsApi) return [];
    async function collect(fetchPage) {
        const items = [];
        const seenCursors = new Set();
        let cursor;
        do {
            signal?.throwIfAborted();
            const page = await fetchPage({ cursor });
            items.push(...(Array.isArray(page?.lists) ? page.lists : []));
            cursor = page?.next_cursor;
            if (cursor && seenCursors.has(cursor)) throw new Error('Repeated list cursor');
            if (cursor) seenCursors.add(cursor);
        } while (cursor);
        signal?.throwIfAborted();
        return items;
    }
    const [owned, subscribed] = await Promise.all([
        collect((params) => listsApi.list(params)),
        collect((params) => listsApi.subscriptions(params)),
    ]);
    const ownedIds = new Set(owned.map((list) => String(list.id)));
    const seen = new Set();
    const merged = [];
    for (const list of [...owned, ...subscribed]) {
        const id = String(list.id);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        merged.push(list);
    }
    return merged.sort((a, b) => Number(ownedIds.has(String(b.id))) - Number(ownedIds.has(String(a.id))));
}
