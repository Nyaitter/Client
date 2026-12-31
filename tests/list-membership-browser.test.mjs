import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

for (const engine of ['chromium', 'webkit']) for (const mobile of [true, false]) {
    test(`List member picker checks search results without walking the list (${engine}, ${mobile ? 'mobile' : 'desktop'})`, { timeout: 80000 }, async t => {
        const pages = [], matches = [], writes = [], members = Array.from({ length: 150 }, (_, i) => 100 + i);
        const user = id => ({ id, name: 'User ' + id, handle_id: 'user' + id });
        let failMatch = false;
        const client = await openClient({ engine, mobile, initialHash: '#lists/local/manage', onApi: async ({ api, url, json, route }) => {
            if (api === '/lists/local') return json({ id: 'local', name: 'Fixture', owner_id: 17, is_private: true }), true;
            if (api === '/lists/local/members') {
                const i = Number(url.searchParams.get('cursor') || 0);
                pages.push(i);
                if (i) await new Promise(r => setTimeout(r, 80));
                return json({ member_ids: members.slice(i, i + 30), next_cursor: i + 30 < members.length ? String(i + 30) : null }), true;
            }
            if (api === '/lists/local/members/match') {
                const ids = url.searchParams.get('ids').split(',').map(Number);
                matches.push(ids);
                if (failMatch) return route.fulfill({ status: 404, json: { error: 'Not available' } }), true;
                return json({ member_ids: ids.filter(id => members.includes(id)) }), true;
            }
            if (api === '/lists/local/members/260') {
                writes.push(route.request().method());
                members.push(260);
                return route.fulfill({ status: 204 }), true;
            }
            if (api === '/users' && url.searchParams.has('ids')) return json({ users: url.searchParams.get('ids').split(',').map(Number).map(user) }), true;
            if (api === '/users/search' || api === '/users') {
                return json({ users: (url.searchParams.get('q') === 'nobody' ? [] : [-1, 245, 260]).map(user) }), true;
            }
            return false;
        } });
        t.after(client.close);
        const { page } = client;
        const open = page.locator('.lists-add-member-action'), dialog = page.locator('.lists-search-dialog');
        const input = dialog.getByRole('searchbox'), close = dialog.getByRole('button', { name: '閉じる' });
        await open.waitFor();
        await page.waitForFunction(() => !document.querySelector('.lists-add-member-action')?.disabled);
        const opening = [];
        for (let i = 0; i < 2; i++) {
            const start = Date.now();
            await open.click();
            await input.waitFor();
            opening.push(Date.now() - start);
            await close.click();
        }
        t.diagnostic(JSON.stringify({ openingMs: opening, fetchedMemberPages: pages.length, memberRows: pages.length * 30 }));
        assert.deepEqual(pages, [0], 'merely opening or reopening the picker must not read any additional member page');
        assert.deepEqual(matches, []);
        await open.click();
        await input.fill('nobody');
        await dialog.locator('.user-invite-empty').waitFor();
        assert.equal(matches.length, 0);
        await input.fill('User');
        await dialog.locator('.user-invite-suggestions .spinner').waitFor();
        const existing = dialog.locator('[data-invite-user="245"]'), other = dialog.locator('[data-invite-user="260"]');
        await existing.waitFor();
        assert.equal(await existing.isDisabled(), true, 'member past the first page');
        assert.equal(await other.isEnabled(), true);
        assert.equal(await dialog.locator('[data-invite-user="-1"]').count(), 0);
        await other.click();
        await page.waitForFunction(() => document.querySelector('[data-invite-user="260"]')?.textContent === document.querySelector('[data-invite-user="245"]')?.textContent);
        assert.deepEqual(writes, ['PUT']);
        await close.click();
        members.splice(members.indexOf(245), 1);
        await open.click(); await input.fill('User');
        await existing.waitFor();
        assert.equal(await existing.isEnabled(), true, 'reopen sees changes made in another session');
        assert.equal(await other.isDisabled(), true);
        assert.deepEqual(matches, [[245, 260], [245, 260]]);
        failMatch = true;
        await input.fill('Unavailable');
        await dialog.locator('[role="alert"]').waitFor();
        assert.equal(await dialog.locator('[data-invite-user]').count(), 0, 'failure does not offer stale actions');
        assert.deepEqual(pages, [0]);
        assert.deepEqual(client.errors, []);
    });
}
