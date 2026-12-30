import { t } from '../../modules/i18n.js';

function groupDetails(key) {
    return Object.freeze({
        get title() {
            return t(`settings.group.${key}.title`);
        },
        get description() {
            return t(`settings.group.${key}.description`);
        },
    });
}

export const SETTINGS_GROUP_DETAILS = Object.freeze({
    overview: groupDetails('overview'),
    profile: groupDetails('profile'),
    account: groupDetails('account'),
    status: groupDetails('status'),
    'status-factors': groupDetails('status-factors'),
    login: groupDetails('login'),
    privacy: groupDetails('privacy'),
    ui: groupDetails('ui'),
    home: groupDetails('home'),
    editor: groupDetails('editor'),
    messages: groupDetails('messages'),
    notifications: groupDetails('notifications'),
    usage: groupDetails('usage'),
    storage: groupDetails('storage'),
    developer: groupDetails('developer'),
    client: groupDetails('client'),
});

function categoryDetails(key) {
    return Object.freeze({
        get title() {
            return t(`settings.category.${key}.title`);
        },
        get description() {
            return t(`settings.category.${key}.description`);
        },
    });
}

// 大分類キー、カバーアイコン、中分類（キーとアイコン）の並び。
export const SETTINGS_CATEGORIES = Object.freeze([
    Object.freeze({ key: 'cat-account', name: 'account', icon: 'profile', groups: Object.freeze([['profile', 'profile'], ['account', 'exit'], ['status', 'status']]) }),
    Object.freeze({ key: 'cat-privacy', name: 'privacy', icon: 'shieldLock', groups: Object.freeze([['login', 'key'], ['privacy', 'shieldLock']]) }),
    Object.freeze({ key: 'cat-display', name: 'display', icon: 'sliders', groups: Object.freeze([['ui', 'stars'], ['home', 'home_outline'], ['editor', 'post']]) }),
    Object.freeze({ key: 'cat-notifications', name: 'notifications', icon: 'notifications', groups: Object.freeze([['messages', 'dm'], ['notifications', 'notifications']]) }),
    Object.freeze({ key: 'cat-data', name: 'data', icon: 'activity', groups: Object.freeze([['usage', 'activity'], ['storage', 'post'], ['developer', 'globe'], ['client', 'client']]) }),
]);

export const SETTINGS_CATEGORY_DETAILS = Object.freeze(Object.fromEntries(
    SETTINGS_CATEGORIES.map((category) => [category.key, categoryDetails(category.name)]),
));

export function getSettingsCategoryOfGroup(group) {
    return SETTINGS_CATEGORIES.find((category) => category.groups.some(([key]) => key === group)) || null;
}

export function getSettingsGroupFromHash(hash = window.location.hash) {
    const match = /^#settings\/([a-z0-9_-]+)(?:\/([a-z0-9_-]+))?/i.exec(hash || '');
    if (!match) return 'overview';
    const group = match[1].toLowerCase();
    if (group === 'status' && (match[2] || '').toLowerCase() === 'factors') return 'status-factors';
    return group;
}

export function normalizeDmInvitation(value) {
    if (value === 'always' || value === 'allow') return 'always';
    if (value === 'deny' || value === 'reject') return 'deny';
    return 'require_approval';
}

export function normalizeLargePostDisplay(value) {
    if (value === 'shrink') return 'shrink';
    return 'clamp';
}

export function normalizePostActionLayout(value) {
    if (value === 'legacy') return 'legacy';
    return 'standard';
}
