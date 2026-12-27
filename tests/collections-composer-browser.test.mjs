import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://127.0.0.1:18489';
const viewer = { id: 17, name: 'Viewer', handle_id: 'viewer', settings: {}, star: [1, 2] };
const author = { id: 18, name: 'Author', handle_id: 'author' };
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
        viewport: { width, height: 844 }, isMobile: true, hasTouch: true, locale: 'en',
        serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(8_000);
    const errors = [];
    const requests = [];
    const folders = [{ id: 'reading', name: 'Reading' }];
    const filed = new Map();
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
        let json = {};
        if (api === '/status') json = { client_limits: {}, client_config: {} };
        if (api === '/auth/me') json = { user: viewer };
        if (api === '/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
        if (api === '/dm') json = { dm: [{
            id: 'inbox', title: 'Fixture conversation', member: [viewer.id, author.id], is_accepted: true,
            latest_message: { id: '1', content: 'A message', created_at: posts[0].created_at },
        }], members: [viewer, author] };
        if (api === '/posts/page') json = { posts, context: { users: [author] }, has_more: false };
        if (api === '/bookmark-folders') {
            if (method === 'POST') folders.push({ id: 'added', name: data.name });
            json = { folders };
        }
        if (api.startsWith('/bookmark-folders/') && api.endsWith('/posts')) {
            const id = api.split('/')[2];
            json = { posts: posts.filter(post => (filed.get(post.id) || 'unfiled') === id) };
        }
        if (api.startsWith('/bookmark-folders/posts/')) filed.set(Number(api.split('/').at(-1)), data.folder_id);
        if (api === '/bookmark-folders/added' && method === 'PATCH') folders[1].name = data.name;
        if (api === '/bookmark-folders/added' && method === 'DELETE') folders.pop();
        if (api === '/lists') {
            if (method === 'POST') lists.push({ id: 'added', name: data.name, owner_id: viewer.id, is_private: data.is_private });
            json = { lists };
        }
        if (api === '/lists/subscriptions') json = { lists: [] };
        if (api === '/lists/added') {
            if (method === 'PATCH') Object.assign(lists[1], data);
            json = lists[1];
        }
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
                { date: '2026-12-27', impressions: days, engagements: 3, follower_change: 2 },
            ], top_posts: [{ post_id: 1, impressions: days }] };
        }
        return route.fulfill({ json });
    });
    await page.goto(origin + '/' + hash);
    return { page, requests, errors, periods };
}

async function answerDialog(page, text) {
    if (text) await page.locator('#app-dialog-input').fill(text);
    await page.locator('#app-dialog-submit-btn').click();
}

test('Folders are used inside Bookmarks and posts can move from All into a folder', { skip: !deps }, async t => {
    const { page, requests, errors } = await openClient(t, '#bookmarks');
    const screen = page.locator('#stars-screen');
    const folders = screen.getByRole('tablist', { name: 'Folders' });
    await screen.getByText('Saved post 1', { exact: true }).waitFor();
    await screen.getByRole('button', { name: 'Create folder' }).click();
    await answerDialog(page, 'Later');
    await folders.getByRole('tab', { name: 'Later' }).waitFor();

    const post = screen.locator('.post').filter({ hasText: 'Saved post 1' }).first();
    await post.getByRole('button', { name: 'Move to folder' }).click();
    await post.getByRole('combobox', { name: 'Move to folder' }).selectOption('added');
    await post.getByRole('combobox', { name: 'Move to folder' }).waitFor({ state: 'hidden' });
    assert.ok(requests.some(({ api, data }) => api === '/bookmark-folders/posts/1' && data.folder_id === 'added'));

    await folders.getByRole('tab', { name: 'Later' }).click();
    await screen.locator('.post:visible').getByText('Saved post 1', { exact: true }).waitFor();
    assert.equal(await screen.getByText('Saved post 2', { exact: true }).isVisible(), false);
    await screen.getByRole('button', { name: 'More' }).click();
    await screen.getByRole('menuitem', { name: 'Rename folder' }).click();
    await answerDialog(page, 'Archive');
    await folders.getByRole('tab', { name: 'Archive' }).waitFor();
    await screen.getByRole('button', { name: 'More' }).click();
    await screen.getByRole('menuitem', { name: 'Delete folder' }).click();
    await answerDialog(page);
    await screen.getByText('Saved post 2', { exact: true }).waitFor();
    assert.equal(await folders.getByRole('tab', { name: 'All' }).getAttribute('aria-selected'), 'true');
    assert.equal(new URL(page.url()).hash, '#bookmarks');
    assert.deepEqual(errors, []);
});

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
    assert.equal(await page.locator('a.nav-item[href="#hub"], a.nav-item[href*="bookmark-folders"]').count(), 0);
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    await page.locator('#mobile-sidebar-overlay').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.locator('#mobile-sidebar-overlay').waitFor({ state: 'detached' });

    await screen.getByRole('button', { name: 'Create list' }).click();
    await answerDialog(page, 'Weekend');
    await screen.getByRole('link', { name: 'Weekend' }).click();
    await screen.getByRole('button', { name: 'Make public' }).click();
    await screen.getByRole('button', { name: 'Make private' }).waitFor();
    await screen.getByText('Members', { exact: true }).click();
    await screen.getByRole('button', { name: 'Add member' }).click();
    await answerDialog(page, 'author');
    await screen.getByRole('button', { name: 'Author' }).click();
    await screen.getByRole('button', { name: 'Remove member' }).waitFor();
    assert.ok(requests.some(({ api, query }) => api === '/users/search' && query.q === 'author'));
    await screen.getByRole('button', { name: 'More', exact: true }).click();
    await screen.getByText('Saved post 2', { exact: true }).waitFor();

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
    await screen.getByText('Follower change', { exact: true }).first().waitFor();
    await screen.getByRole('link', { name: 'Saved post 1' }).waitFor();
    assert.deepEqual(errors, []);
});

for (const [width, engine] of [[360, 'chromium'], [390, 'webkit']]) {
    test(`Composer actions fit at ${width}px in ${engine}`, {
        skip: !deps || (engine === 'webkit' && !process.env.NYAITTER_WEBKIT_PATH),
    }, async t => {
        const { page, errors } = await openClient(t, '#', width, engine);
        const composer = page.locator('#main-screen .post-form-container');
        const visible = async () => composer.locator('.post-composer-actions').evaluate(actions => {
            const row = actions.getBoundingClientRect();
            return [...actions.querySelectorAll('button')].every(button => {
                if (!button.getClientRects().length) return true;
                const rect = button.getBoundingClientRect();
                return rect.left >= row.left - 1 && rect.right <= row.right + 1 && rect.right <= innerWidth;
            });
        });
        const attach = composer.locator('.attachment-button');
        await attach.waitFor();
        const chosen = page.waitForEvent('filechooser');
        await attach.click();
        await chosen;
        assert.ok(await visible());
        const options = composer.locator('.post-options-button');
        await options.click();
        await composer.locator('.post-poll-button').waitFor();
        assert.ok(await visible());
        await options.click();
        await composer.locator('.post-poll-button').waitFor({ state: 'hidden' });
        assert.ok(await composer.locator('#post-submit-button').isVisible());

        await page.locator('#page-header > #account-button').evaluate(button => button.click());
        await page.locator('.mobile-sidebar-panel .nav-item-post').click();
        const modal = page.locator('#post-modal');
        await modal.locator('#post-content').fill('A draft');
        await modal.locator('.post-options-button').click();
        await modal.locator('.post-poll-button').waitFor();
        const bounds = await modal.locator('.post-composer-actions').evaluate(actions => ({
            width: actions.clientWidth,
            scroll: actions.scrollWidth,
            tools: [...actions.querySelector('.post-form-tools-row').children]
                .map(button => Math.round(button.getBoundingClientRect().top)),
        }));
        assert.ok(bounds.scroll <= bounds.width + 1, JSON.stringify(bounds));
        assert.equal(new Set(bounds.tools).size, 1, 'essential tools fit on one row');
        assert.ok(await modal.locator('#post-submit-button').isVisible());
        assert.deepEqual(errors, []);
    });
}
