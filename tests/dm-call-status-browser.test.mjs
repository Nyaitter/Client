import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const deps = process.env.NYAITTER_BROWSER_DEPS;
const webkitPath = process.env.NYAITTER_WEBKIT_PATH;
const origin = 'http://127.0.0.1:18472';
const fixture = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/css/variables.css"><link rel="stylesheet" href="/css/mcs-base.css">
<link rel="stylesheet" href="/css/mcs-message.css">
<style>html,body{margin:0;height:100%}#host{display:flex;flex-direction:column;height:calc(100dvh - 60px);min-height:0}</style>
<body><div id="header"></div><div id="host"></div><script type="module" src="/fixture.mjs"></script>`;
const script = `
const { mountThread } = await import('/js/modules/mcs/message/threadView.js');
const requests = globalThis.requests = {};
const calls = globalThis.calls = [];
const reads = globalThis.reads = [];
const readUpdates = globalThis.readUpdates = [];
const me = { id: 1, name: 'Me' };
const peer = { id: 2, name: 'Friend' };
let thread;
let account = 1;
const deferred = (key, signal) => new Promise((resolve, reject) => {
    requests[key] = { resolve, reject, signal };
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
});
const message = (id, content, timestamp = Date.now()) => ({
    id, type: 'user', userid: 2, content, created_at: new Date(timestamp).toISOString(),
});
globalThis.testOpen = (id) => {
    account = 1;
    thread?.destroy();
    thread = mountThread(document.getElementById('host'), {
        dmId: id, currentUser: me, getUser: (uid) => uid === 1 ? me : peer,
        headerEl: document.getElementById('header'),
        api: {
            getConversation: () => deferred('dm:' + id),
            getCallState: (_, { signal }) => deferred('call:' + id, signal),
            markRead: async (room, target) => { reads.push([room, target]); return { unread_count: 0 }; },
        },
        isCurrent: () => account === 1,
        handlers: {
            onCall: (room, options) => calls.push({ room, ...options }),
            onRead: (room, count) => readUpdates.push([room, count]),
        },
    });
};
globalThis.testOwnerChange = () => { account = 2; };
globalThis.testLoad = (id, accepted = true) => requests['dm:' + id].resolve({
    dm: [{
        id, member: [1, 2], is_accepted: accepted, unread_count: 1,
        post: Array.from({ length: 30 }, (_, i) => message(id + '-' + i, 'Message ' + i, Date.now() - (30 - i) * 60000)),
    }],
});
globalThis.testLoadCallMessages = (id, includeUserMessage) => {
    const callStart = { ...message('call-start', '通話を開始しました。メッセージ右上の通話ボタンから参加できます。', Date.now() - 1000), type: 'system' };
    const missedCall = { ...message('missed-call', '不在着信がありました。'), type: 'system' };
    const post = includeUserMessage
        ? [message('earlier-message', 'Earlier message', Date.now() - 2000), callStart, missedCall]
        : [callStart, missedCall];
    requests['dm:' + id].resolve({
        dm: [{ id, member: [1, 2], is_accepted: true, unread_count: post.length, post }],
    });
};
globalThis.testRealtime = (id) => {
    thread.applyRealtime({ type: 'dm_message', dm_id: id, message: message('socket-message','Arrived during loading') });
    thread.applyRealtime({ type: 'dm_message_edited', dm_id: id, message: message(id + '-29','Edited during loading',Date.now()-60000) });
};
`;

for (const engine of ['Chromium', 'WPE WebKit']) {
    test(engine + ' keeps message history and call status independent',
        { skip: !deps || (engine === 'WPE WebKit' && !webkitPath), timeout: 45_000 }, async (t) => {
            const { chromium, webkit } = await import(pathToFileURL(join(deps, 'playwright-core/index.mjs')));
            const browser = engine === 'Chromium'
                ? await chromium.launch({ executablePath: process.env.NYAITTER_CHROMIUM_PATH || '/usr/bin/chromium',
                    args: ['--no-sandbox', '--disable-dev-shm-usage'] })
                : await webkit.launch({ executablePath: webkitPath });
            t.after(() => browser.close());
            const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
            const errors = [];
            page.on('pageerror', (error) => errors.push(error.message));
            await page.route('**/*', async (route) => {
                const url = new URL(route.request().url());
                if (url.origin !== origin) return route.abort();
                if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fixture });
                if (url.pathname === '/fixture.mjs') return route.fulfill({ contentType: 'text/javascript', body: script });
                const match = url.pathname.match(/^\/(js|css|emoji)\/[\w./-]+\.(js|css|svg)$/);
                if (!match) return route.fulfill({ status: 404 });
                const contentTypes = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
                try {
                    const body = await readFile(new URL('..' + url.pathname, import.meta.url));
                    return route.fulfill({ contentType: contentTypes[match[2]], body });
                } catch {
                    return route.fulfill({ status: 404 });
                }
            });

            await page.goto(origin);
            await page.waitForFunction(() => typeof window.testOpen === 'function');
            const open = (id) => page.evaluate(id => window.testOpen(id), id);
            const load = (id, accepted) => page.evaluate(([id, accepted]) => window.testLoad(id, accepted), [id, accepted]);
            const pending = (id) => page.waitForFunction(id => Boolean(window.requests['call:' + id]), id);
            const phone = page.locator('[data-msg-action="call-mic"]');
            const bar = page.locator('[data-role="call-status"]');
            const composer = page.locator('[data-role="composer"]');

            await open('a');
            await page.evaluate(() => window.testRealtime('a'));
            await load('a');
            await pending('a');
            await page.getByText('Arrived during loading').waitFor();
            await page.getByText('Edited during loading').waitFor();
            await composer.waitFor();
            assert.equal(await phone.isEnabled(), true);
            await page.waitForFunction(() => window.reads.some(([room, target]) => room === 'a' && target === 'socket-message'));
            assert.equal(await bar.isVisible(), false);
            await phone.click();
            assert.deepEqual(await page.evaluate(() => window.calls.at(-1)), {
                room: 'a', autoJoin: true, withMic: true, requireActive: false,
                dmMetadata: { title: 'Friend', members: [{ id: 1, name: 'Me' }, { id: 2, name: 'Friend' }] },
            });
            await page.evaluate(() => window.requests['call:a'].resolve({ active: true, participants: [{ id: 2 }] }));
            await bar.waitFor();
            await bar.locator('[data-msg-action="call-join-listen"]').click();
            assert.deepEqual(await page.evaluate(() => window.calls.at(-1)), {
                room: 'a', autoJoin: true, withMic: false, requireActive: true,
                dmMetadata: { title: 'Friend', members: [{ id: 1, name: 'Me' }, { id: 2, name: 'Friend' }] },
            });

            await open('stale');
            await load('stale');
            await pending('stale');
            await open('request');
            assert.equal(await page.evaluate(() => window.requests['call:stale'].signal.aborted), true);
            await load('request', false);
            await page.locator('[data-role="request-banner"]').waitFor();
            assert.equal(await composer.isVisible(), false);
            assert.equal(await phone.isVisible(), false);
            assert.equal(await page.evaluate(() => Boolean(window.requests['call:request'])), false);

            await open('denied');
            await load('denied');
            await pending('denied');
            await composer.waitFor();
            await page.evaluate(() => window.requests['call:denied'].reject(Object.assign(Error('denied'), { status: 403 })));
            await phone.waitFor({ state: 'hidden' });
            assert.equal(await bar.isVisible(), false);

            await open('account');
            await load('account');
            await pending('account');
            await page.evaluate(() => {
                window.testOwnerChange();
                window.requests['call:account'].resolve({ active: true });
            });
            await page.waitForFunction(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
            assert.equal(await bar.isVisible(), false);

            for (const [id, includeUserMessage] of [['call-tail', true], ['call-only', false]]) {
                await open(id);
                await page.evaluate(([id, includeUserMessage]) => window.testLoadCallMessages(id, includeUserMessage),
                    [id, includeUserMessage]);
                await page.waitForFunction(id => window.readUpdates.some(([room]) => room === id), id);
                const result = await page.evaluate(id => ({
                    reads: window.reads.filter(([room]) => room === id),
                    updates: window.readUpdates.filter(([room]) => room === id),
                }), id);
                assert.deepEqual(result.reads, [[id, 'missed-call']]);
                assert.deepEqual(result.updates, [[id, 0]]);
            }
            assert.deepEqual(errors, []);
        });
}
