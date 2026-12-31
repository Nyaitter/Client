import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const deps = process.env.NYAITTER_BROWSER_DEPS || '/workspace/nyaitter-tasks/browser-deps';

async function openPage(t) {
    const server = createServer(async (request, response) => {
        const { pathname } = new URL(request.url, 'http://127.0.0.1');
        if (pathname === '/') {
            response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Participants</title>');
            return;
        }
        try {
            const source = await readFile(join(root, pathname));
            response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(source);
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            response.writeHead(404).end();
        }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const { chromium } = await import(pathToFileURL(join(deps, 'node_modules/playwright/index.mjs')));
    const browser = await chromium.launch({
        executablePath: process.env.NYAITTER_CHROMIUM_PATH || process.env.CHROME_PATH || '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.route('**/*', route => route.request().url().startsWith('http://127.0.0.1:') ? route.continue() : route.abort());
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    return page;
}

test('call participants keep layout and avoid rewriting unchanged cards and counts', async (t) => {
    const page = await openPage(t);
    const result = await page.evaluate(async () => {
        const { callMarkup, renderParticipants } = await import('/js/modules/mcs/call/callView.js');
        const panel = document.createElement('section');
        panel.innerHTML = callMarkup('stage', { role: 'host' }, {}, true);
        panel.querySelector('.mcs-room').hidden = false;
        document.body.append(panel);
        const host = { user_id: 1, name: 'Host', role: 'host' };
        const speaker = { user_id: 2, name: 'Speaker', role: 'speaker' };
        const listener = { user_id: 3, name: 'Listener', role: 'audience' };
        const hidden = { user_id: 4, name: 'Hidden', role: 'audience' };
        const calling = { user_id: 5, name: 'Calling', role: 'speaker', calling: true };
        const shares = new Map([['2', { label: 'Screen' }]]);
        const preferences = { 4: { hidden: true } };
        const render = (roster, prefs = preferences) => renderParticipants(panel, roster, 'stage', 1, shares, true, prefs);
        const roster = [listener, host, hidden, speaker, calling];
        render(roster);

        const selector = '[data-call-roster] [data-panel-id="2"]';
        const original = panel.querySelector(selector);
        original.focus();
        const media = document.createElement('video');
        media.className = 'mcs-person-camera';
        original.append(media);
        const observer = new MutationObserver(() => {});
        observer.observe(panel, { attributes: true, childList: true, subtree: true });
        render(roster.map(person => ({ ...person })));
        const repeatedMutations = observer.takeRecords().length;
        observer.disconnect();
        const stable = panel.querySelector(selector) === original && document.activeElement === original
            && media.parentElement === original;
        const keys = list => [...panel.querySelectorAll(`${list} > li`)].map(node => node.dataset.panelId || node.dataset.userId);
        const initially = {
            main: keys('[data-call-roster]'),
            secondary: keys('[data-call-secondary]'),
            listeners: keys('[data-call-listeners-list]'),
        };
        render(roster.map(person => person === speaker ? { ...speaker, muted: true } : person));
        const replacement = panel.querySelector(selector);
        const muteUpdated = replacement.dataset.muted === 'true' && document.activeElement === replacement
            && media.parentElement === panel.querySelector('[data-call-media-parking]');
        render(roster, { ...preferences, 3: { pinned: true } });
        const pinned = { main: keys('[data-call-roster]'), listeners: keys('[data-call-listeners-list]') };
        const audienceHidden = panel.querySelector('[data-call-listeners]').hidden;
        return { repeatedMutations, stable, initially, muteUpdated, pinned, audienceHidden };
    });
    assert.equal(result.repeatedMutations, 0);
    assert.equal(result.stable, true);
    assert.deepEqual(result.initially, { main: ['1', '2', '5', 'screen:2'], secondary: ['4'], listeners: ['3'] });
    assert.equal(result.muteUpdated, true);
    assert.deepEqual(result.pinned, { main: ['3'], listeners: [] });
    assert.equal(result.audienceHidden, true);
});

test('stage participant tiles and listener rows skip unrelated updates and reflect roster changes', async (t) => {
    const page = await openPage(t);
    const result = await page.evaluate(async () => {
        const { createRoomView } = await import('/js/modules/mcs/stage/roomView.js');
        const host = { user_id: 1, name: 'Host', role: 'host' };
        const speaker = { user_id: 2, name: 'Speaker', role: 'speaker' };
        const listener = { user_id: 3, name: 'Listener', role: 'listener' };
        const state = {
            title: 'Stage', status: 'live', joined: true, role: 'host', selfId: 1,
            screens: { 2: { streamId: 'shared', label: 'Screen' } },
            roster: [host, speaker, listener], speakers: [host, speaker], listeners: [listener],
            handQueue: [], capabilities: {},
        };
        const view = createRoomView({ container: document.body, stageId: 1, settings: { preset: 'auto' } });
        view.update(state);
        const observer = new MutationObserver(() => {});
        for (const selector of ['[data-stage-big]', '[data-stage-speakers]', '[data-stage-speaker-count]', '[data-stage-listener-count]', '[data-stage-listeners-section]']) {
            observer.observe(view.root.querySelector(selector), { childList: true, attributes: true, subtree: true });
        }
        const tile = key => view.root.querySelector(`.mcs-stage-tile[data-tile-key="${key}"]`);
        const main = () => view.root.querySelector('[data-stage-big] > li').dataset.tileKey;
        const strip = () => [...view.root.querySelectorAll('[data-stage-speakers] > li')].map(node => node.dataset.tileKey);
        const initialMain = main();
        const initialStrip = strip();
        const video = tile('u:2').querySelector('video');
        view.update({ ...state, title: 'Renamed' });
        const unrelatedMutations = observer.takeRecords().length;
        observer.disconnect();
        view.update({ ...state, localPinnedId: '1' });
        const pinnedMain = main();
        const pinnedStrip = strip();
        view.setLocalMedia({ audioOn: true });
        const unmuted = tile('u:1').dataset.muted === 'false';
        view.update({ ...state, screens: {}, roster: [host, speaker], listeners: [] });
        const listenerCount = view.root.querySelector('[data-stage-listener-count]').textContent;
        const screenRemoved = tile('s:2') === null;
        const preservedVideo = tile('u:2').querySelector('video') === video;
        view.destroy();
        return { initialMain, initialStrip, unrelatedMutations, pinnedMain, pinnedStrip, unmuted, listenerCount, screenRemoved, preservedVideo };
    });
    assert.equal(result.unrelatedMutations, 0);
    assert.deepEqual(result, {
        initialMain: 's:2', initialStrip: ['u:1', 'u:2'], unrelatedMutations: 0,
        pinnedMain: 'u:1', pinnedStrip: ['u:2', 's:2'], unmuted: true,
        listenerCount: '0', screenRemoved: true, preservedVideo: true,
    });
});
