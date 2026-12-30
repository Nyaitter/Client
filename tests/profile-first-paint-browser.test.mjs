import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

function gate() {
    let release;
    const promise = new Promise(resolve => { release = resolve; });
    return { promise, release };
}

function profile(id, name, me) {
    return { id, name, me, handle_id: 'fixture-' + id, follower_count: 2, following_count: 1,
        post_count: 1, visibility: { posts: 'public', following: 'public', followers: 'public' }, groups_total: 0 };
}

for (const engine of ['chromium', 'webkit']) test(`Profile first paint does not wait for biography mentions (${engine})`, {
    skip: engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH, timeout: 90000,
}, async t => {
    const initialMention = gate();
    const awayMention = gate();
    const timeline = gate();
    const requests = [];
    const first = profile(31, 'Fixture First', 'Biography @8001 is visible');
    const away = profile(32, 'Fixture Away', 'Biography @8002 is visible');
    const latest = profile(33, 'Fixture Latest', 'Latest biography');
    const profiles = new Map([[31, first], [32, away], [33, latest]]);
    const client = await openClient({ engine, width: 390, mobile: true, initialHash: '#profile/31',
        onApi: async ({ api, url, json }) => {
            const id = /^\/users\/(\d+)$/.exec(api)?.[1];
            if (id && profiles.has(Number(id))) {
                requests.push('profile:' + id);
                await json({ user: profiles.get(Number(id)) });
                return true;
            }
            if (api === '/users' && url.searchParams.has('ids')) {
                const ids = url.searchParams.get('ids').split(',').map(Number);
                if (ids.includes(8001) || ids.includes(8002)) {
                    requests.push('mention:' + ids.join(','));
                    if (ids.includes(8001)) await initialMention.promise;
                    if (ids.includes(8002)) await awayMention.promise;
                    await json({ users: ids.map(id => ({ id, name: 'Mention ' + id })) });
                    return true;
                }
            }
            if (api === '/posts/page' && url.searchParams.get('mode') === 'profile') {
                const userId = Number(url.searchParams.get('user_id'));
                requests.push('timeline:' + userId);
                if (userId === 31) await timeline.promise;
                const author = profiles.get(userId);
                await json({ posts: author ? [{
                    id: userId + 100, userid: userId, content: 'Profile post ' + userId,
                    author, created_at: '2026-12-29T00:00:00Z',
                }] : [], context: { users: author ? [author] : [] }, has_more: false });
                return true;
            }
            return false;
        },
    });
    t.after(async () => {
        initialMention.release(); awayMention.release(); timeline.release();
        await client.close();
    });
    const { page, errors } = client;
    const header = page.locator('#profile-header');
    const bio = header.locator('.user-me');
    const posts = page.locator('#profile-content');
    await header.getByText('Fixture First', { exact: true }).waitFor();
    assert.match(await bio.textContent(), /@8001/);
    assert.equal(await bio.locator('a[href="#profile/8001"]').count(), 0);
    await page.waitForFunction(() => document.querySelector('#profile-tabs .tab-button'));
    for (let i = 0; i < 70 && !requests.includes('timeline:31'); i++) await page.waitForTimeout(100);
    assert.ok(requests.includes('timeline:31'), `first timeline must begin while mention is held; ${requests.join(',')}`);
    assert.ok(requests.includes('mention:8001'));
    timeline.release();
    await posts.getByText('Profile post 31', { exact: true }).waitFor();
    assert.equal(await bio.locator('a[href="#profile/8001"]').count(), 0);
    initialMention.release();
    await bio.locator('a[href="#profile/8001"]').waitFor();
    assert.match(await bio.textContent(), /Mention 8001/);
    assert.equal(requests.filter(key => key === 'timeline:31').length, 1);
    assert.equal(requests.filter(key => key === 'mention:8001').length, 1);

    await page.evaluate(() => { location.hash = '#profile/32'; });
    await posts.getByText('Profile post 32', { exact: true }).waitFor();
    assert.match(await bio.textContent(), /@8002/);
    await page.evaluate(() => { location.hash = '#profile/33'; });
    await posts.getByText('Profile post 33', { exact: true }).waitFor();
    assert.equal(await header.getByText('Fixture Latest', { exact: true }).count(), 1);
    awayMention.release();
    await page.waitForTimeout(150);
    assert.equal(await bio.textContent(), 'Latest biography');
    assert.deepEqual(errors, []);
});
