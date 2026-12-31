// Filter groups use the notification types accepted by the list API. Keep this
// taxonomy aligned with the server, not with display-only/legacy icon names.
export const NOTIFICATION_FILTER_TYPE_GROUPS = [
    { id: 'like', types: ['like'] },
    { id: 'reply', types: ['reply'] },
    { id: 'repost', types: ['repost'] },
    { id: 'mention', types: ['mention'] },
    { id: 'follow', types: ['follow'] },
    { id: 'star', types: ['star'] },
    { id: 'post', types: ['post'] },
    { id: 'dm', types: ['dm_invite', 'dm_removed', 'dm_host_transfer', 'dm_call'] },
    { id: 'group', types: ['group_invite', 'group_join_request', 'group_announcement', 'group_call', 'stage_invite'] },
    { id: 'reward', types: ['badge_earned'] },
    { id: 'poll', types: ['poll_ended'] },
    { id: 'scheduled', types: ['scheduled_post'] },
    { id: 'admin', types: ['admin_notice'] },
    { id: 'account', types: ['login_approval', 'dm_key_code_setup', 'dm_key_code_reset', 'account_recovery'] },
    { id: 'moderation', types: ['auto_moderation', 'moderation_assignment', 'moderation_action_taken', 'moderation_no_action', 'moderation_action', 'appeal_approved', 'appeal_rejected'] },
    { id: 'verification', types: ['verification_approved', 'verification_rejected'] },
    { id: 'community_note', types: ['community_note', 'note_rate'] },
];

export function notificationFilterTypes(typeIds) {
    return NOTIFICATION_FILTER_TYPE_GROUPS
        .filter((group) => typeIds.has(group.id))
        .flatMap((group) => group.types);
}
