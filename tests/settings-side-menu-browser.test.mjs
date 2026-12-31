import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const origin = 'http://127.0.0.1:18491';
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

async function openClient(t, initialHash = '#settings/menu', mobile = true) {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
        isMobile: mobile, hasTouch: mobile, locale: 'ja', serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(8_000);
    const badge = { id: 'reward:first_post', type: 'reward', name: 'First post' };
    const viewer = { id: 17, name: 'テストユーザー', handle_id: 'fixture', settings: {},
        badges: [badge], available_badges: [badge], default_badges: [badge.id] };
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
                return route.fulfill({ json: { ...JSON.parse(body), api_url: '/fixture-api', client_nap: 'fixture/client' } });
            }
            return route.fulfill({ contentType: mime[extname(file)] || 'application/octet-stream', body });
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            return route.fulfill({ status: 404, body: '' });
        }
    });
    await page.goto(origin + '/' + initialHash);
    await page.locator('#settings-group-title').waitFor({ state: 'attached' });
    await page.waitForTimeout(400);
    return { page, saves };
}

const menuScope = '[data-settings-panel="menu"]';
const zoneItems = (page, outlet, zone) => page.locator(
    `${menuScope} .side-menu-zone[data-outlet="${outlet}"][data-zone="${zone}"] .side-menu-item .side-menu-name`)
    .evaluateAll(nodes => nodes.map(node => node.textContent.trim()));
const zoneKeys = (page, outlet, zone) => page.locator(
    `${menuScope} .side-menu-zone[data-outlet="${outlet}"][data-zone="${zone}"] .side-menu-item`)
    .evaluateAll(nodes => nodes.map(node => node.dataset.itemKey));
const menuList = (page, outlet, zone) => page.locator(
    `${menuScope} .side-menu-zone[data-outlet="${outlet}"][data-zone="${zone}"] .side-menu-list`);

async function waitForSave(saves, count) {
    for (let attempt = 0; attempt < 40 && saves.length < count; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(saves.length >= count, `expected ${count} saves, got ${saves.length}`);
}

test('Side menu lists stay populated after the profile badge editor creates its own customizer', { skip: !deps }, async t => {
    const { page, saves } = await openClient(t);
    const initialPcBar = await zoneItems(page, 'pc', 'bar');
    const initialPcMore = await zoneItems(page, 'pc', 'more');
    assert.ok(initialPcBar.length > 3, `pc bar items: ${initialPcBar.length}`);
    assert.ok(initialPcBar.includes('ホーム'));
    assert.ok(initialPcMore.length > 0);
    assert.equal(await page.locator(`${menuScope} .side-menu-zone[data-outlet="pc"] .side-menu-list:empty`).count(), 0);

    // Opening profile mounts profileEditor's badge customizer (also .side-menu-customizer) before the menu panel.
    await page.evaluate(() => { location.hash = '#settings/profile'; });
    await page.locator('[data-settings-panel="profile"] .side-menu-customizer').waitFor({ state: 'attached' });
    const profileZones = page.locator('[data-settings-panel="profile"] .side-menu-customizer .side-menu-zone');
    assert.equal(await profileZones.count(), 2);

    await page.evaluate(() => { location.hash = '#settings/menu'; });
    await page.locator(`${menuScope} .side-menu-item`).first().waitFor();
    assert.deepEqual(await zoneItems(page, 'pc', 'bar'), initialPcBar);
    assert.deepEqual(await zoneItems(page, 'pc', 'more'), initialPcMore);
    assert.equal(await page.locator(`${menuScope} .side-menu-zone[data-outlet="pc"] .side-menu-list:empty`).count(), 0);

    // Switching outlet tabs only hides the menu panel's own zones, never the profile badge zones.
    await page.locator('#side-menu-tab-mobile').click();
    assert.deepEqual(await profileZones.evaluateAll(nodes => nodes.map(node => Boolean(node.hidden))), [false, false]);
    assert.equal(await page.locator(`${menuScope} .side-menu-zone[data-outlet="pc"]`).first().isHidden(), true);
    assert.equal(await page.locator(`${menuScope} .side-menu-zone[data-outlet="mobile"]`).first().isVisible(), true);

    const initialMobileBar = await zoneItems(page, 'mobile', 'bar');
    const initialMobileMore = await zoneItems(page, 'mobile', 'more');
    const initialMobileKeys = await zoneKeys(page, 'mobile', 'bar');
    const initialMobileMoreKeys = await zoneKeys(page, 'mobile', 'more');
    assert.ok(initialMobileBar.length > 2, `mobile bar items: ${initialMobileBar.length}`);
    assert.ok(initialMobileMore.length > 0);
    assert.equal(await page.locator(`${menuScope} .side-menu-zone[data-outlet="mobile"] .side-menu-list:empty`).count(), 0);

    // Reorder with the down button.
    await menuList(page, 'mobile', 'bar').locator('.side-menu-item').first().locator('[data-action="move-down"]').click();
    const reordered = [initialMobileBar[1], initialMobileBar[0], ...initialMobileBar.slice(2)];
    const reorderedKeys = [initialMobileKeys[1], initialMobileKeys[0], ...initialMobileKeys.slice(2)];
    assert.deepEqual(await zoneItems(page, 'mobile', 'bar'), reordered);
    assert.deepEqual(await zoneKeys(page, 'mobile', 'bar'), reorderedKeys);
    await waitForSave(saves, 1);
    assert.deepEqual(saves.at(-1).settings.side_menu.mobile.bar, reorderedKeys);

    // Move to "その他" (more) and back.
    const moved = reordered[0];
    const movedKey = reorderedKeys[0];
    await menuList(page, 'mobile', 'bar').locator('.side-menu-item').first().locator('[data-action="to-more"]').click();
    assert.deepEqual(await zoneItems(page, 'mobile', 'bar'), reordered.slice(1));
    assert.deepEqual(await zoneItems(page, 'mobile', 'more'), [...initialMobileMore, moved]);
    assert.deepEqual(await zoneKeys(page, 'mobile', 'more'), [...initialMobileMoreKeys, movedKey]);
    await waitForSave(saves, 2);
    assert.ok(!saves.at(-1).settings.side_menu.mobile.bar.includes(movedKey));
    assert.ok(saves.at(-1).settings.side_menu.mobile.more.includes(movedKey));
    await menuList(page, 'mobile', 'more').locator('.side-menu-item').last().locator('[data-action="to-bar"]').click();
    assert.deepEqual(await zoneItems(page, 'mobile', 'bar'), [...reordered.slice(1), moved]);
    assert.deepEqual(await zoneKeys(page, 'mobile', 'bar'), [...reorderedKeys.slice(1), movedKey]);
    await waitForSave(saves, 3);

    // Reset restores the default order for the active outlet.
    await page.locator('#side-menu-reset-btn').click();
    assert.deepEqual(await zoneItems(page, 'mobile', 'bar'), initialMobileBar);
    assert.deepEqual(await zoneItems(page, 'mobile', 'more'), initialMobileMore);
    await waitForSave(saves, 4);
    // 権限のない項目（admin_reports）は保存値には残るが一覧には出ない。
    assert.deepEqual(saves.at(-1).settings.side_menu.mobile.bar.filter(key => initialMobileKeys.includes(key)), initialMobileKeys);

    // PC outlet still shows its own intact lists.
    await page.locator('#side-menu-tab-pc').click();
    assert.deepEqual(await zoneItems(page, 'pc', 'bar'), initialPcBar);
    assert.deepEqual(await zoneItems(page, 'pc', 'more'), initialPcMore);
    assert.deepEqual(await profileZones.evaluateAll(nodes => nodes.map(node => Boolean(node.hidden))), [false, false]);
});

test('Desktop settings top loads profile first and the side menu still renders both outlets', { skip: !deps }, async t => {
    const { page } = await openClient(t, '#settings', false);
    await page.locator('[data-settings-panel="profile"] .side-menu-customizer').waitFor({ state: 'attached' });
    await page.locator('.settings-menu-section[data-settings-category="cat-display"] .settings-menu-category-button').click();
    await page.locator('.settings-group-button[data-settings-group="menu"]').click();
    await page.locator(`${menuScope} .side-menu-item`).first().waitFor();
    const pcBar = await zoneItems(page, 'pc', 'bar');
    assert.ok(pcBar.length > 3);
    assert.ok(pcBar.includes('ホーム'));
    assert.ok((await zoneItems(page, 'pc', 'more')).length > 0);
    assert.equal(await page.locator(`${menuScope} .side-menu-zone[data-outlet="pc"] .side-menu-list:empty`).count(), 0);
    await page.locator('#side-menu-tab-mobile').click();
    assert.ok((await zoneItems(page, 'mobile', 'bar')).length > 2);
    assert.ok((await zoneItems(page, 'mobile', 'more')).length > 0);
    assert.deepEqual(await page.locator('[data-settings-panel="profile"] .side-menu-customizer .side-menu-zone')
        .evaluateAll(nodes => nodes.map(node => Boolean(node.hidden))), [false, false]);
});
