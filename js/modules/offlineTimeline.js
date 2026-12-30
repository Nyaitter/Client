import { isOfflineTimelineKey } from '../utils/homeTimelineTabs.js';

const STORAGE_KEY = 'nyaitter_offline_timeline';
const MAX_TABS = 6;
const MAX_POSTS = 50;
const MAX_TAB_LENGTH = 250_000;

function read() {
    try {
        const data = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
        if (Array.isArray(data.tabs)) data.tabs = data.tabs.filter(tab => isOfflineTimelineKey(tab?.key));
        return data;
    } catch {
        return {};
    }
}

function write(value) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
        // 空き容量がない場合は前回の保存分を使う。
    }
}

export function isOffline(error) {
    if (error?.name === 'AbortError') return false;
    return globalThis.navigator?.onLine === false || error instanceof TypeError
        || Number(error?.status) === 503;
}

export function rememberTimelineViewer(user) {
    const previous = read();
    if (user?.id == null || user.freeze) {
        try {
            localStorage.removeItem(STORAGE_KEY);
        } catch {
            // ストレージが無効な場合は保存分も利用できない。
        }
        return;
    }
    const viewer = { id: user.id, name: user.name, handle: user.handle, avatar: user.avatar };
    if (user.settings?.home_tabs || user.settings?.home_group_tabs || user.settings?.home_list_tabs) {
        viewer.settings = {
            home_tabs: user.settings.home_tabs,
            home_group_tabs: user.settings.home_group_tabs,
            home_list_tabs: user.settings.home_list_tabs,
        };
    }
    write({ viewer, tabs: previous.viewer?.id === viewer.id ? previous.tabs : [] });
}

export function getOfflineTimelineViewer() {
    const { viewer, tabs } = read();
    return tabs?.length ? viewer : null;
}

export function clearOfflineTimelineViewer(userId) {
    if (String(read().viewer?.id) === String(userId)) rememberTimelineViewer(null);
}

export function saveOfflineTimeline(viewerId, key, posts, users, groupName, realtimeIds = []) {
    if (!isOfflineTimelineKey(key)) return;
    const { viewer, tabs = [] } = read();
    if (viewer?.id !== viewerId || viewerId == null) return;
    const entry = { key, posts: posts.slice(0, MAX_POSTS), users, groupName };
    const pending = new Set(realtimeIds);
    if (pending.size) entry.realtimeIds = entry.posts.map(({ id }) => String(id)).filter((id) => pending.has(id));
    while (entry.posts.length && JSON.stringify(entry).length > MAX_TAB_LENGTH) {
        entry.posts.pop();
    }
    if (JSON.stringify(entry).length > MAX_TAB_LENGTH || (posts.length && !entry.posts.length)) return;
    write({ viewer, tabs: [entry, ...tabs.filter((tab) => tab.key !== key)].slice(0, MAX_TABS) });
}

export function getOfflineTimeline(viewerId, key) {
    const { viewer, tabs = [] } = read();
    return viewerId != null && viewer?.id === viewerId
        ? tabs.find((tab) => tab.key === key)
        : undefined;
}

export function removeOfflineTimelinePost(postId) {
    const targetId = String(postId);
    const data = read();
    if (!Array.isArray(data.tabs)) return;
    let changed = false;
    const tabs = data.tabs.map((tab) => {
        const posts = Array.isArray(tab?.posts)
            ? tab.posts.filter((post) => String(post?.id) !== targetId)
            : tab?.posts;
        const realtimeIds = Array.isArray(tab?.realtimeIds)
            ? tab.realtimeIds.filter((id) => String(id) !== targetId)
            : tab?.realtimeIds;
        if (posts === tab?.posts && realtimeIds === tab?.realtimeIds) return tab;
        changed = true;
        const next = { ...tab, posts };
        if (realtimeIds !== undefined) next.realtimeIds = realtimeIds;
        return next;
    });
    if (changed) write({ ...data, tabs });
}

export function getOfflineTimelineGroups(viewerId) {
    const { viewer, tabs = [] } = read();
    if (viewerId == null || viewer?.id !== viewerId) return [];
    const groups = new Map();
    for (const { key, groupName } of tabs) {
        const [tab] = JSON.parse(key);
        if (tab.startsWith('group:') && groupName) groups.set(tab.slice(6), groupName);
    }
    return [...groups].map(([id, name]) => ({ id, name }));
}

export function getOfflineTimelineLists(viewerId) {
    const { viewer, tabs = [] } = read();
    if (viewerId == null || viewer?.id !== viewerId) return [];
    const lists = new Map();
    for (const { key, groupName } of tabs) {
        const [tab] = JSON.parse(key);
        if (tab.startsWith('list:') && groupName) lists.set(tab.slice(5), groupName);
    }
    return [...lists].map(([id, name]) => ({ id, name }));
}

export function isTimelineReadOnly(container) {
    return globalThis.navigator?.onLine === false
        || globalThis.document?.documentElement?.dataset.offlineSession === 'true'
        || Boolean(container.closest('[data-timeline-offline]'));
}
