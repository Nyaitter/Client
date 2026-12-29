import { parseUserId } from './utils/userIds.js';
/**
 * Declarative hash route definitions.
 *
 * Matching and access checks live here so the router only coordinates the
 * transition. Screen modules remain responsible for rendering and data work.
 */

import { parseSearchHash } from './utils/postSearchOptions.js';

const route = (name, match, options = {}) => ({
    name,
    match,
    requiresAuth: false,
    requiresAdmin: false,
    ...options,
});

export const ROUTES = [
    route('stages', hash => hash === '#stages'),
    route('stage', /^#stage\/([a-f0-9-]+)$/i, { parse: match => ({ stageId: match[1] }) }),
    route('call-dm', /^#call\/dm\/([^/?#]+)$/i, {
        requiresAuth: true,
        parse: match => ({ dmId: decodeURIComponent(match[1]) }),
    }),
    route('call-stage', /^#call\/stage\/([^/?#]+)$/i, {
        parse: match => ({ stageId: decodeURIComponent(match[1]) }),
    }),
    route('post-activity', /^#\/?post\/(\d+)\/activity(?:\/([^/]+))?$/i, {
        parse: (match) => ({ postId: match[1], tab: match[2] || 'quotes' }),
    }),
    route('post-detail', /^#\/?post\/(\d+)$/i, {
        parse: (match) => ({ postId: match[1] }),
    }),
    route('post-detail', (hash) => hash.startsWith('#post/'), {
        parse: (hash) => ({ rawId: hash.substring(6).split('/')[0] }),
    }),
    route('profile', (hash) => hash.startsWith('#profile/'), {
        parse: (hash) => {
            const path = hash.substring(9);
            const userId = parseUserId(path.split("/")[0]);
            const subpageMatch = path.match(/\/(.+)/);
            return {
                userId,
                subpage: subpageMatch ? subpageMatch[1] : 'posts',
            };
        },
    }),
    route('profile', /^#\/?user\/(-?\d+)$/i, {
        parse: (match) => ({ userId: parseUserId(match[1]), subpage: 'posts' }),
    }),
    route('profile', /^#\/?user\/([^/?#]+)$/i, {
        parse: (match) => ({ userId: null, handle: decodeURIComponent(match[1]).replace(/^@/, ''), subpage: 'posts' }),
    }),
    route('profile', /^#@([^/?#]+)$/, {
        parse: (match) => ({ userId: null, handle: decodeURIComponent(match[1]), subpage: 'posts' }),
    }),
    route('search', (hash) => hash.startsWith('#search/'), {
        parse: parseSearchHash,
    }),
    route('admin-report-detail', (hash) => hash.startsWith('#admin/reports/'), {
        requiresAuth: true,
        parse: (hash) => ({ reportId: hash.substring('#admin/reports/'.length) }),
    }),
    route('admin-reports', '#admin/reports', { requiresAuth: true }),
    route('admin-logs', '#admin/logs', { requiresAuth: true, requiresAdmin: true }),
    route('groups', '#groups', { requiresAuth: true }),
    route('group-detail', (hash) => hash.startsWith('#group/'), {
        requiresAuth: true,
        parse: (hash) => {
            const [groupId, section = 'overview', manageTab = null] = hash.substring('#group/'.length).split('/');
            return { groupId, section, manageTab };
        },
    }),
    route('dm', '#dm', { requiresAuth: true }),
    route('dm', (hash) => hash.startsWith('#dm/'), {
        requiresAuth: true,
        parse: (hash) => ({ dmId: hash.substring(4) }),
    }),
    route('debug-versions', '#debug/versions'),
    route('settings', (hash) => hash === '#settings' || hash.startsWith('#settings/'), {
        requiresAuth: true,
        parse: (hash) => ({ hash }),
    }),
    route('login-approval', (hash) => hash.startsWith('#login-approval/'), {
        requiresAuth: true,
        parse: (hash) => ({ approvalId: hash.substring('#login-approval/'.length) }),
    }),
    route('account-recovery', (hash) => hash.startsWith('#account-recovery/'), {
        requiresAuth: true,
        parse: (hash) => ({ recoveryId: hash.substring('#account-recovery/'.length) }),
    }),
    route('explore', '#explore'),
    route('hub', '#hub'),
    route('hub', (hash) => hash.startsWith('#hub/'), {
        parse: (hash) => {
            const [kind, id] = hash.substring('#hub/'.length).split('/');
            return { hubKind: kind || '', hubId: id ? decodeURIComponent(id) : '' };
        },
    }),
    route('notifications', '#notifications', { requiresAuth: true }),
    route('lists', '#lists', { requiresAuth: true }),
    route('lists', /^#lists\/user\/(\d+)$/, {
        requiresAuth: true, parse: match => ({ ownerId: Number(match[1]) }),
    }),
    route('lists', /^#lists\/([\w-]+)(?:\/(manage|members))?$/, {
        requiresAuth: true, parse: match => ({ id: match[1], section: match[2] }),
    }),
    route('analytics', '#analytics', { requiresAuth: true }),
    route('ranking', '#ranking', { requiresAuth: true }),
    route('likes', '#likes', { requiresAuth: true }),
    route('stars', /^(?:#bookmarks|#stars)$/, { requiresAuth: true }),
    route('rule', (hash) => hash === '#rule' || hash === '#rules'),
    route('docs-api', (hash) => hash === '#docs/api' || hash.startsWith('#docs/api/') || hash === '#api/docs'),
    route('doc-detail', (hash) => hash.startsWith('#docs/') && hash !== '#docs/' && hash !== '#docs', {
        parse: (hash) => ({ docId: hash.substring('#docs/'.length).split('/')[0] }),
    }),
    route('docs-portal', (hash) => hash === '#docs' || hash === '#docs/'),
    route('link-request', (hash) => hash === '#link-request' || hash.startsWith('#link-request?'), {
        requiresAuth: true,
        parse: (hash) => ({ requestId: new URLSearchParams(hash.split('?')[1]).get('request_id') }),
    }),
    route('nyaitter-auth', (hash) => (
        hash.startsWith('#nyaitter-auth') ||
        hash.startsWith('#auth/authorize') ||
        hash.startsWith('#oauth/authorize')
    )),
];

function matches(routeDefinition, hash) {
    if (typeof routeDefinition.match === 'string') {
        return routeDefinition.match === hash ? {} : null;
    }
    const isRegExp = routeDefinition.match instanceof RegExp;
    const result = isRegExp ? hash.match(routeDefinition.match) : routeDefinition.match(hash);
    if (!result) return null;
    return routeDefinition.parse ? routeDefinition.parse(isRegExp ? result : hash) : {};
}

export function resolveRoute(hash, currentUser) {
    for (const routeDefinition of ROUTES) {
        const params = matches(routeDefinition, hash);
        if (!params) continue;
        if (routeDefinition.requiresAuth && !currentUser) return null;
        if (routeDefinition.requiresAdmin && !currentUser?.admin) return null;
        return { ...routeDefinition, params };
    }
    return null;
}

export function findRouteDefinition(hash) {
    for (const routeDefinition of ROUTES) {
        const params = matches(routeDefinition, hash);
        if (params) return { ...routeDefinition, params };
    }
    return null;
}
