import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('group invite actions handle later pages with one list listener', { timeout: 60000 }, async t => {
    let invites = Array.from({ length: 65 }, (_, index) => ({
        id: String(index + 1),
        group: { name: 'Group ' + (index + 1) },
    }));
    const pages = [];
    const responses = [];
    const client = await openClient({
        onApi: async ({ api, url, route, json }) => {
            if (api === '/groups' || api === '/groups/mine') {
                await json({ groups: [] });
                return true;
            }
            if (api === '/groups/invites/mine') {
                const offset = Number(url.searchParams.get('offset'));
                const limit = Number(url.searchParams.get('limit'));
                pages.push(offset);
                await json({ invites: invites.slice(offset, offset + limit) });
                return true;
            }
            const match = api.match(/^\/groups\/invites\/(\d+)\/respond$/);
            if (!match) return false;
            const [, id] = match;
            const { decision } = route.request().postDataJSON();
            responses.push({ id, decision });
            invites = invites.filter(invite => invite.id !== id);
            await json({ success: true });
            return true;
        },
    });
    t.after(client.close);
    const { page, errors } = client;
    await page.evaluate(async () => {
        const { showGroupsScreen } = await import('/js/screens/groupScreen.js');
        const { setCurrentUser } = await import('/js/state.js');
        const scans = [];
        const listeners = { list: 0, button: 0 };
        const queryAll = Element.prototype.querySelectorAll;
        Element.prototype.querySelectorAll = function (selector) {
            const results = queryAll.call(this, selector);
            if (this.id === 'group-invites-list' && selector === '[data-group-invite]') scans.push(results.length);
            return results;
        };
        const addListener = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function (type, listener, options) {
            if (type === 'click' && this instanceof HTMLElement) {
                if (this.id === 'group-invites-list') listeners.list++;
                if (this.hasAttribute('data-group-invite')) listeners.button++;
            }
            return addListener.call(this, type, listener, options);
        };
        window.inviteMetrics = { scans, listeners };
        setCurrentUser({ id: 17 });
        await showGroupsScreen();
    });

    const list = page.locator('#group-invites-list');
    const more = list.locator('[data-group-invites-more]');
    await more.click();
    await list.locator('[data-group-invite="60"][data-decision="accept"]').waitFor();
    await more.click();
    await list.locator('[data-group-invite="65"][data-decision="accept"]').waitFor();
    assert.deepEqual(pages, [0, 30, 60]);
    assert.deepEqual(await page.evaluate(() => window.inviteMetrics), {
        scans: [],
        listeners: { list: 1, button: 0 },
    });

    const beforeAccept = await list.elementHandle();
    await list.locator('[data-group-invite="65"][data-decision="accept"]').evaluate(button => {
        const label = document.createElement('span');
        label.textContent = button.textContent;
        button.replaceChildren(label);
        label.click();
    });
    await page.waitForFunction(node => !node.isConnected, beforeAccept);
    await list.locator('[data-group-invite="1"][data-decision="decline"]').waitFor();
    assert.deepEqual(responses, [{ id: '65', decision: 'accept' }]);
    const beforeDecline = await list.elementHandle();
    await list.locator('[data-group-invite="1"][data-decision="decline"]').click();
    await page.waitForFunction(node => !node.isConnected, beforeDecline);
    await list.locator('[data-group-invite="2"][data-decision="accept"]').waitFor();
    assert.equal(await list.locator('[data-group-invite="1"]').count(), 0);
    assert.deepEqual(responses, [{ id: '65', decision: 'accept' }, { id: '1', decision: 'decline' }]);
    assert.deepEqual(errors, []);
});
