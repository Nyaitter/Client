import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://127.0.0.1:18490';
const defaultKeys = ['foryou', 'following', 'announce', 'group:24'];
const group = { id: 24, name: '読書会' };
const ownedList = { id: 'mine', name: '自分リスト', owner_id: 17 };
const subscribedList = { id: 'news', name: 'ニュース', owner_id: 18 };
const listAuthor = { id: 18, name: 'Author', handle_id: 'author' };
const listPost = {
    id: 91, content: 'リストの投稿', author: listAuthor, created_at: '2026-12-27T00:00:00Z',
};
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

async function openClient(t, settings = {}, initialHash = '#') {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true, hasTouch: true, locale: 'ja', serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(8_000);
    const viewer = { id: 17, name: 'Viewer', handle_id: 'viewer', settings };
    const retiredRequests = [];
    t.after(() => assert.deepEqual(retiredRequests, []));
    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        const path = url.pathname;
        if (path.startsWith('/fixture-api/')) {
            let json = {};
            if (path === '/fixture-api/posts/page' && url.searchParams.get('mode') === 'timeline' && ['all','recent'].includes(url.searchParams.get('tab'))) retiredRequests.push(url.pathname + url.search);
            if (path === '/fixture-api/status') json = { client_limits: {}, client_config: {} };
            if (path === '/fixture-api/auth/me') json = { user: viewer };
            if (path === '/fixture-api/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
            if (path === '/fixture-api/posts/page') json = { posts: [], has_more: false };
            if (path === '/fixture-api/groups/mine') json = { groups: [group] };
            if (path === '/fixture-api/lists') json = { lists: [ownedList] };
            if (path === '/fixture-api/lists/subscriptions') json = { lists: [subscribedList] };
            if (path === '/fixture-api/lists/news/timeline' || path === '/fixture-api/lists/mine/timeline') {
                json = { posts: [listPost], context: { users: [listAuthor] }, has_more: false };
            }
            if (path === '/fixture-api/users/me' && request.method() === 'PUT') {
                viewer.settings = request.postDataJSON().settings;
                json = { user: viewer };
            }
            return route.fulfill({ json });
        }

        const file = path === '/' ? 'index.html' : path.slice(1);
        try {
            const body = await readFile(new URL('../' + file, import.meta.url));
            if (file === 'manifest.json') {
                return route.fulfill({ json: {
                    ...JSON.parse(body), api_url: '/fixture-api', client_nap: 'fixture/client',
                } });
            }
            return route.fulfill({ contentType: mime[extname(file)] || 'application/octet-stream', body });
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            return route.fulfill({ status: 404, body: '' });
        }
    });

    await page.goto(origin + '/' + initialHash);
    return { page, viewer };
}

async function assertHomeTabs(page, keys) {
    const sticky = page.locator('#main-screen .timeline-tabs-sticky-container');
    await sticky.waitFor({ state: 'visible' });
    await page.waitForFunction(expected => {
        const visibleKeys = [...document.querySelectorAll('#main-screen .timeline-tab-button')]
            .filter(button => button.getClientRects().length)
            .map(button => button.dataset.tab);
        return JSON.stringify(visibleKeys) === JSON.stringify(expected);
    }, keys);
    return sticky;
}

test('Home has no global Recent tab and customization cannot restore it', { skip: !deps }, async t => {
    const { page, viewer } = await openClient(t, { home_tabs: ['all', 'recent', 'foryou', 'following', 'announce', 'groups'] });
    const sticky = await assertHomeTabs(page, defaultKeys);
    assert.deepEqual(await sticky.locator('.timeline-tab-button').allTextContents(),
        ['おすすめ', 'フォロー中', 'お知らせ', group.name]);
    await page.evaluate(() => localStorage.setItem('nyaitter_last_timeline_tab_17', 'all'));
    await page.reload();
    await assertHomeTabs(page, defaultKeys);
    assert.equal(await sticky.locator('.timeline-tab-button.active').getAttribute('data-tab'), 'foryou');
    await page.evaluate(() => { location.hash = '#settings/home'; });
    await page.locator('#home-tabs-list [data-tab-key="foryou"]').waitFor();
    assert.equal(await page.locator('#home-tabs-list [data-tab-key="all"], #home-tabs-list [data-tab-key="recent"]').count(), 0);
    viewer.settings.home_tabs = ['all'];
    await page.evaluate(() => { location.hash = '#'; });
    await page.reload();
    await assertHomeTabs(page, defaultKeys);
});

test('Empty legacy defaults recover while saved tab visibility and order are preserved', { skip: !deps }, async t => {
    const { page, viewer } = await openClient(t, { home_tabs: [] });
    await page.evaluate(() => localStorage.setItem('nyaitter_home_tabs_17', '[]'));
    await page.reload();
    await assertHomeTabs(page, defaultKeys);
    viewer.settings.home_tabs = ['announce', 'all'];
    await page.reload();
    await assertHomeTabs(page, ['announce']);
});

test('A mobile long press reorders Home tabs without scrolling and an ordinary swipe scrolls', { skip: !deps }, async t => {
    const { page, viewer } = await openClient(t, {}, '#settings/home');
    const rows = page.locator('#home-tabs-list .home-tab-item');
    const order = () => rows.evaluateAll(items => items.map(item => item.dataset.tabKey));
    const first = page.locator('#home-tabs-list [data-tab-key="foryou"]');
    const second = page.locator('#home-tabs-list [data-tab-key="following"]');
    await second.waitFor({ state: 'visible' });
    await page.locator('#home-group-tabs-list .home-group-tab-item').waitFor();
    const readScroll = () => page.locator('#home-tabs-list').evaluate(list => {
        const offsets = [];
        for (let node = list; node; node = node.parentElement) offsets.push(node.scrollTop);
        return offsets;
    });

    const startScroll = await readScroll();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
    const start = await second.locator('.home-tab-handle').boundingBox();
    const target = await first.boundingBox();
    const x = start.x + start.width / 2;
    const y = start.y + start.height / 2;
    await touch('touchStart', x, y);
    await second.and(page.locator('.dragging')).waitFor({ state: 'visible' });
    await touch('touchMove', x, y - 20);
    const moved = await second.locator('.home-tab-handle').boundingBox();
    assert.ok(moved.y < start.y - 10, 'The held row follows the finger before crossing another row');
    const endY = target.y + target.height / 4;
    for (let step = 1; step <= 6; step++) {
        await touch('touchMove', x, y - 20 + (endY - y + 20) * step / 6);
    }
    const expected = ['following', 'foryou', 'announce', 'groups'];
    assert.deepEqual(await order(), expected);
    assert.deepEqual(await readScroll(), startScroll);
    const saved = page.waitForResponse(response =>
        response.url().endsWith('/users/me') && response.request().method() === 'PUT');
    await touch('touchEnd');
    await saved;
    assert.deepEqual(await viewer.settings.home_tabs, expected);
    assert.deepEqual(await readScroll(), startScroll);

    const swipe = await rows.nth(2).locator('.home-tab-handle').boundingBox();
    const swipeX = swipe.x + swipe.width / 2;
    const swipeY = swipe.y + swipe.height / 2;
    await touch('touchStart', swipeX, swipeY);
    for (let step = 1; step <= 6; step++) {
        await touch('touchMove', swipeX, swipeY - 28 * step);
    }
    await touch('touchEnd');
    await page.waitForFunction(previous => {
        let node = document.querySelector('#home-tabs-list');
        return previous.some(offset => {
            const changed = node.scrollTop > offset;
            node = node.parentElement;
            return changed;
        });
    }, startScroll);
    assert.deepEqual(await order(), expected);

    await page.reload();
    await second.waitFor({ state: 'visible' });
    assert.deepEqual(await order(), expected);
    await page.evaluate(() => { location.hash = '#'; });
    await assertHomeTabs(page, ['following', 'foryou', 'announce', 'group:24']);
});

test('List tabs appear in Home customization hidden by default', { skip: !deps }, async t => {
    const { page } = await openClient(t, {}, '#settings/home');
    const rows = page.locator('#home-list-tabs-list .home-list-tab-item');
    await rows.first().waitFor({ state: 'visible' });
    assert.equal(await page.locator('.home-tabs-section-title', { hasText: 'リストタブ' }).count(), 1);
    assert.deepEqual(await rows.evaluateAll(items => items.map(item => item.dataset.listId)), ['mine', 'news']);
    assert.equal(await rows.nth(0).locator('.home-tab-description').textContent(), '非表示');
    assert.equal(await rows.nth(1).locator('.home-tab-description').textContent(), '非表示');
    await page.evaluate(() => { location.hash = '#'; });
    await assertHomeTabs(page, defaultKeys);
});

test('Enabling a List tab shows its timeline on Home and hide or reorder persists', { skip: !deps }, async t => {
    const { page, viewer } = await openClient(t, { home_tabs: ['foryou', 'following', 'announce', 'groups'] }, '#settings/home');
    const news = page.locator('#home-list-tabs-list [data-list-id="news"]');
    const mine = page.locator('#home-list-tabs-list [data-list-id="mine"]');
    await news.waitFor({ state: 'visible' });
    await news.getByRole('button', { name: '表示する', exact: true }).tap();
    await mine.getByRole('button', { name: '表示する', exact: true }).tap();
    await mine.locator('[data-list-action="move-down"]').tap();
    await page.waitForFunction(() => {
        const ids = [...document.querySelectorAll('#home-list-tabs-list .home-list-tab-item')]
            .map(item => item.dataset.listId);
        return JSON.stringify(ids) === JSON.stringify(['news', 'mine']);
    });
    assert.deepEqual(viewer.settings.home_list_tabs, { order: ['news', 'mine'], visible: ['news', 'mine'] });
    assert.deepEqual(viewer.settings.home_tabs, ['foryou', 'following', 'announce', 'groups']);

    await page.evaluate(() => { location.hash = '#'; });
    await assertHomeTabs(page, [...defaultKeys, 'list:news', 'list:mine']);
    await page.locator('#main-screen .timeline-tab-button[data-tab="list:news"]').tap();
    await page.locator('#timeline .post').getByText('リストの投稿').waitFor({ state: 'visible' });
    assert.match(await page.locator('#timeline').innerText(), /リストの投稿/);

    await page.evaluate(() => { location.hash = '#settings/home'; });
    const hidden = page.waitForResponse(response =>
        response.url().endsWith('/users/me') && response.request().method() === 'PUT');
    await page.locator('#home-list-tabs-list [data-list-id="mine"] [data-list-action="toggle-visibility"]').tap();
    await hidden;
    await page.reload();
    await page.locator('#home-list-tabs-list [data-list-id="news"]').waitFor({ state: 'visible' });
    assert.deepEqual(
        await page.locator('#home-list-tabs-list .home-list-tab-item').evaluateAll(items => items.map(item => item.dataset.listId)),
        ['news', 'mine'],
    );
    assert.equal(await page.locator('#home-list-tabs-list [data-list-id="mine"] .home-tab-description').textContent(), '非表示');
    await page.evaluate(() => { location.hash = '#'; });
    await assertHomeTabs(page, [...defaultKeys, 'list:news']);
    await page.locator('#main-screen .timeline-tab-button[data-tab="group:24"]').waitFor({ state: 'visible' });
});
