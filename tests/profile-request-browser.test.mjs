import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('concurrent profile reads share one request per viewer and can retry failures', { timeout: 60000 }, async t => {
    const client = await openClient();
    t.after(client.close);
    const outcome = await client.page.evaluate(async () => {
        const { getPublicProfile } = await import('/js/screens/profileScreen.js');
        const { setCurrentUser } = await import('/js/state.js');
        const calls = [];
        globalThis.NyaitterClientInstance = {
            users: {
                get(id) {
                    return new Promise((resolve, reject) => calls.push({ id, resolve, reject }));
                },
            },
        };
        const target = 40;
        const profile = name => ({ user: {
            id: target, name, follower_count: 1, following_count: 2, post_count: 3,
        } });
        setCurrentUser({ id: 17 });
        const first = Array.from({ length: 10 }, () => getPublicProfile(target));
        const firstRequestCount = calls.length;
        setCurrentUser({ id: 18 });
        const other = getPublicProfile(target);
        const bothRequestCount = calls.length;
        calls.at(-1).resolve(profile('Second viewer'));
        const otherResult = await other;
        calls.slice(0, firstRequestCount).forEach(call => call.resolve(profile('First viewer')));
        const firstResults = await Promise.all(first);
        const cached = await getPublicProfile(target);
        const cachedRequestCount = calls.length;

        const error = new Error('Unavailable');
        const failed = getPublicProfile(target, { forceRefresh: true });
        calls.at(-1).reject(error);
        const failedResult = await failed;
        const retry = getPublicProfile(target, { forceRefresh: true });
        calls.at(-1).resolve(profile('Refreshed'));
        const retryResult = await retry;
        const slow = getPublicProfile(target, { forceRefresh: true });
        const slowCall = calls.at(-1);
        const latest = getPublicProfile(target, { forceRefresh: true });
        calls.at(-1).resolve(profile('Latest'));
        await latest;
        slowCall.resolve(profile('Outdated'));
        await slow;
        const final = await getPublicProfile(target);
        return {
            firstRequestCount, bothRequestCount, cachedRequestCount,
            firstResults: firstResults.map(result => result.data.name),
            other: otherResult.data.name, cached: cached.data.name,
            retried: failedResult.error === error && retryResult.data.name === 'Refreshed',
            totalRequestCount: calls.length, finalName: final.data.name,
        };
    });
    assert.deepEqual(outcome, {
        firstRequestCount: 1, bothRequestCount: 2, cachedRequestCount: 2,
        firstResults: Array(10).fill('First viewer'),
        other: 'Second viewer', cached: 'Second viewer', retried: true, totalRequestCount: 6, finalName: 'Latest',
    });
});
