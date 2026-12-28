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
    ['Enterキーで送信', 'messages', '[data-privacy-key="enterToSend"]'],
    ['画像を自動で読み込む', 'messages', '[data-privacy-key="autoLoadImages"]'],
    ['リンクのプレビューを表示', 'messages', '[data-privacy-key="linkPreviews"]'],
    ['下書きをこの端末に保存', 'storage', '[data-privacy-key="saveDrafts"]'],
    ['この端末のメッセージデータを消去', 'storage', '[data-privacy-action="erase"]'],
    ['既読を送る', 'privacy', '[data-privacy-key="sendReadReceipts"]'],
    ['入力中を送る', 'privacy', '[data-privacy-key="sendTyping"]'],
    ['追跡パラメータを外す', 'privacy', '[data-privacy-key="stripTracking"]'],
    ['メッセージの会話中も下部メニューを表示する', 'messages', '#setting-show-mobile-dm-dock'],
];
const displayItems = [
    ['ランクを表示する', 'status', '#setting-show-ranks'],
    ['コミュニティノートを表示する', 'filters', '#setting-show-community-notes'],
];

async function openClient(t, initialHash = '#settings', mobile = true) {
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
    const viewer = { id: 17, name: 'テストユーザー', handle_id: 'fixture', settings: { ui_style: 'modern' } };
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

test('Settings places each message and display control in one category', { skip: !deps }, async t => {
    const { page } = await openClient(t);
    for (const [, group, selector] of [...messageItems, ...displayItems]) {
        const control = page.locator('#settings-form').locator(selector);
        assert.equal(await control.count(), 1, selector);
        assert.equal(await control.evaluate(node => node.closest('[data-settings-panel]').dataset.settingsPanel), group);
    }
    for (const selector of ['#setting-lock', '#setting-show-like', '#setting-show-follow', '#setting-show-follower', '#setting-show-star']) {
        assert.equal(await page.locator(`[data-settings-panel="privacy"] ${selector}`).count(), 1);
    }
    for (const selector of ['#setting-dm-invitation', '#setting-dm-realtime-send', '#setting-dm-key-code-change-btn']) {
        assert.equal(await page.locator(`[data-settings-panel="dm"] ${selector}`).count(), 1);
    }
    assert.equal(await page.locator('[data-settings-panel="privacy"] .settings-message-privacy legend').innerText(), 'メッセージ設定');
    assert.equal(await page.locator('[data-settings-panel="messages"] .mcs-msg-toggle').count(), 4);
    assert.ok(await page.locator('#setting-show-mobile-dm-dock').evaluate(node => node.closest('label').classList.contains('mcs-msg-toggle')));

    const avatar = page.locator('#page-header > #account-button');
    const back = page.locator('#settings-back-btn');
    await avatar.waitFor();
    await page.locator('[data-settings-panel="overview"] a[href="#settings/cat-display"]').click();
    await back.waitFor();
    await avatar.waitFor({ state: 'hidden' });
    await page.locator('[data-settings-panel="cat-display"] a[href="#settings/messages"]').click();
    assert.equal(new URL(page.url()).hash, '#settings/messages');
    await back.click();
    await page.locator('[data-settings-panel="cat-display"]').waitFor();
    await back.click();
    await avatar.waitFor();
    assert.ok(await back.isHidden());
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

test('Direct category links use existing device preferences and erase only message data', { skip: !deps }, async t => {
    const { page, saves } = await openClient(t, '#settings/messages', false);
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
