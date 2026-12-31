import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://127.0.0.1:18491';
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const privacyKey = 'nyaitter_mcs_message_privacy_v1';
const draftKey = 'nyaitter_mcs_message_drafts_v1';
const messageItems = [
    ['Enterキーで送信', 'dm', '[data-privacy-key="enterToSend"]'],
    ['画像を自動で読み込む', 'dm', '[data-privacy-key="autoLoadImages"]'],
    ['リンクのプレビューを表示', 'dm', '[data-privacy-key="linkPreviews"]'],
    ['下書きをこの端末に保存', 'storage', '[data-privacy-key="saveDrafts"]'],
    ['この端末のメッセージデータを消去', 'storage', '[data-privacy-action="erase"]'],
    ['既読を送る', 'dm', '[data-privacy-key="sendReadReceipts"]'],
    ['入力中を送る', 'dm', '[data-privacy-key="sendTyping"]'],
    ['追跡パラメータを外す', 'dm', '[data-privacy-key="stripTracking"]'],
    ['メッセージの会話中も下部メニューを表示する', 'dm', '#setting-show-mobile-dm-dock'],
];
const displayItems = [
    ['ランクを表示する', 'status', '#setting-show-ranks'],
    ['コミュニティノートを表示する', 'community-notes', '#setting-show-community-notes'],
];
const categoryGroups = {
    'cat-account': ['profile', 'presence', 'imposter', 'status', 'verification', 'account'],
    'cat-privacy': ['privacy', 'filters', 'community-notes', 'login', 'sessions'],
    'cat-display': ['appearance', 'fonts', 'language', 'home', 'menu', 'editor', 'controls'],
    'cat-notifications': ['dm', 'dm-key', 'notifications', 'sound'],
    'cat-data': ['usage', 'datasaver', 'storage'],
    'cat-manage': ['apps', 'api', 'client', 'resources'],
};
const groups = [
    'profile', 'presence', 'imposter', 'status', 'verification', 'account',
    'privacy', 'filters', 'community-notes', 'login', 'sessions',
    'appearance', 'fonts', 'language', 'home', 'menu', 'editor', 'controls',
    'dm', 'dm-key', 'notifications', 'sound',
    'usage', 'datasaver', 'storage',
    'apps', 'api', 'client', 'resources',
];

async function openClient(t, initialHash = '#settings', mobile = true, settings = {}) {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 },
        isMobile: mobile, hasTouch: mobile, locale: 'ja', serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(8_000);
    const viewer = { id: 17, name: 'テストユーザー', handle_id: 'fixture', settings: { ...settings } };
    const saves = [];
    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        const path = url.pathname;
        if (path.startsWith('/fixture-api/')) {
            let json = {};
            if (path === '/fixture-api/status') json = { client_limits: {}, client_config: {} };
            if (path === '/fixture-api/auth/me') json = { user: viewer };
            if (path === '/fixture-api/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
            if (path === '/fixture-api/users/me' && request.method() === 'PUT') {
                saves.push(request.postDataJSON());
                viewer.settings = saves.at(-1).settings;
                json = { user: viewer };
            }
            if (path === '/fixture-api/uploads/storage') json = { files: [], usage: 0, limit: 0 };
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
    await page.locator('#settings-group-title').waitFor({ state: 'attached' });
    return { page, saves };
}

async function waitForSave(saves, count, toastDuration = null) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        const last = saves.at(-1)?.settings?.toast_duration;
        if (saves.length >= count && (toastDuration === null || last === toastDuration)) return;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail(`expected save #${count} toast_duration=${toastDuration}, got ${JSON.stringify(saves.at(-1)?.settings?.toast_duration)} (${saves.length} saves)`);
}

test('Settings places each message and display control in one panel', { skip: !deps }, async t => {
    const { page } = await openClient(t);
    for (const [, group, selector] of [...messageItems, ...displayItems]) {
        const control = page.locator('#settings-form').locator(selector);
        assert.equal(await control.count(), 1, selector);
        assert.equal(await control.evaluate(node => node.closest('[data-settings-panel]').dataset.settingsPanel), group);
    }
    for (const selector of ['#setting-lock', '#setting-show-like', '#setting-show-follow', '#setting-show-follower', '#setting-show-star']) {
        assert.equal(await page.locator(`[data-settings-panel="privacy"] ${selector}`).count(), 1);
    }
    for (const selector of ['#setting-dm-invitation', '#setting-dm-realtime-send', '#setting-show-mobile-dm-dock']) {
        assert.equal(await page.locator(`[data-settings-panel="dm"] ${selector}`).count(), 1);
    }
    assert.equal(await page.locator('[data-settings-panel="dm-key"] #setting-dm-key-code-change-btn').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="dm"] .settings-message-privacy legend').innerText(), 'メッセージ設定');
    assert.equal(await page.locator('[data-settings-panel="dm"] .mcs-msg-toggle').count(), 7);
    assert.ok(await page.locator('#setting-show-mobile-dm-dock').evaluate(node => node.closest('label').classList.contains('mcs-msg-toggle')));
    assert.equal(await page.locator('[data-settings-panel="imposter"] #settings-imposter-create-btn').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="account"] #settings-logout-btn').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="sessions"] #settings-sessions-list').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="login"] #setting-reject-unknown-login').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="appearance"] #setting-theme').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="fonts"] #setting-emoji-kind').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="language"] #setting-language').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="controls"] #setting-quickspace').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="usage"] .settings-network-usage').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="datasaver"] #setting-data-saver').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="resources"] #settings-credits-content').count(), 1);
    assert.equal(await page.locator('[data-settings-panel="client"] .settings-client').count(), 1);

    for (const [category, expected] of Object.entries(categoryGroups)) {
        const links = await page.locator(`[data-settings-panel="${category}"] a[data-settings-destination]`).evaluateAll(nodes => nodes.map(node => node.dataset.settingsDestination));
        assert.deepEqual(links, expected, category);
        assert.equal(await page.locator(`[data-settings-panel="overview"] a[href="#settings/${category}"]`).count(), 1, category);
    }
    for (const group of groups) {
        assert.equal(await page.locator(`.settings-group-panel[data-settings-panel="${group}"]`).count(), 1, group);
    }

    const avatar = page.locator('#page-header > #account-button');
    const back = page.locator('#settings-back-btn');
    await avatar.waitFor();
    await page.locator('[data-settings-panel="overview"] a[href="#settings/cat-display"]').click();
    await back.waitFor();
    await avatar.waitFor({ state: 'visible' });
    await page.locator('[data-settings-panel="cat-display"] a[href="#settings/home"]').click();
    assert.equal(new URL(page.url()).hash, '#settings/home');
    await back.click();
    await page.locator('[data-settings-panel="cat-display"]').waitFor();
    await back.click();
    await avatar.waitFor();
    assert.ok(await back.isHidden());
});

test('Settings search box remains visible on the top and nested settings pages', { skip: !deps }, async t => {
    for (const mobile of [true, false]) {
        const { page } = await openClient(t, '#settings', mobile);
        const search = page.locator('#settings-search-input');
        assert.equal(await search.isVisible(), true, `top visible (${mobile})`);
        for (const hash of ['#settings/cat-display', '#settings/home', '#settings/notifications', '#settings/dm']) {
            await page.evaluate(next => { location.hash = next; }, hash);
            await page.waitForTimeout(250);
            assert.equal(await page.locator('#settings-screen').getAttribute('data-settings-group'), hash.slice('#settings/'.length));
            assert.equal(await search.isVisible(), true, `${hash} visible (${mobile})`);
        }
        await page.evaluate(() => { location.hash = '#settings'; });
        await page.waitForTimeout(250);
        assert.equal(await search.isVisible(), true, `top visible again (${mobile})`);
    }
});

test('Settings search opens and focuses moved and retained settings', { skip: !deps }, async t => {
    const { page } = await openClient(t);
    const search = page.locator('#settings-search-input');
    const results = page.locator('#settings-search-results');
    for (const [label, group, selector] of [...messageItems, ...displayItems]) {
        await search.fill(label);
        const matches = results.getByRole('link').filter({ hasText: label });
        assert.equal(await matches.count(), 1, label);
        assert.equal(await matches.getAttribute('href'), `#settings/${group}`, label);
        await matches.click();
        assert.equal(new URL(page.url()).hash, `#settings/${group}`, label);
        assert.ok(await page.locator(`[data-settings-panel="${group}"]`).isVisible());
        assert.ok(await page.locator(selector).evaluate(node => node === document.activeElement), label);
        await page.locator('#settings-back-btn').click();
        await page.locator('[data-settings-panel="overview"]').waitFor();
    }
});

test('Direct links use existing device preferences and erase only message data', { skip: !deps }, async t => {
    const { page, saves } = await openClient(t, '#settings/dm', false);
    const enter = page.locator('[data-privacy-key="enterToSend"]');
    const preview = page.locator('[data-privacy-key="linkPreviews"]');
    assert.ok(await enter.isChecked());
    assert.ok(!await preview.isChecked());
    await page.evaluate(({ privacyKey, draftKey }) => {
        localStorage.setItem(privacyKey, JSON.stringify({ enterToSend: false, sendTyping: false }));
        localStorage.setItem(draftKey, '{"17":"draft"}');
    }, { privacyKey, draftKey });
    await page.reload();
    await enter.waitFor({ state: 'attached' });
    assert.ok(!await enter.isChecked());
    await preview.locator('..').click();
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), privacyKey);
    assert.equal(saved.enterToSend, false);
    assert.equal(saved.linkPreviews, true);
    assert.equal(saved.sendTyping, false);

    await page.evaluate(() => { location.hash = '#settings/storage'; });
    const erase = page.locator('[data-privacy-action="erase"]');
    await erase.click();
    await page.locator('#app-dialog-cancel-btn').click();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), draftKey), '{"17":"draft"}');
    await erase.click();
    await page.locator('#app-dialog-submit-btn').click();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), draftKey), null);
    assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), privacyKey), saved);
    assert.deepEqual(saves, []);
    assert.ok(await page.locator('#left-nav #account-button').isVisible());
});

test('Toast display time stays in sync between notifications and controls', { skip: !deps }, async t => {
    const { page, saves } = await openClient(t, '#settings/notifications', true, { toast_duration: 3 });
    const primary = page.locator('#setting-toast-duration');
    const mirror = page.locator('#setting-toast-duration-controls');
    await primary.waitFor({ state: 'visible' });
    assert.equal(await primary.inputValue(), '3');
    assert.equal(await mirror.inputValue(), '3');

    await primary.fill('6');
    assert.equal(await mirror.inputValue(), '6');
    await primary.dispatchEvent('change');
    await waitForSave(saves, 1, 6);
    assert.equal(saves.at(-1).settings.toast_duration, 6);

    await page.evaluate(() => { location.hash = '#settings/controls'; });
    await mirror.waitFor({ state: 'visible' });
    assert.equal(await mirror.inputValue(), '6');
    await mirror.fill('9');
    assert.equal(await primary.inputValue(), '9');
    await mirror.dispatchEvent('change');
    await waitForSave(saves, 2, 9);
    assert.equal(saves.at(-1).settings.toast_duration, 9);
    assert.deepEqual(Object.keys(saves.at(-1).settings).filter(key => key.includes('toast')), ['toast_duration']);
    assert.deepEqual(saves.at(-1).settings.toast_duration, 9);
});
