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
    presence: groupDetails('presence'),
    imposter: groupDetails('imposter'),
    status: groupDetails('status'),
    'status-factors': groupDetails('status-factors'),
    verification: groupDetails('verification'),
    account: groupDetails('account'),
    privacy: groupDetails('privacy'),
    filters: groupDetails('filters'),
    'community-notes': groupDetails('community-notes'),
    login: groupDetails('login'),
    sessions: groupDetails('sessions'),
    appearance: groupDetails('appearance'),
    fonts: groupDetails('fonts'),
    language: groupDetails('language'),
    home: groupDetails('home'),
    menu: groupDetails('menu'),
    editor: groupDetails('editor'),
    controls: groupDetails('controls'),
    dm: groupDetails('dm'),
    'dm-key': groupDetails('dm-key'),
    notifications: groupDetails('notifications'),
    sound: groupDetails('sound'),
    usage: groupDetails('usage'),
    datasaver: groupDetails('datasaver'),
    storage: groupDetails('storage'),
    apps: groupDetails('apps'),
    api: groupDetails('api'),
    client: groupDetails('client'),
    resources: groupDetails('resources'),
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
    Object.freeze({ key: 'cat-account', name: 'account', icon: 'profile', groups: Object.freeze([['profile', 'profile'], ['presence', 'presence'], ['imposter', 'imposter'], ['status', 'status'], ['verification', 'verify'], ['account', 'exit']]) }),
    Object.freeze({ key: 'cat-privacy', name: 'privacy', icon: 'shieldLock', groups: Object.freeze([['privacy', 'shieldLock'], ['filters', 'filter'], ['community-notes', 'notice'], ['login', 'key'], ['sessions', 'shield']]) }),
    Object.freeze({ key: 'cat-display', name: 'display', icon: 'sliders', groups: Object.freeze([['appearance', 'stars'], ['fonts', 'emoji'], ['language', 'globe'], ['home', 'home_outline'], ['menu', 'more'], ['editor', 'post'], ['controls', 'clock']]) }),
    Object.freeze({ key: 'cat-notifications', name: 'notifications', icon: 'notifications', groups: Object.freeze([['dm', 'dm'], ['dm-key', 'lock'], ['notifications', 'notifications'], ['sound', 'notifications']]) }),
    Object.freeze({ key: 'cat-data', name: 'data', icon: 'activity', groups: Object.freeze([['usage', 'activity'], ['datasaver', 'download'], ['storage', 'post']]) }),
    Object.freeze({ key: 'cat-manage', name: 'manage', icon: 'globe', groups: Object.freeze([['apps', 'globe'], ['api', 'bot'], ['client', 'client'], ['resources', 'globe']]) }),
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
