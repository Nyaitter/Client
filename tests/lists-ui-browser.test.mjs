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
    const managementReads = [];
    const posts = makePosts(5);
    const onApi = async ({ api, json, route, url }) => {
        const method = route.request().method();
        if (method === 'GET' && (api === '/lists/a' || api === '/lists/a/members')) managementReads.push(api);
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
        if (api === '/lists/a' && method === 'DELETE') {
            owned.splice(owned.findIndex(list => list.id === 'a'), 1);
            writes.push({ api, method });
            return json({ success: true }), true;
        }
        if (api === '/lists/a') return json({ ...owned[0], member_count: memberIds.length }), true;
        if (api === '/lists/c') return json(shared), true;
        if (api === '/lists/c/subscription') {
            shared.subscribed = method === 'PUT';
            writes.push({ api, method });
            return json(shared), true;
        }
        if (api === '/lists/a/members/match') return json({ member_ids: url.searchParams.get('ids').split(',').map(Number).filter(id => memberIds.includes(id)) }), true;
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
    return { onApi, posts, writes, managementReads, owned, shared, members: () => memberIds };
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
        const member = manage.locator('.lists-member-row').first();
        await member.waitFor();
        const memberNode = await member.elementHandle();
        const readCount = data.managementReads.length;
        const input = manage.getByRole('textbox', { name: 'リスト名' });
        assert.equal(await input.inputValue(), 'よく読むユーザー');
        await input.fill('新しい名前');
        await manage.getByRole('button', { name: '保存する' }).click();
        await page.waitForFunction(() => document.getElementById('page-title')?.textContent?.includes('新しい名前'));
        assert.equal(data.owned[0].name, '新しい名前');
        await manage.locator('.lists-setting-toggle').click();
        await page.locator('#page-header .lists-private-mark').waitFor({ state: 'detached' });
        assert.equal(await manage.getByRole('switch').isChecked(), false);
        assert.equal(data.owned[0].is_private, false);
        assert.deepEqual(data.managementReads.slice(readCount), []);
        assert.equal(await member.evaluate((node, original) => node === original, memberNode), true);
        assert.ok(await manage.getByRole('button', { name: '保存する' }).isDisabled());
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
        await page.evaluate(() => { location.hash = '#lists/a/manage'; });
        await page.locator('.lists-delete-button').click();
        await page.locator('#app-dialog-submit-btn').click();
        await page.locator('a[href="#lists/new"]').waitFor();
        assert.equal(await ownLink.count(), 0);
        assert.deepEqual(data.writes.at(-1), { api: '/lists/a', method: 'DELETE' });
        await noOverflow();
        assert.deepEqual(errors, []);
    });
}

for (const options of [{ mobile: true, width: 320, height: 700 }, { mobile: false, theme: 'dark' }]) {
    test(`List loading uses the shared circle and paints independent results (${options.theme || 'light'})`, { timeout: 60000 }, async t => {
        const data = fixture();
        const held = new Map(['/lists', '/lists/subscriptions', '/lists/a', '/lists/a/timeline']
            .map(path => [path, { started: Promise.withResolvers(), release: Promise.withResolvers() }]));
        const batches = [], cursors = [];
        const posts = makePosts(3);
        posts.forEach((post, i) => { post.content += ' @' + (501 + i); });
        const onApi = async request => {
            const { api, url, json } = request;
            const gate = held.get(api);
            if (gate) { gate.started.resolve(); await gate.release.promise; }
            if (api === '/lists/a/timeline') {
                const cursor = url.searchParams.get('cursor');
                cursors.push(cursor);
                await json(cursor ? { posts: makePosts(1, { startId: 103 }), next_cursor: null } : { posts, next_cursor: 'page2' });
                return true;
            }
            if (api === '/users' && url.searchParams.has('ids')) {
                const ids = url.searchParams.get('ids').split(',').map(Number);
                batches.push(ids);
                await json({ users: ids.map(id => ({ id, name: 'User ' + id })) });
                return true;
            }
            return data.onApi(request);
        };
        const client = await openClient({ ...options, initialHash: '#lists', onApi });
        t.after(async () => { for (const g of held.values()) g.release.resolve(); await client.close(); });
        const { page } = client;
        const screen = page.locator('#lists-screen');
        const loading = screen.getByRole('status', { name: '読み込み中' });
        const expectCircle = async () => {
            await loading.waitFor();
            const shape = await loading.evaluate(el => {
                const cs = getComputedStyle(el), r = el.getBoundingClientRect();
                return [el.classList.contains('spinner'), cs.borderRadius, r.width > 0 && Math.abs(r.height - r.width) < 1,
                    Math.abs(r.x + r.width / 2 - el.parentElement.getBoundingClientRect().x - el.parentElement.clientWidth / 2) < 2,
                    el.textContent];
            });
            assert.deepEqual(shape, [true, '50%', true, true, '']);
        };
        await Promise.all(['/lists', '/lists/subscriptions'].map(path => held.get(path).started.promise));
        await expectCircle();
        held.get('/lists/subscriptions').release.resolve();
        await screen.locator('a[href="#lists/c"]').waitFor();
        assert.equal(await screen.locator('a[href="#lists/a"]').count(), 0);
        held.get('/lists').release.resolve();
        await loading.waitFor({ state: 'detached' });
        await screen.locator('a[href="#lists/a"]').click();
        await Promise.all(['/lists/a', '/lists/a/timeline'].map(path => held.get(path).started.promise));
        await expectCircle();
        held.get('/lists/a').release.resolve();
        await screen.locator('.lists-summary').waitFor();
        assert.equal(await screen.locator('.post').count(), 0);
        await expectCircle();
        held.get('/lists/a/timeline').release.resolve();
        await loading.waitFor({ state: 'detached' });
        assert.equal(await screen.locator('.post[data-post-id]').count(), 3);
        assert.deepEqual(batches.filter(ids => ids.includes(501)), [[501, 502, 503]]);
        await screen.locator('.post-list + button').click();
        await screen.locator('.post[data-post-id="103"]').waitFor();
        assert.deepEqual(cursors, [null, 'page2']);
        assert.deepEqual(client.errors, []);
    });
}

test('List detail rechecks visibility, ignores a superseded response and offers retry', { timeout: 60000 }, async t => {
    const data = fixture(), first = Promise.withResolvers(), stale = Promise.withResolvers();
    let attempts = 0;
    const onApi = async request => {
        if (request.api === '/lists/a') {
            attempts++;
            if (attempts === 1) {
                await first.promise;
                await request.route.fulfill({ status: 403, json: { error: 'Permission denied' } });
                return true;
            }
        }
        if (request.api === '/lists/a/timeline' && attempts === 2) {
            await stale.promise;
            await request.json({ posts: makePosts(1, { startId: 556 }), next_cursor: null });
            return true;
        }
        return data.onApi(request);
    };
    const client = await openClient({ initialHash: '#lists/a', onApi });
    t.after(async () => { first.resolve(); stale.resolve(); await client.close(); });
    const { page } = client;
    const screen = page.locator('#lists-screen');
    await screen.locator('.spinner').waitFor();
    first.resolve();
    const retry = screen.getByRole('button', { name: '再試行' });
    await retry.waitFor();
    assert.equal(await screen.locator('.post, .lists-summary').count(), 0);
    await retry.click();
    await screen.locator('.lists-summary').waitFor();
    await page.locator('#page-header a.header-back-btn').click();
    await screen.locator('a[href="#lists/a"]').waitFor();
    stale.resolve();
    await screen.locator('a[href="#lists/c"]').click();
    await screen.locator('.post-list > .post').first().waitFor();
    assert.equal(await screen.locator('[data-post-id="556"]').count(), 0);
    assert.equal(await page.locator('#page-title').textContent(), data.shared.name);
    assert.deepEqual(client.errors, []);
});

test('A pending private timeline cannot paint after switching accounts', { timeout: 45000 }, async t => {
    const accounts = [17, 72].map(id => ({ id, name: 'User ' + id, handle_id: 'user' + id, settings: {} }));
    const data = fixture(), firstTimeline = Promise.withResolvers();
    let viewer = 17, denied = false;
    const onApi = async request => {
        const { api, route, json } = request;
        if (api === '/auth/me') { await json({ user: accounts.find(u => u.id === viewer) }); return true; }
        if (api === '/auth/accounts') { await json({ accounts }); return true; }
        if (api === '/auth/accounts/switch') { viewer = route.request().postDataJSON().user_id; await json({}); return true; }
        if (viewer === 72 && (api === '/lists/a' || api === '/lists/a/timeline')) {
            denied = true;
            await route.fulfill({ status: 403, json: { error: 'Private' } });
            return true;
        }
        if (api === '/lists/a/timeline') {
            await firstTimeline.promise;
            await json({ posts: makePosts(1, { startId: 889 }), next_cursor: null });
            return true;
        }
        return data.onApi(request);
    };
    const client = await openClient({ mobile: false, initialHash: '#lists/a', onApi });
    t.after(async () => { firstTimeline.resolve(); await client.close(); });
    const { page } = client, screen = page.locator('#lists-screen');
    await screen.locator('.lists-summary').waitFor();
    await page.locator('#account-button').click();
    await page.locator('.account-switcher-item[data-id="72"]').click();
    await screen.getByRole('button', { name: '再試行' }).waitFor();
    assert.equal(denied, true);
    const oldResponse = page.waitForResponse(r => r.url().endsWith('/lists/a/timeline') && r.status() === 200);
    firstTimeline.resolve();
    await (await oldResponse).finished();
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await screen.locator('.lists-summary, .post').count(), 0);
    assert.deepEqual(client.errors, []);
});

test('List index retries only the failed section and keeps loaded subscriptions', { timeout: 30000 }, async t => {
    const data = fixture(), counts = { mine: 0, subscriptions: 0 };
    const onApi = async req => {
        if (req.api === '/lists' && ++counts.mine === 1) {
            await req.route.fulfill({ status: 503, json: { error: 'Unavailable' } });
            return true;
        }
        if (req.api === '/lists/subscriptions') counts.subscriptions++;
        return data.onApi(req);
    };
    const client = await openClient({ initialHash: '#lists', onApi });
    t.after(client.close);
    const screen = client.page.locator('#lists-screen');
    await screen.locator('a[href="#lists/c"]').waitFor();
    await screen.getByRole('button', { name: '再試行' }).click();
    await screen.locator('a[href="#lists/a"]').waitFor();
    assert.deepEqual(counts, { mine: 2, subscriptions: 1 });
    assert.equal(await screen.locator('a[href="#lists/c"]').count(), 1);
    assert.deepEqual(client.errors, []);
});

test('List timeline excludes blocked and previously hidden posts before resolving mentions', { timeout: 30000 }, async t => {
    const data = fixture(), posts = makePosts(3), mentions = [];
    posts.forEach((post, i) => {
        const id = 20 + i;
        post.author = { id, name: 'User ' + id };
        post.userid = id;
        post.content = '@' + (901 + i);
    });
    const onApi = async req => {
        if (req.api === '/auth/me') {
            await req.json({ user: { id: 17, name: 'Viewer', block: [20], settings: {} } });
            return true;
        }
        if (req.api === '/lists/a/timeline') { await req.json({ posts }); return true; }
        if (req.api === '/users' && req.url.searchParams.has('ids')) {
            const ids = req.url.searchParams.get('ids').split(',').map(Number);
            mentions.push(...ids);
            await req.json({ users: ids.map(id => ({ id, name: 'User ' + id })) });
            return true;
        }
        return data.onApi(req);
    };
    const client = await openClient({ initialHash: '#lists/a', onApi });
    t.after(client.close);
    const { page } = client, screen = page.locator('#lists-screen');
    await screen.locator('[data-post-id="102"]').waitFor();
    assert.deepEqual(mentions, [902, 903]);
    assert.equal(await screen.locator('[data-post-id="100"]').count(), 0);
    await screen.locator('[data-post-id="101"] .post-menu-btn').click();
    await page.locator('.dislike-btn:visible').click();
    await screen.locator('[data-post-id="101"]').waitFor({ state: 'detached' });
    await page.locator('#page-header a.header-back-btn').click();
    await screen.locator('a[href="#lists/a"]').click();
    await screen.locator('[data-post-id="102"]').waitFor();
    assert.equal(await screen.locator('[data-post-id="100"],[data-post-id="101"]').count(), 0);
    assert.deepEqual(client.errors, []);
});
