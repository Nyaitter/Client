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
    account: groupDetails('account'),
    status: groupDetails('status'),
    'status-factors': groupDetails('status-factors'),
    editor: groupDetails('editor'),
    filters: groupDetails('filters'),
    presence: groupDetails('presence'),
    verification: groupDetails('verification'),
    dm: groupDetails('dm'),
    login: groupDetails('login'),
    sessions: groupDetails('sessions'),
    usage: groupDetails('usage'),
    datasaver: groupDetails('datasaver'),
    profile: groupDetails('profile'),
    home: groupDetails('home'),
    menu: groupDetails('menu'),
    privacy: groupDetails('privacy'),
    ui: groupDetails('ui'),
    messages: groupDetails('messages'),
    notifications: groupDetails('notifications'),
    sound: groupDetails('sound'),
    storage: groupDetails('storage'),
    apps: groupDetails('apps'),
    api: groupDetails('api'),
    imposter: groupDetails('imposter'),
    resources: groupDetails('resources'),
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
    Object.freeze({ key: 'cat-profile', name: 'profile', icon: 'profile', groups: Object.freeze([['profile', 'profile'], ['presence', 'presence'], ['status', 'status'], ['verification', 'verify']]) }),
    Object.freeze({ key: 'cat-privacy', name: 'privacy', icon: 'shieldLock', groups: Object.freeze([['privacy', 'shieldLock'], ['dm', 'dm'], ['login', 'key'], ['sessions', 'shield'], ['account', 'profile']]) }),
    Object.freeze({ key: 'cat-display', name: 'display', icon: 'sliders', groups: Object.freeze([['ui', 'stars'], ['home', 'home_outline'], ['menu', 'more'], ['editor', 'post'], ['messages', 'dm']]) }),
    Object.freeze({ key: 'cat-notifications', name: 'notifications', icon: 'notifications', groups: Object.freeze([['notifications', 'notifications'], ['sound', 'notifications'], ['filters', 'search']]) }),
    Object.freeze({ key: 'cat-data', name: 'data', icon: 'activity', groups: Object.freeze([['usage', 'activity'], ['datasaver', 'download'], ['storage', 'post']]) }),
    Object.freeze({ key: 'cat-manage', name: 'manage', icon: 'globe', groups: Object.freeze([['apps', 'globe'], ['imposter', 'imposter'], ['api', 'bot'], ['client', 'client'], ['resources', 'globe']]) }),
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
