import { t, getLanguage } from './i18n.js';
import { ICONS } from '../icons.js';
import { autoTranslateEnabled, whenVisible } from './translate.js';
import { languageDisplayName, sameLanguage, translateText } from './translateText.js';

import { getCurrentUser } from '../state.js';
import { resolveRoute } from '../routeTable.js';
import { formatPostTimestamp, showAppAlert } from '../utils/helpers.js';
import { updateNavAndSidebars } from './sidebar.js';
import '../iconsExtra.js';

export async function sendNotification(
    to,
    type,
    target = null,
) {
    const senderId = getCurrentUser()?.id;
    if (!to || !senderId || String(to) === String(senderId)) return;

    try {
        await globalThis.NyaitterClientInstance.notifications.create({
            recipientId: to,
            type,
            target,
        });
    } catch (error) {
        console.error('通知の送信に失敗しました:', error);
    }
}

export function normalizeStructuredNotification(notification) {
    if (!notification || typeof notification !== 'object') return null;

    const id = Number(notification.id);
    if (!Number.isInteger(id)) return null;

    const target =
        notification.target && typeof notification.target === 'object'
            ? notification.target
            : null;
    const from =
        notification.from && typeof notification.from === 'object'
            ? notification.from
            : null;
    const targetPost =
        notification.target_post && typeof notification.target_post === 'object'
            ? notification.target_post
            : notification.targetPost && typeof notification.targetPost === 'object'
              ? notification.targetPost
              : null;

    const actors = Array.isArray(notification.actors)
        ? notification.actors.filter(
              (actor) => actor && typeof actor === 'object',
          )
        : [];
    const actorCount =
        Number(notification.actor_count ?? notification.actorCount) ||
        actors.length;

    return {
        id,
        type:
            typeof notification.type === 'string' && notification.type.trim()
                ? notification.type.trim()
                : 'admin_notice',
        from,
        badgeId: (notification.badge_id ?? notification.badgeId) || null,
        badgeName: (notification.badge_name ?? notification.badgeName) || null,
        actors,
        actorCount,
        groupIds: (notification.group?.notification_ids ?? notification.groupIds)?.filter(Number.isInteger),
        target,
        targetPost:
            targetPost && typeof targetPost.content === 'string'
                ? { id: Number(targetPost.id), content: targetPost.content }
                : null,
        read: Boolean(notification.read),
        clicked: Boolean(notification.clicked),
        message:
            typeof notification.message === 'string'
                ? notification.message
                : typeof notification.content === 'string'
                  ? notification.content
                  : null,
        created_at: notification.created_at || null,
    };
}

export function notificationActorLabel(notification) {
    if (notification?.from?.name) return `@${notification.from.name}`;
    if (Number.isInteger(Number(notification?.from?.id))) {
        return `@#${String(notification.from.id).padStart(4, '0')}`;
    }
    return t('notification.someone');
}

const NOTIFICATION_TYPE_ICONS = {
    post: 'post',
    reply: 'reply',
    quote: 'quote',
    repost: 'repost',
    mention: 'mention',
    like: 'likes',
    star: 'stars',
    follow: 'follow',
    dm: 'dm',
    dm_invite: 'dm',
    dm_removed: 'dm',
    dm_host_transfer: 'dm',
    dm_call: 'phone',
    group_call: 'phone',
    stage_invite: 'microphone',
    group_invite: 'group',
    group_join_request: 'group',
    group_announcement: 'group',
    poll_ended: 'poll',
    badge_earned: 'badge',
    admin_notice: 'notice',
    scheduled_post: 'schedule',
    login_approval: 'key',
    dm_key_code_setup: 'key',
    dm_key_code_reset: 'key',
    account_recovery: 'key',
    moderation_assignment: 'shield',
    moderation_action_taken: 'shield',
    moderation_no_action: 'shield',
    moderation_action: 'shield',
    appeal_approved: 'shield',
    appeal_rejected: 'shield',
    verification_approved: 'shield',
    verification_rejected: 'shield',
};

export function getNotificationTypeIcon(type) {
    return ICONS[NOTIFICATION_TYPE_ICONS[type] || 'notifications'];
}

export function getNotificationMessageSuffix(notification) {
    switch (notification?.type) {
        case 'post':
            return t('notification.suffix_posted');
        case 'reply':
            return t('notification.suffix_replied');
        case 'quote':
            return t('notification.suffix_quoted');
        case 'repost':
            return t('notification.suffix_reposted');
        case 'mention':
            return t('notification.suffix_mentioned');
        case 'like':
            return t('notification.suffix_liked');
        case 'star':
            return t('notification.suffix_starred');
        case 'follow':
            return t('notification.suffix_followed');
        case 'dm':
            return t('notification.suffix_dm_received');
        case 'dm_invite':
            return t('notification.suffix_dm_invited');
        case 'dm_removed':
            return t('notification.suffix_dm_removed');
        case 'dm_host_transfer':
            return t('notification.suffix_dm_host');
        case 'dm_call':
            return t('notification.suffix_called');
        case 'group_call':
            return t('notification.suffix_group_call');
        case 'stage_invite':
            return t('notification.suffix_stage_invite');
        case 'group_invite':
            return t('notification.suffix_group_invite');
        case 'group_join_request':
            return t('notification.suffix_group_request');
        case 'group_announcement':
            return t('notification.suffix_group_announcement');
        case 'poll_ended':
            return t('notification.suffix_poll_ended');
        case 'admin_notice':
            return t('notification.suffix_notice');
        case 'scheduled_post':
            return t('notification.scheduled_published');
        default:
            return '';
    }
}

export function getAggregatedLikeInfo(notification) {
    const structured =
        notification && Array.isArray(notification.actors)
            ? notification
            : normalizeStructuredNotification(notification);
    if (!structured || structured.type !== 'like') return null;
    if (!(structured.actorCount > 1) || structured.actors.length < 2) {
        return null;
    }
    return {
        first: structured.actors[0],
        second: structured.actors[1],
        others: structured.actorCount - 2,
    };
}

export function getNotificationDisplayText(notification) {
    const structured = normalizeStructuredNotification(notification);
    if (!structured) return t('notification.generic');

    const aggregated = getAggregatedLikeInfo(structured);
    if (aggregated) {
        const a = notificationActorLabel({ from: aggregated.first });
        const b = notificationActorLabel({ from: aggregated.second });
        return aggregated.others > 0
            ? t('notification.liked_by_many', {
                  a,
                  b,
                  count: aggregated.others,
              })
            : t('notification.liked_by_two', { a, b });
    }

    if (structured.type === 'badge_earned') {
        const name = typeof structured.badgeName === 'string' && structured.badgeName.trim()
            ? structured.badgeName
            : structured.badgeId === 'reward:first_post' ? t('badges.first_post') : '';
        if (name) return t('notification.badge_earned', { name });
    }
    if (structured.message?.trim()) return structured.message.trim();
    if (structured.type === 'login_approval') {
        return t('notification.login_approval_needed');
    }
    if (structured.type === 'dm_key_code_setup') {
        return t('notification.dm_key_code_setup');
    }
    if (structured.type === 'dm_key_code_reset') {
        return t('notification.dm_key_code_reset');
    }
    if (structured.type === 'account_recovery') {
        return t('notification.recovery_request');
    }
    if (structured.type === 'moderation_assignment') {
        return t('notification.request_assigned');
    }
    if (structured.type === 'moderation_action_taken') {
        return t('notification.report_upheld');
    }
    if (structured.type === 'moderation_no_action') {
        return t('notification.report_rejected');
    }
    if (structured.type === 'moderation_action') {
        return t('notification.post_visibility_changed');
    }
    if (structured.type === 'appeal_approved') {
        return t('notification.appeal_approved');
    }
    if (structured.type === 'appeal_rejected') {
        return t('notification.appeal_rejected');
    }
    if (structured.type === 'verification_approved') {
        return t('notification.verification_approved');
    }
    if (structured.type === 'verification_rejected') {
        return t('notification.verification_rejected');
    }

    const suffix = getNotificationMessageSuffix(structured);
    return suffix
        ? `${notificationActorLabel(structured)}${suffix}`
        : t('notification.generic');
}

function appendAggregatedLikeMessage(message, structured) {
    const aggregated = getAggregatedLikeInfo(structured);
    if (!aggregated) {
        message.textContent = getNotificationDisplayText(structured);
        return;
    }
    const key =
        aggregated.others > 0
            ? 'notification.liked_by_many'
            : 'notification.liked_by_two';
    const template = t(key).replace(
        '{count}',
        String(aggregated.others),
    );
    const briefs = { '{a}': aggregated.first, '{b}': aggregated.second };
    for (const part of template.split(/(\{a\}|\{b\})/)) {
        const brief = briefs[part];
        if (brief) {
            const actorId = Number(brief.id);
            if (Number.isInteger(actorId)) {
                const actorLink = document.createElement('a');
                actorLink.className = 'notification-actor-link';
                actorLink.href = `#profile/${actorId}`;
                actorLink.textContent = notificationActorLabel({
                    from: brief,
                });
                message.appendChild(actorLink);
                continue;
            }
        }
        if (part) message.appendChild(document.createTextNode(part));
    }
}

function setupNotificationTranslation(messageEl, originalText) {
    if (!autoTranslateEnabled()) return;
    if (messageEl.dataset.translationSetup) return;
    messageEl.dataset.translationSetup = '1';
    whenVisible(messageEl, () => {
    translateText(originalText).then((result) => {
        if (!result || !messageEl.isConnected) return;
        if (!result.sourceLanguage || sameLanguage(result.sourceLanguage, getLanguage())) return;
        if (result.translatedText === originalText) return;
        const name = languageDisplayName(result.sourceLanguage);
        const bar = document.createElement('div');
        bar.className = 'notification-translation-bar';
        const label = document.createElement('span');
        label.className = 'notification-translation-label';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'notification-translate-toggle';
        let showingTranslation = true;
        const apply = () => {
            messageEl.textContent = showingTranslation ? result.translatedText : originalText;
            label.textContent = showingTranslation
                ? t('post.translated_from', { language: name })
                : t('post.original_post', { language: name });
            toggle.textContent = showingTranslation ? t('post.show_original') : t('post.show_translation');
        };
        toggle.addEventListener('click', (event) => {
            event.stopPropagation();
            showingTranslation = !showingTranslation;
            apply();
        });
        bar.append(label, toggle);
        messageEl.after(bar);
        apply();
    }).catch(() => {});
    });
}

export function appendNotificationDisplay(container, notification) {
    if (!container) return;

    const structured = normalizeStructuredNotification(notification);
    container.replaceChildren();
    if (!structured) {
        container.textContent = t('notification.generic');
        return;
    }

    const timestamp = document.createElement('div');
    timestamp.className = 'notification-timestamp nui-list-meta';
    timestamp.textContent = formatPostTimestamp({
        created_at: structured.created_at,
    });
    container.appendChild(timestamp);

    const message = document.createElement('div');
    message.className = 'notification-message';
    if (structured.type === 'badge_earned') {
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'notification-badge-link';
        open.textContent = getNotificationDisplayText(structured);
        message.appendChild(open);
    } else if (structured.message?.trim()) {
        message.textContent = structured.message.trim();
        setupNotificationTranslation(message, structured.message.trim());
    } else if (getAggregatedLikeInfo(structured)) {
        appendAggregatedLikeMessage(message, structured);
    } else {
        const actorId = Number(structured.from?.id);
        const suffix = getNotificationMessageSuffix(structured);
        if (!Number.isInteger(actorId) || !suffix) {
            message.textContent = getNotificationDisplayText(structured);
        } else {
            const actorLink = document.createElement('a');
            actorLink.className = 'notification-actor-link';
            actorLink.href = `#profile/${actorId}`;
            actorLink.textContent = notificationActorLabel(structured);
            message.append(actorLink, document.createTextNode(suffix));
        }
    }
    container.appendChild(message);

    if (typeof structured.targetPost?.content === 'string') {
        const postPreview = structured.targetPost.content
            .replace(/[\r\n]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (postPreview) {
            const preview = document.createElement('div');
            preview.className = 'notification-target-post nui-list-meta';
            preview.textContent = postPreview;
            preview.title = postPreview;
            container.appendChild(preview);
        }
    }
}

const notificationTypeTargetResolvers = {
    badge_earned: ({ badgeId }) => {
        if (typeof badgeId !== 'string' || !/^reward:(?:[a-z0-9_-]+:)*[a-z0-9_-]+$/.test(badgeId) || badgeId.length > 160) {
            return '#settings/profile/badges';
        }
        return '#settings/profile/badges?' + new URLSearchParams({ badge: badgeId });
    },
    follow: (notification) => {
        const fromId = Number(notification.from?.id);
        return Number.isInteger(fromId) ? `#profile/${fromId}` : null;
    },
    group_join_request: (notification) => {
        const value =
            notification.target?.kind === 'route'
                ? notification.target.value
                : null;
        const match =
            typeof value === 'string'
                ? value.match(/^#group\/([^/]+)/)
                : null;
        return match ? `#group/${match[1]}/manage/invites` : null;
    },
};

// 通知から開かない画面。ほかは routeTable で検証できれば遷移先として通す。
const NOTIFICATION_BLOCKED_ROUTE_NAMES = new Set([
    'debug-versions',
    'nyaitter-auth',
]);

export function getNotificationTargetHash(notification) {
    const structured = normalizeStructuredNotification(notification);
    if (!structured) return '#notifications';

    const resolver = notificationTypeTargetResolvers[structured.type];
    if (resolver) {
        const resolved = resolver(structured);
        if (resolved) return resolved;
    }

    const target = structured.target;
    if (target?.kind === 'post' && Number.isInteger(Number(target.id))) {
        return `#post/${target.id}`;
    }
    if (target?.kind === 'dm' && Number.isInteger(Number(target.id))) {
        return `#dm/${target.id}`;
    }
    if (target?.kind === 'user' && Number.isInteger(Number(target.id))) {
        return `#profile/${target.id}`;
    }
    if (
        target?.kind === 'stage' &&
        typeof target.id === 'string' &&
        /^[a-f0-9-]+$/i.test(target.id)
    ) {
        return `#stage/${target.id}`;
    }
    if (
        target?.kind === 'route' &&
        typeof target.value === 'string' &&
        target.value.startsWith('#')
    ) {
        const route = resolveRoute(target.value, getCurrentUser());
        if (route && !NOTIFICATION_BLOCKED_ROUTE_NAMES.has(route.name)) {
            return target.value;
        }
    }
    if (Number.isInteger(Number(structured.from?.id))) {
        return `#profile/${structured.from.id}`;
    }
    return '#notifications';
}

async function updateNotificationGroup(ids, mutate, { acceptMissing = false } = {}) {
    let result;
    for (const id of ids) {
        try {
            result = await mutate(id);
        } catch (error) {
            if (!acceptMissing || error.status !== 404) throw error;
        }
    }
    return result;
}

export function markNotificationItemAsRead(notificationId, notificationItem, { silent = false } = {}) {
    const user = getCurrentUser();
    const notification = user?.notice?.find(
        (n) => Number(n.id) === Number(notificationId),
    );
    if (notification?.clicked) return Promise.resolve(false);
    const wasRead = notification ? notification.read : true;
    const api = globalThis.NyaitterClientInstance.notifications;
    const mark = notification?.groupIds?.length > 1
        ? updateNotificationGroup(notification.groupIds, id => api.markAsClicked(id))
        : api.markAsClicked(notificationId);
    return mark
        .then((data) => {
            if (notification) {
                notification.read = true;
                notification.clicked = true;
            }
            if (notificationItem) {
                notificationItem.classList.remove('notification-new');
                notificationItem.classList.add('notification-clicked');
                notificationItem.dataset.notificationClicked = 'true';
            }
            if (user) {
                user.notification_unread_count = Number(
                    data?.notification_unread_count ??
                        (wasRead
                            ? Number(user.notification_unread_count || 0)
                            : Math.max(
                                  0,
                                  Number(user.notification_unread_count || 0) - 1,
                              )),
                );
                user.nav_summary_fetched_recently = false;
            }
            void updateNavAndSidebars();
            return true;
        })
        .catch((error) => {
            console.error('通知の既読化に失敗:', error);
            if (!silent) showAppAlert(t('notifications.error'));
            return false;
        });
}

export function markNotificationItemAsReadSilently(notificationId) {
    const item = document.querySelector(
        `.notification-item[data-notification-id="${Number(notificationId)}"]`,
    );
    return markNotificationItemAsRead(notificationId, item, { silent: true });
}

export function markNotificationsReadForPost(postId) {
    const user = getCurrentUser();
    const numericPostId = Number(postId);
    if (!user || !Number.isInteger(numericPostId) || numericPostId <= 0) {
        return Promise.resolve(false);
    }
    const targets = (Array.isArray(user.notice) ? user.notice : []).filter(
        (n) =>
            n?.target?.kind === 'post' &&
            Number(n.target.id) === numericPostId &&
            (!n.read || !n.clicked),
    );
    return globalThis.NyaitterClientInstance.notifications
        .markAsReadByPost(numericPostId)
        .then((data) => {
            for (const notification of targets) {
                notification.read = true;
                notification.clicked = true;
                const item = document.querySelector(
                    `.notification-item[data-notification-id="${Number(notification.id)}"]`,
                );
                if (item) {
                    item.classList.remove('notification-new');
                    item.classList.add('notification-clicked');
                    item.dataset.notificationClicked = 'true';
                }
            }
            if (user && data && Number.isFinite(Number(data.notification_unread_count))) {
                user.notification_unread_count = Number(data.notification_unread_count);
                user.nav_summary_fetched_recently = false;
            }
            if (targets.length > 0) void updateNavAndSidebars();
            return true;
        })
        .catch(() => false);
}

export function deleteNotificationItem(notificationId, notificationItem) {
    const viewer = getCurrentUser();
    const notification = viewer?.notice?.find(
        (n) => Number(n.id) === Number(notificationId),
    );
    const wasUnread = Boolean(notification && !notification.read);
    const api = globalThis.NyaitterClientInstance.notifications;
    const ids = notification?.groupIds;
    const remove = ids?.length > 1
        ? updateNotificationGroup(ids, id => api.delete(id), { acceptMissing: true })
        : api.delete(notificationId);
    return remove
        .then(() => {
            const user = getCurrentUser();
            if (user && user === viewer) {
                user.notice = (user.notice || []).filter(
                    (n) => Number(n.id) !== Number(notificationId),
                );
                if (wasUnread) {
                    user.notification_unread_count = Math.max(
                        0,
                        Number(user.notification_unread_count || 0) - 1,
                    );
                }
            }
            if (notificationItem) notificationItem.remove();
            void updateNavAndSidebars();
            return true;
        })
        .catch((error) => {
            console.error('通知の削除に失敗:', error);
            showAppAlert(t('events.notification_delete_failed'));
            return false;
        });
}
