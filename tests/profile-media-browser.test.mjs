import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('Profile media reports completion without enumerating the rendered grid', { timeout: 90000 }, async t => {
    const requests = [];
    const client = await openClient({
        initialHash: '#profile/31',
        height: 1000,
        onApi: async ({ api, url, json }) => {
            const id = Number(/^\/users\/(31|32)(?:\/media)?$/.exec(api)?.[1]);
            if (!id) return false;
            if (!api.endsWith('/media')) {
                await json({ user: { id, name: 'Fixture ' + id, handle_id: 'fixture-' + id,
                    visibility: { posts: 'public' }, groups_total: 0 } });
                return true;
            }
            const offset = Number(url.searchParams.get('offset'));
            const limit = Number(url.searchParams.get('limit'));
            requests.push({ id, offset });
            const mediaItems = id === 31
                ? Array.from({ length: offset === 0 ? limit : 0 }, (_, index) => ({
                    file_id: 'fixture-' + index, file_type: 'image', post_id: index + 100,
                }))
                : [{ file_id: '', file_type: 'image', post_id: 200 }];
            await json({ media_items: mediaItems });
            return true;
        },
    });
    t.after(client.close);
    const { page, errors } = client;
    await page.getByRole('heading', { name: 'Fixture 31', exact: true }).waitFor();
    await page.evaluate(() => {
        window.fixtureMediaGridScans = [];
        const querySelectorAll = Element.prototype.querySelectorAll;
        Element.prototype.querySelectorAll = function (selector) {
            const matches = querySelectorAll.call(this, selector);
            if (this.classList.contains('media-grid-container') && selector === '.media-grid-item') {
                window.fixtureMediaGridScans.push(matches.length);
            }
            return matches;
        };
        location.hash = '#profile/31/media';
    });

    const content = page.locator('#profile-content');
    const trigger = content.locator('.load-more-trigger');
    await trigger.scrollIntoViewIfNeeded();
    await trigger.getByText('すべてのメディアを読み込みました').waitFor();
    assert.equal(await content.locator('.media-grid-item').count(), 12);

    await page.evaluate(() => { location.hash = '#profile/32/media'; });
    await trigger.getByText('まだメディアはありません。').waitFor();
    assert.equal(await content.locator('.media-grid-item').count(), 0);
    assert.deepEqual(requests, [{ id: 31, offset: 0 }, { id: 31, offset: 12 }, { id: 32, offset: 0 }]);
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.fixtureMediaGridScans), []);
});
