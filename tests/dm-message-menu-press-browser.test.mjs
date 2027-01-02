import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

// 自分のメッセージの「…」は translateY(-50%) で吹き出しの縦中央に置いている。
// 押下時の縮小がその transform を置き換えると、ボタンが下へずれて指やリングから外れる。
const deps = process.env.NYAITTER_BROWSER_DEPS;
const chromiumPath = process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium';
const origin = 'http://127.0.0.1:18491';

const fixture = '<!doctype html><html lang="ja"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<link rel="stylesheet" href="/css/variables.css">'
    + '<link rel="stylesheet" href="/css/core.css">'
    + '<link rel="stylesheet" href="/css/components.css">'
    + '<link rel="stylesheet" href="/css/timeline.css">'
    + '<link rel="stylesheet" href="/css/modernStyle.css">'
    + '<link rel="stylesheet" href="/css/mcs-base.css">'
    + '<link rel="stylesheet" href="/css/mcs-message.css">'
    + '<style>html,body{margin:0;height:100%}#host{display:flex;flex-direction:column;height:100dvh;min-height:0}</style>'
    + '</head><body><div id="header"></div><div id="host"></div><script type="module" src="/fixture.mjs"><\/script></body></html>';

const script = [
    "const { mountThread } = await import('/js/modules/mcs/message/threadView.js');",
    "const me = { id: 1, name: 'Me' };",
    "const peer = { id: 2, name: 'Friend' };",
    "const message = (id, content, userid, timestamp) => ({ id, type: 'user', userid, content, created_at: new Date(timestamp).toISOString() });",
    "mountThread(document.getElementById('host'), {",
    "  dmId: 'a', currentUser: me, getUser: (uid) => uid === 1 ? me : peer,",
    "  headerEl: document.getElementById('header'),",
    "  api: {",
    "    getConversation: async () => ({ dm: [{ id: 'a', member: [1, 2], is_accepted: true, unread_count: 0, post: [",
    "      message('m1', 'こんにちは', 2, Date.now() - 120000),",
    "      message('m2', '今から', 1, Date.now() - 60000),",
    "    ] }] }),",
    "    getCallState: async () => ({ active: false }),",
    "    markRead: async () => ({ unread_count: 0 }),",
    "  },",
    "  handlers: {},",
    "});",
].join('\n');

test('pressing the own-message menu button keeps it centered on the bubble',
    { skip: !deps, timeout: 45_000 }, async (t) => {
        const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
        const browser = await chromium.launch({ executablePath: chromiumPath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
        t.after(() => browser.close());
        const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.route('**/*', async (route) => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) return route.abort();
            if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fixture });
            if (url.pathname === '/fixture.mjs') return route.fulfill({ contentType: 'text/javascript', body: script });
            const match = url.pathname.match(/^\/(js|css|emoji|langs)\/[\w./-]+\.(js|css|svg|json)$/);
            if (!match) return route.fulfill({ status: 404 });
            const contentTypes = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json' };
            try {
                const body = await readFile(new URL('..' + url.pathname, import.meta.url));
                return route.fulfill({ contentType: contentTypes[match[2]], body });
            } catch {
                return route.fulfill({ status: 404 });
            }
        });
        await page.goto(origin);
        const own = page.locator('.mcs-msg-row.is-own .mcs-msg-more');
        const received = page.locator('.mcs-msg-row.is-received .mcs-msg-more');
        await own.waitFor();

        const center = (locator) => locator.evaluate((button) => {
            const rect = button.getBoundingClientRect();
            const icon = button.querySelector('svg').getBoundingClientRect();
            return {
                y: rect.y + rect.height / 2,
                iconY: icon.y + icon.height / 2,
                x: rect.x + rect.width / 2,
                active: button.matches(':active'),
            };
        });

        const pressAndMeasure = async (locator) => {
            const before = await center(locator);
            const box = await locator.boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await page.waitForTimeout(220);
            const during = await center(locator);
            return { before, during };
        };

        for (const reducedMotion of ['no-preference', 'reduce']) {
            await page.emulateMedia({ reducedMotion });
            const ownPress = await pressAndMeasure(own);
            assert.equal(ownPress.during.active, true, reducedMotion + ': own button is pressed');
            assert.ok(Math.abs(ownPress.during.y - ownPress.before.y) < 0.6,
                reducedMotion + ': own button center moved by ' + (ownPress.during.y - ownPress.before.y));
            assert.ok(Math.abs(ownPress.during.iconY - ownPress.before.iconY) < 0.6,
                reducedMotion + ': own icon moved by ' + (ownPress.during.iconY - ownPress.before.iconY));
            assert.ok(Math.abs(ownPress.during.x - ownPress.before.x) < 0.6,
                reducedMotion + ': own button moved horizontally');
            await page.mouse.up();
            await page.waitForTimeout(200);
            const menu = page.locator('.mcs-msg-menu');
            assert.equal(await menu.isHidden(), false, reducedMotion + ': menu opens after a held press');
            await page.mouse.click(8, 740);
            await menu.waitFor({ state: 'hidden' });
            assert.equal(await menu.isHidden(), true, reducedMotion + ': menu closes');

            const receivedPress = await pressAndMeasure(received);
            assert.equal(receivedPress.during.active, true);
            assert.ok(Math.abs(receivedPress.during.y - receivedPress.before.y) < 0.6,
                reducedMotion + ': received button center moved');
            await page.mouse.up();
            await page.waitForTimeout(200);
            await page.mouse.click(8, 740);
            await menu.waitFor({ state: 'hidden' });
        }
        assert.deepEqual(errors, []);
    });
