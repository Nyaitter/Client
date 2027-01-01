import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('user cards share the initial follow lookup and refresh the relationship after toggling', async t => {
    const requests = [];
    const client = await openClient({
        onApi: async ({ api, json, route }) => {
            if (api !== '/users/8000/follow') return false;
            requests.push(route.request().method());
            await json({ following: false, updated_follows: [] });
            return true;
        },
    });
    t.after(client.close);
    const { page } = client;
    const result = await page.evaluate(async () => {
        const { setCurrentUser } = await import('/js/state.js');
        const { renderUserList } = await import('/js/modules/tabbedView.js');
        const { t } = await import('/js/modules/i18n.js');
        const follow = Array.from({ length: 999 }, (_, index) => 1000 + index);
        follow.push({ id: '8000' });
        let lookups = 0;
        let comparisons = 0;
        follow.some = function (predicate) {
            lookups++;
            return Array.prototype.some.call(this, (item) => {
                comparisons++;
                return predicate(item);
            });
        };
        setCurrentUser({ id: 17, follow });
        const host = document.createElement('div');
        host.id = 'fixture-user-cards';
        document.body.prepend(host);
        const users = Array.from({ length: 20 }, (_, index) => ({
            id: 8000 + index,
            name: String(8000 + index),
            follows_viewer: index < 2,
        }));
        renderUserList(host, users);
        const cards = [...host.querySelectorAll('.profile-card')];
        return {
            lookups,
            comparisons,
            following: cards.map(card => Boolean(card.querySelector('.follow-button-following'))),
            relations: cards.map(card => {
                const label = card.querySelector('.user-relation-label');
                return label.hidden ? null : label.textContent;
            }),
            friendLabel: t('profile.relation_friend'),
            followerLabel: t('profile.relation_follower'),
        };
    });
    assert.deepEqual(result.following, [true, ...Array(19).fill(false)]);
    assert.deepEqual(result.relations, [result.friendLabel, result.followerLabel, ...Array(18).fill(null)]);
    const first = page.locator('#fixture-user-cards .profile-card').first();
    await first.locator('.user-card-follow-button').evaluate(button => button.click());
    await first.locator('.follow-button-not-following').waitFor({ state: 'attached' });
    assert.equal(await first.locator('.user-relation-label').textContent(), result.followerLabel);
    assert.deepEqual(requests, ['POST']);
    assert.deepEqual(client.errors, []);
    assert.deepEqual({ lookups: result.lookups, comparisons: result.comparisons }, {
        lookups: 20,
        comparisons: 20_000,
    });
});
