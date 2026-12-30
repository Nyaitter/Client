import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

function fixture() {
    const owned = [
        { id: 'a', name: 'よく読むユーザー', description: '技術・ゲーム開発など、いつも見る投稿。', member_count: 2, owner_id: 17, is_private: true },
        { id: 'b', name: 'とても長いニュースリストの名前が画面からはみ出さないことを確認', member_count: 8, owner_id: 17, is_private: false },
    ];
    const shared = { id: 'c', name: 'デザインの参考', description: 'UI・UX、イラストなど', member_count: 12, owner_id: 18, owner: { id: 18, name: 'ふうか', handle_id: 'fuuka' }, subscribed: true, is_private: false };
    const users = [{ id: 18, name: 'ふうか', handle_id: 'fuuka' }, { id: 19, name: 'ねこ', handle_id: 'neko' }, { id: 20, name: '追加候補', handle_id: 'added' }];
    let memberIds = [18, 19];
    const writes = [];
    const posts = makePosts(5);
    const onApi = async ({ api, json, route, url }) => {
        const method = route.request().method();
        if (api === '/lists' && method === 'POST') {
            const data = route.request().postDataJSON();
            writes.push({ api, method, data });
            owned.push({ id: 'new', name: data.name, is_private: data.is_private, owner_id: 17, member_count: 0 });
            return json(owned.at(-1)), true;
        }
        if (api === '/lists') return json({ lists: url.searchParams.get('owner_id') === '18' ? [shared] : owned, next_cursor: null }), true;
        if (api === '/lists/subscriptions') return json({ lists: shared.subscribed ? [shared] : [], next_cursor: null }), true;
        if (api === '/lists/a' && method === 'PATCH') {
            const data = route.request().postDataJSON();
            writes.push({ api, method, data });
            Object.assign(owned[0], data);
            return json(owned[0]), true;
        }
        if (api === '/lists/a') return json({ ...owned[0], member_count: memberIds.length }), true;
        if (api === '/lists/c') return json(shared), true;
        if (api === '/lists/c/subscription') {
            shared.subscribed = method === 'PUT';
            writes.push({ api, method });
            return json(shared), true;
        }
        if (api === '/lists/a/members') return json({ member_ids: memberIds, next_cursor: null }), true;
        if (/^\/lists\/a\/members\/\d+$/.test(api)) {
            const id = Number(api.split('/').at(-1));
            if (method === 'PUT') memberIds = [...new Set([...memberIds, id])];
            if (method === 'DELETE') memberIds = memberIds.filter(n => n !== id);
            writes.push({ api, method });
            return json({ success: true }), true;
        }
        if (api === '/lists/a/timeline' || api === '/lists/c/timeline') return json({ posts, next_cursor: null }), true;
        if (api === '/users' || api === '/users/search') return json({ users }), true;
        if (api === '/users/18') return json({ user: users[0] }), true;
        return false;
    };
    return { onApi, posts, writes, owned, shared, members: () => memberIds };
}

for (const [label, options] of [['mobile', { mobile: true }], ['narrow', { mobile: true, width: 320, height: 700 }], ['desktop dark', { mobile: false, theme: 'dark' }]]) {
    test(`Lists uses shared navigation, inline name forms and responsive rows (${label})`, { timeout: 60000 }, async t => {
        const data = fixture();
        const client = await openClient({ ...options, initialHash: '#lists', posts: data.posts, onApi: data.onApi });
        t.after(client.close);
        const { page, errors } = client;
        const ownLink = page.locator('a[href="#lists/a"]');
        await ownLink.waitFor();
        assert.equal(await page.locator('#page-header .lists-header-action').count(), 2);
        assert.equal(await page.locator('#lists-screen > .collection-actions button').count(), 0);
        const noOverflow = async () => assert.equal(await page.locator('#lists-screen').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
        await noOverflow();
        // Create is a lightweight inline form without a naming dialog.
        const create = page.getByRole('button', { name: 'リストを作成' });
        await create.click();
        const form = page.locator('#lists-screen > .collection-actions .lists-name-editor');
        await form.waitFor();
        await form.getByRole('textbox', { name: 'リスト名' }).fill('テストリスト');
        await form.getByRole('button', { name: 'リストを作成' }).click();
        await page.locator('a[href="#lists/new"]').waitFor();
        assert.deepEqual(data.writes[0].data, { name: 'テストリスト', is_private: true });
        await noOverflow();

        await ownLink.click();
        await page.locator('.lists-summary').waitFor();
        assert.equal(await page.locator('#page-title').textContent(), 'よく読むユーザー');
        assert.equal(await page.locator('.lists-summary h2').count(), 0);
        await page.locator('.lists-summary-members').click();
        await page.locator('.lists-readonly-members .lists-member-row').first().waitFor();
        assert.equal(await page.locator('.lists-readonly-members .lists-member-row').count(), 2);
        await page.locator('#page-header a.header-back-btn').click();
        await page.locator('a[href="#lists/a/manage"]').click();
        const manage = page.locator('.lists-management');
        await manage.waitFor();
        const input = manage.getByRole('textbox', { name: 'リスト名' });
        assert.equal(await input.inputValue(), 'よく読むユーザー');
        await input.fill('新しい名前');
        await manage.getByRole('button', { name: '保存する' }).click();
        await page.waitForFunction(() => document.getElementById('page-title')?.textContent?.includes('新しい名前'));
        assert.equal(data.owned[0].name, '新しい名前');
        await manage.locator('.lists-setting-toggle').click();
        await page.waitForFunction(() => document.querySelector('.lists-setting-toggle input') && !document.querySelector('.lists-setting-toggle input').checked);
        assert.equal(data.owned[0].is_private, false);
        await noOverflow();

        // Member management remains functional, including shared user picker.
        await manage.getByRole('button', { name: 'メンバーを追加' }).click();
        const picker = page.locator('.lists-search-dialog');
        await picker.waitFor({ state: 'visible' });
        await picker.getByRole('searchbox').fill('追加候補');
        await picker.locator('[data-invite-user="20"]').click();
        await manage.getByText('追加候補', { exact: true }).waitFor({ state: 'attached' });
        assert.deepEqual(data.members(), [18,19,20]);
        await picker.getByRole('button', { name: '閉じる' }).click();
        const addedRow = manage.locator('.lists-member-row').filter({ hasText: '追加候補' });
        await addedRow.getByRole('button', { name: 'メンバーから外す' }).click();
        await addedRow.waitFor({ state: 'detached' });
        assert.deepEqual(data.members(), [18,19]);
        await page.evaluate(() => { location.hash = '#lists/c'; });
        await page.locator('.lists-summary').waitFor();
        await page.getByRole('button', { name: '購読を解除' }).click();
        await page.getByRole('button', { name: '購読する', exact: true }).waitFor();
        assert.equal(data.shared.subscribed, false);
        await noOverflow();
        assert.deepEqual(errors, []);
    });
}
