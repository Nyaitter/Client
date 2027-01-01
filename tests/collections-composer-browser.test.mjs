import { openNewPostComposer, createDraftFixture } from './support/client-harness.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://127.0.0.1:18489';
const viewer = { id: 17, name: 'Viewer', handle_id: 'viewer', settings: {}, star: [1, 2] };
const author = { id: 18, name: 'Author', handle_id: 'author' };
const readingFolderId = '295011c9-9126-4efb-a2ea-92546f31d1bc';
const createdFolderId = 'ce2c45c5-df17-4fd6-8827-10e7baf628c1';
const posts = [1, 2].map(id => ({
    id, content: 'Saved post ' + id, author, created_at: '2026-12-27T00:00:00Z', starred_by_me: true,
}));
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

async function openClient(t, hash, width = 390, engine = 'chromium') {
    const { [engine]: browserType } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await browserType.launch(engine === 'chromium' ? {
        executablePath: process.env.NYAITTER_CHROMIUM_PATH,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    } : { executablePath: process.env.NYAITTER_WEBKIT_PATH });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: { width, height: width < 600 ? 844 : 900 },
        isMobile: width < 600, hasTouch: width < 600, locale: 'en',
        serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(8_000);
    const errors = [];
    const requests = [];
    const draftFixture=createDraftFixture();
    const folders = [{ id: readingFolderId, name: 'Reading' }];
    const filed = new Map([[2, readingFolderId]]);
    const lists = [{ id: 'news', name: 'News', owner_id: viewer.id, is_private: true }];
    const members = new Set();
    const periods = new Map();
    page.on('pageerror', error => errors.push(error.message));

    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        const path = url.pathname;
        if (!path.startsWith('/fixture-api/')) {
            const file = path === '/' ? 'index.html' : path.slice(1);
            if (file === 'manifest.json') {
                const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
                return route.fulfill({ json: { ...manifest, api_url: '/fixture-api', client_nap: 'fixture/client' } });
            }
            try {
                const body = await readFile(new URL('../' + file, import.meta.url));
                return route.fulfill({ contentType: mime[extname(file)] || 'application/octet-stream', body });
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
                return route.fulfill({ status: 404, body: '' });
            }
        }
        const api = path.slice('/fixture-api'.length);
        const method = request.method();
        const data = request.postDataJSON();
        requests.push({ api, method, data, query: Object.fromEntries(url.searchParams) });
        if(await draftFixture.handle({api,url,route}))return;
        let json = {};
        if (api === '/status') json = { client_limits: {}, client_config: {} };
        if (api === '/auth/me') json = { user: viewer };
        if (api === '/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
        if (api === '/dm') json = { dm: [{
            id: 'inbox', title: 'Fixture conversation', member: [viewer.id, author.id], is_accepted: true,
            latest_message: { id: '1', content: 'A message', created_at: posts[0].created_at },
        }], members: [viewer, author] };
        if (api === '/posts/page') json = { posts, context: { users: [author] }, has_more: false };
        if (api === '/posts/1/like' && method === 'POST') json = { liked: true, count: 1 };
        if (api === '/posts/1/star' && method === 'POST') json = { starred: false, count: 0 };
        if (api === '/bookmark-folders') {
            if (method === 'POST') {
                const folder = { id: createdFolderId, name: data.name };
                folders.push(folder);
                return route.fulfill({ status: 201, json: folder });
            }
            json = { folders, unfiled: { id: 'unfiled', name: '未分類' }, next_cursor: null };
        }
        if (api.startsWith('/bookmark-folders/') && api.endsWith('/posts')) {
            const id = api.split('/')[2];
            if (id !== 'unfiled' && !folders.some(folder => folder.id === id)) return route.fulfill({ status: 404 });
            const items = posts.filter(post => id === 'unfiled' ? !filed.has(post.id) : filed.get(post.id) === id);
            json = { posts: items, next_cursor: null };
        }
        if (api.startsWith('/bookmark-folders/posts/') && method === 'PUT') {
            const postId = Number(api.split('/').at(-1));
            if (data.folder_id === 'unfiled') filed.delete(postId);
            else {
                if (!folders.some(folder => folder.id === data.folder_id)) return route.fulfill({ status: 400 });
                filed.set(postId, data.folder_id);
            }
            return route.fulfill({ status: 204 });
        }
        if (api === '/bookmark-folders/' + createdFolderId && method === 'PATCH') {
            folders[1].name = data.name;
            json = folders[1];
        }
        if (api === '/bookmark-folders/' + createdFolderId && method === 'DELETE') {
            folders.pop();
            for (const [postId, id] of filed) {
                if (id === createdFolderId) filed.delete(postId);
            }
            return route.fulfill({ status: 204 });
        }
        if (api === '/lists') {
            if (method === 'POST') lists.push({ id: 'added', name: data.name, owner_id: viewer.id, is_private: data.is_private });
            json = { lists };
        }
        if (api === '/lists/subscriptions') json = { lists: [] };
        if (api === '/lists/news') json = { ...lists[0], owner_id: author.id, is_private: false, subscribed: true, member_count: 1 };
        if (api === '/users/18') json = { user: author };
        if (api === '/lists/news/timeline') json = { posts };
        if (api === '/lists/added') {
            if (method === 'PATCH') Object.assign(lists[1], data);
            json = { ...lists[1], member_count: members.size };
        }
        if (api === '/lists/added/members/match') json = { member_ids: [...members] };
        if (api === '/lists/added/members') json = { member_ids: [...members] };
        if (api === '/lists/added/members/18') {
            if (method === 'PUT' || method === 'POST') members.add(18);
            if (method === 'DELETE') members.delete(18);
        }
        if (api === '/lists/added/timeline') {
            json = url.searchParams.has('cursor') ? { posts: [posts[1]] } : { posts: [posts[0]], next_cursor: 'next' };
        }
        if (api === '/users/search' || api === '/users') json = { users: [author] };
        if (api === '/analytics/overview') {
            const days = Number(url.searchParams.get('days'));
            if (periods.has(days)) await periods.get(days);
            json = { totals: { impressions: days * 10, followers: 19 }, daily: [
                { date: '2026-12-27', impressions: days, engagements: 3, engagement_rate: 0.12345, follower_change: 2 },
            ], top_posts: [{ post_id: 1, impressions: days }] };
        }
        return route.fulfill({ json });
    });
    await page.goto(origin + '/' + hash);
    return { page, requests, errors, periods, draftFixture };
}

async function answerDialog(page, text) {
    if (text) await page.locator('#app-dialog-input').fill(text);
    await page.locator('#app-dialog-submit-btn').click();
}

for (const width of [390, 1440]) {
    test(`Timeline post actions respond to real pointer input at ${width}px`, { skip: !deps }, async t => {
        const { page, requests, errors } = await openClient(t, '#', width);
        const post = page.locator('#main-screen .post[data-post-id="1"]').first();
        const press = selector => width === 390 ? post.locator(selector).tap() : post.locator(selector).click();
        await press('.reply-button');
        await page.locator('#post-modal:not(.hidden)').waitFor();
        await page.keyboard.press('Escape');
        await page.locator('#post-modal').waitFor({ state: 'hidden' });

        await press('.repost-button');
        await page.locator('#repost-menu-1[role="menu"] .quote-btn').waitFor();
        await page.locator('#repost-menu-1 .quote-btn').click();
        await page.locator('#post-modal #quoting-preview-container .post-content').waitFor();
        await page.keyboard.press('Escape');
        await page.locator('#post-modal').waitFor({ state: 'hidden' });

        for (const [button, endpoint, expectedClass] of [
            ['.like-button', '/posts/1/like', '.like-button.liked'],
            ['.star-button', '/posts/1/star', '.star-button:not(.starred)'],
        ]) {
            await press(button);
            await post.locator(expectedClass + ':enabled').waitFor();
            assert.ok(requests.some(({ api, method }) => api === endpoint && method === 'POST'));
        }

        await press('.post-menu-btn');
        await post.locator('.post-menu.is-visible').waitFor();
        await press('.post-menu-btn');
        await post.locator('.post-menu.is-visible').waitFor({ state: 'hidden' });
        await press('.impression-button');
        await page.waitForURL('**/#post/1/activity');
        assert.deepEqual(errors, []);
    });
}

for (const width of [390, 1440]) {
    test(`Bookmark folder picker preserves exact layout and moves posts at ${width}px`, { skip: !deps }, async t => {
        const { page, requests, errors } = await openClient(t, '#bookmarks', width);
        const screen = page.locator('#stars-screen');
        const tabs = screen.getByRole('tablist', { name: 'Folders' });
        const tab = name => tabs.getByRole('tab', { name });
        const visiblePosts = screen.locator('.post:visible');
        const post = visiblePosts.filter({ hasText: 'Saved post 1' });
        const menu = screen.getByRole('menu', { name: 'Move to folder' });
        const folder = name => menu.getByRole('menuitemradio', { name });
        const trigger = post.getByRole('button', { name: 'Move to folder' });
        const empty = screen.getByText('This folder has no posts yet');
        await post.waitFor();

        const tapAbove = async button => {
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            const bounds = await button.boundingBox();
            const point = { x: bounds.x + bounds.width / 2, y: bounds.y - 6 };
            assert.ok(await button.evaluate((node, { x, y }) => node.contains(document.elementFromPoint(x, y)), point));
            if (width === 390) await page.touchscreen.tap(point.x, point.y);
            else await page.mouse.click(point.x, point.y);
        };

        const readingTab = await tab('Reading').elementHandle();
        await tab('Unfiled').click();
        await post.waitFor();
        assert.deepEqual(await visiblePosts.evaluateAll(nodes => nodes.map(node => node.dataset.postId)), ['1']);
        assert.ok(requests.some(({ api, method }) => api === '/bookmark-folders/unfiled/posts' && method === 'GET'));
        assert.equal(await readingTab.getAttribute('aria-selected'), 'false');
        await tab('Reading').click();
        assert.equal(await readingTab.evaluate(node => node.isConnected && node.getAttribute('aria-selected')), 'true');
        assert.equal(await tab('Unfiled').getAttribute('aria-selected'), 'false');
        await visiblePosts.getByText('Saved post 2', { exact: true }).waitFor();
        assert.deepEqual(await visiblePosts.evaluateAll(nodes => nodes.map(node => node.dataset.postId)), ['2']);

        const create = screen.getByRole('button', { name: 'Create folder' });
        const manage = screen.getByRole('button', { name: 'More' });
        await tapAbove(create);
        await answerDialog(page, 'Later');
        await tab('Later').click();
        await empty.waitFor();
        assert.ok(await empty.evaluate(node => {
            const style = getComputedStyle(node);
            return style.textAlign === 'center' && parseFloat(style.paddingInlineStart) >= 12
                && parseFloat(style.paddingInlineEnd) >= 12 && parseFloat(style.paddingBlockStart) >= 16;
        }));

        await tab('All').click();
        await visiblePosts.getByText('Saved post 2', { exact: true }).waitFor();
        const layout = () => screen.evaluate(node => {
            const elements = [node, ...node.querySelectorAll('.bookmark-folder-toolbar, .post, .post-actions')];
            return elements.map(item => {
                const { x, y, width, height } = item.getBoundingClientRect();
                return { x, y, width, height };
            });
        });
        const closed = await layout();
        await tapAbove(trigger);
        await menu.waitFor();
        assert.equal(await menu.evaluate(node => node.matches(':popover-open') && getComputedStyle(node).position === 'fixed'), true);
        assert.equal(await screen.locator('select').count(), 0);
        const [popup, button] = await Promise.all([menu.boundingBox(), trigger.boundingBox()]);
        assert.ok(popup.x >= 0 && popup.x + popup.width <= width);
        assert.ok(popup.y >= 0 && popup.y + popup.height <= page.viewportSize().height);
        assert.ok(popup.y >= button.y + button.height || popup.y + popup.height <= button.y);
        assert.deepEqual(await layout(), closed, 'opening changes no card, action row or screen bounds');
        assert.equal(await folder('Unfiled').getAttribute('aria-checked'), 'true');
        assert.equal(await folder('Unfiled').locator('.bookmark-folder-menu-check svg').count(), 1);
        const iconOffset = await trigger.evaluate(button => {
            const hit = button.getBoundingClientRect();
            const icon = button.querySelector('svg').getBoundingClientRect();
            return [icon.x + icon.width / 2 - (hit.x + hit.width / 2),
                icon.y + icon.height / 2 - (hit.y + hit.height / 2)];
        });
        assert.deepEqual(iconOffset, [0, 0]);
        await page.keyboard.press('ArrowDown');
        assert.ok(await folder('Reading').evaluate(item => item === document.activeElement));
        await page.keyboard.press('Escape');
        await menu.waitFor({ state: 'hidden' });
        assert.ok(await trigger.evaluate(button => button === document.activeElement));
        assert.deepEqual(await layout(), closed, 'Escape changes no card, action row or screen bounds');

        const open = () => width === 390 ? trigger.tap() : trigger.click();
        await open();
        await menu.waitFor();
        await page.locator('#page-title').click();
        await menu.waitFor({ state: 'hidden' });
        assert.deepEqual(await layout(), closed, 'outside-click changes no card, action row or screen bounds');

        await open();
        await folder('Later').click();
        await menu.waitFor({ state: 'hidden' });
        await tab('Later').click();
        await post.waitFor();
        assert.ok(requests.some(({ api, method, data }) =>
            api === '/bookmark-folders/posts/1' && method === 'PUT' && data.folder_id === createdFolderId));
        await tab('Unfiled').click();
        await empty.waitFor();
        assert.equal(await visiblePosts.count(), 0);

        await tab('Later').click();
        await trigger.click();
        assert.equal(await folder('Later').getAttribute('aria-checked'), 'true');
        await folder('Unfiled').click();
        await empty.waitFor();
        assert.ok(requests.some(({ api, method, data }) =>
            api === '/bookmark-folders/posts/1' && method === 'PUT' && data.folder_id === 'unfiled'));
        await tab('Unfiled').click();
        await post.waitFor();

        await tab('Later').click();
        const accent = await create.evaluate(button => getComputedStyle(button.querySelector('svg')).stroke);
        assert.equal(await manage.evaluate(button => getComputedStyle(button.querySelector('circle')).fill), accent);
        await tapAbove(manage);
        await screen.getByRole('menuitem', { name: 'Rename folder' }).click();
        await answerDialog(page, 'Archive');
        await tab('Archive').waitFor();
        await screen.getByRole('button', { name: 'More' }).click();
        await screen.getByRole('menuitem', { name: 'Delete folder' }).click();
        await answerDialog(page);
        await visiblePosts.getByText('Saved post 2', { exact: true }).waitFor();
        assert.equal(await tab('All').getAttribute('aria-selected'), 'true');
        assert.equal(new URL(page.url()).hash, '#bookmarks');
        assert.deepEqual(errors, []);
    });
}

test('More contains Lists and Analytics with distinct icons, and Lists supports member search and pagination', { skip: !deps }, async t => {
    const { page, requests, errors } = await openClient(t, '#lists');
    const screen = page.locator('#lists-screen');
    await screen.getByRole('link', { name: 'News' }).waitFor();
    await page.locator('#page-header > #account-button').evaluate(button => button.click());
    const drawer = page.locator('.mobile-sidebar-menu');
    await drawer.locator('.nav-overflow-toggle').click();
    const panel = page.locator('#mobile-nav-overflow-panel');
    const listIcon = await panel.locator('a[href="#lists"] svg').evaluate(svg => svg.innerHTML);
    const analyticsIcon = await panel.locator('a[href="#analytics"] svg').evaluate(svg => svg.innerHTML);
    assert.notEqual(listIcon, analyticsIcon);
    assert.equal(await panel.locator('a.nav-item[href="#hub"]').count(), 1);
    assert.equal(await page.locator('a.nav-item[href*="bookmark-folders"]').count(), 0);
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    await page.locator('#mobile-sidebar-overlay').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.locator('#mobile-sidebar-overlay').waitFor({ state: 'detached' });

    const header = page.locator('#page-header');
    await header.getByRole('button', { name: 'Create list' }).click();
    await screen.locator('.lists-name-editor input').fill('Weekend');
    await screen.getByRole('button', { name: 'Create list' }).click();
    await screen.getByRole('link', { name: 'Weekend' }).waitFor();
    const account = header.locator('#account-button');
    await account.waitFor();
    async function checkBackHeader() {
        await header.getByRole('link', { name: 'Back', exact: true }).waitFor();
        await account.waitFor({ state: 'hidden' });
    }
    async function pullToRefresh(api) {
        await page.locator('html.pull-to-refresh-enabled').waitFor();
        const cdp = await page.context().newCDPSession(page);
        try {
            const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/fixture-api' + api);
            const before = requests.filter(request => request.api === api).length;
            for (const [type, points] of [
                ['touchStart', [{ x: 180, y: 300 }]],
                ...Array.from({ length: 10 }, (_, index) => ['touchMove', [{ x: 180, y: 315 + index * 15 }]]),
                ['touchEnd', []],
            ]) {
                await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
            }
            await refreshed;
            assert.equal(requests.filter(request => request.api === api).length, before + 1);
        } finally {
            await cdp.detach();
        }
    }

    await pullToRefresh('/lists');
    await header.getByRole('button', { name: 'Find lists by user' }).click();
    await page.getByRole('searchbox', { name: 'Search users' }).fill('author');
    await page.getByRole('dialog').getByRole('link', { name: /Author/ }).click();
    await page.waitForURL('**/#lists/user/18');
    await checkBackHeader();
    await header.getByRole('link', { name: 'Back', exact: true }).click();
    await screen.getByRole('link', { name: 'Weekend' }).click();
    await checkBackHeader();
    await screen.getByText('Saved post 1', { exact: true }).waitFor();
    assert.equal(await screen.getByRole('button', { name: /^(Rename|Make public|Delete|Add member)$/ }).count(), 0);
    assert.ok(!requests.some(({ api }) => api === '/lists/added/members'));
    await pullToRefresh('/lists/added/timeline');
    await screen.getByRole('button', { name: 'More', exact: true }).click();
    await screen.getByText('Saved post 2', { exact: true }).waitFor();

    await header.getByText('Weekend', { exact: true }).waitFor();
    await header.locator('.lists-private-mark').waitFor();
    await screen.getByRole('link', { name: 'Viewer @viewer#0017' }).waitFor();
    await screen.getByRole('link', { name: '0 Members' }).click();
    await page.waitForURL('**/#lists/added/members');
    await checkBackHeader();
    await screen.getByText('No members yet').waitFor();
    await header.getByRole('link', { name: 'Back', exact: true }).click();
    await screen.getByRole('link', { name: 'Edit list' }).click();
    await page.waitForURL('**/#lists/added/manage');
    await checkBackHeader();
    const nameInput = screen.locator('.lists-name-editor input');
    await nameInput.waitFor();
    assert.equal(await screen.locator('.post').count(), 0);
    assert.equal(await nameInput.inputValue(), 'Weekend');
    const privacy = screen.getByRole('switch', { name: 'Private' });
    assert.equal(await privacy.isChecked(), true);
    await screen.locator('.lists-setting-toggle').click();
    await header.locator('.lists-private-mark').waitFor({ state: 'detached' });
    assert.equal(await screen.getByRole('switch', { name: 'Private' }).isChecked(), false);
    await screen.getByRole('button', { name: 'Delete list' }).waitFor();
    await screen.getByRole('button', { name: 'Add member' }).click();
    const picker = page.getByRole('dialog', { name: 'Add member' });
    await picker.getByRole('searchbox', { name: 'Search users' }).fill('@author');
    assert.equal(await page.locator('#app-dialog-input').isVisible(), false);
    await picker.getByText(/^@author/).waitFor();
    await picker.getByRole('button', { name: 'Add', exact: true }).click();
    const added = picker.getByRole('button', { name: 'Added', exact: true });
    await added.waitFor();
    assert.ok(await added.isDisabled());
    await picker.getByRole('button', { name: 'Close' }).click();
    await screen.getByRole('button', { name: 'Remove member' }).waitFor();
    assert.ok(requests.some(({ api, query }) => api === '/users/search' && query.q === 'author'));
    await header.getByRole('link', { name: 'Back', exact: true }).click();
    await screen.getByText('Saved post 1', { exact: true }).waitFor();

    await page.evaluate(() => { location.hash = '#lists/news/manage'; });
    await page.waitForURL('**/#lists/news');
    await screen.getByRole('button', { name: 'Unsubscribe' }).waitFor();
    await screen.getByRole('link', { name: 'Author @author#0018' }).waitFor();
    assert.equal(await screen.getByRole('link', { name: 'Edit list' }).count(), 0);

    await page.evaluate(() => { location.hash = '#messages'; });
    await page.locator('body[data-active-screen="dm-screen"] #dm-screen').waitFor();
    assert.equal(new URL(page.url()).hash, '#dm');
    assert.deepEqual(errors, []);
});

test('Mobile sidebar dismisses with backdrop click, Escape, and left swipe', { skip: !deps }, async t => {
    const { page, errors } = await openClient(t, '#lists');
    await page.locator('#lists-screen').getByRole('link', { name: 'News' }).waitFor();
    const overlay = page.locator('#mobile-sidebar-overlay');
    const openSidebar = async () => {
        await page.locator('#page-header > #account-button').evaluate(button => button.click());
        await overlay.waitFor();
        await page.waitForFunction(() => {
            const overlayNode = document.getElementById('mobile-sidebar-overlay');
            const panel = overlayNode?.querySelector('.mobile-sidebar-panel');
            return Boolean(overlayNode && panel && !overlayNode.classList.contains('is-entering')
                && panel.getBoundingClientRect().x >= 0);
        });
    };

    await openSidebar();
    const overlayBox = await overlay.boundingBox();
    const panelBox = await page.locator('.mobile-sidebar-panel').boundingBox();
    await page.mouse.click(panelBox.x + panelBox.width + 24, overlayBox.y + overlayBox.height / 2);
    await overlay.waitFor({ state: 'detached' });

    await openSidebar();
    await page.keyboard.press('Escape');
    await overlay.waitFor({ state: 'detached' });

    await openSidebar();
    await page.locator('.mobile-sidebar-menu .nav-overflow-toggle').click();
    const overflow = page.locator('#mobile-nav-overflow-panel');
    await overflow.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await overflow.waitFor({ state: 'hidden' });
    await overlay.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await overlay.waitFor({ state: 'detached' });

    await openSidebar();
    const cdp = await page.context().newCDPSession(page);
    const swipe = async (fromX, fromY, toX, toY, steps = 8) => {
        const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
        });
        await send('touchStart', fromX, fromY);
        for (let i = 1; i <= steps; i += 1) {
            await send('touchMove', fromX + ((toX - fromX) * i) / steps, fromY + ((toY - fromY) * i) / steps);
        }
        await send('touchEnd', toX, toY);
    };
    await swipe(180, 420, 90, 420);
    await overlay.waitFor({ state: 'detached' });
    assert.equal(new URL(page.url()).hash, '#lists');
    assert.deepEqual(errors, []);
});

test('Analytics renders daily metrics and ignores an older period response', { skip: !deps }, async t => {
    const { page, periods, errors } = await openClient(t, '#analytics');
    const screen = page.locator('#analytics-screen');
    const period = screen.getByRole('group', { name: 'Period' });
    await screen.getByText('280', { exact: true }).waitFor();
    let release;
    periods.set(7, new Promise(resolve => { release = resolve; }));
    t.after(() => release());
    const requested = page.waitForRequest(request => request.url().includes('/analytics/overview?days=7'));
    await period.getByRole('button', { name: 'Last 7 days' }).click();
    await requested;
    await period.getByRole('button', { name: 'Last 28 days' }).click();
    await screen.getByText('280', { exact: true }).waitFor();
    const response = page.waitForResponse(response => response.url().includes('/analytics/overview?days=7'));
    release();
    await response;
    assert.equal(await screen.getByText('70', { exact: true }).isVisible(), false);
    await screen.locator('summary').click();
    assert.deepEqual(await screen.locator('.analytics-daily-item dd').allTextContents(), ['28', '3', '12.35%', '2']);
    await screen.getByText('Follower change', { exact: true }).first().waitFor();
    await screen.getByRole('link', { name: 'Saved post 1' }).waitFor();
    assert.deepEqual(errors, []);
});

for (const [width, engine] of [[280, 'chromium'], [320, 'chromium'], [390, 'chromium'], [540, 'chromium'], [280, 'webkit'], [390, 'webkit'], [540, 'webkit']]) {
    test(`Full composer has a scrollable header options row, separate writing tools and unframed close control at ${width}px in ${engine}`, {
        skip: !deps || (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH),
    }, async t => {
        const { page, errors } = await openClient(t, '#', width, engine);
        assert.equal(await page.locator('#main-screen .post-form').count(), 0);
        const composer = await openNewPostComposer(page);
        const row = composer.locator('.post-composer-header > .post-composer-options');
        await row.waitFor();
        await composer.locator('.markdown-preview-button').waitFor();
        assert.equal(await composer.locator('.post-options-button').isVisible(), false);
        const toolbar = await row.evaluate(el => {
            const r = el.getBoundingClientRect();
            const buttons = [...el.querySelectorAll('button')].filter(b => b.getClientRects().length);
            return {client: el.clientWidth, scroll:el.scrollWidth, x:r.left, right:r.right,
                wrap:getComputedStyle(el).flexWrap, overflow:getComputedStyle(el).overflowX,
                buttons:buttons.map(b => {
                    const rect=b.getBoundingClientRect();return {label:b.getAttribute('aria-label'),top:rect.top,height:rect.height,width:rect.width,right:rect.right,option:['announcement','lock','mask','reply-control','schedule','group'].find(role=>b.classList.contains('post-'+role+'-button'))};
                })};
        });
        assert.equal(toolbar.wrap, 'nowrap');
        assert.equal(toolbar.overflow, 'auto');
        assert.ok(toolbar.x >= 0 && toolbar.right <= width+1, JSON.stringify(toolbar));
        assert.deepEqual(toolbar.buttons.map(b=>b.option).filter(role=>role!=='announcement'), ['group','lock','reply-control','mask','schedule'], JSON.stringify(toolbar));
        assert.equal(new Set(toolbar.buttons.map(b=>Math.round(b.top))).size, 1);
        assert.ok(toolbar.buttons.every(b => b.label && b.width >=40 && b.height >=40));
        if(width === 280) assert.ok(toolbar.scroll>toolbar.client, JSON.stringify(toolbar));
        else assert.ok(toolbar.buttons.at(-1).right <= toolbar.right+1 || toolbar.scroll>toolbar.client, JSON.stringify(toolbar));
        const headerLayout=await composer.locator('.post-composer-header').evaluate(header=>{
            const close=header.querySelector('.modal-close-btn').getBoundingClientRect();
            const submit=header.closest('.post-form').querySelector('.post-composer-actions > .post-form-submit-row #post-submit-button').getBoundingClientRect();
            const options=header.querySelector('.post-composer-options').getBoundingClientRect();
            const bottom=header.closest('.post-form').querySelector('.post-form-tools-row');
            const writing=[...bottom.querySelectorAll('button')].filter(b=>b.getClientRects().length);
            return {close:close.toJSON(),submit:submit.toJSON(),options:options.toJSON(),bottom:bottom.getBoundingClientRect().toJSON(),writing:writing.map(b=>['attachment-button','emoji-pic-button','markdown-preview-button','nyaitter-ime-button','markdown-decoration-button'].find(role=>b.classList.contains(role))),bottomWrap:getComputedStyle(bottom).flexWrap,bottomOverflow:getComputedStyle(bottom).overflowX,buttons:header.querySelectorAll('#post-submit-button,.modal-close-btn').length};
        });
        assert.ok(headerLayout.close.right <= headerLayout.options.left+1
            && headerLayout.options.right <= width+1, JSON.stringify(headerLayout));
        assert.ok(headerLayout.options.top < 60 && headerLayout.bottom.top > 740, JSON.stringify(headerLayout));
        assert.ok(headerLayout.bottom.right <= headerLayout.submit.left-3 && headerLayout.submit.right+4 <= width, JSON.stringify(headerLayout));
        assert.ok(headerLayout.submit.top >= headerLayout.bottom.top && headerLayout.submit.bottom <= headerLayout.bottom.bottom, JSON.stringify(headerLayout));
        assert.equal(await composer.locator('#post-submit-button').count(),1);
        assert.deepEqual(headerLayout.writing,['attachment-button','emoji-pic-button','markdown-preview-button','nyaitter-ime-button','markdown-decoration-button']);
        assert.equal(headerLayout.bottomWrap,'nowrap');
        assert.equal(headerLayout.bottomOverflow,'auto');
        const lowerTools=composer.locator('.post-form-tools-row button:visible');
        for(let i=0;i<await lowerTools.count();i++) {
            const tool=lowerTools.nth(i);
            await tool.scrollIntoViewIfNeeded();
            await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            const geometry=await tool.evaluate(b=>{
                const r=b.closest('.post-form-tools-row').getBoundingClientRect(), box=b.getBoundingClientRect();
                const hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
                return {role:b.className,inside:box.left>=r.left-1&&box.right<=r.right+1,hit:b.contains(hit)};
            });
            assert.ok(geometry.inside&&geometry.hit,JSON.stringify(geometry));
        }
        await composer.locator('.post-form-tools-row').evaluate(row=>{row.scrollLeft=0;});
        if(process.env.NYAITTER_CAPTURE_EDITOR && width===390&&engine==='chromium') await page.screenshot({path:process.env.NYAITTER_CAPTURE_EDITOR});
        assert.equal(headerLayout.buttons,1);
        assert.equal(await composer.locator('.post-composer-options').count(),1);
        assert.deepEqual(await composer.locator('.post-edit-tools .post-tool-subgroup').evaluateAll(nodes=>nodes.map(n=>n.className.split(' ').at(-1))),['post-insert-tools','post-editor-mode-tools']);
        assert.deepEqual(await row.locator('.post-tool-subgroup').evaluateAll(nodes=>nodes.map(n=>n.className.split(' ').at(-1))),['post-audience-tools','post-attribute-tools','post-timing-tools']);
        const close = composer.locator('.modal-close-btn');
        const closeStyle=await close.evaluate(b=>{const s=getComputedStyle(b), r=b.getBoundingClientRect();return {border:s.borderTopWidth,bg:s.backgroundColor,shadow:s.boxShadow,width:r.width,height:r.height,label:b.getAttribute('aria-label')};});
        assert.equal(closeStyle.border,'0px');
        assert.match(closeStyle.bg,/rgba\(0, 0, 0, 0\)|transparent/);
        assert.equal(closeStyle.shadow,'none');
        assert.ok(closeStyle.width>=44 && closeStyle.height>=44 && closeStyle.label);
        const attachment=composer.locator('.attachment-button');
        const attachmentMenu=composer.locator('.post-attachment-expansion');
        await attachment.click();
        await attachmentMenu.waitFor();
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const placement=await attachmentMenu.evaluate(menu=>{
            const a=menu.closest('.post-form').querySelector('.attachment-button').getBoundingClientRect();
            const r=menu.getBoundingClientRect(), poll=menu.querySelector('button');
            return {above:Math.abs(r.bottom-a.top)<=1.5,within:r.top>=0&&r.bottom<=innerHeight,aligned:Math.abs(r.left-a.left)<=1&&Math.abs(r.width-a.width)<=1&&Math.abs(r.height-a.height)<=1,onlyPoll:menu.querySelectorAll('button').length===1&&poll.classList.contains('post-poll-button')&&poll.textContent.trim()==='',direction:menu.dataset.expandDirection,anchor:a.toJSON(),reveal:r.toJSON()};
        });
        assert.ok(placement.above&&placement.within&&placement.aligned&&placement.onlyPoll&&placement.direction==='up',JSON.stringify(placement));
        assert.equal(await composer.locator('.post-form-tools-row .post-poll-button').count(),0);
        assert.equal(await composer.locator('.attachment-button').count(),1);
        if(process.env.NYAITTER_CAPTURE_ATTACHMENT && width===390&&engine==='chromium') {
            await page.waitForTimeout(220);
            await page.screenshot({path:process.env.NYAITTER_CAPTURE_ATTACHMENT});
        }
        const chosen = page.waitForEvent('filechooser');
        await attachment.click();
        await chosen;
        await attachment.click();
        await attachmentMenu.locator('.post-poll-button').click();
        await page.locator('#create-poll-modal:not(.hidden)').waitFor();
        await page.locator('#poll-modal-close-btn').click();
        await page.locator('#create-poll-modal').waitFor({state:'hidden'});
        // Keep a mobile viewport but provide space under the trigger. This
        // verifies placement is based on geometry, not a mobile/desktop switch.
        if(width===390) {
            const actions=composer.locator('.post-form-actions');
            const original=await actions.getAttribute('style');
            await actions.evaluate(el=>Object.assign(el.style,{position:'absolute',top:'130px',bottom:'auto',left:'0px',marginInlineStart:'0',width:'100%'}));
            await attachment.click(); await attachmentMenu.waitFor();
            await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            const mobileBelow=await attachmentMenu.evaluate(el=>{
                const a=el.closest('.post-form').querySelector('.attachment-button').getBoundingClientRect();
                const r=el.getBoundingClientRect();
                return {available:innerHeight-a.bottom>=r.height+14,below:Math.abs(r.top-a.bottom)<=1.5,anchor:a.toJSON(),reveal:r.toJSON(),direction:el.dataset.expandDirection};
            });
            assert.ok(mobileBelow.available&&mobileBelow.below,JSON.stringify(mobileBelow));
            await page.keyboard.press('Escape');
            await attachmentMenu.waitFor({state:'hidden'});
            await actions.evaluate((el,old)=>old===null?el.removeAttribute('style'):el.setAttribute('style',old),original);
        }
        if(engine==='chromium' && toolbar.scroll>toolbar.client) {
            const box=await row.boundingBox();
            const cdp=await page.context().newCDPSession(page);
            const y=box.y+box.height/2,x=box.x+box.width*.75;
            await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
            for(let i=1;i<=5;i++){
                await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-i*22,y}]});
                await page.waitForTimeout(20);
            }
            await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
            await cdp.detach();
            await page.waitForFunction(expected=>document.querySelector('#post-modal .post-composer-header > .post-composer-options').scrollLeft>=expected,
                Math.min(20, Math.max(1,(toolbar.scroll-toolbar.client)/2)));
        }
        // Horizontally reveal the final tool itself, not another overflow menu.
        const finalTool=composer.locator('.post-schedule-button');
        await finalTool.focus();
        await row.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        assert.ok(await finalTool.evaluate(b=>{
            const r=b.getBoundingClientRect(), row=b.closest('.post-composer-options').getBoundingClientRect();
            const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
            return r.right<=row.right+1 && r.left>=row.left-1 && b.contains(hit);
        }));
        await finalTool.click();
        await composer.locator('.post-schedule-menu').waitFor();
        await page.keyboard.press('Escape');
        await composer.locator('.post-schedule-menu').waitFor({state:'hidden'});
        assert.ok(await composer.isVisible());
        await close.click();
        await composer.waitFor({state:'hidden'});
        assert.deepEqual(errors, []);
    });
}


for (const width of [390, 1440]) {
    test(`Composer overlays preserve layout and keyboard access at ${width}px`, { skip: !deps }, async t => {
        const { page, errors, draftFixture } = await openClient(t, '#', width);
        const home = page.locator('#main-screen');
        assert.equal(await home.locator('.post-form').count(), 0);
        await home.locator('.post').first().waitFor();
        const composer = await openNewPostComposer(page);
        const panel = composer.locator('.post-composer-options');
        const schedule = composer.locator('.post-schedule-menu');
        const submit = composer.locator('#post-submit-button');
        const editor = composer.locator('#post-content');
        const draft = composer.locator('.post-drafts-menu-item');
        const firstPost = home.locator('.post').first();
        await firstPost.waitFor();
        await panel.waitFor();

        const layout = async () => ({
            composer: await composer.boundingBox(),
            form: await composer.locator('.post-form').boundingBox(),
            timeline: await firstPost.boundingBox(),
        });
        const assertInViewport = async locator => {
            const box = await locator.boundingBox();
            assert.ok(box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
            assert.ok(box.y >= 0 && box.y + box.height <= page.viewportSize().height, JSON.stringify(box));
            return box;
        };
        const offsets = await composer.locator('.post-form-tools-row').evaluate(row =>
            [...row.querySelectorAll('button')].filter(button=>button.getClientRects().length && button.querySelector('svg')).map(button => {
                const hit = button.getBoundingClientRect();
                const svg = button.querySelector('svg');
                const icon = svg.getBoundingClientRect();
                return [icon.x + icon.width / 2 - hit.x - hit.width / 2,
                    icon.y + icon.height / 2 - hit.y - hit.height / 2];
            }));
        assert.ok(offsets.every(offset => offset.every(value => Math.abs(value) <= 0.5)), JSON.stringify(offsets));
        const closed = await layout();
        if(width===1440) {
            const attach=composer.locator('.attachment-button');
            const menu=composer.locator('.post-attachment-expansion');
            await attach.click(); await menu.waitFor();
            const geometry=await menu.evaluate(el=>{
                const b=el.closest('.post-form').querySelector('.attachment-button').getBoundingClientRect();
                const r=el.getBoundingClientRect();
                return {below:Math.abs(r.top-b.bottom)<=1.5,available:innerHeight-b.bottom>=r.height+14};
            });
            assert.ok(geometry.available&&geometry.below,JSON.stringify(geometry));
            await page.keyboard.press('Escape');
            await menu.waitFor({state:'hidden'});
            assert.ok(await attach.evaluate(el=>el===document.activeElement));
        }
        await panel.waitFor();
        await assertInViewport(panel);
        assert.deepEqual(await layout(), closed);
        const scheduleButton = composer.locator('.post-schedule-button');
        await scheduleButton.click();
        await schedule.waitFor();
        await page.waitForFunction(() => {
            const menu = document.querySelector('#post-modal .post-schedule-menu');
            const toolbar = document.querySelector('#post-modal .post-schedule-button');
            if (!menu || !toolbar || menu.classList.contains('hidden')) return false;
            const scheduleBox = menu.getBoundingClientRect();
            const panelBox = toolbar.getBoundingClientRect();
            return Boolean(menu.style.top) && (
                scheduleBox.y >= panelBox.y + panelBox.height + 4
                || scheduleBox.y + scheduleBox.height <= panelBox.y - 4
            );
        });
        const scheduleBox = await assertInViewport(schedule);
        const panelBox = await scheduleButton.boundingBox();
        assert.ok(scheduleBox.y >= panelBox.y + panelBox.height + 4
            || scheduleBox.y + scheduleBox.height <= panelBox.y - 4);
        assert.deepEqual(await layout(), closed);
        await schedule.locator('.post-schedule-close').click();
        await schedule.waitFor({ state: 'hidden' });
        assert.ok(await scheduleButton.evaluate(button => button === document.activeElement));
        assert.ok(await panel.isVisible());
        assert.equal(await composer.locator('.post-options-button').count(),0);

        const editorText = () => editor.evaluate(el => (el.value ?? el.textContent ?? '').trim());
        await editor.fill('Draft to restore');
        await submit.press('Shift+F10');
        await page.waitForFunction(() => {
            const el = document.querySelector('#post-modal #post-content');
            return !(el?.value ?? el?.textContent ?? '').trim();
        });
        const beforeDraft = await layout();
        await submit.press('Shift+F10');
        await draft.waitFor();
        await assertInViewport(composer.locator('.post-drafts-menu'));
        assert.deepEqual(await layout(), beforeDraft);
        assert.ok(await draft.evaluate(button => button === document.activeElement));
        await page.keyboard.press('Escape');
        await draft.waitFor({ state: 'hidden' });
        assert.ok(await submit.evaluate(button => button === document.activeElement));
        // Simulate another device saving drafts; reopening the list must
        // refresh the same private cloud record and preserve its summaries.
        draftFixture.prependManual(17,[
            { id:'first',content:'\n[attach=abc /]\n  Preview  \nHidden line',files:[],polls:[],savedAt:Date.now()},
            { id:'second',content:'[attach=def /]',files:[{id:'def',key:'attachments/17/image.png',name:'image.png',type:'image/png'}],polls:[],savedAt:Date.now()},
        ]);
        await submit.press('Shift+F10');
        const summaries = draft.locator('.post-drafts-menu-summary');
        await page.waitForFunction(()=>document.querySelectorAll('#post-modal .post-drafts-menu-summary').length===3);
        assert.deepEqual(await summaries.allTextContents(), ['Preview', 'image.png', 'Draft to restore']);
        await summaries.last().click();
        await page.waitForFunction(() => {
            const el = document.querySelector('#post-modal #post-content');
            return (el?.value ?? el?.textContent ?? '').includes('Draft to restore');
        });
        assert.equal(await editorText(), 'Draft to restore');
        assert.deepEqual(errors, []);
    });

    test(`Ranking metrics stay in one row and use the available width at ${width}px`, { skip: !deps }, async t => {
        const { page, errors } = await openClient(t, '#ranking', width);
        const bar = page.locator('#ranking-metrics');
        for (const scope of ['users', 'posts']) {
            await page.locator('#ranking-scope-' + scope).click();
            const tabs = bar.getByRole('tab');
            assert.equal(await tabs.count(), scope === 'users' ? 6 : 5);
            const geometry = await bar.evaluate(row => {
                const bar = row.getBoundingClientRect();
                const tabs = [...row.children];
                const rects = tabs.map(tab => tab.getBoundingClientRect());
                return {
                    leftGap: Math.min(...rects.map(rect => rect.left)) - bar.left,
                    rightGap: bar.right - Math.max(...rects.map(rect => rect.right)),
                    overflow: row.scrollWidth - row.clientWidth,
                    scrollable: getComputedStyle(row).overflowX === 'auto',
                    rows: new Set(rects.map(rect => rect.top)).size,
                    clippedTabs: tabs.filter(tab => tab.scrollWidth > tab.clientWidth + 1).length,
                    wrappedTabs: tabs.filter(tab => {
                        const range = document.createRange();
                        range.selectNodeContents(tab);
                        const lines = new Set([...range.getClientRects()]
                            .filter(rect => rect.width > 0 && rect.height > 0)
                            .map(rect => Math.round(rect.top)));
                        return lines.size > 1;
                    }).length,
                    nowrap: tabs.every(tab => getComputedStyle(tab).whiteSpace === 'nowrap'),
                    minFont: Math.min(...tabs.map(tab => parseFloat(getComputedStyle(tab).fontSize))),
                };
            });
            assert.ok(Math.abs(geometry.leftGap) <= 1);
            assert.equal(geometry.rows, 1);
            assert.ok(Math.abs(geometry.rightGap + geometry.overflow) <= 1);
            if (width > 544) assert.equal(geometry.overflow, 0);
            if (geometry.overflow) assert.equal(geometry.scrollable, true);
            assert.equal(geometry.clippedTabs, 0);
            assert.equal(geometry.wrappedTabs, 0);
            assert.equal(geometry.nowrap, true);
            if (width <= 544) assert.ok(geometry.minFont >= 12);
            await tabs.last().click();
            assert.equal(await tabs.last().getAttribute('aria-selected'), 'true');
            const [row, last] = await Promise.all([bar.boundingBox(), tabs.last().boundingBox()]);
            assert.ok(last.x >= row.x - 1 && last.x + last.width <= row.x + row.width + 1);
        }
        assert.deepEqual(errors, []);
    });
}

for (const engine of ['chromium', 'webkit']) {
    test('Mobile full composer preserves visible keyboard area and recovered drafts in ' + engine, {
        skip: !deps || (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH),
    }, async t => {
        const { page, errors } = await openClient(t, '#', 390, engine);
        await page.locator('#timeline .post').first().waitFor();
        await page.evaluate(() => {
            localStorage.setItem('nyaitter-composer-draft:17', JSON.stringify({ content: 'Previous timeline draft', files: [], polls: [] }));
        });
        const modal = await openNewPostComposer(page);
        const submit = modal.locator('#post-submit-button');
        await modal.locator('#post-submit-button[aria-keyshortcuts]').waitFor();
        await modal.locator('.markdown-preview-button').waitFor();
        await page.waitForFunction(()=>!document.querySelector('#post-modal #post-submit-button')?.disabled);
        // Existing provisional drafts restore automatically without
        // opening the explicit saved-draft selector.
        await page.waitForFunction(() => (document.querySelector('#post-modal #post-content')?.value ?? document.querySelector('#post-modal #post-content')?.textContent ?? '').includes('Previous timeline draft'));
        await page.waitForFunction(() => localStorage.getItem('nyaitter-composer-draft:17')===null);
        await page.evaluate(() => {
            Object.defineProperty(visualViewport, 'height', { configurable: true, value: 470 });
            Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 0 });
            visualViewport.dispatchEvent(new Event('resize'));
        });
        await page.waitForFunction(() => Math.abs(document.querySelector('#post-modal').getBoundingClientRect().height - 470) < 1);
        const form = await modal.locator('.post-form').boundingBox();
        const tools = await modal.locator('.post-form-tools-row').boundingBox();
        const post = await submit.boundingBox();
        assert.ok(form.height <= 471 && tools.y + tools.height <= 470 && tools.y >= 380 && post.y >= tools.y && post.y+post.height <= tools.y+tools.height,
            JSON.stringify({ form, tools, post }));
        assert.equal(await modal.locator('.post-options-button').isVisible(),false);
        const panel = modal.locator('.post-composer-header > .post-composer-options');
        await panel.waitFor();
        const panelBox = await panel.boundingBox();
        assert.ok(panelBox.y >= 0 && panelBox.y + panelBox.height <= 65, JSON.stringify(panelBox));
        // All composer options use the actual visual viewport, including
        // when the keyboard pans the visible page independently of layout.
        const openAndCheck = async (buttonSelector, menuSelector) => {
            const trigger=modal.locator(buttonSelector), menu=modal.locator(menuSelector);
            await trigger.click(); await menu.waitFor();
            const verify = () => menu.evaluate((el, selector)=>{
                const a=el.closest('.post-form').querySelector(selector).getBoundingClientRect();
                const r=el.getBoundingClientRect(),v=visualViewport;
                return {ok:r.top>=v.offsetTop-1 && r.bottom<=v.offsetTop+v.height+1
                    && (r.bottom<=a.top+1 || r.top>=a.bottom-1),menu:r.toJSON(),anchor:a.toJSON(),height:v.height,offset:v.offsetTop};
            },buttonSelector);
            await page.waitForFunction(async ({menuSelector,buttonSelector})=>{
                const el=document.querySelector('#post-modal '+menuSelector),a=document.querySelector('#post-modal '+buttonSelector);
                if(!el||!a||el.classList.contains('hidden'))return false;
                const r=el.getBoundingClientRect(),b=a.getBoundingClientRect(),v=visualViewport;
                return r.top>=v.offsetTop-1&&r.bottom<=v.offsetTop+v.height+1&&(r.bottom<=b.top+1||r.top>=b.bottom-1);
            },{menuSelector,buttonSelector});
            for (let frame=0;frame<3;frame++) {
                await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
                const geometry=await verify();
                assert.equal(geometry.ok,true,menuSelector+' '+JSON.stringify(geometry));
            }
            await page.keyboard.press('Escape');
            await menu.waitFor({state:'hidden'});
        };
        for(const [trigger,menu] of [['.post-mask-button','.post-mask-menu'],['.post-reply-control-button','.post-reply-control-menu'],['.post-group-button','.post-group-menu'],['.post-schedule-button','.post-schedule-menu'],['.post-account-selector','.post-account-menu']]){
            await openAndCheck(trigger,menu);
        }
        assert.deepEqual(errors, []);
    });
}

test('Full composer retains one set of controls when resizing across mobile breakpoint', {skip:!deps},async t=>{
    const {page,errors}=await openClient(t,'#',390);
    await page.locator('#timeline .post').first().waitFor();
    const modal=await openNewPostComposer(page);
    const panel=modal.locator('.post-composer-options');
    const group=modal.locator('.post-group-button');
    const editor=modal.locator('#post-content');
    await modal.locator('.post-composer-header > .post-composer-options').waitFor();
    await editor.fill('A retained draft');
    const submit = modal.locator('#post-submit-button');
    await submit.evaluate(e=>{window._retainedSubmit=e;});
    await submit.focus();
    await group.evaluate(e=>{window._retainedTool=e;});
    const writingTool=modal.locator('.markdown-preview-button');
    await writingTool.waitFor();
    await writingTool.evaluate(e=>{window._retainedWritingTool=e;});
    assert.equal(await writingTool.evaluate(e=>e.parentElement.classList.contains('post-editor-mode-tools')),true);
    await page.setViewportSize({width:800,height:844});
    await modal.locator('.post-form-tools-row > .post-composer-options').waitFor();
    await group.waitFor();
    assert.equal(await submit.evaluate(e=>e===window._retainedSubmit && document.activeElement===e),true);
    assert.equal(await writingTool.evaluate(e=>e===window._retainedWritingTool && e.parentElement.classList.contains('post-editor-mode-tools')),true);
    await group.click();
    await modal.locator('.post-group-menu').waitFor();
    await page.setViewportSize({width:390,height:844});
    await modal.locator('.post-composer-header > .post-composer-options').waitFor();
    await modal.locator('.post-group-menu').waitFor({state:'hidden'});
    assert.equal(await modal.locator('.post-composer-options').evaluate(el=>getComputedStyle(el).position),'static');
    assert.equal(await modal.locator('.post-composer-options').evaluate(el=>el.style.position),'');
    assert.equal(await group.count(),1);
    assert.equal(await modal.locator('#post-submit-button').count(),1);
    assert.equal(await submit.evaluate(e=>e===window._retainedSubmit),true);
    assert.equal(await group.evaluate(e=>e===window._retainedTool),true);
    assert.equal(await writingTool.evaluate(e=>e===window._retainedWritingTool && e.parentElement.classList.contains('post-editor-mode-tools')),true);
    assert.equal(await modal.locator('.post-options-button').count(),0);
    assert.match(await editor.evaluate(e=>e.value??e.textContent),/A retained draft/);
    assert.deepEqual(errors,[]);
});
