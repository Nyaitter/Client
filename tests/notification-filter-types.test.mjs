import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NOTIFICATION_FILTER_TYPE_GROUPS, notificationFilterTypes } from '../js/utils/notificationFilters.js';

const readJson = (relative) => JSON.parse(readFileSync(new URL(relative, import.meta.url), 'utf8'));

test('notification filter categories cover only and all accepted Server notification types', () => {
    // Server 8dcf22e4114ea89127954fa860b78f93fb7e2bf4, NOTIFICATION_TYPES:
    const acceptedTypes = [
        'post', 'reply', 'repost', 'mention', 'like', 'star', 'follow', 'dm_invite',
        'dm_removed', 'dm_host_transfer', 'dm_call', 'group_call', 'stage_invite',
        'group_invite', 'group_join_request', 'group_announcement', 'admin_notice',
        'scheduled_post', 'auto_moderation', 'login_approval', 'dm_key_code_setup',
        'dm_key_code_reset', 'account_recovery', 'moderation_assignment', 'moderation_action_taken',
        'moderation_no_action', 'moderation_action', 'appeal_approved', 'appeal_rejected',
        'verification_approved', 'verification_rejected', 'poll_ended', 'badge_earned',
        'community_note', 'note_rate',
    ];
    const ids = NOTIFICATION_FILTER_TYPE_GROUPS.map(group => group.id);
    assert.equal(new Set(ids).size, ids.length);
    const actual = notificationFilterTypes(new Set(ids));
    assert.equal(actual.length, new Set(actual).size);
    assert.deepEqual(new Set(actual), new Set(acceptedTypes));
    assert.deepEqual(notificationFilterTypes(new Set(['reward'])), ['badge_earned']);
    assert.deepEqual(notificationFilterTypes(new Set(['scheduled', 'reward'])), ['badge_earned', 'scheduled_post']);
    assert.deepEqual(notificationFilterTypes(new Set()), []);
    assert.deepEqual(notificationFilterTypes(new Set(['quote'])), []);
});

test('every supported language has existing filter category labels and no obsolete quote filter label', () => {
    const manifest = readJson('../manifest.json');
    const labels = NOTIFICATION_FILTER_TYPE_GROUPS.map(group => 'notifview.type_' + group.id);
    for (const [language, file] of Object.entries(manifest.language_packs)) {
        const locale = readJson('../' + file.replace(/^\.\//, ''));
        for (const label of labels) {
            assert.ok(typeof locale[label] === 'string' && locale[label].trim().length > 0, language + ': ' + label);
        }
        assert.ok(!Object.hasOwn(locale, 'notifview.type_quote'), language);
        assert.equal(locale['notifview.type_community_note'], locale['settings.community_notes'], language);
    }
});
