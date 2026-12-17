import { ICONS, svgIcon } from '../icons.js';
import { t } from '../modules/i18n.js';
import { getGroupIconUrl } from './helpers.js';
import { rewardBadgeIcon } from './rewardBadgeIcons.js';
import { bindBadgeTip } from './badgeTip.js';

const medal = svgIcon('<path d="m4 2 5 9m11-9-5 9M9 2l3 6 3-6"/><circle cx="12" cy="15" r="7"/><path d="m12 11 1.1 2.4 2.5.4-1.8 1.8.4 2.5-2.2-1.2-2.2 1.2.4-2.5-1.8-1.8 2.5-.4Z" fill="currentColor" stroke="none"/>', 2, true);
const roleIcons = new Map([
    ['role:admin', 'admin'],
    ['role:verified', 'verify'],
    ['role:contributor', 'contributor'],
]);
const shield = svgIcon('<path d="M12 2 3 6v5q0 7 9 11 9-4 9-11V6Z"/>', 2, true);

export function displayableBadges(badges) {
    return badges.filter(badge => badge?.type === 'role' || badge?.type === 'reward');
}

export function badgeName(badge) {
    if (badge.id === 'role:verified') return 'Verified';
    if (badge.id === 'role:admin') return 'NyaitterTeam';
    if (badge.id === 'role:contributor') return 'Contributor';
    if (badge.id === 'reward:first_post') return t('badges.first_post');
    return badge.name || t(badge.scope === 'group' ? 'helpers.joined_group' : 'badges.' + badge.type);
}

export function badgeTitle(badge) {
    return typeof badge.title === 'string' && badge.title.trim() ? badge.title : badgeName(badge);
}

export function badgeSummary(badge) {
    if (typeof badge.summary === 'string' && badge.summary.trim()) return badge.summary;
    if (badge.id === 'role:contributor') return t('badges.contributor');
    if (badge.id === 'reward:first_post') return t('badges.first_post_summary');
    return t(badge.type === 'reward' ? 'badges.reward_summary' : 'badges.role_summary');
}

export function legacyGroupRoles(groups) {
    return (groups || []).filter(b => b?.id != null).map(b => ({
        id: b.id, type: 'role', scope: 'group', group_id: b.id, name: b.name, icon_data: b.icon_data || b.iconData,
    }));
}

function displayedBadges(user, profile) {
    // 空の配列はすべて外した状態。旧形式の応答にのみ従来の表示を使う。
    if (Array.isArray(user.badges)) return displayableBadges(user.badges);
    const all = user.group_badges || user.groupBadges || [];
    const groups = profile ? all : user.post_group_badges || user.postGroupBadges || all.slice(0, 5);
    const badges = legacyGroupRoles(groups);
    if (user.admin || user.verify) {
        badges.unshift({ id: user.admin ? 'role:admin' : 'role:verified', type: 'role' });
    }
    return badges;
}

export function renderBadge(badge, { link = true } = {}) {
    const group = badge.scope === 'group' && badge.group_id != null;
    const el = document.createElement(group && link ? 'a' : 'span');
    el.className = 'user-badge user-badge--' + badge.type;
    el.title = t('badges.' + badge.type) + ': ' + badgeTitle(badge);
    if (badge.id === 'role:contributor') el.title += ': ' + t('badges.contributor');
    el.setAttribute('aria-label', el.title);
    if (group && link) {
        el.classList.add('user-group-badge-link');
        el.href = '#group/' + encodeURIComponent(badge.group_id);
        el.addEventListener('click', e => e.stopPropagation());
    } else {
        el.setAttribute('role', 'img');
    }
    const icon = roleIcons.get(badge.id);
    if (group || icon) {
        const src = group ? getGroupIconUrl(badge) : `icons/${icon}.png`;
        if (src) {
            const img = document.createElement('img');
            img.alt = '';
            img.src = src;
            img.className = group ? 'user-group-badge' : `${icon}-badge`;
            el.append(img);
        } else {
            el.classList.add('user-group-badge', 'user-group-badge-default');
            el.innerHTML = ICONS.group;
        }
    } else {
        const rewardIcon = rewardBadgeIcon(badge);
        el.innerHTML = rewardIcon || (badge.type === 'reward' ? medal : shield);
    }
    return el;
}

export function renderUserBadges(user, { profile = false, tips = true } = {}) {
    const badges = displayedBadges(user, profile);
    if (!badges.length) return null;
    const row = document.createElement('span');
    row.className = 'user-badges';
    for (const badge of badges) {
        const icon = renderBadge(badge);
        if (!tips) {
            row.append(icon);
            continue;
        }
        const isGroup = icon.tagName === 'A';
        const trigger = isGroup ? icon : document.createElement('button');
        if (!isGroup) {
            trigger.type = 'button';
            trigger.className = 'user-badge-tip-trigger';
            icon.setAttribute('aria-hidden', 'true');
            trigger.append(icon);
        }
        icon.removeAttribute('title');
        if (!isGroup) trigger.setAttribute('aria-label', t('badges.details_for', { name: badgeTitle(badge) }));
        bindBadgeTip(trigger, { title: badgeTitle(badge), summary: badgeSummary(badge), flavor: badge.flavor }, { tap: !isGroup });
        row.append(trigger);
    }
    return row;
}
