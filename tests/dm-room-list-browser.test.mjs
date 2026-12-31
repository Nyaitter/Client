import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const chromiumPath = process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium';
const origin = 'http://127.0.0.1:18477';

test('loading another DM page reconciles the room list once and retains existing rows', { skip: !deps }, async (t) => {
    const { chromium } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
    const browser = await chromium.launch({ executablePath: chromiumPath, args: ['--no-sandbox'] });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="host"></div>' });
        if (!/^\/js\/[a-zA-Z0-9_./-]+\.js$/.test(url.pathname)) {
            return route.fulfill({ status: 404, body: '' });
        }
        const body = await readFile(new URL('..' + url.pathname, import.meta.url));
        return route.fulfill({ contentType: 'text/javascript', body });
    });
    await page.goto(origin);
    const result = await page.evaluate(async () => {
        globalThis.IntersectionObserver = undefined;
        const { mountThreadList } = await import('/js/modules/mcs/message/listView.js');
        const rooms = Array.from({ length: 75 }, (_, index) => ({ id: index + 1, member: [1, 2] }));
        const users = new Map([[1, { id: 1, name: 'Me' }], [2, { id: 2, name: 'Participant' }]]);
        const requests = [];
        const host = document.getElementById('host');
        const list = mountThreadList(host, {
            currentUser: users.get(1),
            getUser: (id) => users.get(id),
            threads: rooms.slice(0, 50),
            api: {
                listThreads(options) {
                    requests.push(options);
                    return { dm: rooms.slice(49) };
                },
            },
        });
        const container = host.querySelector('[data-role="thread-list"]');
        const firstRow = container.firstElementChild;
        const getChildren = Object.getOwnPropertyDescriptor(Element.prototype, 'children').get;
        let reconciliations = 0;
        Object.defineProperty(container, 'children', {
            get() {
                reconciliations += 1;
                return getChildren.call(this);
            },
        });

        await list.loadMore();
        const result = {
            requests,
            reconciliations,
            firstRowRetained: container.firstElementChild === firstRow,
            roomIds: [...getChildren.call(container)].map((row) => Number(row.dataset.dmId)),
        };
        list.destroy();
        return result;
    });
    assert.deepEqual(result.requests, [{ limit: 50, offset: 50 }]);
    assert.equal(result.reconciliations, 1);
    assert.equal(result.firstRowRetained, true);
    assert.deepEqual(result.roomIds, Array.from({ length: 75 }, (_, index) => index + 1));
});
