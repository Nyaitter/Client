import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps';
const origin = 'http://127.0.0.1:18521';
const viewer = {
    id: 17, name: 'Viewer', handle_id: 'viewer', admin: true,
    settings: { theme: 'light', ui_style: 'modern' },
    notice: [],
};
const author = { id: 18, name: 'Author', handle_id: 'author' };
const posts = [1, 2].map((id) => ({
    id,
    content: id === 1 ? 'Timeline post 1 #にゃん' : 'Timeline post ' + id,
    author,
    user: author,
    created_at: '2026-12-27T00:00:00Z',
    ...(id === 1 ? { group_id: 'grp1', group: { id: 'grp1', name: 'ねこグループ' } } : {}),
}));
const notification = {
    id: 91,
    type: 'reply',
    read: false,
    clicked: false,
    from: author,
    target: { kind: 'post', id: 1 },
    created_at: '2026-12-27T00:00:00Z',
};
const mime = {
    '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp',
    '.png': 'image/png', '.map': 'application/json',
};

function postById(id) {
    return posts.find((post) => post.id === Number(id)) || posts[0];
}

async function openClient(t, { width = 1920, height = 1080, hash = '', search = '' } = {}) {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: { width, height },
        locale: 'ja',
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.route('**/*', async (route) => {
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
        let json = {};
        if (api === '/status') json = { client_limits: {}, client_config: {} };
        if (api === '/auth/me') json = { user: viewer };
        if (api === '/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
        if (api === '/ui/summary') json = { notification_unread_count: 1, dm_unread_count: 0 };
        if (api === '/posts/page' || api === '/posts/recommended') {
            json = { posts, context: { users: [author] }, has_more: false };
        }
        const postMatch = api.match(/^\/posts\/(\d+)$/);
        if (postMatch) json = { post: postById(postMatch[1]), context: { users: [author] } };
        const threadMatch = api.match(/^\/posts\/(\d+)\/thread$/);
        if (threadMatch) {
            json = {
                post: postById(threadMatch[1]),
                posts: [],
                replies: [],
                ancestors: [],
                context: { users: [author] },
                has_more: false,
            };
        } else if (/^\/posts\/\d+\/(replies|related|activity|notes)$/.test(api)) {
            json = { posts: [], replies: [], ancestors: [], notes: [], context: { users: [author] }, has_more: false };
        }
        if (api === '/notifications') {
            json = { notifications: [notification], notification_unread_count: 1 };
        }
        if (api.startsWith('/notifications/')) json = { notification_unread_count: 0 };
        if (api === '/users/recommended') json = { users: [author] };
        if (api === '/users/18' || api === '/users/17') {
            const user = api.endsWith('17') ? viewer : author;
            json = { user: { ...user, following_count: 0, follower_count: 0, post_count: 2 } };
        }
        if (api === '/users/18/posts' || api === '/users/17/posts') {
            json = { posts, context: { users: [author, viewer] }, has_more: false };
        }
        if (api === '/users/presence') json = {};
        if (api === '/groups' || api.startsWith('/groups?')) json = { groups: [{ id: 'grp1', name: 'ねこグループ', visibility: 'open', member_count: 3 }] };
        if (api === '/groups/mine') json = { groups: [{ id: 'grp1', name: 'ねこグループ' }] };
        if (api === '/groups/grp1') json = { group: { id: 'grp1', name: 'ねこグループ', description: '猫の話題', visibility: 'open', member_count: 3, membership: { status: 'active', role: 'member' } } };
        if (api === '/groups/grp1/posts') json = { posts, context: { users: [author] }, has_more: false };
        if (api === '/lists') json = { lists: [{ id: 'news', name: 'ニュースリスト', owner_id: 18, member_count: 2 }] };
        if (api === '/lists/subscriptions') json = { lists: [] };
        if (api === '/lists/news') json = { id: 'news', name: 'ニュースリスト', owner_id: 18, is_private: false, member_count: 2, owner: author };
        if (api === '/lists/news/timeline') json = { posts, context: { users: [author] }, has_more: false };
        if (api === '/calls/stages') json = { stages: [{ id: '11111111-1111-1111-1111-111111111111', name: '夜の雑談ステージ', owner_id: 18, status: 'live' }] };
        if (api === '/calls/stages/11111111-1111-1111-1111-111111111111') json = { stage: { id: '11111111-1111-1111-1111-111111111111', name: '夜の雑談ステージ', owner_id: 18, status: 'live', description: '雑談' }, role: 'audience', participants: [], host: author };
        if (api === '/reports/assigned') json = { reports: [{ id: 5, status: 'assigned', assignment_type: 'report', target_kind: 'user', description: 'スパムの疑い', target_snapshot: { subjectUser: author } }] };
        if (api === '/reports/5') json = { report: { id: 5, status: 'assigned', assignment_type: 'report', target_kind: 'user', description: 'スパムの疑い', target_snapshot: { subjectUser: author } } };

        return route.fulfill({ json });
    });

    await page.goto(origin + '/' + search + hash);
    await page.locator('#main-screen, #post-detail-screen, #settings-screen').first().waitFor({ state: 'attached' });
    await page.waitForFunction(() => document.documentElement.dataset.guestAccess === 'ready' || document.getElementById('timeline')?.children.length);
    return { page, errors };
}

async function enableQuickSpace(page) {
    await page.goto(origin + '/#settings/ui');
    await page.locator('#settings-screen:not(.hidden)').waitFor();
    await page.locator('#setting-quickspace').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.getElementById('setting-theme')?.options?.length > 0);
    const toggle = page.locator('#setting-quickspace');
    if (!(await toggle.isChecked())) await toggle.click({ force: true });
    await page.waitForFunction(() => document.documentElement.dataset.quickspace === 'on');
    await page.locator('#quickspace').waitFor({ state: 'visible' });
}

test('QuickSpace stays off by default and leaves the desktop layout unchanged', {
    skip: !deps, timeout: 60_000,
}, async (t) => {
    const { page, errors } = await openClient(t);
    await page.locator('#timeline .post').first().waitFor();
    assert.equal(await page.locator('#quickspace').isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.quickspace || ''), '');
    const main = await page.locator('#main-content').boundingBox();
    const right = await page.locator('#right-sidebar').boundingBox();
    assert.ok(main.width > 700, `expected full-width main column, got ${main.width}`);
    assert.ok(Math.abs((main.x + main.width) - right.x) < 3);
    assert.deepEqual(errors, []);
});

test('QuickSpace opens details, keeps MMB pages, and hosts in-app notification opens', {
    skip: !deps, timeout: 90_000,
}, async (t) => {
    const { page, errors } = await openClient(t);
    await page.locator('#timeline .post').first().waitFor();
    await enableQuickSpace(page);

    const layout = await page.evaluate(() => {
        const main = document.getElementById('main-content').getBoundingClientRect();
        const space = document.getElementById('quickspace').getBoundingClientRect();
        const right = document.getElementById('right-sidebar').getBoundingClientRect();
        return { main, space, right };
    });
    assert.ok(Math.abs(layout.main.width - 640) < 3, `main width ${layout.main.width}`);
    assert.ok(layout.space.x >= layout.main.x + layout.main.width - 2);
    assert.ok(layout.right.x >= layout.space.x + layout.space.width - 2);
    await page.locator('#quickspace .quickspace-mascot').waitFor();
    await page.locator('#quickspace-detail-toggle').waitFor();
    await page.locator('#quickspace-mmb-toggle').waitFor();
    assert.equal(await page.locator('#quickspace').getAttribute('data-source'), 'empty');

    await page.goto(origin + '/#');
    await page.locator('#timeline .post').first().waitFor();
    await page.locator('#timeline .post').first().locator('.post-content').click();
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'detail');
    assert.equal(new URL(page.url()).hash === '#' || new URL(page.url()).hash === '', true);
    const detailFrame = page.frameLocator('#quickspace iframe');
    await detailFrame.locator('#post-detail-screen:not(.hidden)').waitFor();
    await detailFrame.getByText('Timeline post 1').waitFor();

    await page.locator('#timeline .post').nth(1).locator('.post-content').click();
    await detailFrame.getByText('Timeline post 2').waitFor();

    await page.locator('#quickspace .quickspace-close').click();
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'empty');
    await page.locator('#quickspace .quickspace-mascot').waitFor();

    await page.locator('#left-nav a.nav-item[href="#explore"]').click({ button: 'middle' });
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'mmb');
    assert.equal(new URL(page.url()).hash === '#' || new URL(page.url()).hash === '', true);
    const mmbFrame = page.frameLocator('#quickspace iframe');
    await mmbFrame.locator('#explore-screen, #explore-content').first().waitFor();

    await page.locator('#timeline .post').first().locator('.post-content').click();
    await page.locator('#post-detail-screen:not(.hidden)').waitFor();
    assert.equal(await page.locator('#quickspace').getAttribute('data-source'), 'mmb');
    await mmbFrame.locator('#explore-screen, #explore-content').first().waitFor();

    await page.locator('#quickspace .quickspace-close').click();
    await page.goto(origin + '/#');
    await page.locator('#timeline .post').first().waitFor();

    const distDir = (await readFile(new URL('../index.html', import.meta.url), 'utf8'))
        .match(/dist\/([^/]+)\/startup\.js/)[1];
    const feedbackFile = (await readdir(new URL('../dist/' + distDir, import.meta.url)))
        .find((name) => /^appFeedback\..+\.js$/.test(name));
    await page.evaluate(async (feedbackUrl) => {
        const { showToast } = await import(feedbackUrl);
        showToast(null, {
            title: '通知トースト',
            duration: 20_000,
            onClick: () => { window.location.hash = '#post/1'; },
        });
    }, `/dist/${distDir}/${feedbackFile}`);
    await page.locator('.nyaitter-toast.is-clickable').click();
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'detail');
    assert.notEqual(new URL(page.url()).hash, '#post/1');
    await page.frameLocator('#quickspace iframe').getByText('Timeline post 1').waitFor();

    await page.locator('#quickspace .quickspace-close').click();
    await page.goto(origin + '/#notifications');
    await page.locator('.notification-item').first().waitFor();
    await page.locator('.notification-item').first().click();
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'detail');
    assert.equal(new URL(page.url()).hash, '#notifications');
    await page.frameLocator('#quickspace iframe').locator('#post-detail-screen').waitFor();

    await page.locator('#quickspace .quickspace-close').click();
    await page.goto(origin + '/?push_open_type=post&push_open_target=2');
    await page.locator('#post-detail-screen').waitFor();
    assert.equal(new URL(page.url()).hash, '#post/2');
    assert.equal(await page.locator('#quickspace').getAttribute('data-source'), 'empty');
    assert.deepEqual(errors, []);
});

test('QuickSpace stays hidden on a mobile viewport', {
    skip: !deps, timeout: 45_000,
}, async (t) => {
    const { page, errors } = await openClient(t, { width: 390, height: 844 });
    await page.evaluate(() => localStorage.setItem('nyaitter-quickspace', '1'));
    await page.reload();
    await page.locator('#timeline .post').first().waitFor();
    assert.equal(await page.locator('#quickspace').isVisible(), false);
    await page.goto(origin + '/#settings/ui');
    await page.locator('#settings-screen').waitFor();
    assert.equal(await page.locator('.settings-quickspace').isVisible(), false);
    assert.deepEqual(errors, []);
});

const stageId = '11111111-1111-1111-1111-111111111111';
const group = {
    id: 'grp1', name: 'ねこグループ', description: '猫の話題', visibility: 'open',
    member_count: 3, membership: { status: 'active', role: 'member' },
};
const list = { id: 'news', name: 'ニュースリスト', owner_id: 18, is_private: false, member_count: 2, owner: author };
const stage = { id: stageId, name: '夜の雑談ステージ', owner_id: 18, status: 'live', description: '雑談' };
const report = {
    id: 5, status: 'assigned', assignment_type: 'report', target_kind: 'user',
    description: 'スパムの疑い', target_snapshot: { subjectUser: author },
};

async function openTargetClient(t, { detail = true } = {}) {
    const opened = await openClient(t, { width: 1440, height: 900 });
    const { page } = opened;
    await page.evaluate((detailEnabled) => {
        localStorage.setItem('nyaitter-quickspace', '1');
        localStorage.setItem('nyaitter-quickspace-detail', detailEnabled ? '1' : '0');
    }, detail);
    await page.reload();
    await page.locator('#timeline .post').first().waitFor();
    return opened;
}

test('QuickSpace opens detail screens reached from posts and from their index screens', {
    skip: !deps, timeout: 120_000,
}, async (t) => {
    const { page, errors } = await openTargetClient(t);
    await page.locator('#quickspace').waitFor({ state: 'visible' });

    await page.locator('#timeline .group-post-indicator').click();
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'detail');
    assert.equal(new URL(page.url()).hash === '#' || new URL(page.url()).hash === '', true);
    const frame = page.frameLocator('#quickspace iframe');
    await frame.getByText('ねこグループ').first().waitFor();
    assert.match(await page.locator('#quickspace iframe').getAttribute('src'), /#group\/grp1/);

    await frame.locator('.post a[href^="#profile/"]').first().click();
    await frame.locator('#profile-screen:not(.hidden), #profile-header').first().waitFor();
    await frame.locator('.header-back-btn').first().click();
    await frame.getByText('ねこグループ').first().waitFor();

    await page.goto(origin + '/#');
    await page.locator('#timeline a[href^="#search/"]').first().click();
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'detail');
    assert.equal(new URL(page.url()).hash === '#' || new URL(page.url()).hash === '', true);
    await page.frameLocator('#quickspace iframe').getByText('にゃん').first().waitFor();

    await page.goto(origin + '/#groups');
    await page.locator('a.nui-list-link[href="#group/grp1"]').first().click();
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'detail');
    assert.equal(new URL(page.url()).hash, '#groups');

    await page.goto(origin + '/#lists');
    await page.locator('a[href="#lists/news"]').first().click();
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'detail');
    assert.equal(new URL(page.url()).hash, '#lists');
    await page.frameLocator('#quickspace iframe').getByText('ニュースリスト').first().waitFor();

    await page.goto(origin + '/#stages');
    await page.locator('a.mcs-stage-card-main').first().click();
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'detail');
    assert.equal(new URL(page.url()).hash, '#stages');
    await page.frameLocator('#quickspace iframe').getByText('夜の雑談ステージ').first().waitFor();

    await page.goto(origin + '/#admin/reports');
    await page.locator('[data-action="open-admin-report"]').first().click();
    await page.waitForFunction(() => document.getElementById('quickspace')?.dataset.source === 'detail');
    assert.equal(new URL(page.url()).hash, '#admin/reports');
    const requestFrame = page.frameLocator('#quickspace iframe');
    await requestFrame.getByText('リクエスト #5').first().waitFor();
    await requestFrame.locator('.header-back-btn').first().click();
    await requestFrame.getByText('対応待ち').first().waitFor();
    assert.equal(new URL(page.url()).hash, '#admin/reports');
    assert.equal(await page.locator('#quickspace').getAttribute('data-source'), 'detail');

    await page.goto(origin + '/#groups');
    await page.locator('#left-nav a.nav-item[href="#groups"]').click();
    assert.equal(new URL(page.url()).hash, '#groups');
    assert.deepEqual(errors, []);
});

test('QuickSpace detail toggle off leaves group and request navigation in the main pane', {
    skip: !deps, timeout: 90_000,
}, async (t) => {
    const { page, errors } = await openTargetClient(t, { detail: false });
    await page.locator('#timeline .group-post-indicator').click();
    await page.waitForFunction(() => location.hash === '#group/grp1');
    assert.equal(await page.locator('#quickspace').getAttribute('data-source'), 'empty');

    await page.goto(origin + '/#admin/reports');
    await page.locator('[data-action="open-admin-report"]').first().click();
    await page.waitForFunction(() => location.hash === '#admin/reports/5');
    assert.equal(await page.locator('#quickspace').getAttribute('data-source'), 'empty');
    assert.deepEqual(errors, []);
});
