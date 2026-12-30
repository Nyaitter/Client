import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient, makePosts } from './support/client-harness.mjs';

const rank = { rank: 'Credible', label: 'Credible', description: 'Fixture rank', benefits: [], restrictions: [] };
const category = { axis: 'trust', category: 'post_reactions', count: 2, points: 2.5 };
const factor = id => ({ ...category, id, occurredAt: '2026-12-24T17:20:00.000Z', effective: 2.5 });
const responses = {
    '/users/me/status': { trust: rank },
    '/users/me/reputation/summary': { trust: { rank: 'Credible', score: 14.2, nextRank: 'Reliable', nextAt: 40 }, risk: { score: 1.5, level: 'caution' }, categories: [category] },
    '/imposters': { imposters: [], limit: 5 },
    '/uploads/storage': { used_bytes: 0, limit_bytes: 1048576, apps: [], files: [], total_files: 0 },
    '/notes/reason-tags': { tags: [{ side: 'create', code: 'context', label: '背景情報の補足' }, { side: 'positive', code: 'sources', label: '出典が明確' }] },
};
function apiGates() {
    const gates = new Map();
    return {
        hold(key) {
            let release, arrive;
            const pending = new Promise(resolve => { release = resolve; });
            const arrived = new Promise(resolve => { arrive = resolve; });
            gates.set(key, { pending, arrive });
            return { arrived, release };
        },
        async onApi({ api, url, json }) {
            const isFactors = api === '/users/me/reputation/factors';
            const append = isFactors && Boolean(url.searchParams.get('cursor'));
            const response = isFactors ? (append ? { items: [factor('two')], hasMore: false } : { items: [factor('one')], hasMore: true, nextCursor: 'fixture-next' }) : responses[api];
            if (!response) return false;
            const gate = gates.get(append ? api + '?append' : api);
            if (gate) { gate.arrive(); await gate.pending; }
            await json(response);
            return true;
        },
    };
}
async function observeCircle(status, observations, name, { button = false } = {}) {
    await status.waitFor({ state: 'visible' });
    observations.push(await status.evaluate((node, {name, button}) => {
        const circle = node.querySelector('.spinner');
        const label = node.querySelector('.spinner-label');
        return {
            name,
            circle: Boolean(circle && circle.getBoundingClientRect().width > 0 && circle.getBoundingClientRect().height > 0),
            accessible: button ? Boolean(node.getAttribute('aria-label') && node.getAttribute('aria-busy') === 'true') :
                Boolean(label?.textContent && label.getBoundingClientRect().width <= 1 && label.getBoundingClientRect().height <= 1),
            // Text is accessible through the visually hidden label, not rendered as a visible loading message.
            visibleText: label ? Array.from(node.childNodes).filter(item => item !== label).map(item => item.textContent).join('').trim() : node.innerText.trim(),
        };
    }, { name, button }));
}
function verify(observations) {
    assert.deepEqual(observations, observations.map(({name}) => ({ name, circle: true, accessible: true, visibleText: '' })));
}
async function changed(page, hash) {
    await page.evaluate(next => { window.location.hash = next; }, hash);
}

for (const engine of ['chromium', 'webkit']) {
    test(`Settings and factor pagination use shared loading circles (${engine})`, { timeout: 90000 }, async t => {
        const gates = apiGates();
        const c = await openClient({ engine, posts: makePosts(1), onApi: gates.onApi });
        t.after(c.close);
        const {page, errors} = c;
        const observations = [];
        await page.locator('#timeline > .post[data-post-id="100"]').waitFor();

        async function check({key, hash, selector, name, button = false}) {
            const gate = gates.hold(key);
            try {
                await changed(page, hash);
                const status = page.locator(selector);
                await status.waitFor({ state: 'visible' });
                await gate.arrived;
                await observeCircle(status, observations, name, {button});
            } finally { gate.release(); }
        }
        await check({key: '/users/me/status', hash: '#settings/status', selector: '#settings-status-message', name: 'status'});
        await page.locator('#settings-status-panel-trust .settings-status-hero').waitFor();
        await page.locator('#settings-status-message').waitFor({state: 'hidden'});

        const factorsBase = '[data-settings-panel="status-factors"]';
        const factorsGate = gates.hold('/users/me/reputation/factors');
        try {
            await check({key: '/users/me/reputation/summary', hash: '#settings/status/factors', selector: factorsBase + ' [data-role="status"]', name: 'factor summary'});
            await page.locator(factorsBase + ' [data-role="list-status"]').waitFor();
            await factorsGate.arrived;
            await observeCircle(page.locator(factorsBase + ' [data-role="list-status"]'), observations, 'factor list');
        } finally { factorsGate.release(); }
        const more = page.locator(factorsBase + ' [data-role="more"]');
        await more.waitFor();
        const appendGate = gates.hold('/users/me/reputation/factors?append');
        try {
            await more.click();
            await appendGate.arrived;
            assert.equal(await more.isDisabled(), true);
            await observeCircle(more, observations, 'factor append', {button: true});
        } finally { appendGate.release(); }
        await more.waitFor({state: 'hidden'});
        assert.equal(await more.getAttribute('aria-busy'), null);
        assert.equal(await more.getAttribute('aria-label'), null);
        assert.equal(await page.locator(factorsBase + ' [data-role="factor-list"] > li').count(), 2);

        await check({key: '/imposters', hash: '#settings/developer', selector: '#settings-imposter-limit', name: 'imposter list'});
        await page.waitForFunction(() => document.getElementById('settings-imposter-limit')?.textContent.includes('5'));
        await check({key: '/uploads/storage', hash: '#settings/storage', selector: '#settings-storage-summary', name: 'storage summary'});
        await page.waitForFunction(() => document.getElementById('settings-storage-summary')?.textContent.includes(' / '));
        assert.deepEqual(errors, []);
        verify(observations);
    });

    for (const variant of ['rate', 'create']) test(`Community note ${variant} reason loading uses the shared circle (${engine})`, { timeout: 60000 }, async t => {
        const gates = apiGates();
        const [post] = makePosts(1);
        post.userid = 55;
        post.author = {id: 55, name: 'Fixture', handle_id: 'fixture'};
        post.community_notes = [{id: 1, userId: 2, status: 'public', content: 'Fixture note', reasons: [], helpfulCount: 1}];
        post.community_notes_eligible = true;
        const c = await openClient({ engine, posts: [post], onApi: gates.onApi });
        t.after(c.close);
        const {page, errors} = c;
        await page.locator('#timeline > .post[data-post-id="100"]').waitFor();
        await page.locator('.community-note-card').waitFor();
        const gate = gates.hold('/notes/reason-tags');
        const observations = [];
        try {
            if (variant === 'rate') {
                await page.getByRole('button', {name: 'ノートを評価'}).click();
            } else {
                await page.locator('#timeline .post[data-post-id="100"] .post-menu-btn').click();
                await page.locator('.community-note-menu-btn').click();
            }
            const status = page.locator(variant === 'rate' ? '.community-note-rate-panel .community-note-reason-loading' : '#community-note-reasons-list > .community-note-modal-reasons-loading');
            await status.waitFor();
            await gate.arrived;
            await observeCircle(status, observations, variant);
        } finally {gate.release();}
        if (variant === 'rate') await page.getByRole('button', {name: '出典が明確'}).waitFor();
        else await page.getByRole('checkbox', {name: '背景情報の補足'}).waitFor();
        assert.deepEqual(errors, []);
        verify(observations);
    });
}
