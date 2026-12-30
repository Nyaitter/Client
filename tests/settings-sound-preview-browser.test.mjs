import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const mime = {
    '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json',
    '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.map': 'application/json',
    '.webmanifest': 'application/manifest+json',
};

async function openSettings(t, mobile) {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const viewer = { id: 17, name: 'テストユーザー', handle_id: 'fixture', settings: {} };
    const server = createServer(async (req, res) => {
        const path = new URL(req.url, 'http://127.0.0.1').pathname;
        if (path.startsWith('/fixture-api/')) {
            let json = {};
            if (path === '/fixture-api/status') json = { client_limits: {}, client_config: {} };
            if (path === '/fixture-api/auth/me') json = { user: viewer };
            if (path === '/fixture-api/auth/providers') json = { providers: [], guestBrowsingAllowed: true };
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(json));
            return;
        }
        const file = path === '/' ? 'index.html' : decodeURIComponent(path.slice(1));
        try {
            let body = await readFile(new URL('../' + file, import.meta.url));
            if (file === 'manifest.json') {
                body = Buffer.from(JSON.stringify({ ...JSON.parse(body), api_url: '/fixture-api', client_nap: 'fixture/client' }));
            }
            res.setHeader('content-type', mime[extname(file)] || 'application/octet-stream');
            res.end(body);
        } catch {
            res.statusCode = 404;
            res.end('');
        }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 },
        isMobile: mobile,
        hasTouch: mobile,
        locale: 'ja',
        serviceWorkers: 'block',
    });
    page.setDefaultTimeout(10_000);
    const failures = [];
    page.on('response', (response) => {
        if (/sounds\.nyaitter\.jp/.test(response.url()) && response.status() >= 400) {
            failures.push(response.status() + ' ' + response.url());
        }
    });
    page.on('requestfailed', (request) => {
        if (/sounds\.nyaitter\.jp/.test(request.url())) failures.push(request.failure()?.errorText + ' ' + request.url());
    });
    await page.addInitScript(() => {
        window.__previewStarts = [];
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
            if ((this.buffer?.duration || 0) > 1) {
                window.__previewStarts.push({ duration: this.buffer.duration, state: this.context.state });
            }
            return start.apply(this, args);
        };
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function (...args) {
            window.__previewStarts.push({ element: true, src: this.currentSrc || this.src });
            return play.apply(this, args);
        };
    });
    const origin = 'http://127.0.0.1:' + server.address().port;
    await page.goto(origin + '/#settings');
    await page.locator('#settings-search-input').waitFor({ state: 'attached' });
    return { page, failures, mobile };
}

async function openSound(page, mobile) {
    if (mobile) {
        const category = page.locator('[data-settings-panel="overview"] a[href="#settings/cat-notifications"]');
        if (await category.isVisible()) await category.click();
        await page.locator('[data-settings-panel="cat-notifications"] a[href="#settings/notifications"]').click();
    } else {
        const section = page.locator('.settings-menu-section[data-settings-category="cat-notifications"]');
        const header = section.locator('.settings-menu-category-button');
        if (await header.getAttribute('aria-expanded') !== 'true') await header.click();
        await section.locator('a[href="#settings/notifications"]').click();
    }
    await page.locator('#settings-sound-root [data-sound-select="pack:mist"]').waitFor();
}

async function preview(page, id) {
    await page.evaluate(() => { window.__previewStarts = []; });
    const button = page.locator(`#settings-sound-root [data-sound-select="${id}"]`);
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await page.waitForFunction(() => window.__previewStarts.length > 0, null, { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(400);
    return page.evaluate(() => ({
        starts: window.__previewStarts,
        playing: [...document.querySelectorAll('.mcs-sound-item.is-playing')].map((item) => item.dataset.soundId),
        status: document.querySelector('[data-sound-status]')?.textContent || '',
    }));
}

for (const mobile of [true, false]) {
    test(`Settings sound preview plays after returning to the sound page (${mobile ? 'mobile' : 'desktop'})`, { skip: !deps }, async (t) => {
        const { page, failures } = await openSettings(t, mobile);
        await openSound(page, mobile);
        const first = await preview(page, 'pack:mist');
        assert.ok(first.starts.length > 0, 'first preview did not start audio');
        assert.deepEqual(first.playing, ['pack:mist']);
        assert.equal(first.status, '');

        if (mobile) {
            await page.locator('#settings-back-btn').click();
            await page.locator('[data-settings-panel="cat-notifications"]').waitFor();
        } else {
            const account = page.locator('.settings-menu-section[data-settings-category="cat-account"]');
            const accountHeader = account.locator('.settings-menu-category-button');
            if (await accountHeader.getAttribute('aria-expanded') !== 'true') await accountHeader.click();
            await account.locator('a[href="#settings/profile"]').click();
            await page.waitForTimeout(400);
        }
        await openSound(page, mobile);
        const again = await preview(page, 'pack:ripple');
        assert.ok(again.starts.length > 0, 'preview after reopening sound settings did not start audio');
        assert.deepEqual(again.playing, ['pack:ripple']);
        assert.equal(again.status, '');

        await page.locator('[data-sound-kind="outgoing"]').click();
        const outgoing = await preview(page, 'pack:dawn');
        assert.ok(outgoing.starts.length > 0, 'outgoing sound preview did not start audio');
        assert.deepEqual(outgoing.playing, ['pack:dawn']);
        assert.equal(failures.length, 0, failures.join('\n'));
    });
}
